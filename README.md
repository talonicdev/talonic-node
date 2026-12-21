# @talonic/node

Extract structured data from invoices and other documents with the official Talonic Node.js SDK. Define a JSON Schema, handle pending responses and check the page behind an amount.

For a connected agent, see [Talonic MCP](https://github.com/talonicdev/talonic-mcp). For Python, see [talonic on PyPI](https://pypi.org/project/talonic/).

## Install

```bash
npm install @talonic/node
npm ls @talonic/node
```

Requires Node.js 18 or newer. Zero runtime dependencies.

**Check your installed version before requesting field evidence.** The npm package `0.1.24` omits `include_provenance` on extraction. The [0.1.25 GitHub release](https://github.com/talonicdev/talonic-node/releases/tag/v0.1.25) sends the option on extraction and stored-result reads. If you need that release, install its published archive in your project and commit the lockfile.

```sh
npm install --save-exact https://github.com/talonicdev/talonic-node/releases/download/v0.1.25/talonic-node-0.1.25.tgz
```

## Review a fictional invoice offline

Save [review-invoice.mjs](https://github.com/talonicdev/talonic-node/blob/main/examples/review-invoice.mjs) beside your project’s `package.json` and run the commands below. The example uses the installed SDK with a local fetch mock. No API key, document upload or credits are needed.

```sh
node review-invoice.mjs
node review-invoice.mjs pending
node review-invoice.mjs missing
```

The first run checks whether the SDK sent the evidence option. On 0.1.25, expect line B, 85 GBP and a page 1 quote to compare with the invoice. On 0.1.24, expect an omitted-option warning and a request for manual review. The second run keeps the document ID. The third withholds the amount when the page is missing. These scripted responses illustrate integration behavior only.

## Get an API key

For a live extraction use documents you are authorized to process. Calls may cost credits.

1. Sign up at [app.talonic.com](https://app.talonic.com). Check [current plans and limits](https://talonic.com/pricing).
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
await talonic.documents.list({ per_page: 50 })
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

// Credits
await talonic.credits.getBalance()
// returns { balance_credits, balance_eur, burn_rate_30d_credits,
//           projected_runway_days, tier, tier_resets_at }
```

Per-call cost is also surfaced on the `extract` response under `result.cost` (`costCredits`, `costEur`, `balanceCredits`, `cellsResolvedRegistry`, `cellsResolvedAi`), parsed from the `X-Talonic-Cost-*` and `X-Talonic-Balance-*` response headers. `null` on calls that do not run through the extract path.

## CLI

The package ships with a `talonic` binary:

```bash
talonic schemas list
talonic documents list --per-page=20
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

**On the development branch after the 0.1.25 tag**, a keyed extraction also waits for the server delay on a 409 with code `idempotency_request_in_progress` and reuses the same key within the retry budget. That branch also reads a particular stored schema result with `talonic.extractions.get(id, { request_id, include_provenance: true })`.

The SDK retries automatically on `429` (respecting `X-RateLimit-Reset`), `500`, `502`, `503`, `504`, network errors, and timeouts. Backoff is exponential with jitter, capped at 16s. The API may set `retryable: false` on a specific error; the SDK respects that and does not retry.

## Rate limits

Every successful response is wrapped in `WithRateLimit<T>` and includes a `rateLimit` block parsed from the `X-RateLimit-*` response headers:

```ts
const result = await talonic.schemas.list()

result.data // SchemaList
result.rateLimit // { limit, remaining, resetAt } | null
```

Since 0.1.8, `rateLimit` is **nullable**. When the response carries no `X-RateLimit-*` headers (e.g. enterprise / unlimited tier, or any path that does not run through the rate-limit interceptor) the SDK returns `rateLimit: null` instead of a sentinel zeros object. Handle the null case explicitly when reading `result.rateLimit.limit` and friends. `TalonicRateLimitError.rateLimit` stays non-null on 429 since the response always carries the headers in practice.

## Errors

Every failure is a `TalonicError` subclass:

```ts
import {
  TalonicError,           // base
  TalonicAuthError,       // 401, 403
  TalonicNotFoundError,   // 404
  TalonicValidationError, // 400, 409, 413, 422
  TalonicRateLimitError,  // 429 (after retries exhausted)
  TalonicServerError,     // 500, 502, 503, 504 (after retries exhausted)
  TalonicNetworkError,    // DNS / TCP failures
  TalonicTimeoutError,    // request exceeded timeout
} from "@talonic/node"

try {
  await talonic.extract({ ... })
} catch (err) {
  if (err instanceof TalonicRateLimitError) {
    console.log(`Reset at ${err.rateLimit.resetAt}`)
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
