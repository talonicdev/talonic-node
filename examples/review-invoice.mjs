// Run with Node.js 18+ after installing @talonic/node. No credentials or uploads.
import assert from "node:assert/strict"
import { Talonic } from "@talonic/node"

const scenario = process.argv[2] ?? "complete"
assert.ok(
  ["complete", "pending", "missing"].includes(scenario),
  "Choose complete, pending or missing",
)

const document = { id: "00000000-0000-4000-8000-000000000002", filename: "line-b.pdf" }
const schema = {
  type: "object",
  properties: {
    line_id: { type: "string" },
    invoice_net: { type: "number" },
    currency: { type: "string" },
  },
  required: ["line_id", "invoice_net", "currency"],
}

// Only return a citation when the installed SDK actually sends the option.
const client = new Talonic({
  apiKey: "offline-placeholder",
  baseUrl: "https://example.invalid",
  maxRetries: 0,
  fetch: async (url, { method, body }) => {
    assert.equal(String(url), "https://example.invalid/v1/extract")
    assert.equal(method, "POST")
    assert.equal(body.get("document_id"), document.id)
    assert.deepEqual(JSON.parse(body.get("schema")), schema)
    const evidenceRequested = body.get("include_provenance") === "true"
    if (!evidenceRequested)
      console.warn("This SDK omitted include_provenance. Check the installed version.")
    if (scenario === "pending") {
      return new Response(
        JSON.stringify({
          status: "processing",
          request_id: "req_example",
          document,
          poll_url: "/v1/documents/" + document.id,
        }),
        { status: 202, headers: { "content-type": "application/json" } },
      )
    }
    const result = {
      status: "complete",
      document,
      extraction_id: document.id,
      data: { line_id: "B", invoice_net: 85, currency: "GBP" },
    }
    if (evidenceRequested) {
      result.provenance = {
        invoice_net: { page: scenario === "missing" ? null : 1, source_text: "B   GBP 85.00" },
      }
    }
    return new Response(JSON.stringify(result), { headers: { "content-type": "application/json" } })
  },
})

const result = await client.extract({ document_id: document.id, schema, include_provenance: true })
if (result.status === "processing") {
  console.log("Pending. Check the existing document", result.document.id)
} else if (result.status === "complete") {
  const { line_id, invoice_net, currency } = result.data
  const citation = result.provenance?.invoice_net
  if (line_id !== "B" || !Number.isFinite(invoice_net) || currency !== "GBP") {
    console.log("Review the line, amount and currency.")
  } else if (!citation?.page || !citation.source_text) {
    console.log("Review the original invoice. No usable amount citation.")
  } else {
    console.log(
      line_id,
      invoice_net,
      currency,
      "· check page",
      citation.page,
      "against",
      citation.source_text,
    )
  }
} else {
  throw new Error("No completed extraction")
}
