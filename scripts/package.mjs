import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import assert from "node:assert/strict"
import { build } from "esbuild"

const cwd = mkdtempSync(join(tmpdir(), "cad-consumer-"))
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd, encoding: "utf8", timeout: 120000 })
try {
  const [pack] = JSON.parse(
    execFileSync("npm", ["pack", "--silent", "--json", "--pack-destination", cwd], { encoding: "utf8" }),
  )
  const paths = pack.files.map((f) => f.path)
  for (const required of [
    "README.md",
    "GUIDE.md",
    "LICENSE",
    "FEATURES.md",
    "examples/demo.mjs",
    "examples/plate.ts",
    "dist/index.d.ts",
    "dist/cli.js",
  ])
    assert.ok(paths.includes(required), required)
  assert.ok(
    paths.every((p) =>
      /^(dist|examples)\/|^(LICENSE|README.md|GUIDE.md|FEATURES.md|package.json)$/.test(p),
    ),
  )
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module" }))
  run(
    "npm",
    "install",
    "--no-audit",
    "--no-fund",
    "--prefer-offline",
    "--ignore-scripts",
    join(cwd, pack.filename),
  )
  writeFileSync(join(cwd, "consumer.ts"), readFileSync("test/consumer.ts"))
  run(
    resolve("node_modules/.bin/tsc"),
    "--strict",
    "--module",
    "nodenext",
    "--target",
    "es2022",
    "consumer.ts",
  )
  assert.match(run(process.execPath, "consumer.js"), /Bearing mount.*true/)
  const bin = join(cwd, "node_modules/.bin/cad-ts")
  assert.match(run(bin, "examples"), /Pipe flange/)
  run(bin, "export", "bracket", "-s", "width=100", "-o", "p.step", "-o", "p.json")
  for (const file of ["p.step", "p.json"]) {
    const info = JSON.parse(run(bin, "inspect", file, "--mesh"))
    assert.equal(info.mesh.watertight, true)
    assert.equal(info.size[0], 100)
  }
  assert.match(
    run(process.execPath, "node_modules/cad-typescript/examples/demo.mjs"),
    /Watertight mesh: true/,
  )
  await build({
    absWorkingDir: cwd,
    entryPoints: ["cad-typescript"],
    bundle: true,
    format: "esm",
    platform: "browser",
    external: ["node:*"],
    write: false,
  })
  console.log(
    "Installed " +
      pack.filename +
      " (" +
      pack.size +
      " bytes) and verified declarations, CLI, demo and browser bundling",
  )
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
