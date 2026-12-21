import { expect, it } from "vitest"
import { readReleaseVersion, selectVersion } from "../scripts/release-version.mjs"

const head = "1".repeat(40)
const refs = (tags: string[]) =>
  [`${head}\trefs/heads/main`, ...tags.map((tag) => `${head}\trefs/tags/v${tag}`)].join("\n")
const registry = (latest: string, ...other: string[]) => ({
  versions: [latest, ...other],
  "dist-tags": { latest },
})

it.each([
  ["0.1.25", "0.1.24", ["0.1.25"], "0.1.26"],
  ["0.1.24", "0.1.24", ["0.1.24"], "0.1.25"],
  ["0.1.24", "0.1.24", [], "0.1.25"],
  ["0.1.26", "0.1.24", ["0.1.25"], "0.1.26"],
  ["0.2.0", "0.1.24", ["0.1.25"], "0.2.0"],
  ["0.1.9", "0.1.9", [], "0.1.10"],
] as const)(
  "selects an unused release for %s with npm %s and Git %j",
  (current, latest, tags, expected) => {
    expect(selectVersion(current, registry(latest), refs([...tags]), head)).toBe(expected)
  },
)

it("respects versions no longer marked latest", () => {
  expect(selectVersion("0.1.25", registry("0.1.24", "0.1.25"), refs([]), head)).toBe("0.1.26")
})

it("stops on a second collision, an older checkout or uncertain data", () => {
  const npm = registry("0.1.24")
  expect(() => selectVersion("0.1.24", npm, refs(["0.1.25"]), head)).toThrow("already reserved")
  expect(() => selectVersion("0.1.8", npm, refs([]), head)).toThrow("later release")
  expect(() => selectVersion("0.1.25", npm, refs([]), "2".repeat(40))).toThrow("main")
  expect(() => selectVersion("0.1.25", npm, "", head)).toThrow("remote ref")
  expect(() => selectVersion("0.1.25", {}, refs([]), head)).toThrow("npm")
})

it("accepts one npm 12 result and rejects ambiguous or invalid version histories", () => {
  const pkg = { name: "@talonic/node", version: "0.1.25" }
  const lock = { version: pkg.version, packages: { "": pkg } }
  const lookup = (result: unknown) =>
    readReleaseVersion(
      (command: string, args: string[]) => {
        if (command === "npm") return JSON.stringify(result)
        return args[0] === "ls-remote" ? refs(["0.1.25"]) : head
      },
      pkg,
      lock,
      false,
    )
  const valid = registry("0.1.24")
  expect(lookup([valid])).toBe("0.1.26")
  expect(lookup(valid)).toBe("0.1.26")
  for (const invalid of [[], [valid, valid], [null], [[valid]], [{ versions: [] }]]) {
    expect(() => lookup(invalid)).toThrow(/npm/)
  }
})

it("propagates registry and Git failures and rechecks the final version", () => {
  const pkg = { name: "@talonic/node", version: "0.1.25" }
  const lock = { version: pkg.version, packages: { "": pkg } }
  const run = (command: string, args: string[]) => {
    if (command === "npm") return JSON.stringify(registry("0.1.24"))
    return args[0] === "ls-remote" ? refs(["0.1.25"]) : head
  }
  expect(() => readReleaseVersion(run, pkg, lock, true)).toThrow("no longer available")
  expect(() => readReleaseVersion(run, pkg, { ...lock, version: "0.1.24" }, false)).toThrow(
    "lockfile",
  )
  for (const failure of ["git", "npm"]) {
    const offline = (command: string, args: string[]) => {
      if (command === failure) throw new Error("Unavailable")
      return run(command, args)
    }
    expect(() => readReleaseVersion(offline, pkg, lock, false)).toThrow("Unavailable")
  }
})
