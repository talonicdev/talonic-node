import { TalonicError } from "../errors.js"

/** @internal */
interface PageParams {
  cursor?: string
  limit?: number
  page?: number
  per_page?: number
}

/**
 * Build the query for a paged list. `per_page` is sent as `limit`, the only
 * page size the API reads. Filters, order and the opaque cursor pass through
 * unchanged. The API validates the ranges.
 *
 * @internal
 */
export function listQuery(
  params: PageParams | undefined,
): Record<string, string | number | undefined> | undefined {
  if (!params) return undefined
  const { per_page, ...query } = params
  // Untyped callers may pass null, which the transport also drops.
  const limit = query.limit ?? undefined
  const alias = per_page ?? undefined
  if (limit !== undefined && alias !== undefined && limit !== alias) {
    throw invalidPagination("`limit` and `per_page` differ. Pass only `limit`.")
  }
  if ((query.cursor ?? undefined) !== undefined && (query.page ?? undefined) !== undefined) {
    throw invalidPagination("`cursor` and `page` cannot be combined. Pass only `cursor`.")
  }
  return { ...query, limit: limit ?? alias }
}

function invalidPagination(message: string): TalonicError {
  return new TalonicError({ code: "invalid_pagination", message, status: 0, retryable: false })
}

/**
 * Cursor-based pagination envelope returned by list endpoints.
 *
 * Mirrors the production API response shape:
 * `{ total, limit, has_more, next_cursor }`. To page forward, pass
 * `next_cursor` as the `cursor` query parameter on the next request.
 *
 * @public
 */
export interface Pagination {
  /** Total number of items across all pages. */
  total: number
  /** Maximum number of items returned per page. */
  limit: number
  /** Whether more items are available beyond this page. */
  has_more: boolean
  /** Cursor token for the next page, or null if there are no more pages. */
  next_cursor: string | null
}
