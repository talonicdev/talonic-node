import type { RawSection } from "../types"

export const sections: RawSection[] = [
  {
    slug: "error-classes",
    parentSlug: "errors",
    title: "Error Classes",
    seoTitle: "Error Classes — Talonic Node SDK Typed Error Reference",
    description:
      "Every Talonic SDK failure is a typed TalonicError subclass carrying status, code, retryable, and requestId, mapped from HTTP statuses and transport faults.",
    content: [
      {
        type: "paragraph",
        text: "Every failure is a `TalonicError` subclass with `status`, `code`, `retryable`, and `requestId` properties. The class hierarchy maps HTTP status codes to specific error types so you can handle each failure category independently.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Available error classes",
        code: `import {
  TalonicError,           // base class — catches all SDK errors
  TalonicAuthError,       // 401, 403 — invalid key or insufficient permissions
  TalonicNotFoundError,   // 404 — resource does not exist
  TalonicValidationError, // 400, 409, 413, 422 — bad input, conflict, file too large
  TalonicRateLimitError,  // 429 — rate limited
  TalonicServerError,     // 500, 502, 503, 504 — server error
  TalonicNetworkError,    // DNS / TCP failures — status: 0, code: 'network_error'
  TalonicTimeoutError,    // request exceeded configured timeout — status: 0, code: 'timeout'
} from '@talonic/node'`,
      },
      {
        type: "paragraph",
        text: "Each error class maps to a specific failure category. **TalonicAuthError** covers authentication and permission failures (401, 403). **TalonicValidationError** covers request rejections like bad input, conflicts, oversized files, or unprocessable entities (400, 409, 413, 422). **TalonicRateLimitError** and **TalonicServerError** can reach the caller on the first failure if the server forbids another attempt, the delay exceeds 60 seconds or replay is unsafe.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Error class properties",
        code: `// Every TalonicError subclass carries these properties:
try {
  await talonic.extract({ file_path: './doc.pdf', schema_id: 'sch_invalid' })
} catch (err) {
  if (err instanceof TalonicError) {
    err.code       // 'invalid_schema' — machine-readable error code
    err.status     // 422 — HTTP status (0 for network/timeout)
    err.message    // 'Schema sch_invalid not found' — human-readable
    err.retryable  // false for a rejected request
    err.requestId  // 'req_abc123' — server trace ID (undefined for transport errors)
    err.name       // 'TalonicValidationError' — class name
  }
}`,
      },
      {
        type: "paragraph",
        text: "A **TalonicNetworkError** or **TalonicTimeoutError** with `status: 0` means the client did not receive a usable response. The server may have accepted the request. An extraction without an idempotency key stops here to avoid a duplicate upload.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Transport-level error details",
        code: `import { TalonicNetworkError, TalonicTimeoutError, TalonicRateLimitError } from '@talonic/node'

try {
  await talonic.extract({ file_path: './doc.pdf', schema_id: 'sch_abc123' })
} catch (err) {
  if (err instanceof TalonicTimeoutError) {
    console.error(\`Request timed out after \${err.timeoutMs}ms\`)
    // This upload has no key. Check its status before trying again.
  }

  if (err instanceof TalonicNetworkError) {
    console.error(\`Network failure: \${err.message}\`)
    console.error(\`Original error: \${err.cause}\`) // underlying DNS/TCP error
    // A lost response can leave the document processing on the server.
  }

  if (err instanceof TalonicRateLimitError) {
    console.error(\`Rate limited. Limit: \${err.rateLimit.limit}, remaining: \${err.rateLimit.remaining}\`)
    console.error(err.retryAfterSeconds, err.rateLimit.resetAt)
    // err.rateLimit provides { limit, remaining, resetAt } from response headers
  }
}`,
      },
      {
        type: "paragraph",
        text: "All error classes extend the base `TalonicError`, so a single `catch` with `instanceof TalonicError` captures every SDK failure. Use more specific subclasses when you need to branch on failure mode, such as showing a different message for auth errors versus validation errors. The `TalonicRateLimitError` is unique in carrying a `rateLimit` property with `limit`, `remaining`, and `resetAt` (Date) from the response headers, useful for scheduling manual retries after the SDK's own retries are exhausted.",
      },
      {
        type: "paragraph",
        text: "The SDK also throws client-side `TalonicError` instances (not subclasses) for parameter validation failures before any network request is made. These carry `status: 0`, `retryable: false`, and codes like `missing_file_source`, `multiple_file_sources`, `multiple_schemas`, or `missing_field_reference`. They indicate programming errors in how the SDK is called rather than server-side failures.",
      },
      {
        type: "callout",
        text: "Every error includes a `requestId` property (when available) that maps to the server-side request log. Include it in support tickets for fast debugging.",
      },
    ],
    related: [
      { label: "Error Handling", slug: "error-handling" },
      { label: "Retries & Backoff", slug: "retries" },
    ],
    faq: [
      {
        question: "What error types does the Talonic SDK throw?",
        answer:
          "The SDK throws typed subclasses of TalonicError: TalonicAuthError (401/403), TalonicNotFoundError (404), TalonicValidationError (400/409/413/422), TalonicRateLimitError (429), TalonicServerError (5xx), TalonicNetworkError, and TalonicTimeoutError. Client-side validation errors use the base TalonicError class.",
      },
      {
        question: "What is the requestId property on errors?",
        answer:
          "It is a server-assigned identifier for the request that failed. Include it in support tickets or logs for fast debugging. It may be undefined for transport-level errors (network, timeout) that never reached the server, and for client-side validation errors.",
      },
      {
        question: "Are TalonicNetworkError and TalonicTimeoutError retried automatically?",
        answer:
          "Normally, up to maxRetries times. Without an idempotency key the SDK stops immediately on these errors during extraction. Look up the existing work before sending the file again.",
      },
      {
        question: "What client-side validation errors does the SDK throw?",
        answer:
          "The SDK throws TalonicError (base class) with status 0 and retryable false for parameter validation failures: missing_file_source (no file provided to extract), multiple_file_sources (more than one file source), multiple_schemas (both schema and schema_id provided), and missing_field_reference (filter condition without field or fieldId).",
      },
      {
        question: "How does TalonicRateLimitError differ from other error classes?",
        answer:
          "On a 429, check retryAfterSeconds for the requested delay and rateLimit for the limit, remaining count and reset time. Without rate headers, the fallback counts are zero and the reset time is the Unix epoch.",
      },
    ],
    mentions: ["TalonicError", "error handling", "status codes"],
  },
  {
    slug: "error-handling",
    parentSlug: "errors",
    title: "Error Handling",
    seoTitle: "Error Handling Patterns — Talonic Node.js SDK Guide",
    description:
      "Practical patterns for catching Talonic SDK errors: ordered instanceof checks, structured logging, rate-limit-aware retries, and batch pipeline recovery.",
    content: [
      {
        type: "paragraph",
        text: "Use `instanceof` checks against specific error subclasses to handle different failure modes. Order your checks from most specific to least specific, with the base `TalonicError` as the final catch-all.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Comprehensive catch pattern",
        code: `import {
  TalonicAuthError,
  TalonicNotFoundError,
  TalonicValidationError,
  TalonicRateLimitError,
  TalonicServerError,
  TalonicNetworkError,
  TalonicTimeoutError,
  TalonicError,
} from '@talonic/node'

try {
  const result = await talonic.extract({
    file_path: './invoice.pdf',
    schema_id: 'sch_abc123',
  })
} catch (err) {
  if (err instanceof TalonicAuthError) {
    console.error('Authentication failed — check your API key')
  } else if (err instanceof TalonicNotFoundError) {
    console.error(\`Resource not found: \${err.message}\`)
  } else if (err instanceof TalonicValidationError) {
    console.error(\`Invalid request: \${err.code} — \${err.message}\`)
  } else if (err instanceof TalonicRateLimitError) {
    console.error(err.retryAfterSeconds, err.rateLimit.resetAt)
  } else if (err instanceof TalonicServerError) {
    console.error(err.code, err.requestId, err.retryAfterSeconds)
  } else if (err instanceof TalonicTimeoutError) {
    console.error(\`Timed out after \${err.timeoutMs}ms\`)
  } else if (err instanceof TalonicNetworkError) {
    console.error(\`Network failure: \${err.message}\`)
  } else if (err instanceof TalonicError) {
    console.error(\`Talonic error: \${err.code} (status \${err.status})\`)
  }
}`,
      },
      {
        type: "paragraph",
        text: "Check `retryAfterSeconds` for the delay the server requested. A `TalonicRateLimitError` also carries `rateLimit`. The request ID is available when the server provided one. A `TalonicTimeoutError` includes the configured `timeoutMs`, and a `TalonicNetworkError` can carry the underlying `cause`.",
      },
      {
        type: "paragraph",
        text: "The `retryable` property on every error tells you whether the SDK considers the failure worth retrying. When you catch an error after retries are exhausted, checking `retryable` helps decide whether to queue the request for later or surface it to the user immediately. Errors with `retryable: true` that still threw mean the SDK exhausted all `maxRetries` attempts; errors with `retryable: false` were thrown on the first attempt without any retry.",
      },
      {
        type: "code",
        language: "typescript",
        title: "Structured error logging",
        code: `import { TalonicError } from '@talonic/node'

async function extractWithLogging(filePath: string, schemaId: string) {
  try {
    return await talonic.extract({ file_path: filePath, schema_id: schemaId })
  } catch (err) {
    if (err instanceof TalonicError) {
      // Structured log entry safe for metrics and alerting
      const logEntry = {
        level: 'error',
        service: 'extraction-pipeline',
        error_code: err.code,        // 'invalid_schema', 'rate_limited', etc.
        http_status: err.status,     // 422, 429, 500, or 0 for transport errors
        request_id: err.requestId,   // server trace ID
        retryable: err.retryable,    // was this retried?
        error_class: err.name,       // 'TalonicValidationError', etc.
        message: err.message,
        file: filePath,
        schema_id: schemaId,
      }
      console.error(JSON.stringify(logEntry))
    }
    throw err
  }
}`,
      },
      {
        type: "paragraph",
        text: 'For logging and observability, capture `err.code`, `err.status`, and `err.requestId` on every failure. The `code` is a machine-readable string like `"invalid_schema"` or `"rate_limited"` that is safe to use in metrics and alerting rules. The `err.name` property gives you the class name (e.g. `\'TalonicValidationError\'`) which is useful for grouping errors by category in your monitoring dashboard.',
      },
      {
        type: "code",
        language: "typescript",
        title: "Inspect a rate limit without resubmitting the request",
        code: `import { TalonicRateLimitError } from '@talonic/node'

function requestedWait(error: TalonicRateLimitError) {
  if (error.retryAfterSeconds !== undefined) return error.retryAfterSeconds
  const remaining = error.rateLimit.resetAt.getTime() - Date.now()
  return remaining > 0 ? Math.ceil(remaining / 1000) : undefined
}`,
      },
      {
        type: "paragraph",
        text: "Keep failed items separate in a batch. For a rate limit, record the requested delay. For an upload with an uncertain result, look for the existing document first. Keep the same idempotency key if one was supplied. An unrelated extraction needs a different key.",
      },
      {
        type: "callout",
        text: "An error can reach the caller after a single request. Check the error and the recorded operation before resubmitting.",
      },
    ],
    related: [
      { label: "Error Classes", slug: "error-classes" },
      { label: "Retries & Backoff", slug: "retries" },
    ],
    faq: [
      {
        question: "How do I handle rate limits in the Talonic SDK?",
        answer:
          "Catch TalonicRateLimitError. Inspect retryAfterSeconds first and rateLimit.resetAt if there is no explicit delay. Waits over 60 seconds are left to the caller.",
      },
      {
        question: "What is the retryable property on errors?",
        answer:
          "It indicates whether the SDK considers the failure worth retrying. Errors thrown after retries are exhausted still carry retryable: true, meaning they could succeed on a future attempt. Use this to decide whether to queue the request for later processing or surface it to the user immediately.",
      },
      {
        question: "How should I log Talonic errors?",
        answer:
          "Capture err.code (machine-readable string), err.status (HTTP status or 0), err.requestId (server-side trace ID), err.name (class name), and err.message. The code field is stable and safe for metrics and alerting rules. Include requestId in support tickets for server-side debugging.",
      },
      {
        question: "Should I order instanceof checks from specific to general?",
        answer:
          "Yes. Always check the most specific error subclass first (e.g. TalonicRateLimitError before TalonicError). Since all errors extend TalonicError, placing the base class check first would catch everything and prevent the more specific handlers from running.",
      },
      {
        question: "How do I handle errors in batch processing pipelines?",
        answer:
          "Check retryable, retryAfterSeconds and requestId. For a timeout on an unkeyed upload, inspect the existing work before deciding whether a new upload is needed.",
      },
    ],
    mentions: ["try/catch", "instanceof", "rate limit", "requestId"],
  },
]
