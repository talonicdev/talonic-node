# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Page through documents in the CLI with `talonic documents list --limit=N --cursor=<next_cursor>`. `--per-page` still works as an alias of `--limit`. Invalid page sizes and empty cursors fail before a request is sent.
- Send a test event to a registered webhook with `webhooks.test()` and read receipts with `webhooks.deliveries()` and `webhooks.delivery()`. Each test needs an `idempotency_key`, which every retry repeats. These candidate routes require a matching API server.

### Fixed

- Send `per_page` as `limit` when listing documents, extractions and jobs, so the requested page size takes effect. Different `limit` and `per_page` values, or `cursor` together with `page`, throw `invalid_pagination` before a request is sent.
- Read `retry_after_seconds` from any error body when the `Retry-After` header is missing or unreadable. A daily limit is raised immediately with its wait in `retryAfterSeconds`.
- Honor `Retry-After` on rate limits and server errors. For waits over 60 seconds, surface the delay immediately. A far-future rate reset also stops automatic retries.
- Stop repeating unkeyed extractions after timeouts, lost responses and server errors. Supply `idempotency_key` on the first request to retry the same work safely.

## [0.1.28] - 2026-12-22

### Added

- Verify a fictional work order against the public MCP sample with `talonic sample`. The command needs no workspace credentials or files.

### Changed

- The install guide shows how to upgrade from version 0.1.24 with npm.

## [0.1.27] - 2026-12-21

### Changed

- The install guide shows how to run all three invoice examples from the installed package.

## [0.1.26] - 2026-12-21

The [GitHub release](https://github.com/talonicdev/talonic-node/releases/tag/v0.1.26) includes the installable archive and its checksum.

### Added

- Review a fictional invoice offline, check whether the installed SDK requests evidence and handle a missing page or pending result.
- Read a stored extraction with `extractions.get(id, { request_id })`. Results expose confidence basis, schema and result links.
- A keyed extraction waits for the server delay on `idempotency_request_in_progress` or `idempotency_unavailable` within the configured retry budget.

## [0.1.25] - 2026-12-01

### Fixed

- `extractions.patch()` sends the flat `{ field: value }` map the API reads. It used to send `{ corrections: [...], propagate }`, which the API stored as a field literally called `corrections`, so no value was corrected. Pass `{ vendor_name: "Acme Ltd." }`; the older list form is still accepted and flattened (`reason` and `propagate` were never read by the API and are dropped). An empty set of corrections is rejected before a request is made.
- `documents.filter()` is typed as the API answers: the matches are in `data` (each with `field_values`), next to `total` and `links`. The previous types named `documents` and `fieldValues`, which were always `undefined` at run time.
- Docs (`docs/sections.json` and `src/content/sections/*`) describe both calls as they work.

### Changed

- The package is published through npm trusted publishing (OIDC) with provenance; the long-lived token it used expired in August, which is why 0.1.25 was never released then.

- Documentation quality pass across both docs surfaces (`docs/sections.json`, which feeds talonic.com/docs/sdk, and `src/content/sections/*`), addressing the 2026-08-29 site audit:
  - Six rendered sections that were bare code blocks (`sdk-quickstart`, `sdk-configuration`, `sdk-documents`, `sdk-extractions`, `sdk-schemas`, `sdk-jobs`) now carry full prose, response-shape examples, FAQs, and callouts.
  - All 10 cross-domain `related[]` links that 404ed as `/docs/sdk/<slug>` removed or repointed to real SDK slugs; cross-repo pointers now live in prose as full URLs.
  - `seoTitle` values lengthened to 50–60 chars and `description` values to 150–160 chars, unique per page.
  - CLI docs corrected to the actual command surface (`extract`, `schemas list/get`, `documents list/get`); previously documented commands such as `jobs create`, `extractions data --format=csv`, and `credits balance` do not exist in the binary.
  - Extract/quickstart examples switched from the flat key-type schema shorthand to full JSON Schema, matching the server-side normaliser limitation tracked in Known Issues.
  - `credits` section added to the SDK nav (was unreachable) and its dangling `errors` related link repointed to `error-classes`.

## [0.1.15] - 2026-05-08

### Changed

- Prettier re-run on `src/content/sections/known-issues.ts` after the 0.1.14 `is_not_empty` doc update. Formatting-only.

## [0.1.14] - 2026-05-08

### Changed

- README and `docs/sections.json` `is_not_empty` copy refreshed. The operator is no longer described as "currently underreports"; it checks the materialized values index, which the upstream API updates within seconds of extraction completing via the `DOCUMENT_RESOLVED` event. For batch-mode documents, results reflect data after the batch poll cycle applies.

## [0.1.13] - 2026-05-08

### Changed

- README MCP cross-reference reframed around the Claude.ai OAuth connector at `https://mcp.talonic.com/mcp` as the primary install path. Local stdio (`npx -y @talonic/mcp@latest` with `TALONIC_API_KEY`) is kept as the path for IDE clients (Claude Desktop, Cursor, Cline, Continue, Cowork).

## [0.1.12] - 2026-05-07

### Changed

- `docs/sections.json` enriched with code examples; per-page content expanded to at least 4 paragraphs with a 6000+ character target on the high-traffic SDK pages. Improves SEO surface and gives the website's auto-generated docs more substance.

## [0.1.11] - 2026-05-07

### Changed

- `docs/sections.json` enrichment pass: every SDK doc section has at least four paragraphs. Foundation for the further expansion in 0.1.12.

## [0.1.10] - 2026-05-07

### Added

- **`CostInfo` and per-call cost on `WithRateLimit<T>`.** The Talonic API now sets `X-Talonic-Cost-Credits`, `X-Talonic-Cost-EUR`, `X-Talonic-Balance-Credits`, `X-Talonic-Cells-Resolved-Registry`, and `X-Talonic-Cells-Resolved-AI` on extract responses. The transport now parses these headers and exposes them as `result.cost: CostInfo | null`. `null` for every endpoint that is not extract.
- **`Credits` resource and `talonic.credits.getBalance()`.** Calls `GET /v1/credits/balance` and returns the enriched balance (credits, EUR, 30-day burn rate, projected runway days, tier, next reset). New `EnhancedBalance` interface exported from the package.

### Changed

- README "API surface" surfaces `talonic.credits.getBalance()` and the `result.cost` field; the corresponding `api-surface` content section is updated.

## [0.1.9] - 2026-05-07

### Added

- **`DocumentTriage` interface and tightened `Document.triage` typing.** The `triage` field on `Document` was previously typed as `Record<string, unknown>`, which compiled but gave callers no help. It is now `DocumentTriage | null` with named fields (`sensitivity`, `department`, `jurisdiction`, `pii_detected`, `pii_categories`, `regulated_data`, `confidentiality_marking`) and per-field nullability that mirrors the API response. `null` indicates the document has not been classified yet.

### Changed

- `Document.mime_type` is now `string | null` to reflect the nullable database column.

## [0.1.8] - 2026-05-07

### Changed

- **`WithRateLimit<T>.rateLimit` is now nullable.** When the response carries no `X-RateLimit-*` headers (e.g. enterprise / unlimited tier, or any path that does not run through the rate-limit interceptor), the SDK returns `rateLimit: null` instead of a sentinel `{limit: 0, remaining: 0, resetAt: 1970-01-01}` object. Breaking change at the type level: consumers reading `result.rateLimit.limit` will get a TypeScript error and need to handle the null case explicitly. The previous sentinel silently conflated "no limit configured" with "limit hit" with "headers missing"; treating the absence as a real value was a footgun this fix removes. `TalonicRateLimitError.rateLimit` stays non-null since a 429 always carries headers in practice; if any do not, the error class falls back to the sentinel internally so consumers reading `err.rateLimit.resetAt` are not affected.

### Fixed

- Pre-existing prettier drift across 13 content/resource files cleaned up alongside the rate-limit fix.

## [0.1.7] - 2026-05-02

### Added

- **`WithRateLimit<T>` wrapper on every resource method.** Every successful response now includes a `rateLimit` block (`{ limit, remaining, resetAt }`) parsed from the `X-RateLimit-*` response headers. `talonic.extract()`, `talonic.documents.list()`, `talonic.schemas.list()`, etc. all return `WithRateLimit<T>` instead of `T`.
- **`autoPopulateRequired` guardrail in `extract()`.** When you pass a JSON Schema with `properties` but no `required` array, the SDK auto-fills `required` with the property keys before sending. Prevents the silent-empty-data footgun where the API returns `null` and confidence 0 for fields that were not explicitly required.
- New `TalonicRateLimitError` class with a typed `rateLimit` field for use after retries are exhausted on 429.

### Known issues

- The `rateLimit` values currently come back as sentinel zeros (`{limit: 0, remaining: 0, resetAt: 1970-01-01T00:00:00.000Z}`). Either the API is not emitting `X-RateLimit-*` headers or the transport layer is not parsing them. The wrapper is shipped; the values are not yet meaningful. Tracked for a fix.

## [0.1.6] - 2026-05-02

### Changed

- `src/version.ts` derives the version from `package.json` at build time instead of being hardcoded. The status line in the README no longer carries a pinned version number.

### Fixed

- Platform docs sync workflow: the dispatch step now uses the correct version output.

## [0.1.5] - 2026-05-02

### Added

- `docs/sections.json` and a platform docs sync pipeline. Every change in `src/content/sections/` flows automatically into the website at publish time, becoming SEO-friendly doc pages.

### Fixed

- Strict null-check warning in `src/content/helpers.ts`.

## [0.1.4] - 2026-05-01

### Added

- **`/content` export** from `package.json`. The SDK now ships a structured docs payload (`overview`, `cli`, `configuration`, `errors`, `known-issues`, `api-surface`) consumable by the website's docs build. Docs in code, single source of truth.
- Publish workflow that triggers `update-docs.yml` on the website repo on every npm release, so the website's `package-lock.json` stays in sync with whatever's on npm.

## [0.1.3] - 2026-04-30

### Changed

- `documents.filter()` no longer pre-resolves field names locally via `/v1/fields?search=`. Canonical names like `"vendor.name"` or `"policy.0_coverage_type"` are now passed directly to the API, which resolves them server-side. This removes a redundant network roundtrip per filter call and stops the SDK from short-circuiting valid names that the API can resolve. Calls that previously failed with a local `field_not_found` now reach the API and surface its `VALIDATION_ERROR` response with `request_id` and `message`.
- The `Documents` resource constructor no longer takes a `Fields` dependency.

### Added

- `Schema.short_id` field. The API now returns a human-readable identifier (`"SCH-XXXXXXXX"`) alongside the UUID. Both forms are accepted on `/v1/schemas/:id` reads.

### Removed

- The local field-name resolution loop, including the `UUID_REGEX` shortcut and the in-flight resolution cache. With server-side resolution, none of this is needed.

## [0.1.2] - 2026-04-29

### Fixed

- CLI bin (`talonic`) no longer exits silently when invoked through the npm-managed `node_modules/.bin/` symlink (the way every end user invokes it, including via `npx`). The auto-run guard previously compared `import.meta.url` to `file://${process.argv[1]}` as strings; on macOS those two strings disagree when the binary is reached via a symlink, so `run()` never executed and the process exited with code 0 and no output. The guard now resolves both sides with `fs.realpathSync` before comparing, so symlink and direct invocations both work.

### Added

- Regression test (`tests/cli-symlink.test.ts`) that spawns the bundled CLI through a symlink and asserts `--version` prints `VERSION`. Catches future regressions of the auto-run guard before publish.

## [Unreleased prior to 0.1.2]

### Added

- Project skeleton: TypeScript strict mode, `tsup` dual ESM and CJS build, Vitest test runner, GitHub Actions CI matrix on Node 18, 20, 22.
- Prettier and EditorConfig for consistent formatting.
- MIT license.
- `npm run check:spec` script that verifies every SDK call site against the official Talonic OpenAPI spec (`@talonic/docs/openapi.json`). Wired into CI as a separate step. Catches drift like the `/search` vs `/v1/search` and `/filter/documents` vs `/v1/documents/filter` mismatches we hit during v0.1 development.

### Removed

- Internal `talonic-api-reference.md` reference file. The OpenAPI spec shipped via `@talonic/docs` is now the single source of truth.
