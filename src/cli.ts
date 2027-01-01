/**
 * Talonic CLI entry point.
 *
 * Built as a separate bundle by tsup with a shebang banner so the
 * resulting `dist/cli.js` is directly executable.
 *
 * @internal
 */

import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { Talonic } from "./client.js"
import { TalonicError } from "./errors.js"
import type { ExtractParams, SchemaDefinition } from "./resources/extract.js"
import type { ListDocumentsParams } from "./resources/documents.js"
import { runSample } from "./sample.js"
import { VERSION } from "./version.js"

/**
 * Parsed positional arguments and flags from `process.argv.slice(2)`.
 *
 * @internal
 */
export interface ParsedArgs {
  positional: string[]
  flags: Record<string, string | boolean>
}

/**
 * Tiny zero-dependency argument parser. Recognises:
 *   --flag           (boolean true)
 *   --flag=value     (string value)
 *   --flag value     (string value, when the next token is not a flag)
 *   -h / -v          (short forms aliased in dispatch)
 *
 * Anything that does not start with `-` is treated as a positional.
 *
 * @internal
 */
export function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = []
  const flags: Record<string, string | boolean> = {}

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === undefined) continue

    if (arg.startsWith("--")) {
      const body = arg.slice(2)
      const eq = body.indexOf("=")
      if (eq > -1) {
        flags[body.slice(0, eq)] = body.slice(eq + 1)
      } else {
        const next = argv[i + 1]
        if (next !== undefined && !next.startsWith("-")) {
          flags[body] = next
          i++
        } else {
          flags[body] = true
        }
      }
    } else if (arg.startsWith("-") && arg.length === 2) {
      // Short flags like -h, -v
      flags[arg.slice(1)] = true
    } else {
      positional.push(arg)
    }
  }

  return { positional, flags }
}

const HELP_TEXT = `talonic - Official Talonic CLI

USAGE
  talonic <command> [options]

COMMANDS
  sample                                    Verify a fictional work order online (no key)
  schemas list                              List all saved schemas
  schemas get <id>                          Get a schema by ID
  documents list [--limit=N]                List one page of documents (N: 1 to 100)
                 [--cursor=<next_cursor>]   Continue from pagination.next_cursor
                 [--status=<status>]        --per-page=N is an alias of --limit
  documents get <id>                        Get a document by ID
  extract <file_path> [options]             Extract structured data from a document

OPTIONS
  -h, --help                                Show this help message
  -v, --version                             Show CLI version

EXTRACT OPTIONS
  --schema='<json>'                         Inline schema (any of the three formats)
  --schema-id=<id>                          Use a saved schema by ID
  --instructions='<text>'                   Natural-language extraction guidance
  --include-provenance                      Request field evidence
  --include-markdown                        Include OCR markdown in the response

ENVIRONMENT
  TALONIC_API_KEY    (workspace commands)   Your Talonic API key
  TALONIC_BASE_URL   (optional)             Override the API base URL

EXAMPLES
  talonic sample
  talonic schemas list
  talonic documents list --limit=10
  talonic extract ./invoice.pdf \\
    --schema='{"vendor_name":"string","total_amount":"number"}'
  talonic extract ./contract.pdf --schema-id=sch_abc123

DOCS
  https://github.com/talonicdev/talonic-node
`

/**
 * Parse a JSON string from the command line, with a clearer error than
 * raw `JSON.parse` for malformed input.
 *
 * @internal
 */
function parseJsonFlag(label: string, value: unknown): unknown {
  if (typeof value !== "string") {
    throw new Error(`--${label} requires a JSON string value`)
  }
  try {
    return JSON.parse(value)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`--${label} is not valid JSON: ${msg}`)
  }
}

/**
 * Read a page size flag. The API accepts 1 to 100.
 *
 * @internal
 */
function parsePageSizeFlag(label: string, raw: string | boolean | undefined): number | undefined {
  if (raw === undefined) return undefined
  const size = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : 0
  if (size < 1 || size > 100) {
    throw new Error(`--${label} requires a whole number from 1 to 100`)
  }
  return size
}

/**
 * Dispatch a parsed command line against a Talonic client.
 *
 * Exposed for integration testing; the real entry point wires this up
 * against `process.argv`, environment variables, and `console`.
 *
 * @internal
 */
export async function dispatch(
  talonic: Talonic,
  parsed: ParsedArgs,
  out: (line: string) => void = console.log,
): Promise<void> {
  const [resource, action, ...rest] = parsed.positional

  if (resource === "schemas" && action === "list") {
    out(JSON.stringify(await talonic.schemas.list(), null, 2))
    return
  }

  if (resource === "schemas" && action === "get") {
    const id = rest[0]
    if (!id) throw new Error("Usage: talonic schemas get <id>")
    out(JSON.stringify(await talonic.schemas.get(id), null, 2))
    return
  }

  if (resource === "documents" && action === "list") {
    const params: ListDocumentsParams = {}
    const limit = parsePageSizeFlag("limit", parsed.flags["limit"])
    if (limit !== undefined) params.limit = limit
    const perPage = parsePageSizeFlag("per-page", parsed.flags["per-page"])
    if (perPage !== undefined) params.per_page = perPage
    const cursor = parsed.flags["cursor"]
    if (cursor !== undefined) {
      // An empty cursor would start again at the first page.
      if (typeof cursor !== "string" || cursor.trim() === "") {
        throw new Error("--cursor requires a value: --cursor=<next_cursor>")
      }
      params.cursor = cursor
    }
    const status = parsed.flags["status"]
    if (typeof status === "string") {
      params.status = status as ListDocumentsParams["status"]
    }
    out(JSON.stringify(await talonic.documents.list(params), null, 2))
    return
  }

  if (resource === "documents" && action === "get") {
    const id = rest[0]
    if (!id) throw new Error("Usage: talonic documents get <id>")
    out(JSON.stringify(await talonic.documents.get(id), null, 2))
    return
  }

  if (resource === "extract") {
    const filePath = action // first positional after `extract`
    if (!filePath) {
      throw new Error("Usage: talonic extract <file_path> [options]")
    }

    const params: ExtractParams = { file_path: filePath }

    const schemaFlag = parsed.flags["schema"]
    if (schemaFlag !== undefined) {
      params.schema = parseJsonFlag("schema", schemaFlag) as SchemaDefinition
    }

    const schemaId = parsed.flags["schema-id"]
    if (typeof schemaId === "string") params.schema_id = schemaId

    const instructions = parsed.flags["instructions"]
    if (typeof instructions === "string") params.instructions = instructions

    if (parsed.flags["include-provenance"] === true) params.include_provenance = true
    if (parsed.flags["include-markdown"] === true) params.include_markdown = true

    out(JSON.stringify(await talonic.extract(params), null, 2))
    return
  }

  throw new Error(
    `Unknown command: ${parsed.positional.join(" ") || "(none)"}\nRun \`talonic --help\` for usage.`,
  )
}

/**
 * Bind argv and the environment to a real Talonic client and run.
 *
 * @internal
 */
export async function run(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
  out: (line: string) => void = console.log,
  err: (line: string) => void = console.error,
): Promise<number> {
  const parsed = parseArgs(argv)

  if (parsed.flags["version"] === true || parsed.flags["v"] === true) {
    out(VERSION)
    return 0
  }

  if (
    parsed.flags["help"] === true ||
    parsed.flags["h"] === true ||
    parsed.positional.length === 0
  ) {
    out(HELP_TEXT)
    return 0
  }

  if (parsed.positional[0] === "sample") {
    if (argv.length !== 1) {
      err("Usage: talonic sample")
      return 1
    }
    return runSample(out, err)
  }

  const apiKey = env["TALONIC_API_KEY"]
  if (!apiKey) {
    err("Error: TALONIC_API_KEY environment variable is required.")
    err("Get a key at https://app.talonic.com and try again.")
    return 1
  }

  const baseUrl = env["TALONIC_BASE_URL"]
  const talonic = new Talonic({
    apiKey,
    ...(baseUrl ? { baseUrl } : {}),
  })

  try {
    await dispatch(talonic, parsed, out)
    return 0
  } catch (e) {
    if (e instanceof TalonicError) {
      err(`Error: ${e.message}`)
      err(`  code: ${e.code}`)
      err(`  status: ${e.status}`)
      if (e.requestId) err(`  request-id: ${e.requestId}`)
      return 1
    }
    err(`Error: ${e instanceof Error ? e.message : String(e)}`)
    return 1
  }
}

/**
 * True when this module is the process entry point.
 *
 * `process.argv[1]` is the path the OS handed to `node` (often a symlink
 * inside `node_modules/.bin/`), while `import.meta.url` reflects the
 * resolved module URL. Comparing the two as strings is brittle: when
 * launched via the npm-managed bin symlink they disagree, and the guard
 * incorrectly returns `false`, leaving the CLI silent.
 *
 * Resolving both sides with `realpathSync` makes the comparison robust
 * against symlinks while still preventing auto-run when the module is
 * imported (e.g. from tests).
 *
 * @internal
 */
function isDirectInvocation(): boolean {
  if (!process.argv[1]) return false
  try {
    const argvPath = realpathSync(process.argv[1])
    const metaPath = realpathSync(fileURLToPath(import.meta.url))
    return argvPath === metaPath
  } catch {
    return false
  }
}

// Auto-run when invoked as a binary. The shebang plus this guard ensure
// the CLI runs when called directly (including via the npm bin symlink)
// but not when imported.
if (isDirectInvocation()) {
  run().then((code) => process.exit(code))
}
