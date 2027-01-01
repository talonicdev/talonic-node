import type { RateLimitInfo } from "./types.js"

/**
 * Constructor argument shape shared by every TalonicError subclass.
 *
 * Marked with the `_` prefix to discourage importing it from the
 * package surface, and intentionally not exported. Subclasses that
 * need an `init` parameter restate the shape inline so this type does
 * not appear in the published `.d.ts` even when `stripInternal` cannot
 * reach across construct-signature references.
 *
 * @internal
 */
type _TalonicErrorInit = {
  retryAfterSeconds?: number
  code: string
  message: string
  status: number
  retryable: boolean
  requestId?: string
}

/**
 * Base error class for every failure raised by the Talonic SDK.
 *
 * Every subclass carries:
 * - `code`: machine-readable string from the API (e.g. `invalid_schema`).
 * - `status`: HTTP status code, or 0 for transport-level failures.
 * - `retryable`: whether the SDK considers the failure retryable.
 * - `requestId`: server-assigned request ID for support and debugging.
 *
 * Use `instanceof` against the more specific subclasses
 * (TalonicAuthError, TalonicValidationError, etc.) when you need to
 * branch on different failure modes.
 *
 * @public
 */
export class TalonicError extends Error {
  readonly code: string
  readonly status: number
  readonly retryable: boolean
  readonly requestId?: string
  /** Server-requested delay in seconds. Long delays are left to the caller. */
  readonly retryAfterSeconds?: number

  constructor(init: {
    retryAfterSeconds?: number
    code: string
    message: string
    status: number
    retryable: boolean
    requestId?: string
  }) {
    super(init.message)
    this.name = "TalonicError"
    this.code = init.code
    this.status = init.status
    this.retryable = init.retryable
    this.requestId = init.requestId
    this.retryAfterSeconds = init.retryAfterSeconds
  }
}

/**
 * 401 unauthorized or 403 forbidden. The API key is missing, invalid,
 * or does not have permission for the requested operation.
 *
 * @public
 */
export class TalonicAuthError extends TalonicError {
  constructor(init: {
    code: string
    message: string
    status: number
    retryable: boolean
    requestId?: string
  }) {
    super(init)
    this.name = "TalonicAuthError"
  }
}

/**
 * 404 not found. The requested resource does not exist.
 *
 * @public
 */
export class TalonicNotFoundError extends TalonicError {
  constructor(init: {
    code: string
    message: string
    status: number
    retryable: boolean
    requestId?: string
  }) {
    super(init)
    this.name = "TalonicNotFoundError"
  }
}

/**
 * 400 bad_request, 409 conflict, 413 file_too_large, 422 unprocessable.
 * The request was understood but rejected.
 *
 * @public
 */
export class TalonicValidationError extends TalonicError {
  readonly documentId?: string
  constructor(init: {
    documentId?: string
    retryAfterSeconds?: number
    code: string
    message: string
    status: number
    retryable: boolean
    requestId?: string
  }) {
    super(init)
    this.name = "TalonicValidationError"
    this.documentId = init.documentId
  }
}

/**
 * 429 rate-limited. Check `retryAfterSeconds` first, then `rateLimit.resetAt`.
 *
 * @public
 */
export class TalonicRateLimitError extends TalonicError {
  /** Rate-limit headers from the response that triggered this error. */
  readonly rateLimit: RateLimitInfo

  constructor(
    init: {
      retryAfterSeconds?: number
      code: string
      message: string
      status: number
      retryable: boolean
      requestId?: string
    } & { rateLimit: RateLimitInfo },
  ) {
    super(init)
    this.name = "TalonicRateLimitError"
    this.rateLimit = init.rateLimit
  }
}

/**
 * 500 internal_error or 503 service_unavailable, plus 502 and 504 from
 * upstream infrastructure. Check `retryable` before considering another attempt.
 *
 * @public
 */
export class TalonicServerError extends TalonicError {
  constructor(init: {
    retryAfterSeconds?: number
    code: string
    message: string
    status: number
    retryable: boolean
    requestId?: string
  }) {
    super(init)
    this.name = "TalonicServerError"
  }
}

/**
 * The request failed before a response was received. Includes DNS
 * failures, TCP resets, and unreachable hosts. An upload may already have arrived.
 *
 * @public
 */
export class TalonicNetworkError extends TalonicError {
  constructor(init: { message: string; cause?: unknown; retryable?: boolean }) {
    super({
      code: "network_error",
      message: init.message,
      status: 0,
      retryable: init.retryable ?? true,
    })
    this.name = "TalonicNetworkError"
    if (init.cause !== undefined) {
      ;(this as { cause?: unknown }).cause = init.cause
    }
  }
}

/**
 * The request did not complete within the configured timeout.
 * Check whether an upload has already been processed before resubmitting.
 *
 * @public
 */
export class TalonicTimeoutError extends TalonicError {
  /** Configured timeout in milliseconds. */
  readonly timeoutMs: number

  constructor(init: { message: string; timeoutMs: number; retryable?: boolean }) {
    super({
      code: "timeout",
      message: init.message,
      status: 0,
      retryable: init.retryable ?? true,
    })
    this.name = "TalonicTimeoutError"
    this.timeoutMs = init.timeoutMs
  }
}

/** Maximum for any one server-directed sleep, in seconds. @internal */
export const MAX_RETRY_WAIT_SECONDS = 60

// Retry-After is a delay in seconds or an HTTP date (RFC 9110 §10.2.3).
// Never let Date.parse interpret an invalid number like "-1" as a calendar date.
function retryAfterSeconds(raw: unknown): number | undefined {
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? raw : undefined
  if (typeof raw !== "string") return undefined
  const value = raw.trim()
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const seconds = Number(value)
    return Number.isFinite(seconds) ? seconds : undefined
  }
  const asctime = /^[a-z]{3} [a-z]{3} {1,2}\d{1,2} \d\d:\d\d:\d\d \d{4}$/i.test(value)
  if (!asctime && !/^[a-z]{3,9}, .+ \d\d:\d\d:\d\d GMT$/i.test(value)) return undefined
  const timestamp = Date.parse(asctime ? value + " GMT" : value)
  return Number.isFinite(timestamp) ? Math.max(0, (timestamp - Date.now()) / 1000) : undefined
}

/**
 * Build the appropriate TalonicError subclass from an HTTP response.
 *
 * The Talonic API returns error bodies in a flat shape:
 *   { statusCode, code, error, message, retryable, timestamp, path }
 *
 * Some older endpoints and the public API reference document a nested
 * shape:
 *   { error: { code, message, status, retryable, request_id } }
 *
 * This function understands both. The flat shape is preferred; if it
 * does not match, the nested shape is tried; if neither matches, we
 * fall back to status-derived defaults.
 *
 * @internal
 */
export function errorFromResponse(input: {
  status: number
  body: unknown
  extract?: "keyed" | "unkeyed"
  requestId?: string
  retryAfter?: string | null
  rateLimit?: RateLimitInfo | null
}): TalonicError {
  const { status, body, rateLimit } = input
  const parsed = parseApiError(body)
  const details = body as {
    error?: unknown
    message?: unknown
    document_id?: unknown
    request_id?: unknown
    retry_after_seconds?: unknown
    retryable?: unknown
  } | null
  const nested = details?.error as { retryable?: unknown; retry_after_seconds?: unknown } | null
  // Some refusals carry the delay only in the body. A readable header wins.
  const wait =
    retryAfterSeconds(input.retryAfter) ??
    retryAfterSeconds(details?.retry_after_seconds) ??
    retryAfterSeconds(nested?.retry_after_seconds)
  const refused = details?.retryable === false || nested?.retryable === false
  const requestId =
    parsed?.requestId ??
    (typeof details?.request_id === "string" ? details.request_id : input.requestId)
  const unavailable = "idempotent_result_unavailable"
  if (status === 409 && (details?.error === unavailable || parsed?.code === unavailable)) {
    return new TalonicValidationError({
      code: unavailable,
      status,
      retryable: false,
      message: typeof details?.message === "string" ? details.message : "Stored result unavailable",
      requestId,
      documentId: typeof details?.document_id === "string" ? details.document_id : undefined,
    })
  }
  const busy = "idempotency_request_in_progress"
  const down = "idempotency_unavailable"
  const wireCode = parsed?.code ?? details?.error
  if ((status === 409 && wireCode === busy) || (status === 503 && wireCode === down)) {
    const delay = wait ?? 2
    const ErrorType = status === 503 ? TalonicServerError : TalonicValidationError
    return new ErrorType({
      code: wireCode,
      status,
      requestId,
      message:
        parsed?.message ??
        (typeof details?.message === "string"
          ? details.message
          : status === 503
            ? "Idempotency check unavailable"
            : "Extraction in progress"),
      retryable: input.extract === "keyed" && !refused && delay <= MAX_RETRY_WAIT_SECONDS,
      retryAfterSeconds: delay,
    })
  }
  const code = parsed?.code ?? defaultCodeForStatus(status)
  const message = parsed?.message ?? `HTTP ${status}`
  const reset = status === 429 && rateLimit ? (rateLimit.resetAt.getTime() - Date.now()) / 1000 : 0
  // Only an admission refusal is safe to repeat without an extraction key.
  const retryable =
    !refused &&
    (input.extract !== "unkeyed" || status === 429) &&
    (wait ?? reset) <= MAX_RETRY_WAIT_SECONDS &&
    (parsed?.retryable ?? defaultRetryableForStatus(status))

  const init: _TalonicErrorInit = {
    code,
    message,
    status,
    retryable,
    requestId,
    retryAfterSeconds: wait,
  }

  if (status === 401 || status === 403) return new TalonicAuthError(init)
  if (status === 404) return new TalonicNotFoundError(init)
  if (status === 400 || status === 409 || status === 413 || status === 422) {
    return new TalonicValidationError(init)
  }
  if (status === 429) {
    return new TalonicRateLimitError({
      ...init,
      rateLimit: rateLimit ?? { limit: 0, remaining: 0, resetAt: new Date(0) },
    })
  }
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return new TalonicServerError(init)
  }
  return new TalonicError(init)
}

/**
 * Parsed error fields, regardless of which envelope shape the API used.
 *
 * @internal
 */
interface ParsedApiError {
  code: string
  message: string
  retryable?: boolean
  requestId?: string
}

function parseApiError(body: unknown): ParsedApiError | undefined {
  if (typeof body !== "object" || body === null) return undefined
  const b = body as Record<string, unknown>

  // Flat shape (production today):
  //   { statusCode, code: "INTERNAL_ERROR", error: "Internal Server Error",
  //     message: "...", retryable: bool, timestamp, path }
  if (typeof b.code === "string" && typeof b.message === "string") {
    return {
      code: b.code,
      message: b.message,
      retryable: typeof b.retryable === "boolean" ? b.retryable : undefined,
      requestId:
        typeof b.request_id === "string"
          ? b.request_id
          : typeof b.requestId === "string"
            ? b.requestId
            : undefined,
    }
  }

  // Nested shape (per the published API reference):
  //   { error: { code, message, status, retryable, request_id } }
  if (typeof b.error === "object" && b.error !== null) {
    const inner = b.error as Record<string, unknown>
    if (typeof inner.code === "string" && typeof inner.message === "string") {
      return {
        code: inner.code,
        message: inner.message,
        retryable: typeof inner.retryable === "boolean" ? inner.retryable : undefined,
        requestId:
          typeof inner.request_id === "string"
            ? inner.request_id
            : typeof inner.requestId === "string"
              ? inner.requestId
              : undefined,
      }
    }
  }

  return undefined
}

function defaultCodeForStatus(status: number): string {
  if (status === 401) return "unauthorized"
  if (status === 403) return "forbidden"
  if (status === 404) return "not_found"
  if (status === 409) return "conflict"
  if (status === 413) return "file_too_large"
  if (status === 422) return "unprocessable"
  if (status === 429) return "rate_limited"
  if (status === 503) return "service_unavailable"
  if (status >= 500) return "internal_error"
  return "bad_request"
}

function defaultRetryableForStatus(status: number): boolean {
  return status === 429 || status >= 500
}
