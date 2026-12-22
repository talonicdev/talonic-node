/** A single, bounded lookup against the public fictional dataset. No workspace client. */
import { isDeepStrictEqual } from "node:util"

const url = "https://mcp.talonic.com/sample"
const snapshot = "0aecfeca15f27061786acace56c8d9a9e942760fd6a6ac7b76ad6e84a5e3bef7"
const workOrder = "WO-50480"
const maxBytes = 32_768

// These are the three records in the public fixture at registry-sample.json.
// Keep both foreign keys and both source locations independently checkable.
const jobs = "Maintenance/jobs"
const issues = "Maintenance/issues"
const properties = "Property/properties"
const expected = [
  { path: jobs, record: 1, via: null },
  { path: issues, record: 1, via: { path: jobs, record: 1, ref: "IssueId", key: "IssueId" } },
  {
    path: properties,
    record: 448,
    via: { path: issues, record: 1, ref: "PropertyRef", key: "Property ID" },
  },
]

async function readBody(response: Response): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error("Missing sample response")
  const bytes = new Uint8Array(maxBytes)
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value.byteLength > maxBytes - length) throw new Error("Sample too large")
      bytes.set(value, length)
      length += value.byteLength
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length))
}

function verify(raw: string, type: string) {
  let text = raw
  if (type === "text/event-stream") {
    const data = raw.split(/\r?\n/).filter((line) => line.startsWith("data:"))
    if (data.length !== 1 || !data[0]) throw new Error("Expected one answer")
    text = data[0].slice(5).trim()
  } else if (type !== "application/json") {
    throw new Error("Unexpected content type")
  }
  const reply = JSON.parse(text)
  const result = reply.result
  const proof = result?.structuredContent
  if (
    reply.jsonrpc !== "2.0" ||
    reply.id !== 1 ||
    "error" in reply ||
    ("isError" in result && result.isError !== false) ||
    proof?.synthetic !== true ||
    proof.snapshot !== snapshot ||
    proof.next !== null ||
    proof.direct !== 1 ||
    proof.total !== 3 ||
    !Array.isArray(proof.evidence) ||
    proof.evidence.length !== 3
  ) {
    throw new Error("Incomplete answer")
  }
  const evidence = proof.evidence.map((row: Record<string, unknown>) => ({
    path: row.path,
    record: row.record,
    via: row.via,
  }))
  const [job, issue, home] = proof.evidence
  if (
    !isDeepStrictEqual(evidence, expected) ||
    job.cells.JobRef !== workOrder ||
    job.cells.IssueId !== issue.cells.IssueId ||
    issue.cells.IssueId !== "FX-101839" ||
    issue.cells.PropertyRef !== home.cells["Property ID"] ||
    home.cells["Property ID"] !== "PRP-21346"
  ) {
    throw new Error("Unexpected source records")
  }
  return {
    synthetic: true,
    source: url,
    work_order: workOrder,
    issue: issue.cells.IssueId,
    property: home.cells["Property ID"],
    evidence,
    check: "https://talonic.com/registry-sample.json",
    guide: "https://talonic.com/docs/data-registry/discover-tables-and-permissions",
  }
}

/** Fixed diagnostics only. Never print a server-supplied error, cell or exception. */
export async function runSample(
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(15_000),
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Accept-Encoding": "identity",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "talonic_sample_trace", arguments: { value: workOrder } },
      }),
    })
    if (response.status !== 200 || response.redirected) {
      await response.body?.cancel().catch(() => undefined)
      err(
        response.status === 429
          ? "The public sample is busy. Wait before trying again."
          : "The public sample is unavailable. Try again later.",
      )
      return 1
    }
    const type = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase()
    const proof = verify(await readBody(response), type ?? "")
    out(JSON.stringify(proof, null, 2))
    return 0
  } catch {
    err("Could not verify the three public records. Check your connection or try again later.")
    return 1
  }
}
