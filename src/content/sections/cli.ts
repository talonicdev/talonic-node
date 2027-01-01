import type { RawSection } from "../types"

export const sections: RawSection[] = [
  {
    slug: "cli-usage",
    parentSlug: "cli",
    title: "CLI Usage",
    seoTitle: "Talonic CLI — Terminal Document Extraction for Node.js",
    description:
      "Use the Talonic Node.js CLI to verify a public MCP sample without an account, extract documents in a workspace and read JSON in scripts.",
    content: [
      {
        type: "code",
        language: "bash",
        title: "Check the public sample without a key",
        code: "npx @talonic/node@latest sample",
      },
      {
        type: "paragraph",
        text: "Which property is work order `WO-50480` for? Check the issue `FX-101839`, then property `PRP-21346`. The output gives all three source records and the fields connecting them. Compare them with the [public dataset](https://talonic.com/registry-sample.json) or [try another order in your browser](https://talonic.com/agents#sample).",
      },
      {
        type: "paragraph",
        text: "This command sends only a fixed, fictional lookup to [Talonic’s public MCP endpoint](https://mcp.talonic.com/sample). It uses no files or workspace credentials. Missing records, an unexpected dataset or a broken link cause a nonzero exit. The output shows a checked example on fictional records.",
      },
      {
        type: "paragraph",
        text: "For an installed CLI, run `talonic sample`. For your own documents, sign in, create an API key and configure your environment first. Live extraction may cost credits.",
      },
      {
        type: "code",
        language: "bash",
        title: "Basic usage",
        code: `# Extract structured data from a file with an inline schema
talonic extract ./invoice.pdf \\
  --schema='{"type":"object","properties":{"vendor_name":{"type":"string"},"total_amount":{"type":"number"}}}'

# Extract with a saved schema
talonic extract ./contract.pdf --schema-id=sch_abc123

# List schemas in your workspace
talonic schemas list

# List documents with paging and a status filter
talonic documents list --limit=20 --status=completed

# Show help and version
talonic --help
talonic --version`,
      },
      {
        type: "paragraph",
        text: "Workspace commands read `TALONIC_API_KEY` from the environment. `TALONIC_BASE_URL` configures the SDK base URL for those commands. The CLI has no `--api-key` flag. The sample ignores both settings.",
      },
      {
        type: "code",
        language: "bash",
        title: "Supported commands",
        code: `# Public sample
talonic sample

# Schemas
talonic schemas list                    # list all saved schemas
talonic schemas get sch_abc123          # get one schema by ID

# Documents
talonic documents list                  # list documents
talonic documents list --limit=10       # page size, 1 to 100 (alias: --per-page)
talonic documents list --limit=10 --cursor="$NEXT_CURSOR"  # continue from pagination.next_cursor
talonic documents list --status=error   # filter: pending | processing | completed | error
talonic documents get doc_abc123        # get one document by ID

# Extraction
talonic extract <file_path> [options]
#   --schema='<json>'        inline schema (full JSON Schema recommended)
#   --schema-id=<id>         use a saved schema
#   --instructions='<text>'  natural-language extraction guidance
#   --include-markdown       include OCR markdown in the response

# Environment
#   TALONIC_API_KEY   (workspace commands only)
#   TALONIC_BASE_URL  (optional)  override the API base URL`,
      },
      {
        type: "paragraph",
        text: "Workspace commands print the SDK response as JSON. List responses include `data` and `pagination`. Read document IDs with `jq '.data[].id'`. The sample prints the three verified records and their references.",
      },
      {
        type: "code",
        language: "bash",
        title: "Scripting with jq",
        code: `# Extract all document IDs
talonic documents list | jq '.data[].id'

# Filenames of completed documents
talonic documents list --status=completed | jq '.data[].filename'

# Run an extraction and keep only the structured fields
talonic extract ./invoice.pdf --schema-id=sch_abc123 | jq '.data'

# Check the remaining rate-limit budget on any call
talonic schemas list | jq '.rateLimit'

# Save a full extraction result to a file
talonic extract ./contract.pdf --schema-id=sch_abc123 > result.json`,
      },
      {
        type: "paragraph",
        text: "Workspace commands use the SDK retry policy. The sample makes a single request. If the service is busy, wait before asking again. Failures go to stderr and return a nonzero exit code.",
      },
      {
        type: "paragraph",
        text: "For schema creation, extraction listing, batch jobs, corrections or credit queries, use the SDK.",
      },
      {
        type: "callout",
        text: "Use a secret manager to supply `TALONIC_API_KEY` to workspace commands. Keep credentials out of shell history and source files.",
      },
    ],
    related: [
      { label: "Install", slug: "install" },
      { label: "Extract", slug: "extract" },
      { label: "Quick Start", slug: "quickstart" },
    ],
    faq: [
      {
        question: "Does the Talonic SDK include a CLI?",
        answer:
          "Yes. Use talonic sample for the public work order. The installed CLI also supports document extraction, document lookup and saved schemas.",
      },
      {
        question: "How do I set the API key for the CLI?",
        answer:
          "Supply TALONIC_API_KEY through the environment for workspace commands. The public sample requires no API key.",
      },
      {
        question: "Can I pipe CLI output to other tools?",
        answer:
          "Yes. Successful output is pretty-printed JSON on stdout, so you can pipe it into jq or any JSON-aware tool. List commands wrap results in a data array (use .data[].id in jq), and errors go to stderr as plain text, so stdout always contains clean parseable JSON.",
      },
      {
        question: "Does the CLI retry failed requests?",
        answer:
          "Workspace commands use the SDK retry policy. The public sample makes one request and returns an error if it cannot verify the result.",
      },
      {
        question: "Can I manage jobs, extractions, or credits from the CLI?",
        answer:
          "The CLI can extract a document, look up documents and saved schemas, and verify a public work order. For batch jobs, extraction queries, corrections, schema creation and credit balances use the SDK.",
      },
      {
        question: "What format should the --schema flag use?",
        answer:
          'Pass a JSON string. Full JSON Schema with type "object" and a properties map is recommended, matching the SDK guidance — the flat key-type shorthand is not yet reliably normalised server-side. Quote the value in single quotes so your shell passes the JSON through unmodified.',
      },
    ],
    mentions: ["CLI", "terminal", "talonic binary", "jq"],
  },
]
