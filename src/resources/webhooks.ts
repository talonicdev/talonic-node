import { TalonicError } from "../errors.js"
import type { Transport } from "../transport.js"
import type { WithRateLimit } from "../types.js"

/**
 * Outcome of a webhook delivery. `unknown` means the endpoint may have
 * received the event. Read the receipt again before starting another test.
 *
 * @public
 */
export type WebhookDeliveryStatus = "pending" | "unknown" | "failed" | "delivered"

/**
 * Receipt for one webhook delivery. It carries neither the destination URL
 * nor the event payload.
 *
 * @public
 */
export interface WebhookReceipt {
  /** `dlv_` followed by 16 lowercase hex characters. */
  delivery_id: string
  webhook_id: string
  /** Event name, `webhook.test` for a test delivery. */
  event: string
  is_test: boolean
  status: WebhookDeliveryStatus
  /** Status returned by the endpoint, or null when none was recorded. */
  http_status: number | null
  failure_reason: string | null
  attempts: number
  /** ISO 8601 timestamp. */
  created_at: string
  /** ISO 8601 timestamp, or null when delivery is not confirmed. */
  delivered_at: string | null
  links: { self: string }
}

/**
 * One page of delivery receipts. This envelope has no `total`.
 *
 * @public
 */
export interface WebhookReceiptList {
  data: WebhookReceipt[]
  pagination: {
    limit: number
    has_more: boolean
    /** Pass as `cursor` to read the next page. Null on the last page. */
    next_cursor: string | null
  }
}

/** Paging options for `webhooks.deliveries()`. @public */
export interface ListWebhookDeliveriesParams {
  /** Page size, 1 to 100. The API defaults to 20. */
  limit?: number
  /** Opaque token from a previous response's `pagination.next_cursor`. */
  cursor?: string
}

/** Options for `webhooks.test()`. @public */
export interface TestWebhookParams {
  /**
   * Identifies this test. Reuse the same key for every retry of it. Accepts 1
   * to 64 visible ASCII characters without spaces.
   */
  idempotency_key: string
}

/**
 * Webhooks resource. Accessed via `talonic.webhooks`.
 *
 * These are candidate routes and need an API server that supports them.
 *
 * @public
 */
export class Webhooks {
  /** @internal */
  readonly #transport: Transport

  /** @internal */
  constructor(transport: Transport) {
    this.#transport = transport
  }

  /**
   * Send a `webhook.test` event to the registered URL of an active webhook.
   * Needs the events write scope and the integrations permission. A workspace
   * can send 5 tests per 10 minutes.
   *
   * Automatic retries repeat the same key. If the call still fails, call again
   * with that key. A new key can send a second event.
   */
  async test(id: string, params: TestWebhookParams): Promise<WithRateLimit<WebhookReceipt>> {
    const result = await this.#transport.request<WebhookReceipt>({
      method: "POST",
      path: `/v1/webhooks/${checkWebhookId(id)}/test`,
      headers: { "Idempotency-Key": checkTestKey(params?.idempotency_key) },
    })
    // The server may have accepted the send even if an intermediary lost or rewrote its answer.
    if (!isTestReceipt(result.data, id)) {
      throw new TalonicError({
        status: result.status,
        code: "webhook_test_unconfirmed",
        message: "The test may have been sent, but its receipt could not be confirmed. Reuse the same idempotency key.",
        retryable: false,
        requestId: result.requestId,
      })
    }
    return result.data
  }

  /** List one page of delivery receipts. Needs the events read scope. */
  async deliveries(
    id: string,
    params: ListWebhookDeliveriesParams = {},
  ): Promise<WithRateLimit<WebhookReceiptList>> {
    const result = await this.#transport.request<WebhookReceiptList>({
      method: "GET",
      path: `/v1/webhooks/${checkWebhookId(id)}/deliveries`,
      query: deliveriesQuery(params),
    })
    return result.data
  }

  /** Read one delivery receipt. Needs the events read scope. */
  async delivery(id: string, deliveryId: string): Promise<WithRateLimit<WebhookReceipt>> {
    const result = await this.#transport.request<WebhookReceipt>({
      method: "GET",
      path: `/v1/webhooks/${checkWebhookId(id)}/deliveries/${checkDeliveryId(deliveryId)}`,
    })
    return result.data
  }
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const DELIVERY_ID = /^dlv_[0-9a-f]{16}$/
// HTTP trims outer whitespace, which would make two different keys identical.
const TEST_KEY = /^[\x21-\x7e]{1,64}$/

function isTestReceipt(value: WebhookReceipt | null | undefined, id: string): boolean {
  if (!value || typeof value !== "object") return false
  const { webhook_id, delivery_id, http_status, delivered_at, created_at, status, attempts } = value
  return (
    typeof webhook_id === "string" && webhook_id.toLowerCase() === id.toLowerCase() &&
    typeof delivery_id === "string" && DELIVERY_ID.test(delivery_id) &&
    value.event === "webhook.test" && value.is_test === true &&
    ["pending", "unknown", "failed", "delivered"].includes(status) &&
    Number.isSafeInteger(attempts) && attempts >= 0 &&
    (http_status === null || (Number.isInteger(http_status) && http_status >= 100 && http_status <= 599)) &&
    (value.failure_reason === null || typeof value.failure_reason === "string") &&
    typeof created_at === "string" && Number.isFinite(Date.parse(created_at)) &&
    (delivered_at === null ? status !== "delivered" : typeof delivered_at === "string" && Number.isFinite(Date.parse(delivered_at))) &&
    value.links?.self === `/v1/webhooks/${webhook_id}/deliveries/${delivery_id}`
  )
}

// The ID patterns contain no path or query delimiters, so a checked ID is one path segment.
function checkWebhookId(id: unknown): string {
  if (typeof id === "string" && UUID.test(id)) return id
  throw invalid("invalid_webhook_id", "Webhook ID must be a UUID.")
}

function checkDeliveryId(id: unknown): string {
  if (typeof id === "string" && DELIVERY_ID.test(id)) return id
  throw invalid(
    "invalid_delivery_id",
    "Delivery ID must be `dlv_` followed by 16 lowercase hex characters.",
  )
}

function checkTestKey(key: unknown): string {
  if (typeof key === "string" && TEST_KEY.test(key)) return key
  throw invalid(
    "invalid_idempotency_key",
    "`idempotency_key` must be 1 to 64 visible ASCII characters without spaces.",
  )
}

function deliveriesQuery(params: ListWebhookDeliveriesParams): Record<string, string | number> {
  // Untyped callers may pass null, which means the option is absent.
  const limit = params?.limit ?? undefined
  const cursor = params?.cursor ?? undefined
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100)) {
    throw invalid("invalid_pagination", "`limit` must be an integer from 1 to 100.")
  }
  if (cursor !== undefined && (typeof cursor !== "string" || cursor.trim() === "")) {
    throw invalid("invalid_pagination", "`cursor` must be a nonempty string.")
  }
  return {
    ...(limit !== undefined ? { limit } : {}),
    ...(cursor !== undefined ? { cursor } : {}),
  }
}

function invalid(code: string, message: string): TalonicError {
  return new TalonicError({ code, message, status: 0, retryable: false })
}
