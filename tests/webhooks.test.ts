import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { SDK_NAV_SECTIONS } from "../src/content/seo"
import { sections as api } from "../src/content/sections/api-surface"
import { Talonic, type WebhookReceipt } from "../src/index"

const webhookId = "3f2b8c1e-5a47-4d09-9b6e-0c1d2e3f4a5b"
const deliveryId = "dlv_0123456789abcdef"
const base = `https://api.talonic.com/v1/webhooks/${webhookId}`

const receipt: WebhookReceipt = {
  delivery_id: deliveryId,
  webhook_id: webhookId,
  event: "webhook.test",
  is_test: true,
  status: "unknown",
  http_status: null,
  failure_reason: "Response not confirmed",
  attempts: 1,
  created_at: "2026-01-02T03:04:05.000Z",
  delivered_at: null,
  links: { self: `/v1/webhooks/${webhookId}/deliveries/${deliveryId}` },
}

function reply(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  })
}

function setup(respond: (url: string, init: RequestInit) => Promise<Response>, maxRetries = 0) {
  const fetchFn = vi.fn(respond)
  const talonic = new Talonic({
    apiKey: "tlnc_test",
    fetch: fetchFn as unknown as typeof fetch,
    maxRetries,
  })
  const call = (index = 0) => fetchFn.mock.calls[index] as [string, RequestInit]
  return { talonic, fetchFn, call }
}

afterEach(() => {
  vi.useRealTimers()
})

describe("talonic.webhooks.test", () => {
  it.each([
    null, "receiver-private-text", {}, { ...receipt, delivery_id: "../unsafe" },
    { ...receipt, webhook_id: "00000000-0000-4000-8000-000000000001" }, { ...receipt, is_test: false },
    { ...receipt, status: "delivered" }, { ...receipt, attempts: -1 }, { ...receipt, links: { self: "https://receiver.invalid" } },
  ])("treats a malformed or unrelated success as unconfirmed without a second send (%#)", async (body) => {
    const { talonic, fetchFn } = setup(async () => reply(body, 202, { "X-Request-Id": "test-request" }), 2)
    const actual = talonic.webhooks.test(webhookId, { idempotency_key: "attempt-private-key" })
    await expect(actual).rejects.toMatchObject({
      status: 202, code: "webhook_test_unconfirmed", retryable: false, requestId: "test-request",
      message: expect.stringContaining("same idempotency key"),
    })
    await expect(actual).rejects.not.toThrow(/receiver|attempt-private-key/)
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("does not resend or accept an empty success body", async () => {
    const { talonic, fetchFn } = setup(async () => new Response(null, { status: 202 }), 3)
    await expect(talonic.webhooks.test(webhookId, { idempotency_key: "same" }))
      .rejects.toMatchObject({ code: "webhook_test_unconfirmed" })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("posts the key without a body and returns the 202 receipt with rate limits", async () => {
    const { talonic, call } = setup(async () =>
      reply(receipt, 202, {
        "x-ratelimit-limit": "5",
        "x-ratelimit-remaining": "4",
        "x-ratelimit-reset": "1767323645",
      }),
    )
    const result = await talonic.webhooks.test(webhookId, { idempotency_key: "endpoint-check-1" })
    const [url, init] = call()
    const headers = new Headers(init.headers)
    expect(url).toBe(`${base}/test`)
    expect(init.method).toBe("POST")
    expect(init.body).toBeUndefined()
    expect(headers.has("content-type")).toBe(false)
    expect(headers.get("idempotency-key")).toBe("endpoint-check-1")
    expect(result).toMatchObject(receipt)
    expect(result.rateLimit).toMatchObject({ limit: 5, remaining: 4 })
    expect(result.cost).toBeNull()
  })

  it("repeats the same key after a lost response and a server error", async () => {
    vi.useFakeTimers()
    // The synthetic server sends one event per key, even when its reply is lost.
    const sent = new Set<string>()
    let attempt = 0
    const { talonic, fetchFn, call } = setup(async (_url, init) => {
      sent.add(new Headers(init.headers).get("idempotency-key") ?? `unkeyed-${attempt}`)
      attempt += 1
      if (attempt === 1) throw new Error("response lost")
      if (attempt === 2) return reply({ code: "UNAVAILABLE", message: "Try again" }, 503)
      return reply(receipt, 202)
    }, 2)
    const pending = talonic.webhooks.test(webhookId, { idempotency_key: "endpoint-check-1" })
    await vi.runAllTimersAsync()
    expect((await pending).delivery_id).toBe(deliveryId)
    expect(fetchFn).toHaveBeenCalledTimes(3)
    expect([...sent]).toEqual(["endpoint-check-1"])
    for (const index of [0, 1, 2]) expect(call(index)[0]).toBe(`${base}/test`)
  })

  it("returns an unknown delivery without sending again", async () => {
    const { talonic, fetchFn } = setup(async () => reply(receipt, 202), 3)
    const result = await talonic.webhooks.test(webhookId, { idempotency_key: "k" })
    expect(result.status).toBe("unknown")
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("raises a long workspace limit after one request", async () => {
    const body = { code: "RATE_LIMITED", message: "Slow down" }
    const { talonic, fetchFn } = setup(async () => reply(body, 429, { "retry-after": "600" }), 3)
    const request = talonic.webhooks.test(webhookId, { idempotency_key: "k" })
    await expect(request).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 600,
      retryable: false,
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it.each([undefined, null, 7, "", "   ", "a b", " key", "key ", "a\r\nb", "clé", "k".repeat(65)])(
    "rejects key %j before a request",
    async (key) => {
      const { talonic, fetchFn } = setup(async () => reply(receipt, 202))
      await expect(
        talonic.webhooks.test(webhookId, { idempotency_key: key as string }),
      ).rejects.toMatchObject({ code: "invalid_idempotency_key", status: 0, retryable: false })
      expect(fetchFn).not.toHaveBeenCalled()
    },
  )

  it("accepts a 64-character key and rejects missing options", async () => {
    const { talonic, fetchFn } = setup(async () => reply(receipt, 202))
    await talonic.webhooks.test(webhookId, { idempotency_key: "k".repeat(64) })
    await expect(
      talonic.webhooks.test(webhookId, undefined as unknown as { idempotency_key: string }),
    ).rejects.toMatchObject({ code: "invalid_idempotency_key" })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })
})

describe("talonic.webhooks receipts", () => {
  it("leaves the default page size to the API", async () => {
    const page = { data: [receipt], pagination: { limit: 20, has_more: false, next_cursor: null } }
    const { talonic, call } = setup(async () => reply(page))
    expect(await talonic.webhooks.deliveries(webhookId)).toEqual({
      ...page,
      rateLimit: null,
      cost: null,
    })
    expect(call()[0]).toBe(`${base}/deliveries`)
    expect(call()[1].method).toBe("GET")
  })

  it("sends only limit and an unchanged opaque cursor", async () => {
    const { talonic, call } = setup(async () =>
      reply({ data: [], pagination: { limit: 100, has_more: false, next_cursor: null } }),
    )
    const params = { limit: 100, cursor: "a+/=&limit=1", url: "https://example.org" }
    await talonic.webhooks.deliveries(webhookId, params)
    const url = new URL(call()[0])
    expect(url.pathname).toBe(`/v1/webhooks/${webhookId}/deliveries`)
    expect([...url.searchParams]).toEqual([
      ["limit", "100"],
      ["cursor", "a+/=&limit=1"],
    ])
  })

  it.each([
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: Number.NaN },
    { limit: "20" as unknown as number },
    { cursor: "" },
    { cursor: "  " },
  ])("rejects paging %j before a request", async (params) => {
    const { talonic, fetchFn } = setup(async () => reply({}))
    await expect(talonic.webhooks.deliveries(webhookId, params)).rejects.toMatchObject({
      code: "invalid_pagination",
    })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("reads one receipt", async () => {
    const { talonic, call } = setup(async () => reply(receipt))
    expect(await talonic.webhooks.delivery(webhookId, deliveryId)).toMatchObject(receipt)
    expect(call()[0]).toBe(`${base}/deliveries/${deliveryId}`)
    expect(call()[1].method).toBe("GET")
  })

  it.each(["", "..", "wh_1", `${webhookId}/..`, `${webhookId}?x=1`, `${webhookId}\n`])(
    "rejects webhook ID %j in every method",
    async (id) => {
      const { talonic, fetchFn } = setup(async () => reply(receipt))
      const error = { code: "invalid_webhook_id" }
      const { webhooks } = talonic
      await expect(webhooks.test(id, { idempotency_key: "k" })).rejects.toMatchObject(error)
      await expect(webhooks.deliveries(id)).rejects.toMatchObject(error)
      await expect(webhooks.delivery(id, deliveryId)).rejects.toMatchObject(error)
      expect(fetchFn).not.toHaveBeenCalled()
    },
  )

  it.each(["", "../test", "dlv_0123456789ABCDEF", `${deliveryId}/..`, `${deliveryId}\n`])(
    "rejects delivery ID %j",
    async (id) => {
      const { talonic, fetchFn } = setup(async () => reply(receipt))
      await expect(talonic.webhooks.delivery(webhookId, id)).rejects.toMatchObject({
        code: "invalid_delivery_id",
      })
      expect(fetchFn).not.toHaveBeenCalled()
    },
  )
})

it("keeps the webhook guide consistent with the platform mirror and in the navigation", () => {
  const section = api.find((item) => item.slug === "webhooks")!
  const mirror = JSON.parse(readFileSync("docs/sections.json", "utf8"))
  const copy = mirror.find((item: { slug: string }) => item.slug === "sdk-webhooks")
  expect(copy.content).toEqual(section.content)
  expect(copy.faq).toEqual(section.faq)
  const nav = SDK_NAV_SECTIONS.find((item) => item.id === "api-surface")!
  expect(nav.children?.map((item) => item.id)).toContain("webhooks")
})
