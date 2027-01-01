import { describe, expect, it, vi } from "vitest"
import { Talonic } from "../src/client"

const resources = ["documents", "extractions", "jobs"] as const

function makeClient(respond: (url: URL) => unknown = () => ({ data: [], pagination: {} })) {
  const urls: URL[] = []
  const fetchFn = vi.fn(async (input: string) => {
    const url = new URL(input)
    urls.push(url)
    return new Response(JSON.stringify(respond(url)), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  })
  const talonic = new Talonic({
    apiKey: "tlnc_test",
    fetch: fetchFn as unknown as typeof fetch,
    maxRetries: 0,
  })
  return { talonic, fetchFn, urls }
}

describe.each(resources)("%s.list pagination", (resource) => {
  it("follows next_cursor to the final page without missing or repeated IDs", async () => {
    const ids = ["a", "b", "c", "d", "e"]
    // Synthetic cursors with characters that must survive URL encoding.
    const offsets = new Map([
      ["after b+/=&page=9", 2],
      ["after d+/=&page=9", 4],
    ])
    const { talonic, urls } = makeClient((url) => {
      const cursor = url.searchParams.get("cursor")
      const start = cursor === null ? 0 : offsets.get(cursor)
      if (start === undefined) throw new Error(`Unknown cursor: ${cursor}`)
      const end = start + Number(url.searchParams.get("limit"))
      const next = [...offsets].find(([, offset]) => offset === end)?.[0] ?? null
      return {
        data: ids.slice(start, end).map((id) => ({ id })),
        pagination: { total: ids.length, limit: 2, has_more: next !== null, next_cursor: next },
      }
    })

    const pages: string[][] = []
    let cursor: string | undefined
    do {
      const page = await talonic[resource].list({ per_page: 2, order: "created_at:desc", cursor })
      pages.push(page.data.map((item) => item.id))
      // One call fetches one page, even when more are available.
      expect(urls).toHaveLength(pages.length)
      expect(page.pagination.has_more).toBe(page.pagination.next_cursor !== null)
      cursor = page.pagination.next_cursor ?? undefined
    } while (cursor !== undefined && pages.length < 10)

    expect(pages).toEqual([["a", "b"], ["c", "d"], ["e"]])
    expect(urls.map((url) => url.searchParams.get("cursor"))).toEqual([null, ...offsets.keys()])
    for (const { searchParams } of urls) {
      expect(searchParams.get("limit")).toBe("2")
      expect(searchParams.get("order")).toBe("created_at:desc")
      expect(searchParams.has("per_page")).toBe(false)
      expect(searchParams.has("page")).toBe(false)
    }
  })

  it("sends a matching limit and per_page once and leaves the input unchanged", async () => {
    const { talonic, urls } = makeClient()
    const params = Object.freeze({ page: 2, limit: 50, per_page: 50 })
    await talonic[resource].list(params)
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({ page: "2", limit: "50" })
  })

  it("adds no paging parameters when none were given", async () => {
    const { talonic, urls } = makeClient()
    await talonic[resource].list()
    await talonic[resource].list({})
    expect(urls.map((url) => url.search)).toEqual(["", ""])
  })

  it.each([
    { limit: 20, per_page: 50 },
    { cursor: "next", page: 1 },
  ])("rejects conflicting parameters before sending: %j", async (params) => {
    const { talonic, fetchFn } = makeClient()
    await expect(talonic[resource].list(params)).rejects.toMatchObject({
      name: "TalonicError",
      code: "invalid_pagination",
      status: 0,
      retryable: false,
    })
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe("list filters", () => {
  it("keeps resource filters next to a normalized page size", async () => {
    const { talonic, urls } = makeClient()
    await talonic.documents.list({
      source_id: "src_1",
      status: "completed",
      after: "2026-01-01T00:00:00Z",
      before: "2026-02-01T00:00:00Z",
      search: "Acme & Co",
      per_page: 10,
    })
    await talonic.extractions.list({
      document_id: "doc_1",
      schema_id: "sch_1",
      status: "complete",
      per_page: 10,
    })
    await talonic.jobs.list({ status: "queued", per_page: 10 })
    expect(urls.map((url) => Object.fromEntries(url.searchParams))).toEqual([
      {
        source_id: "src_1",
        status: "completed",
        after: "2026-01-01T00:00:00Z",
        before: "2026-02-01T00:00:00Z",
        search: "Acme & Co",
        limit: "10",
      },
      { document_id: "doc_1", schema_id: "sch_1", status: "complete", limit: "10" },
      { status: "queued", limit: "10" },
    ])
  })
})
