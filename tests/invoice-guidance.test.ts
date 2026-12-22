import { sections as cli } from "../src/content/sections/cli"
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import { sections as overview } from "../src/content/sections/overview"
import { sections as api } from "../src/content/sections/api-surface"

const mirror = JSON.parse(readFileSync("docs/sections.json", "utf8"))

it("documents the bundled invoice example in the README and both installation guides", () => {
  const example = "examples/review-invoice.mjs"
  const manifest = JSON.parse(readFileSync("package.json", "utf8"))
  expect(manifest.files).toContain(example)
  const readme = readFileSync("README.md", "utf8")
  const install = overview.find((section) => section.slug === "install")!
  const copy = mirror.find((section: { slug: string }) => section.slug === "sdk-installation")
  const commands = ["complete", "pending", "missing"]
    .map((scenario) => `node node_modules/@talonic/node/${example} ${scenario}`)
    .join("\n")
  const upgrade = "npm install @talonic/node@latest"
  for (const command of [upgrade, commands, "npx @talonic/node@latest sample"]) {
    expect(readme).toContain(command)
    const block = install.content.find((item) => item.type === "code" && item.code === command)
    expect(block).toBeDefined()
    expect(copy.content).toContainEqual(block)
  }
})

it("keeps install and pending-result guidance in the SDK and the platform mirror", () => {
  for (const section of [...overview, ...api]) {
    if (!["introduction", "install", "quickstart", "extract"].includes(section.slug)) continue
    const slug = section.slug === "install" ? "sdk-installation" : "sdk-" + section.slug
    const copy = mirror.find((item: { slug: string }) => item.slug === slug)
    if (section.slug === "install") {
      for (const content of [section.content, copy.content]) {
        expect(JSON.stringify(content)).toContain("0.1.24 omits")
        expect(JSON.stringify(content)).toContain("0.1.27 or newer from npm")
      }
    }
    for (const block of section.content) {
      if (block.type !== "code" || !block.code.includes("await talonic.extract(")) continue
      expect(copy.content).toContainEqual(block)
      if (block.code.includes("result.data")) {
        expect(block.code).toMatch(
          /if \(result\.status === '(complete|processing)'\)[\s\S]*result\.data/,
        )
      }
    }
  }
})

it("keeps the public lookup and workspace commands consistent in both CLI guides", () => {
  const section = cli.find((s) => s.slug === "cli-usage")!
  const copy = mirror.find((s: { slug: string }) => s.slug === "sdk-cli-usage")
  expect(copy.content).toEqual(section.content)
  expect(copy.faq).toEqual(section.faq)
  for (const phrase of [
    "npx @talonic/node@latest sample",
    "PRP-21346",
    "https://mcp.talonic.com/sample",
  ]) {
    expect(JSON.stringify(copy.content)).toContain(phrase)
    expect(readFileSync("README.md", "utf8")).toContain(phrase)
  }
})
