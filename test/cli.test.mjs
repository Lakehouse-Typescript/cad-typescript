import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url))
const input = JSON.stringify({
  name: "Fixture",
  parameters: { size: { value: 20 } },
  features: [{ name: "Blank", op: "add", shape: { kind: "box", size: ["size", 10, 4] } }],
})
function invoke(cwd, ...args) {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd, input, encoding: "utf8" })
  assert.ifError(r.error)
  return r
}
test("print machine-readable dimensions, examples and usage", () => {
  const cwd = process.cwd()
  const result = invoke(cwd, "inspect", "-", "--mesh", "--set", "size=inches(1)")
  assert.equal(result.status, 0, result.stderr)
  const info = JSON.parse(result.stdout)
  assert.equal(info.mesh.watertight, true)
  assert.deepEqual(info.size, [25.4, 10, 4])
  assert.match(invoke(cwd, "examples").stdout, /Bearing mount/)
  assert.match(invoke(cwd, "--help").stdout, /--plane/)
  assert.match(invoke(cwd, "--version").stdout, /^\d+\.\d+\.\d+/)
})
test("export multiple formats, read the results, and protect existing files", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "cad-cli-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const path = (name) => join(cwd, name)
  const run = (...args) => invoke(cwd, ...args)
  const formats = ["stp", "json", "obj", "stl", "dxf", "svg"]
  const out = run(
    "export",
    "-",
    "-s",
    "size=30",
    ...formats.flatMap((ext) => ["-o", "p." + ext]),
    "--plane",
    "XZ",
    "--hidden",
  )
  assert.equal(out.status, 0, out.stderr)
  for (const ext of formats) assert.ok(readFileSync(path("p." + ext)).length > 20)
  assert.equal(JSON.parse(readFileSync(path("p.json"), "utf8")).parameters.size.value, 30)
  assert.match(readFileSync(path("p.svg"), "utf8"), /width="32mm" height="6mm"/)
  assert.equal(Math.round(JSON.parse(run("inspect", "p.stp").stdout).volume), 1200)
  writeFileSync(path("exists.stl"), "original")
  const exists = run("export", "p.json", "-o", "new.stl", "-o", "exists.stl")
  assert.equal(exists.status, 1)
  assert.match(exists.stderr, /--force/)
  assert.equal(existsSync(path("new.stl")), false)
  assert.equal(readFileSync(path("exists.stl"), "utf8"), "original")
  assert.equal(run("export", "p.json", "-o", "exists.stl", "--force").status, 0)
  assert.equal(readFileSync(path("exists.stl")).length, 684)
  for (const args of [
    ["inspect", "p.json", "--set", "oops=1"],
    ["export", "p.json", "-o", "p.json", "--force"],
    ["export", "p.json", "-o", "wrong.xyz"],
    ["inspect", "p.stp", "--set", "a=5"],
    ["export", "p.json"],
    ["inspect", "p.json", "--plane", "YY"],
    ["inspect", "-", "--set", "size=2", "-s", "size=3"],
  ]) {
    const result = run(...args)
    assert.equal(result.status, 1, args.join(" "))
    assert.match(result.stderr, /^cad-ts: /)
    assert.equal(result.stdout, "")
  }
})
