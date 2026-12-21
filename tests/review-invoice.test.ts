import { spawnSync } from "node:child_process"
import { expect, it } from "vitest"

// CI builds the package before testing. Run the exact script readers receive.
it.each([
  ["complete", "B 85 GBP · check page 1 against B   GBP 85.00"],
  ["pending", "Pending. Check the existing document 00000000-0000-4000-8000-000000000002"],
  ["missing", "Review the original invoice. No usable amount citation."],
])("reviews the offline invoice when the result is %s", (scenario, message) => {
  const run = spawnSync(process.execPath, ["examples/review-invoice.mjs", scenario], {
    encoding: "utf8",
    env: {},
    timeout: 10000,
  })
  expect(run.stderr).toBe("")
  expect(run.status).toBe(0)
  expect(run.stdout.trim()).toBe(message)
})
