import type { FieldEvidence, CompletedExtraction } from "./extract.js"
import { TalonicError } from "../errors.js"
import type { Transport } from "../transport.js"
import type { WithRateLimit } from "../types.js"
import { listQuery, type Pagination } from "./pagination.js"

/**
 * The result of applying a schema to a document.
 *
 * Different fields are populated depending on whether the extraction
 * is returned in a list (compact) or fetched individually (full).
 * All non-essential fields are optional.
 *
 * @public
 */
export interface Extraction {
  /** Repeated fields preserve row order, including empty slots. */
  provenance?: Record<string, FieldEvidence | (FieldEvidence | null)[]>
  id: string
  document_id?: string
  request_id?: string
  cached?: boolean
  document?: CompletedExtraction["document"]
  schema?: CompletedExtraction["schema"]
  schema_results?: Array<{ request_id: string; created_at: string; link: string }>
  normalized_dates?: Record<string, string | Array<string | null>>
  document_filename?: string
  schema_id?: string
  status: string
  /** Compact list responses include a flat `confidence_overall` number. */
  confidence_overall?: number
  /** Full extraction responses include the per-field confidence shape. */
  confidence?: CompletedExtraction["confidence"]
  data?: Record<string, unknown>
  metadata?: {
    pages?: number
    language?: string
    document_type?: string
    processing_time_ms?: number
  }
  created_at: string | null
  links?: Record<string, string>
}

/**
 * Paginated list of extractions.
 *
 * @public
 */
export interface ExtractionList {
  data: Extraction[]
  pagination: Pagination
}

/**
 * Filter and pagination options for listing extractions.
 *
 * Uses cursor-based pagination per the OpenAPI spec. Each call fetches one
 * page. `per_page` is sent as `limit`. Different `limit` and `per_page`
 * values, or `cursor` together with `page`, throw `invalid_pagination`.
 *
 * @public
 */
export interface ListExtractionsParams {
  document_id?: string
  schema_id?: string
  status?: "complete" | "processing" | "failed"
  /** Cursor token from a previous response's `pagination.next_cursor`. */
  cursor?: string
  /** Page size, 1 to 100. */
  limit?: number
  /** Sort order. */
  order?: string
  /** @deprecated Use `cursor` + `limit` instead. Page numbers start at 1. */
  page?: number
  /** @deprecated Use `limit` instead. */
  per_page?: number
}

/**
 * Corrections for `talonic.extractions.patch()`: a flat map of field name
 * to corrected value, exactly what the API reads.
 *
 * @example
 * ```ts
 * await talonic.extractions.patch(id, { vendor_name: "Acme Ltd.", total_amount: 14500 })
 * ```
 *
 * @public
 */
export type ExtractionCorrections = Record<string, unknown>

/**
 * The list form accepted before 0.1.25. Still accepted and flattened to
 * the field → value map; `reason` and `propagate` were never read by the
 * API and are dropped.
 *
 * @deprecated Pass a flat `{ field: value }` map instead.
 * @public
 */
export interface LegacyPatchExtractionParams {
  corrections: Array<{
    field: string
    value: unknown
    reason?: string
  }>
  propagate?: "this_document_only" | "all_similar"
}

/**
 * Argument of `talonic.extractions.patch()`.
 *
 * @public
 */
export type PatchExtractionParams = ExtractionCorrections | LegacyPatchExtractionParams

type LegacyCorrection = { field: string; value: unknown }

function isLegacyCorrectionList(value: unknown): value is LegacyCorrection[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item !== null &&
        typeof item === "object" &&
        typeof (item as { field?: unknown }).field === "string" &&
        "value" in item,
    )
  )
}

/**
 * Build the PATCH body: `{ field: value }`.
 *
 * The API stores every top-level key as a field, so the older
 * `{ corrections: [...] }` wrapper must never reach the wire: it was
 * saved as a field literally called "corrections".
 *
 * @internal
 */
function correctionsBody(params: PatchExtractionParams): Record<string, unknown> {
  const list = (params as { corrections?: unknown }).corrections
  const body: Record<string, unknown> = {}
  if (isLegacyCorrectionList(list)) {
    for (const item of list) body[item.field] = item.value
  } else {
    Object.assign(body, params)
  }
  if (Object.keys(body).length === 0) {
    throw new TalonicError({
      code: "missing_corrections",
      message: "patch requires at least one correction: pass { field_name: corrected_value }",
      status: 0,
      retryable: false,
    })
  }
  return body
}

/**
 * Permissive shape for the patch response, since the API documentation
 * does not lock down the full structure.
 *
 * @public
 */
export interface PatchExtractionResult {
  id?: string
  [key: string]: unknown
}

/**
 * Extractions resource. Accessed via `talonic.extractions`.
 *
 * @public
 */
export class Extractions {
  /** @internal */
  readonly #transport: Transport

  /** @internal */
  constructor(transport: Transport) {
    this.#transport = transport
  }

  /** List extractions with optional filters. */
  async list(params?: ListExtractionsParams): Promise<WithRateLimit<ExtractionList>> {
    const result = await this.#transport.request<ExtractionList>({
      method: "GET",
      path: "/v1/extractions",
      query: listQuery(params),
    })
    return result.data
  }

  /** Get the full extraction result including data, confidence, and metadata. */
  async get(
    id: string,
    options?: { include_provenance?: boolean; request_id?: string },
  ): Promise<WithRateLimit<Extraction>> {
    if (options?.request_id !== undefined && !options.request_id.trim()) {
      throw new TalonicError({
        code: "invalid_request_id",
        message: "request_id must not be blank",
        status: 0,
        retryable: false,
      })
    }
    const result = await this.#transport.request<Extraction>({
      method: "GET",
      path: `/v1/extractions/${encodeURIComponent(id)}`,
      query: {
        include_provenance: options?.include_provenance || undefined,
        request_id: options?.request_id,
      },
    })
    return result.data
  }

  /**
   * Get just the extracted data, without metadata. Returns parsed JSON
   * by default, or a CSV string when `{ format: "csv" }` is passed.
   */
  async getData(
    id: string,
    options?: { format?: "json" },
  ): Promise<WithRateLimit<Record<string, unknown>>>
  async getData(id: string, options: { format: "csv" }): Promise<string>
  async getData(
    id: string,
    options?: { format?: "json" | "csv" },
  ): Promise<WithRateLimit<Record<string, unknown>> | string> {
    const result = await this.#transport.request<Record<string, unknown> | string>({
      method: "GET",
      path: `/v1/extractions/${encodeURIComponent(id)}/data`,
      query: options as Record<string, string | number | boolean | undefined> | undefined,
    })
    return result.data
  }

  /**
   * Correct extracted values: pass a flat map of field name to corrected
   * value. Corrected fields are locked at confidence 1.0. Fields the
   * platform withholds (reviewed, or waiting for approval) come back in
   * `cells_skipped`.
   *
   * @example
   * ```ts
   * await talonic.extractions.patch(id, { vendor_name: "Acme Ltd." })
   * ```
   */
  async patch(
    id: string,
    params: PatchExtractionParams,
  ): Promise<WithRateLimit<PatchExtractionResult>> {
    const result = await this.#transport.request<PatchExtractionResult>({
      method: "PATCH",
      path: `/v1/extractions/${encodeURIComponent(id)}/data`,
      body: correctionsBody(params),
    })
    return result.data
  }
}
