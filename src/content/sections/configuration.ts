import type { RawSection } from "../types"

export const sections: RawSection[] = [
  {
    slug: "client-options",
    parentSlug: "configuration",
    title: "Client Options",
    seoTitle: "Client Configuration Options — Talonic Node.js SDK Docs",
    description:
      "Configure the Talonic client constructor: apiKey, baseUrl, timeout, maxRetries, and a custom fetch implementation for testing, proxies, and polyfills.",
    content: [
      {
        type: "paragraph",
        text: "Create a `Talonic` instance by passing a configuration object to the constructor. The only required field is `apiKey`; all other options have sensible defaults. The client validates the key format on construction and throws a `TypeError` if it is missing or empty.",
      },
      {
        type: "code",
        language: "typescript",
        title: "All options",
        code: `import { Talonic } from '@talonic/node'

const talonic = new Talonic({
  apiKey: process.env.TALONIC_API_KEY!,
  baseUrl: 'https://api.talonic.com',   // default
  timeout: 60_000,                       // ms; default 60s
  maxRetries: 3,                         // 429, 500, 502, 503, 504, network, timeout
  fetch: customFetch,                    // optional override (e.g. for testing)
})`,
      },
      {
        type: "paragraph",
        text: "The `TalonicConfig` interface defines the constructor shape. The `apiKey` field is the only required parameter and must be a non-empty string. The constructor does not validate the `tlnc_` prefix or make any network calls; it only checks that the key is present and that a `fetch` implementation is available. Authentication failures surface on the first API call as a `TalonicAuthError` with status 401 (invalid key) or 403 (insufficient permissions).",
      },
      {
        type: "paragraph",
        text: "The `fetch` option lets you inject a custom implementation for testing or proxying. In production on Node.js 18+, the SDK uses the built-in `globalThis.fetch` automatically. If no fetch implementation is available (Node < 18 without a polyfill), the constructor throws a `TypeError` with a clear message.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Testing with a mock fetch",
        code: `import { Talonic } from '@talonic/node'

// Inject a custom fetch for testing
const mockFetch = async (url: string, init?: RequestInit) => {
  console.log(\`Request: \${init?.method} \${url}\`)
  return new Response(JSON.stringify({ balance_credits: 1000, tier: 'free' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

const talonic = new Talonic({
  apiKey: 'tlnc_test_key',
  fetch: mockFetch as typeof fetch,
})

const balance = await talonic.credits.getBalance()
console.log(balance.balance_credits) // 1000`,
      },
      {
        type: "paragraph",
        text: "Adjust `timeout` for long-running extractions on large documents; the default of 60 seconds covers most cases. For multi-page PDFs or image-heavy documents, consider increasing to 120 seconds or more. Set `maxRetries` to `0` to disable automatic retries entirely, which is useful during development when you want to see errors immediately. In production, the default of 3 retries with exponential backoff handles most transient failures without any manual intervention.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Production configuration",
        code: `// Production: higher timeout for large documents, default retries
const talonic = new Talonic({
  apiKey: process.env.TALONIC_API_KEY!,
  timeout: 120_000, // 2 minutes for large documents
  maxRetries: 3,    // default — retries 429, 5xx, network, timeout
})

// Development: fast feedback, no retries
const devClient = new Talonic({
  apiKey: process.env.TALONIC_API_KEY!,
  timeout: 30_000,
  maxRetries: 0, // fail immediately on errors
})`,
      },
      {
        type: "paragraph",
        text: "The `baseUrl` option defaults to `https://api.talonic.com` and is useful for pointing at staging environments or local proxies during development. Trailing slashes are stripped automatically. Every HTTP request sent by the SDK includes an `Authorization: Bearer <apiKey>` header, a `User-Agent: talonic-node/<version>` header, and `Accept: application/json`. For non-FormData bodies, `Content-Type: application/json` is set automatically. You can override headers on individual requests through the transport layer, but the constructor-level options cover all common configuration needs.",
      },
      {
        type: "callout",
        text: "API keys use the `tlnc_` prefix. Store them in environment variables or a secrets manager rather than hard-coding them in source files.",
      },
      {
        type: "param-table",
        params: [
          {
            name: "apiKey",
            type: "string",
            required: true,
            description: "Your Talonic API key. Starts with `tlnc_`.",
          },
          {
            name: "baseUrl",
            type: "string",
            description: "API base URL. Trailing slashes are stripped automatically.",
            default: "https://api.talonic.com",
          },
          {
            name: "timeout",
            type: "number",
            description: "Request timeout in milliseconds. Applies per-request including retries.",
            default: "60000",
          },
          {
            name: "maxRetries",
            type: "number",
            description:
              "Max retry attempts for transient failures (429, 5xx, network, timeout). Set to 0 to disable.",
            default: "3",
          },
          {
            name: "fetch",
            type: "function",
            description:
              "Custom fetch implementation for testing, instrumentation, or polyfilling Node < 18.",
          },
        ],
      },
    ],
    related: [
      { label: "Retries & Backoff", slug: "retries" },
      { label: "Install", slug: "install" },
    ],
    faq: [
      {
        question: "How do I configure the Talonic SDK client?",
        answer:
          "Pass an options object to new Talonic() with apiKey (required), and optional baseUrl, timeout, maxRetries, and fetch. All options except apiKey have sensible defaults.",
      },
      {
        question: "Can I disable automatic retries?",
        answer:
          "Yes. Set maxRetries to 0 in the constructor options. The SDK will throw on the first failure without retrying. This is useful during development for fast feedback on errors.",
      },
      {
        question: "What happens if no fetch implementation is available?",
        answer:
          "The constructor throws a TypeError with the message 'no fetch implementation available'. On Node.js 18+ the built-in fetch is used automatically; on older versions, pass a polyfill via the fetch option.",
      },
      {
        question: "Does the constructor validate the API key with the server?",
        answer:
          "No. The constructor only checks that apiKey is a non-empty string and that a fetch implementation exists. It does not make any network calls. Authentication errors (invalid key, insufficient permissions) surface on the first API call as TalonicAuthError with status 401 or 403.",
      },
      {
        question: "What headers does the SDK send with every request?",
        answer:
          "Every request includes Authorization: Bearer <apiKey>, User-Agent: talonic-node/<version>, and Accept: application/json. For JSON bodies, Content-Type: application/json is set automatically. FormData bodies (used by extract) omit Content-Type to let the browser set the multipart boundary.",
      },
    ],
    mentions: ["configuration", "apiKey", "timeout", "maxRetries"],
  },
  {
    slug: "retries",
    parentSlug: "configuration",
    title: "Retries & Backoff",
    seoTitle: "Retries and Backoff — Talonic Node SDK Reliability Guide",
    description:
      "How the Node SDK handles rate limits, timeouts and safe retries for document extraction.",
    content: [
      {
        type: "paragraph",
        text: "The SDK normally retries rate limits, temporary server failures, network errors and timeouts up to `maxRetries` times. Extraction has stricter rules. Without an `idempotency_key`, the SDK only retries an eligible 429 response. After a lost response the server may already have the document.",
      },
      {
        type: "paragraph",
        text: "The SDK respects `retryable: false`. A `409 idempotent_result_unavailable` means the previous result cannot be recovered with that key. The SDK throws `TalonicValidationError` without retrying. Keep `requestId` for support. If you need a new extraction, pass the existing `documentId` as `document_id` with a new `idempotency_key`.",
      },
      {
        type: "paragraph",
        text: "The backoff schedule starts at 1 second for the first retry, doubling on each subsequent attempt (1s, 2s, 4s, ...) up to a maximum of 16 seconds. A random jitter of up to 250ms is added to each wait to prevent thundering-herd problems when multiple clients retry simultaneously. The formula is `min(1000 * 2^attempt, 16000) + random(0, 250)` milliseconds.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Retry behavior in practice",
        code: `import { Talonic, TalonicServerError, TalonicRateLimitError } from '@talonic/node'

// Default: 3 retries with exponential backoff
// Attempt 0: immediate request
// Attempt 1: wait ~1.0-1.25s, then retry
// Attempt 2: wait ~2.0-2.25s, then retry
// Attempt 3: wait ~4.0-4.25s, then retry
// If all fail, throws the last error

const talonic = new Talonic({
  apiKey: process.env.TALONIC_API_KEY!,
  maxRetries: 3, // default
})

try {
  await talonic.documents.list()
} catch (err) {
  if (err instanceof TalonicServerError) {
    // A server error may include a requested delay.
    console.error(err.code, err.requestId, err.retryAfterSeconds)
  }
  if (err instanceof TalonicRateLimitError) {
    console.error(err.code, err.retryAfterSeconds, err.rateLimit.resetAt)
  }
}`,
      },
      {
        type: "paragraph",
        text: "An explicit `Retry-After` takes precedence. The SDK reads seconds or an HTTP date. Without a usable header, it reads `retry_after_seconds` from the error body. For a 429 without a usable delay, it checks `X-RateLimit-Reset` and adds up to 100 ms of buffer. If the requested wait exceeds 60 seconds, the call fails immediately. Inspect `retryAfterSeconds` or the rate limit’s `resetAt` before deciding when to resume.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Disable retries for development",
        code: `// In development, disable retries for immediate feedback
const talonic = new Talonic({
  apiKey: process.env.TALONIC_API_KEY!,
  maxRetries: 0, // no retries — throw on first failure
})

// Errors are thrown immediately without any wait
try {
  await talonic.documents.list()
} catch (err) {
  // err.retryable tells you if this WOULD have been retried
  if (err instanceof TalonicError && err.retryable) {
    console.log('This error would be retried in production (maxRetries > 0)')
  }
}`,
      },
      {
        type: "paragraph",
        text: "Pass `idempotency_key` to `talonic.extract()` to reuse the same key on retries. For `409 idempotency_request_in_progress` and `503 idempotency_unavailable`, the SDK waits for the server’s delay and retries within `maxRetries`. It defaults to two seconds when the delay is missing. Without a key, with a delay over 60 seconds, or when the server sets `retryable: false`, the SDK throws immediately. Check `retryAfterSeconds` on the error before trying again.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Keep one key for the same extraction",
        code: `import { Talonic, TalonicError } from '@talonic/node'

// Save a distinct operation key for each new request before calling this function.
// Reuse that key only for the same input and options.
async function readInvoice(client: Talonic, path: string, operationKey: string) {
  try {
    return await client.extract({
      file_path: path,
      schema_id: 'sch_abc123',
      idempotency_key: operationKey,
    })
  } catch (error) {
    if (error instanceof TalonicError) {
      console.error(error.code, error.requestId, error.retryAfterSeconds)
    }
    throw error
  }
}`,
      },
      {
        type: "paragraph",
        text: "A status of 0 on a timeout or network error means the client did not receive a usable response. Check the existing document or extraction before uploading again. For automatic retries, supply the key on the first attempt.",
      },
      {
        type: "callout",
        text: "The 60-second limit applies to each server-requested wait. The overall request can take longer. Set `maxRetries: 0` to handle every retry yourself.",
      },
    ],
    related: [
      { label: "Client Options", slug: "client-options" },
      { label: "Error Classes", slug: "error-classes" },
    ],
    faq: [
      {
        question: "Does the Talonic SDK retry failed requests?",
        answer:
          "Yes. By default the SDK can retry up to three times. Without a key, extract() only retries an eligible 429. Set maxRetries to 0 to disable retries.",
      },
      {
        question: "What is the maximum backoff time between retries?",
        answer:
          "Exponential backoff grows to 16 seconds plus up to 250 ms of jitter. A server-directed wait may last up to 60 seconds. A longer delay raises an error immediately.",
      },
      {
        question: "Can the API override the SDK's retry behavior?",
        answer:
          "Yes. If the API returns retryable: false on an error response, the SDK will not retry that request regardless of the status code or maxRetries setting.",
      },
      {
        question: "What is the exact backoff formula?",
        answer:
          "The wait time is min(1000 * 2^attempt, 16000) + random(0, 250) milliseconds. So: ~1s for the first retry, ~2s for the second, ~4s for the third, capping at ~16s. The random jitter of up to 250ms prevents thundering-herd problems when multiple clients retry simultaneously.",
      },
      {
        question: "Are timeout and network errors retried?",
        answer:
          "Usually. An extraction without an idempotency key stops after a timeout or network failure because the upload may already have reached the server.",
      },
    ],
    mentions: ["retry", "backoff", "rate limit", "429"],
  },
]
