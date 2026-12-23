import {
  TalonicError,
  TalonicNetworkError,
  TalonicRateLimitError,
  TalonicTimeoutError,
  MAX_RETRY_WAIT_SECONDS,
  errorFromResponse,
} from "./errors.js"
import type { CostInfo, RateLimitInfo, RequestOptions, TalonicConfig } from "./types.js"
import { VERSION } from "./version.js"

const DEFAULT_BASE_URL = "https://api.talonic.com"
const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_MAX_RETRIES = 3
const MAX_BACKOFF_MS = 16_000

/**
 * The body shape accepted by the global fetch implementation.
 * Derived from the standard `RequestInit` interface so we do not
 * have to depend on the DOM lib or `undici-types` directly.
 *
 * @internal
 */
type FetchBody = NonNullable<RequestInit["body"]>

/**
 * Configuration with defaults applied. Used internally by Transport.
 *
 * @internal
 */
interface ResolvedConfig {
  apiKey: string
  baseUrl: string
  timeout: number
  maxRetries: number
  fetch: typeof fetch
}

/**
 * Result of a successful HTTP request, returned to higher-level methods.
 *
 * @internal
 */
export interface RequestResult<T> {
  /**
   * Parsed response body, with rate-limit and cost metadata attached.
   * Both are `null` when the corresponding headers are absent (see
   * {@link WithRateLimit}).
   */
  data: T & { rateLimit: RateLimitInfo | null; cost: CostInfo | null }
  /**
   * Rate-limit headers from the response. `null` when the response had
   * no `X-RateLimit-*` headers (e.g. unlimited tier).
   */
  rateLimit: RateLimitInfo | null
  /**
   * Cost headers from the response. `null` for every endpoint that is
   * not `/v1/extract`; the API only emits `X-Talonic-Cost-*` headers
   * on extract responses today.
   */
  cost: CostInfo | null
  /** Server-assigned request ID, if present. */
  requestId?: string
  /** HTTP status code (always 2xx for successful results). */
  status: number
}

/**
 * Low-level HTTP transport. Owns auth, retries, timeouts, error mapping,
 * and rate-limit header parsing. Higher-level Talonic methods build on this.
 *
 * @internal
 */
export class Transport {
  readonly #config: ResolvedConfig

  constructor(config: TalonicConfig) {
    if (typeof config?.apiKey !== "string" || config.apiKey.length === 0) {
      throw new TypeError("Talonic: apiKey is required")
    }

    const fetchFn = config.fetch ?? globalThis.fetch
    if (typeof fetchFn !== "function") {
      throw new TypeError(
        "Talonic: no fetch implementation available. Provide one via config.fetch on Node < 18.",
      )
    }

    this.#config = {
      apiKey: config.apiKey,
      baseUrl: stripTrailingSlash(config.baseUrl ?? DEFAULT_BASE_URL),
      timeout: config.timeout ?? DEFAULT_TIMEOUT_MS,
      maxRetries: config.maxRetries ?? DEFAULT_MAX_RETRIES,
      fetch: fetchFn,
    }
  }

  /**
   * Perform an HTTP request, retrying transient failures (429, 5xx,
   * network errors, timeouts) up to `maxRetries` times.
   *
   * Throws a TalonicError subclass on terminal failures.
   */
  async request<T>(opts: RequestOptions): Promise<RequestResult<T>> {
    // A lost response does not tell us whether the server accepted the upload.
    const extract =
      opts.method === "POST" && opts.path === "/v1/extract"
        ? new Headers(opts.headers).get("Idempotency-Key")
          ? "keyed"
          : "unkeyed"
        : undefined
    let attempt = 0
    let lastError: TalonicError | undefined

    while (attempt <= this.#config.maxRetries) {
      try {
        return await this.#requestOnce<T>(opts, extract)
      } catch (err) {
        lastError = this.#normalizeError(err, extract !== "unkeyed")

        if (opts.signal?.aborted || !lastError.retryable || attempt === this.#config.maxRetries) {
          throw lastError
        }

        await sleep(computeBackoffMs(attempt, lastError))
        attempt += 1
      }
    }

    // Defensive: the loop always either returns or throws.
    throw (
      lastError ??
      new TalonicError({
        code: "unknown_error",
        message: "Request failed",
        status: 0,
        retryable: false,
      })
    )
  }

  async #requestOnce<T>(
    opts: RequestOptions,
    extract: "keyed" | "unkeyed" | undefined,
  ): Promise<RequestResult<T>> {
    const url = this.#buildUrl(opts.path, opts.query)
    const headers = this.#buildHeaders(opts.headers, opts.body)
    const body = serializeBody(opts.body)

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), this.#config.timeout)

    if (opts.signal) {
      if (opts.signal.aborted) {
        controller.abort()
      } else {
        opts.signal.addEventListener("abort", () => controller.abort(), { once: true })
      }
    }

    let response: Response
    try {
      response = await this.#config.fetch(url, {
        method: opts.method,
        headers,
        body,
        signal: controller.signal,
      })
    } catch (err) {
      if (isAbortError(err)) {
        throw new TalonicTimeoutError({
          message: `Request timed out after ${this.#config.timeout}ms`,
          timeoutMs: this.#config.timeout,
          retryable: extract !== "unkeyed" && !opts.signal?.aborted,
        })
      }
      throw new TalonicNetworkError({
        message: err instanceof Error ? err.message : String(err),
        cause: err,
        retryable: extract !== "unkeyed",
      })
    } finally {
      clearTimeout(timeoutId)
    }

    const rateLimit = parseRateLimit(response.headers)
    const cost = parseCost(response.headers)
    const responseBody = await readResponseBody(response)
    const requestId = response.headers.get("x-request-id") ?? undefined

    if (!response.ok) {
      throw errorFromResponse({
        status: response.status,
        body: responseBody,
        rateLimit,
        extract,
        requestId,
        retryAfter: response.headers.get("Retry-After"),
      })
    }

    const data = responseBody as T & {
      rateLimit?: RateLimitInfo | null
      cost?: CostInfo | null
    }
    if (typeof data === "object" && data !== null) {
      data.rateLimit = rateLimit
      data.cost = cost
    }

    return {
      data: data as T & { rateLimit: RateLimitInfo | null; cost: CostInfo | null },
      rateLimit,
      cost,
      requestId,
      status: response.status,
    }
  }

  #buildUrl(path: string, query?: RequestOptions["query"]): string {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`
    const url = new URL(this.#config.baseUrl + normalizedPath)
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue
        url.searchParams.set(key, String(value))
      }
    }
    return url.toString()
  }

  #buildHeaders(custom: Record<string, string> = {}, body: unknown): Record<string, string> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.#config.apiKey}`,
      "user-agent": `talonic-node/${VERSION}`,
      accept: "application/json",
    }
    for (const [key, value] of Object.entries(custom)) {
      headers[key.toLowerCase()] = value
    }
    if (body !== undefined && !(body instanceof FormData) && !headers["content-type"]) {
      headers["content-type"] = "application/json"
    }
    return headers
  }

  #normalizeError(err: unknown, retryable: boolean): TalonicError {
    if (err instanceof TalonicError) return err
    return new TalonicNetworkError({
      retryable,
      message: err instanceof Error ? err.message : String(err),
      cause: err,
    })
  }
}

function stripTrailingSlash(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url
}

function serializeBody(body: unknown): FetchBody | undefined {
  if (body === undefined) return undefined
  if (body instanceof FormData) return body
  if (typeof body === "string") return body
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return body as FetchBody
  return JSON.stringify(body)
}

async function readResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? ""
  if (contentType.includes("application/json")) {
    try {
      return await response.json()
    } catch {
      return undefined
    }
  }
  const text = await response.text()
  return text.length > 0 ? text : undefined
}

function parseCost(headers: Headers): CostInfo | null {
  // `X-Talonic-Cost-Credits` is the canonical signal: the API sets it on
  // every extract response. If absent, treat the whole cost block as
  // unavailable (most endpoints do not emit any X-Talonic-Cost-* headers).
  const costCreditsHeader = headers.get("x-talonic-cost-credits")
  if (costCreditsHeader === null) return null
  return {
    costCredits: parseIntHeader(costCreditsHeader, 0),
    costEur: parseFloatHeader(headers.get("x-talonic-cost-eur"), 0),
    balanceCredits: parseIntHeader(headers.get("x-talonic-balance-credits"), 0),
    cellsResolvedRegistry: parseIntHeader(headers.get("x-talonic-cells-resolved-registry"), 0),
    cellsResolvedAi: parseIntHeader(headers.get("x-talonic-cells-resolved-ai"), 0),
  }
}

function parseFloatHeader(value: string | null, fallback: number): number {
  if (value === null) return fallback
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function parseRateLimit(headers: Headers): RateLimitInfo | null {
  const limitHeader = headers.get("x-ratelimit-limit")
  const remainingHeader = headers.get("x-ratelimit-remaining")
  const resetHeader = headers.get("x-ratelimit-reset")
  // All-or-nothing: if none of the X-RateLimit-* headers are present,
  // the response came from a path with no rate limit configured (e.g.
  // enterprise tier). Return null so callers do not see misleading
  // sentinel zeros and conflate "no limit" with "limit hit".
  if (limitHeader === null && remainingHeader === null && resetHeader === null) {
    return null
  }
  const limit = parseIntHeader(limitHeader, 0)
  const remaining = parseIntHeader(remainingHeader, 0)
  const resetAt = parseResetHeader(resetHeader)
  return { limit, remaining, resetAt }
}

function parseResetHeader(value: string | null): Date {
  if (value === null) return new Date(0)
  const asInt = Number.parseInt(value, 10)
  if (String(asInt) === value && Number.isFinite(asInt)) {
    return new Date(asInt * 1000)
  }
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed
}

function parseIntHeader(value: string | null, fallback: number): number {
  if (value === null) return fallback
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

function computeBackoffMs(attempt: number, error: TalonicError): number {
  if (error.retryAfterSeconds !== undefined) return Math.ceil(error.retryAfterSeconds * 1000)
  // For rate-limit errors, respect the server-provided reset timestamp.
  if (error instanceof TalonicRateLimitError) {
    const waitMs = error.rateLimit.resetAt.getTime() - Date.now()
    if (waitMs > 0) return Math.min(waitMs + 100, MAX_RETRY_WAIT_SECONDS * 1000)
  }
  // Otherwise exponential backoff with jitter: 1s, 2s, 4s, capped at 16s.
  const base = Math.min(1000 * 2 ** attempt, MAX_BACKOFF_MS)
  const jitter = Math.random() * 250
  return base + jitter
}

function isAbortError(err: unknown): boolean {
  return (
    typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError"
  )
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
