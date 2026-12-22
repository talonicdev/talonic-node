import { afterEach, describe, expect, it, vi } from "vitest"
import { run } from "../src/cli"

const origin = "https://mcp.talonic.com/sample"
function trace() {
  const jobs = "Maintenance/jobs"
  const issues = "Maintenance/issues"
  return {
    synthetic: true,
    snapshot: "0aecfeca15f27061786acace56c8d9a9e942760fd6a6ac7b76ad6e84a5e3bef7",
    total: 3,
    direct: 1,
    next: null,
    evidence: [
      {
        path: jobs,
        record: 1,
        via: null,
        cells: { JobRef: "WO-50480", IssueId: "FX-101839", other: "untrusted" },
      },
      {
        path: issues,
        record: 1,
        via: { path: jobs, record: 1, ref: "IssueId", key: "IssueId" },
        cells: { IssueId: "FX-101839", PropertyRef: "PRP-21346" },
      },
      {
        path: "Property/properties",
        record: 448,
        via: { path: issues, record: 1, ref: "PropertyRef", key: "Property ID" },
        cells: { "Property ID": "PRP-21346" },
      },
    ],
  }
}

function rpc(structuredContent: unknown = trace()) {
  return JSON.stringify({ jsonrpc: "2.0", id: 1, result: { structuredContent } })
}

function response(body: string, type = "application/json", status = 200) {
  return new Response(body, { status, headers: { "content-type": type } })
}

async function invoke(fetcher: () => Promise<Response>, args = ["sample"]) {
  const out = vi.fn()
  const err = vi.fn()
  const request = vi.fn(fetcher)
  vi.stubGlobal("fetch", request)
  const env = new Proxy(
    {},
    {
      get: () => {
        throw new Error("Read workspace environment")
      },
    },
  )
  const code = await run(args, env, out, err)
  return { code, request, out, err }
}

describe("public work order", () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(["json", "events"])("checks both keys and prints only the proof (%s)", async (format) => {
    const res =
      format === "json"
        ? response(rpc())
        : response(
            "event: message\r\ndata: " + rpc() + "\r\n\r\n",
            "text/event-stream; charset=utf-8",
          )
    const { code, request, err, out } = await invoke(async () => res)
    expect(code).toBe(0)
    expect(err).not.toHaveBeenCalled()
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith(origin, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      signal: expect.any(AbortSignal),
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Accept-Encoding": "identity",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "talonic_sample_trace", arguments: { value: "WO-50480" } },
      }),
    })
    expect(out).toHaveBeenCalledTimes(1)
    const value = JSON.parse(out.mock.calls[0]![0])
    expect(value).toMatchObject({
      synthetic: true,
      work_order: "WO-50480",
      issue: "FX-101839",
      property: "PRP-21346",
      evidence: [{ record: 1 }, { record: 1 }, { record: 448 }],
    })
    expect(JSON.stringify(value)).not.toContain("untrusted")
  })

  it("fails safely on partial answers, changed keys, untrusted errors and redirects", async () => {
    const proof = trace()
    const rows = proof.evidence
    const good = rpc()
    for (const res of [
      response(rpc({ ...proof, synthetic: false })),
      response(rpc({ ...proof, next: "untrusted" })),
      response(rpc({ ...proof, snapshot: "untrusted" })),
      response(rpc({ ...proof, evidence: rows.slice(0, 2) })),
      response(good.replace("IssueId", "untrusted")),
      response(good.replace("PropertyRef", "untrusted")),
      response(good.replace("FX-101839", "untrusted")),
      response(good.replace("PRP-21346", "untrusted")),
      response(good.replace("448", "449")),
      response(good.replace('"id":1', '"id":0')),
      response(good.replace('"result":', '"error":"untrusted","result":')),
      response(good.replace('"structuredContent":', '"isError":true,"structuredContent":')),
      response("data: " + good + "\ndata: " + good, "text/event-stream"),
      response("untrusted", "text/html"),
      response("untrusted", "application/json", 302),
      response("untrusted", "application/json", 429),
      response("untrusted", "application/json", 503),
      response(" ".repeat(32768) + good),
    ]) {
      const t = await invoke(async () => res)
      expect(t.code).toBe(1)
      expect(t.request).toHaveBeenCalledTimes(1)
      expect(t.out).not.toHaveBeenCalled()
      expect(t.err.mock.calls[0]![0]).not.toContain("untrusted")
    }
  })

  it("never sends user input or prints an arbitrary network error", async () => {
    for (const args of [
      ["sample", "real.pdf"],
      ["sample", "--value=untrusted"],
    ]) {
      const t = await invoke(async () => response(rpc()), args)
      expect(t.code).toBe(1)
      expect(t.request).not.toHaveBeenCalled()
      expect(t.err).toHaveBeenCalledWith("Usage: talonic sample")
    }
    const failure = await invoke(async () => {
      throw new Error("untrusted")
    })
    expect(failure.code).toBe(1)
    expect(failure.out).not.toHaveBeenCalled()
    expect(failure.err.mock.calls[0]![0]).not.toContain("untrusted")
  })
})
