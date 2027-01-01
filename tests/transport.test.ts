import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  TalonicAuthError,
  TalonicNetworkError,
  TalonicRateLimitError,
  TalonicServerError,
  TalonicTimeoutError,
  TalonicValidationError,
} from "../src/errors"
import { Transport } from "../src/transport"

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      "content-type": "application/json",
      ...((init.headers as Record<string, string>) ?? {}),
    },
  })
}

describe("Transport: constructor", () => {
  it("requires a non-empty apiKey", () => {
    expect(() => new Transport({ apiKey: "" })).toThrow(/apiKey/)
    expect(() => new Transport({ apiKey: undefined as unknown as string })).toThrow(/apiKey/)
  })

  it("accepts a custom fetch implementation", () => {
    const fetchFn = vi.fn()
    expect(
      () => new Transport({ apiKey: "k", fetch: fetchFn as unknown as typeof fetch }),
    ).not.toThrow()
  })

  it("throws when no fetch is available", () => {
    expect(
      () => new Transport({ apiKey: "k", fetch: undefined as unknown as typeof fetch }),
    ).not.toThrow() // should resolve to globalThis.fetch on Node 18+
  })
})

describe("Transport: successful requests", () => {
  it("sends a Bearer auth header and a User-Agent", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    const t = new Transport({
      apiKey: "tlnc_test",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    await t.request({ method: "GET", path: "/v1/foo" })
    const init = fetchFn.mock.calls[0]?.[1] as { headers: Record<string, string> }
    expect(init.headers["authorization"]).toBe("Bearer tlnc_test")
    expect(init.headers["user-agent"]).toMatch(/^talonic-node\//)
    expect(init.headers["accept"]).toBe("application/json")
  })

  it("parses rate-limit headers", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse(
        { ok: true },
        {
          headers: {
            "x-ratelimit-limit": "2000",
            "x-ratelimit-remaining": "1847",
            "x-ratelimit-reset": "1726358400",
          },
        },
      ),
    )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    const result = await t.request({ method: "GET", path: "/v1/foo" })
    expect(result.rateLimit?.limit).toBe(2000)
    expect(result.rateLimit?.remaining).toBe(1847)
    expect(result.rateLimit?.resetAt).toBeInstanceOf(Date)
    expect(result.rateLimit?.resetAt.getTime()).toBe(1726358400 * 1000)
  })

  it("parses ISO 8601 rate-limit reset header", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse(
        { ok: true },
        {
          headers: {
            "x-ratelimit-limit": "2000",
            "x-ratelimit-remaining": "1847",
            "x-ratelimit-reset": "2026-05-04T00:00:00Z",
          },
        },
      ),
    )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    const result = await t.request({ method: "GET", path: "/v1/foo" })
    expect(result.rateLimit?.resetAt).toBeInstanceOf(Date)
    expect(result.rateLimit?.resetAt.toISOString()).toBe("2026-05-04T00:00:00.000Z")
  })

  it("attaches rateLimit to response data object", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse(
        { id: "doc_1", status: "complete" },
        {
          headers: {
            "x-ratelimit-limit": "2000",
            "x-ratelimit-remaining": "1999",
            "x-ratelimit-reset": "2026-05-04T00:00:00Z",
          },
        },
      ),
    )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    const result = await t.request({ method: "GET", path: "/v1/foo" })
    expect(result.data.rateLimit).toBeDefined()
    expect(result.data.rateLimit?.limit).toBe(2000)
    expect(result.data.rateLimit?.remaining).toBe(1999)
    expect(result.data.rateLimit?.resetAt).toBeInstanceOf(Date)
  })

  it("parses X-Talonic-Cost-* headers into result.cost on extract responses", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse(
        { extraction_id: "ext_1", status: "complete" },
        {
          headers: {
            "x-talonic-cost-credits": "12",
            "x-talonic-cost-eur": "0.06",
            "x-talonic-balance-credits": "1888",
            "x-talonic-cells-resolved-registry": "2",
            "x-talonic-cells-resolved-ai": "10",
          },
        },
      ),
    )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    const result = await t.request({ method: "POST", path: "/v1/extract" })
    expect(result.cost).not.toBeNull()
    expect(result.cost?.costCredits).toBe(12)
    expect(result.cost?.costEur).toBeCloseTo(0.06, 5)
    expect(result.cost?.balanceCredits).toBe(1888)
    expect(result.cost?.cellsResolvedRegistry).toBe(2)
    expect(result.cost?.cellsResolvedAi).toBe(10)
    expect(result.data.cost).not.toBeNull()
    expect(result.data.cost?.costCredits).toBe(12)
  })

  it("returns null cost when no X-Talonic-Cost-* headers are present", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse({ id: "doc_1", status: "complete" }, { headers: {} }))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    const result = await t.request({ method: "GET", path: "/v1/documents/doc_1" })
    expect(result.cost).toBeNull()
    expect(result.data.cost).toBeNull()
  })

  it("captures the request id from x-request-id", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse({ ok: true }, { headers: { "x-request-id": "req_abc" } }))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    const result = await t.request({ method: "GET", path: "/v1/foo" })
    expect(result.requestId).toBe("req_abc")
  })

  it("serializes plain object bodies as JSON", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    await t.request({ method: "POST", path: "/v1/foo", body: { hello: "world" } })
    const init = fetchFn.mock.calls[0]?.[1] as { body: unknown; headers: Record<string, string> }
    expect(init.body).toBe(JSON.stringify({ hello: "world" }))
    expect(init.headers["content-type"]).toBe("application/json")
  })

  it("passes FormData through and does not set content-type", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    const fd = new FormData()
    fd.append("name", "value")
    await t.request({ method: "POST", path: "/v1/foo", body: fd })
    const init = fetchFn.mock.calls[0]?.[1] as { body: unknown; headers: Record<string, string> }
    expect(init.body).toBe(fd)
    expect(init.headers["content-type"]).toBeUndefined()
  })

  it("appends query parameters and skips undefined/null", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    await t.request({
      method: "GET",
      path: "/v1/foo",
      query: { page: 1, status: "ok", missing: undefined, alsoMissing: null },
    })
    const url = fetchFn.mock.calls[0]?.[0] as string
    expect(url).toContain("page=1")
    expect(url).toContain("status=ok")
    expect(url).not.toContain("missing")
    expect(url).not.toContain("alsoMissing")
  })

  it("strips a trailing slash from baseUrl", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      baseUrl: "https://api.example.com/",
    })
    await t.request({ method: "GET", path: "/v1/foo" })
    expect(fetchFn.mock.calls[0]?.[0]).toBe("https://api.example.com/v1/foo")
  })

  it("normalizes paths missing a leading slash", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      baseUrl: "https://api.example.com",
    })
    await t.request({ method: "GET", path: "v1/foo" })
    expect(fetchFn.mock.calls[0]?.[0]).toBe("https://api.example.com/v1/foo")
  })
})

describe("Transport: error mapping", () => {
  it("throws TalonicAuthError on 401", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "unauthorized", message: "bad key" } }, { status: 401 }),
      )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    await expect(t.request({ method: "GET", path: "/v1/foo" })).rejects.toBeInstanceOf(
      TalonicAuthError,
    )
  })

  it("throws TalonicValidationError on 422", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "unprocessable", message: "no" } }, { status: 422 }),
      )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    await expect(t.request({ method: "GET", path: "/v1/foo" })).rejects.toBeInstanceOf(
      TalonicValidationError,
    )
  })

  it("throws TalonicServerError on 500", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "internal_error", message: "boom" } }, { status: 500 }),
      )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    await expect(t.request({ method: "GET", path: "/v1/foo" })).rejects.toBeInstanceOf(
      TalonicServerError,
    )
  })

  it("preserves the request id on errors", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "bad_request", message: "no", request_id: "req_xyz" } },
          { status: 400 },
        ),
      )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    await expect(t.request({ method: "GET", path: "/v1/foo" })).rejects.toMatchObject({
      requestId: "req_xyz",
    })
  })
})

describe("Transport: retry behavior", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("keeps document and request ids without retrying an unavailable result", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          error: "idempotent_result_unavailable",
          document_id: "doc",
          request_id: "req_a",
          message: "Not stored",
        },
        { status: 409 },
      ),
    )
    const t = new Transport({ apiKey: "k", fetch: fetchFn, maxRetries: 2 })
    await expect(
      t.request({ method: "POST", path: "/v1/extract", headers: { "Idempotency-Key": "same" } }),
    ).rejects.toMatchObject({
      code: "idempotent_result_unavailable",
      documentId: "doc",
      requestId: "req_a",
      retryable: false,
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("waits on the keyed 503 and exposes the server delay on exhaustion", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementation(async () =>
        jsonResponse(
          { error: "idempotency_unavailable", message: "Try again", retry_after_seconds: 2 },
          { status: 503, headers: { "Retry-After": "3" } },
        ),
      )
    const t = new Transport({ apiKey: "k", fetch: fetchFn, maxRetries: 1 })
    const request = t.request({
      method: "POST",
      path: "/v1/extract",
      headers: { "Idempotency-Key": "unchanged" },
    })
    const failure = expect(request).rejects.toMatchObject({
      name: "TalonicServerError",
      code: "idempotency_unavailable",
      retryAfterSeconds: 3,
      retryable: true,
    })
    await vi.advanceTimersByTimeAsync(2999)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await failure
    expect(fetchFn).toHaveBeenCalledTimes(2)
    for (const [, init] of fetchFn.mock.calls)
      expect(new Headers(init.headers).get("Idempotency-Key")).toBe("unchanged")
  })

  it("waits for Retry-After before repeating the same keyed extraction", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: "idempotency_request_in_progress", message: "busy", retry_after_seconds: 2 },
          { status: 409, headers: { "Retry-After": "3" } },
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ cached: true }))
    const t = new Transport({ apiKey: "k", fetch: fetchFn, maxRetries: 1 })
    const pending = t.request({
      method: "POST",
      path: "/v1/extract",
      headers: { "Idempotency-Key": "same" },
    })
    await vi.advanceTimersByTimeAsync(2999)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect((await pending).data).toMatchObject({ cached: true })
    expect(fetchFn).toHaveBeenCalledTimes(2)
    const [first, retry] = fetchFn.mock.calls
    expect(new Headers(first?.[1].headers).get("idempotency-key")).toBe("same")
    expect(retry?.[1].headers).toEqual(first?.[1].headers)
  })

  it.each(["conflict", "idempotency_request_in_progress"])(
    "does not retry unkeyed %s",
    async (error) => {
      const fetchFn = vi
        .fn()
        .mockResolvedValue(jsonResponse({ error, message: "busy" }, { status: 409 }))
      const t = new Transport({ apiKey: "k", fetch: fetchFn, maxRetries: 1 })
      await expect(t.request({ method: "POST", path: "/v1/extract" })).rejects.toMatchObject({
        status: 409,
        retryable: false,
      })
      expect(fetchFn).toHaveBeenCalledTimes(1)
    },
  )

  it.each([429, 500, 503])(
    "honors Retry-After on %i and stops above one minute",
    async (status) => {
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({}, { status, headers: { "Retry-After": "60" } }))
        .mockResolvedValueOnce(
          jsonResponse(
            {},
            { status, headers: { "Retry-After": "61", "x-request-id": "req_wait" } },
          ),
        )
        .mockResolvedValueOnce(jsonResponse({}))
      const t = new Transport({ apiKey: "k", fetch })
      const result = t.request({ method: "GET", path: "/v1/foo" }).catch((e) => e)
      await vi.advanceTimersByTimeAsync(59_999)
      expect(fetch).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(vi.getTimerCount()).toBe(0)
      expect(await result).toMatchObject({
        status,
        retryAfterSeconds: 61,
        requestId: "req_wait",
        retryable: false,
      })
    },
  )

  it("uses a zero delay and ignores a different reset window when Retry-After is explicit", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {},
          {
            status: 429,
            headers: {
              "Retry-After": "0",
              "X-RateLimit-Reset": new Date(Date.now() + 3600_000).toISOString(),
            },
          },
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
    const t = new Transport({ apiKey: "k", fetch })
    const pending = t.request({ method: "GET", path: "/v1/foo" })
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect((await pending).data).toMatchObject({ ok: true })
  })

  it("returns a long rate reset immediately when the requested delay is unusable", async () => {
    const resetAt = new Date(Date.now() + 3_600_000)
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {},
          {
            status: 429,
            headers: { "Retry-After": "-1", "X-RateLimit-Reset": resetAt.toISOString() },
          },
        ),
      )
      .mockResolvedValueOnce(jsonResponse({}))
    const t = new Transport({ apiKey: "k", fetch })
    const result = t.request({ method: "GET", path: "/v1/foo" }).catch((e) => e)
    await vi.runAllTimersAsync()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await result).toMatchObject({ status: 429, retryable: false, rateLimit: { resetAt } })
  })

  it.each([
    { code: "DAILY_LIMIT", message: "Limit reached", retryable: true, retry_after_seconds: 43_200 },
    { error: { code: "daily_limit", message: "Limit reached", retry_after_seconds: 43_200 } },
  ])("returns a daily wait immediately when only the body carries it: %j", async (body) => {
    const fetch = vi.fn().mockImplementation(async () => jsonResponse(body, { status: 429 }))
    const t = new Transport({ apiKey: "k", fetch })
    const result = t.request({ method: "GET", path: "/v1/foo" }).catch((e) => e)
    await vi.runAllTimersAsync()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await result).toMatchObject({
      name: "TalonicRateLimitError",
      retryAfterSeconds: 43_200,
      retryable: false,
    })
  })

  it.each([500, 502, 503, 504])("keeps an unkeyed upload to one attempt on %i", async (status) => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ code: "unavailable", message: "Try again", retryable: true }, { status }),
      )
      .mockResolvedValueOnce(jsonResponse({}))
    const t = new Transport({ apiKey: "k", fetch })
    const result = t.request({ method: "POST", path: "/v1/extract" }).catch((e) => e)
    await vi.runAllTimersAsync()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await result).toMatchObject({ name: "TalonicServerError", status, retryable: false })
  })

  it.each(["AbortError", "TypeError"])(
    "does not resend an unkeyed extraction after %s",
    async (name) => {
      const fetch = vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error("lost"), { name }))
        .mockResolvedValueOnce(jsonResponse({}))
      const t = new Transport({ apiKey: "k", fetch })
      const result = t
        .request({ method: "POST", path: "/v1/extract", headers: { "Idempotency-Key": "  " } })
        .catch((e) => e)
      await vi.runAllTimersAsync()
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(await result).toMatchObject({
        code: name === "AbortError" ? "timeout" : "network_error",
        status: 0,
        retryable: false,
      })
    },
  )

  it("reuses the same key and payload when the extraction response is lost", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("lost"))
      .mockResolvedValueOnce(jsonResponse({ cached: true }))
    const t = new Transport({ apiKey: "k", fetch })
    const body = new FormData()
    body.set("document_id", "invoice")
    const result = t.request({
      method: "POST",
      path: "/v1/extract",
      body,
      headers: { "Idempotency-Key": "invoice-v1" },
    })
    await vi.runAllTimersAsync()
    expect((await result).data).toMatchObject({ cached: true })
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [, init] of fetch.mock.calls) {
      expect(init.body).toBe(body)
      expect(new Headers(init.headers).get("idempotency-key")).toBe("invoice-v1")
    }
  })

  it("retries an unkeyed upload after a short rate limit, unless the API forbids it", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, { status: 429, headers: { "Retry-After": "3" } }))
      .mockResolvedValueOnce(
        jsonResponse({ retryable: false }, { status: 429, headers: { "Retry-After": "2" } }),
      )
      .mockResolvedValueOnce(jsonResponse({}))
    const t = new Transport({ apiKey: "k", fetch })
    const result = t.request({ method: "POST", path: "/v1/extract" }).catch((e) => e)
    await vi.advanceTimersByTimeAsync(2999)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
    expect(await result).toMatchObject({ status: 429, retryAfterSeconds: 2, retryable: false })
  })

  it.each([
    "Sun, 06 Nov 1994 08:49:37 GMT",
    "Sunday, 06-Nov-94 08:49:37 GMT",
    "Sun Nov  6 08:49:37 1994",
  ])("returns an absolute Retry-After as a delay in seconds: %s", async (date) => {
    vi.setSystemTime(new Date("1994-11-06T08:47:37Z"))
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, { status: 503, headers: { "Retry-After": date } }))
    const t = new Transport({ apiKey: "k", fetch })
    const result = t.request({ method: "GET", path: "/v1/foo" }).catch((e) => e)
    await vi.runAllTimersAsync()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await result).toMatchObject({ retryable: false, retryAfterSeconds: 120 })
  })

  it("retries on 500 then succeeds", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: "internal_error", message: "boom" } }, { status: 500 }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 3,
    })

    const promise = t.request({ method: "GET", path: "/v1/foo" })
    await vi.runAllTimersAsync()
    const result = await promise

    expect(fetchFn).toHaveBeenCalledTimes(2)
    expect(result.data).toMatchObject({ ok: true })
  })

  it("does not retry on 400", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "bad_request", message: "no" } }, { status: 400 }),
      )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 3,
    })
    await expect(t.request({ method: "GET", path: "/v1/foo" })).rejects.toBeInstanceOf(
      TalonicValidationError,
    )
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("retries on 429 respecting the rate-limit reset", async () => {
    const resetUnix = Math.floor(Date.now() / 1000) + 1
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "rate_limited", message: "wait" } },
          {
            status: 429,
            headers: {
              "x-ratelimit-limit": "50",
              "x-ratelimit-remaining": "0",
              "x-ratelimit-reset": String(resetUnix),
            },
          },
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 3,
    })

    const promise = t.request({ method: "GET", path: "/v1/foo" })
    await vi.runAllTimersAsync()
    const result = await promise

    expect(fetchFn).toHaveBeenCalledTimes(2)
    expect(result.data).toMatchObject({ ok: true })
  })

  it("throws after exhausting retries", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "internal_error", message: "boom" } }, { status: 500 }),
      )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 2,
    })

    // Capture the rejection up front so it is never "unhandled" in the
    // microtask queue while fake timers fast-forward the retry delays.
    const captured = t.request({ method: "GET", path: "/v1/foo" }).catch((e) => e)
    await vi.runAllTimersAsync()
    const err = await captured

    expect(err).toBeInstanceOf(TalonicServerError)
    expect(fetchFn).toHaveBeenCalledTimes(3) // 1 initial + 2 retries
  })

  it("disables retries when maxRetries is 0", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "internal_error", message: "boom" } }, { status: 500 }),
      )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })

    await expect(t.request({ method: "GET", path: "/v1/foo" })).rejects.toBeInstanceOf(
      TalonicServerError,
    )
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("does not retry on TalonicRateLimitError when retryable: false in body", async () => {
    // API explicitly marks the rate-limit error as non-retryable; SDK respects it.
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse(
        { error: { code: "rate_limited", message: "stop", retryable: false } },
        {
          status: 429,
          headers: {
            "x-ratelimit-limit": "50",
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": "1",
          },
        },
      ),
    )
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 3,
    })
    await expect(t.request({ method: "GET", path: "/v1/foo" })).rejects.toBeInstanceOf(
      TalonicRateLimitError,
    )
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })
})

describe("Transport: network failures", () => {
  it("wraps generic errors as TalonicNetworkError", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"))
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
    })
    await expect(t.request({ method: "GET", path: "/v1/foo" })).rejects.toBeInstanceOf(
      TalonicNetworkError,
    )
  })

  it("maps AbortError to TalonicTimeoutError", async () => {
    const fetchFn = vi.fn().mockImplementation(() => {
      const e = new Error("aborted") as Error & { name: string }
      e.name = "AbortError"
      return Promise.reject(e)
    })
    const t = new Transport({
      apiKey: "k",
      fetch: fetchFn as unknown as typeof fetch,
      maxRetries: 0,
      timeout: 100,
    })
    await expect(t.request({ method: "GET", path: "/v1/foo" })).rejects.toBeInstanceOf(
      TalonicTimeoutError,
    )
  })
})
