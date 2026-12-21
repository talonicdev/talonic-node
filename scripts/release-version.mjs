import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

// Use every published version, even if npm's latest tag has moved. A GitHub-only
// release also reserves its version. Never overwrite it or silently skip a range.
export function selectVersion(current, registry, refs, head) {
  const versions = registry?.versions
  if (
    !Array.isArray(versions) ||
    !versions.every((v) => typeof v === "string") ||
    !versions.includes(registry["dist-tags"]?.latest)
  ) {
    throw new Error("Cannot verify published npm versions")
  }
  const used = new Set(versions)
  let main
  for (const line of refs.trim().split("\n")) {
    const [sha, ref] = line.split("\t")
    if (!/^[0-9a-f]{40}$/.test(sha) || !ref) throw new Error("Invalid remote ref")
    if (ref === "refs/heads/main") main = sha
    if (ref.startsWith("refs/tags/v")) used.add(ref.slice("refs/tags/v".length))
  }
  if (!main || head !== main) throw new Error("Release checkout must match current main")

  const stable = /^(\d+)\.(\d+)\.(\d+)$/
  const match = stable.exec(current)
  if (!match) throw new Error("Select a stable version for the default npm release")
  const [, major, minor, patch] = match
  const next = used.has(current) ? `${major}.${minor}.${Number(patch) + 1}` : current
  if (used.has(next)) throw new Error(`Proposed version ${next} is already reserved`)
  const order = new Intl.Collator("en", { numeric: true })
  if ([...used].some((v) => stable.test(v) && order.compare(v, next) > 0)) {
    throw new Error(`A later release exists. Review the proposed version ${next}`)
  }
  return next
}

export function readReleaseVersion(run, manifest, lock, verify) {
  const { name, version } = manifest
  if (
    name !== "@talonic/node" ||
    lock.version !== version ||
    lock.packages[""].version !== version
  ) {
    throw new Error("Check the package identity and lockfile version")
  }
  // npm 12 wraps a multi-field view in a result list. Only one package
  // may supply the version history and dist-tags for this release.
  const result = JSON.parse(run("npm", ["view", name, "versions", "dist-tags", "--json"]))
  if (Array.isArray(result) && result.length !== 1) {
    throw new Error("Expected one npm package result")
  }
  const registry = Array.isArray(result) ? result[0] : result
  const refs = run("git", ["ls-remote", "--refs", "origin", "refs/heads/main", "refs/tags/v*"])
  const head = run("git", ["rev-parse", "HEAD"]).trim()
  const next = selectVersion(version, registry, refs, head)
  if (verify && next !== version) throw new Error(`Version ${version} is no longer available`)
  return next
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = (command, args) => execFileSync(command, args, { encoding: "utf8" })
  const read = (file) => JSON.parse(readFileSync(file, "utf8"))
  console.log(
    readReleaseVersion(
      run,
      read("package.json"),
      read("package-lock.json"),
      process.argv[2] === "--verify",
    ),
  )
}
