import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import { sections as overview } from "../src/content/sections/overview"
import { sections as api } from "../src/content/sections/api-surface"

const mirror = JSON.parse(readFileSync("docs/sections.json", "utf8"))

it("keeps install and pending-result guidance in the SDK and the platform mirror", () => {
  for (const section of [...overview, ...api]) {
    if (!["introduction", "install", "quickstart", "extract"].includes(section.slug)) continue
    const slug = section.slug === "install" ? "sdk-installation" : "sdk-" + section.slug
    const copy = mirror.find((item: { slug: string }) => item.slug === slug)
    if (section.slug === "install") {
      for (const content of [section.content, copy.content]) {
        expect(JSON.stringify(content)).toContain("0.1.24 omits")
        expect(JSON.stringify(content)).toContain("0.1.25 GitHub release")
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
