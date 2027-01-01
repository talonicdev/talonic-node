# @talonic/node

Extract structured data from invoices and other documents with the official Talonic Node.js SDK. Define a JSON Schema, handle pending responses and check the page behind an amount.

**Working with CSV exports that are already structured?** The separate [local CSV example](https://github.com/talonicdev/talonic-mcp/blob/main/examples/replay-check/import.md) compares two exports by ID and cites changes. It works without a workspace or an upload. For a local Python project, [call a saved check from Node](https://github.com/talonicdev/.github/tree/dc3db6a8e2d296d77ed9c3782e99ad66dbe55ac7/examples/local-check) and verify the result after a change.

For a connected agent, see [Talonic MCP](https://github.com/talonicdev/talonic-mcp). For Python, see [talonic on PyPI](https://pypi.org/project/talonic/).

## Verify a public MCP answer without an API key

```bash
npx @talonic/node@latest sample
```

Which property is work order `WO-50480` for? Check the issue `FX-101839`, then property `PRP-21346`. The output gives all three source records and the fields connecting them. Compare them with the [public dataset](https://talonic.com/registry-sample.json) or [try another order in your browser](https://talonic.com/agents#sample).

This command sends only a fixed, fictional lookup to [Talonic’s public MCP endpoint](https://mcp.talonic.com/sample). It uses no files or workspace credentials. Missing records, an unexpected dataset or a broken link cause a nonzero exit. The output shows a checked example on fictional records.

When you need to [find tables and fields in your own systems](https://talonic.com/docs/data-registry/discover-tables-and-permissions), connect as the person who will use the answer. To compare two exports before uploading, [check the join offline](https://talonic.com/docs/workflows/check-data-quality).

## Install

```bash
npm install @talonic/node
npm ls @talonic/node
```

Requires Node.js 18 or newer. Zero runtime dependencies.

Version 0.1.24 omits `include_provenance` on extraction. For field evidence use 0.1.27 or newer from npm. Upgrade an older install with the following command.

```sh
npm install @talonic/node@latest
```

## Review a fictional invoice offline

From the project directory where you installed 0.1.27 or newer with npm, run the [bundled example](https://github.com/talonicdev/talonic-node/blob/main/examples/review-invoice.mjs). It uses the installed SDK with a local fetch mock. No API key, upload or credits are needed.

```sh
node node_modules/@talonic/node/examples/review-invoice.mjs complete
node node_modules/@talonic/node/examples/review-invoice.mjs pending
node node_modules/@talonic/node/examples/review-invoice.mjs missing
```

The completed example checks whether the SDK requested evidence. It prints line B, 85 GBP and a page 1 quote. The pending example keeps the existing document ID. The missing-page example withholds the amount and asks for manual review.

## Get an API key

For a live extraction use documents you are authorized to process. Calls may cost credits.

1. Sign in at [app.talonic.com](https://app.talonic.com). New accounts may need approval. Check [current plans and limits](https://talonic.com/pricing).
2. Settings → API Keys → Create New Key.
3. Copy the `tlnc_` value.
4. Set it as the `TALONIC_API_KEY` environment variable, or pass it directly to the client constructor.

## Quickstart

```ts
import { Talonic } from "@talonic/node"

const talonic = new Talonic({ apiKey: process.env.TALONIC_API_KEY! })

const result = await talonic.extract({
  file_path: "./invoice.pdf",
  schema: {
    type: "object",
    properties: {
      vendor_name: { type: "string", title: "Vendor Name" },
      invoice_number: { type: "string", title: "Invoice Number" },
      total_amount: { type: "number", title: "Total Amount" },
      due_date: { type: "string", title: "Due Date", format: "date" },
    },
    required: ["vendor_name", "total_amount"],
  },
})

if (result.status === "complete") {
  console.log(result.data)
  console.log(result.confidence?.overall)
} else if (result.status === "processing") {
  console.log("Pending", result.document.id, result.request_id)
} else {
  throw new Error("No completed extraction")
}

console.log(result.rateLimit)
// { limit, remaining, resetAt }   — parsed from X-RateLimit-* headers
```

Use `type: "object"` and `properties`. The SDK fills in `required` from the property names if you omit it. Validate the returned fields and units before using them.

On HTTP 202, keep the request and document IDs. Poll [document status](https://talonic.com/docs/api/get-document) with `talonic.documents.get(result.document.id)` at intervals with a deadline. Once the document is `completed`, check the [saved extraction](https://talonic.com/docs/api/get-extraction) for `complete` before reading its fields. Do not upload the same document again. If several requests share a document, verify which result you received.

On a supported version, add `include_provenance: true` to the extraction request. Compare `result.provenance?.total_amount` with the original page. A citation may lack a page or source text. Preserve empty positions in repeated fields. The data-only export omits the evidence.

## API surface

```ts
// Top-level
await talonic.extract({ ... })

// Documents
await talonic.documents.list({ limit: 50 })
await talonic.documents.get(id)
await talonic.documents.getMarkdown(id)
await talonic.documents.reExtract(id)
await talonic.documents.delete(id)

// Extractions
await talonic.extractions.list({ document_id })
await talonic.extractions.get(id)
await talonic.extractions.getData(id)             // returns object
await talonic.extractions.getData(id, { format: "csv" })  // returns string
await talonic.extractions.patch(id, { vendor_name: "Acme Ltd." })

// Schemas
await talonic.schemas.list()
await talonic.schemas.get(id)
await talonic.schemas.create({ name, definition })
await talonic.schemas.update(id, { ... })
await talonic.schemas.delete(id)

// Asynchronous batch jobs
await talonic.jobs.create({ schema_id, document_ids })
await talonic.jobs.list()
await talonic.jobs.get(id)
await talonic.jobs.getResults(id)
await talonic.jobs.cancel(id)

// Webhook tests and receipts (candidate routes, see below)
await talonic.webhooks.test(id, { idempotency_key })
await talonic.webhooks.deliveries(id, { limit: 20 })
await talonic.webhooks.delivery(id, deliveryId)

// Credits
await talonic.credits.getBalance()
// returns { balance_credits, balance_eur, burn_rate_30d_credits,
//           projected_runway_days, tier, tier_resets_at }
```

Per-call cost is also surfaced on the `extract` response under `result.cost` (`costCredits`, `costEur`, `balanceCredits`, `cellsResolvedRegistry`, `cellsResolvedAi`), parsed from the `X-Talonic-Cost-*` and `X-Talonic-Balance-*` response headers. `null` on calls that do not run through the extract path.

### Read every page

Each `list()` call on documents, extractions or jobs fetches one page. Pass `limit` from 1 to 100 and continue with `pagination.next_cursor` until it is `null`. Keep the same filters and order between pages.

```ts
import type { DocumentList } from "@talonic/node"

let cursor: string | undefined
do {
  const page: DocumentList = await talonic.documents.list({ status: "completed", limit: 50, cursor })
  for (const document of page.data) console.log(document.id)
  cursor = page.pagination.next_cursor ?? undefined
} while (cursor)
```

`per_page` is a deprecated alias that the SDK sends as `limit`. Passing different values for both, or combining `cursor` with `page`, throws a `TalonicError` with code `invalid_pagination` before a request is sent.

### Test a webhook

These are candidate routes. They require a matching API server that supports webhook tests and receipts. An older server returns 404.

`webhooks.test()` sends a `webhook.test` event to the registered URL of an active webhook and returns a receipt. A workspace can send 5 tests per 10 minutes.

If the service accepts a test but its reply is empty, malformed or belongs to another webhook, the SDK reports `webhook_test_unconfirmed`. The receiver may already have the event. Keep the same idempotency key when checking again.

```ts
const receipt = await talonic.webhooks.test(webhookId, { idempotency_key: "endpoint-check-1" })
const latest = await talonic.webhooks.delivery(webhookId, receipt.delivery_id)
console.log(latest.status, latest.http_status, latest.failure_reason)
```

Save the key before the first call. Automatic retries repeat it. If the call still fails, call again with the same key. On status `unknown`, the endpoint may have received the event. Check the endpoint and read the receipt again before starting another test. A new key can send a second event.

Use `webhooks.deliveries()` for the history, with `limit` from 1 to 100 and `cursor` set to `pagination.next_cursor`. Reading receipts needs the events read scope. Sending a test needs the events write scope and the integrations permission.

## CLI

The package includes the `talonic` command. Run `talonic sample` without a key. Workspace commands require `TALONIC_API_KEY`.

```bash
talonic schemas list
talonic documents list --limit=20
talonic documents list --limit=20 --cursor="$NEXT_CURSOR"   # pagination.next_cursor from the last page
talonic extract ./invoice.pdf \
  --schema='{"type":"object","properties":{"vendor_name":{"type":"string"},"total_amount":{"type":"number"}},"required":["vendor_name","total_amount"]}'
talonic --help
```

## Configuration

```ts
const talonic = new Talonic({
  apiKey: process.env.TALONIC_API_KEY!,
  baseUrl: "https://api.talonic.com", // default
  timeout: 60_000, // ms; default 60s
  maxRetries: 3, // 429, 500, 502, 503, 504, network, timeout
  fetch: customFetch, // optional override (e.g. for testing)
})
```

Starting with 0.1.26, a keyed extraction waits for the server delay on a 409 with code `idempotency_request_in_progress` and reuses the same key within the retry budget. To read a particular stored schema result, use `talonic.extractions.get(id, { request_id, include_provenance: true })`.

**Avoid duplicate uploads.** Pass `idempotency_key` to `talonic.extract()` on the first attempt. Keep the key and input together for retries. Each new job needs a different key. Without a key, the SDK only retries an eligible 429. If an upload times out, the connection breaks or the server returns a 5xx, check for the original document before submitting another.

For other requests and keyed extractions, the SDK normally retries 429s, temporary server errors, network errors and timeouts. It honors `retryable: false`. An explicit `Retry-After` takes precedence over `X-RateLimit-Reset` on 429. Without a usable header, the SDK reads `retry_after_seconds` from the error body. If a requested wait exceeds 60 seconds, the SDK raises immediately. Check `err.retryAfterSeconds` for the requested delay or `err.rateLimit.resetAt` for a rate reset. Otherwise the SDK uses exponential backoff with jitter. Set `maxRetries: 0` to turn off automatic retries.

## Rate limits

Every successful response is wrapped in `WithRateLimit<T>` and includes a `rateLimit` block parsed from the `X-RateLimit-*` response headers:

```ts
const result = await talonic.schemas.list()

result.data // SchemaList
result.rateLimit // { limit, remaining, resetAt } | null
```

A successful response has `rateLimit: null` when the service sent no rate headers. On a 429, `TalonicRateLimitError.rateLimit` is always present. If no rate headers arrived, its counts are zero and `resetAt` is the Unix epoch. Check `retryAfterSeconds` first.

## Errors

Every failure is a `TalonicError` subclass:

```ts
import {
  TalonicError,           // base
  TalonicAuthError,       // 401, 403
  TalonicNotFoundError,   // 404
  TalonicValidationError, // 400, 409, 413, 422
  TalonicRateLimitError,  // 429
  TalonicServerError,     // 500, 502, 503, 504
  TalonicNetworkError,    // DNS / TCP failures
  TalonicTimeoutError,    // request exceeded timeout
} from "@talonic/node"

try {
  await talonic.extract({ ... })
} catch (err) {
  if (err instanceof TalonicRateLimitError) {
    console.log(err.retryAfterSeconds, err.rateLimit.resetAt)
  } else if (err instanceof TalonicError) {
    console.error(`${err.code} (status ${err.status}, request ${err.requestId}): ${err.message}`)
  }
}
```

## Known issues

- **Schema is required on `extract`.** Schema-less extraction is unreliable in v0.1. Always provide a `schema` (full JSON Schema recommended) or a `schema_id`. The MCP wrapper at `@talonic/mcp` rejects schema-less calls at the layer above; the SDK passes through but you will hit unreliable behaviour.
- **Schema definitions: prefer full JSON Schema.** The flat key-type map (`{ vendor_name: "string", ... }`) is documented as supported and the API's own error message lists it as accepted, but as of writing the server-side normaliser does not always translate it. If a flat-map save returns a "no fields" error, fall back to:
  ```ts
  schema: {
    type: "object",
    properties: {
      vendor_name: { type: "string", title: "Vendor Name" },
      total_amount: { type: "number", title: "Total Amount" },
    },
    required: ["vendor_name", "total_amount"],
  }
  ```
- **Filter requires `filterable: true` fields.** Call `talonic.search(...)` first; only entries in the response where `filterable: true` can be used as `field` (or `fieldId`) on `talonic.documents.filter(...)`. Entries with `filterable: false` exist in the schema but have no extracted data yet.
- **Schema field type affects filter operators.** Numeric operators (`gt`, `gte`, `lt`, `lte`, `between`) only work on fields typed as `number` in the schema. Numeric values stored as strings (with currency symbols, locale formatting, etc.) silently return zero results. Type your schema fields appropriately at design time.
- **`is_not_empty` filter checks materialized data.** The operator works correctly for documents that have completed extraction and materialization (typically within seconds via the `DOCUMENT_RESOLVED` event). For batch-mode documents, materialization occurs after the batch poll cycle applies results. If a value is known to be populated but `is_not_empty` does not return it, give the materialized-values index a moment after extraction and retry.

## Development

```bash
npm install
npm test                      # 100+ unit tests
npm run typecheck
npm run check:spec            # verify SDK paths against the official OpenAPI spec
npm run build
npm run debug                 # diagnostic against the live API (needs TALONIC_API_KEY)
npm run test:live             # full live integration tests
```

### Source of truth: `@talonic/docs/openapi.json`

The canonical Talonic API contract is the OpenAPI spec shipped via the
`@talonic/docs` npm package. The SDK is built against it and CI verifies
every call site stays in sync.

If you ever see CI fail with `API spec drift detected`, one of two things
has happened: the spec changed and the SDK needs an update, or someone
introduced a path that does not exist in the spec. Either way, fix the
code or bump `@talonic/docs`. Do not bypass the check.

We previously kept a `talonic-api-reference.md` in the repo root; that
document was incomplete and incorrect on several paths and has been
removed. Use the OpenAPI spec instead.

## License

MIT (c) Talonic GmbH
