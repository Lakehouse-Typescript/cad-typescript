import { test } from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import {
  build,
  box,
  circle,
  drawingDXF,
  drawingSVG,
  extrude,
  initialize,
  polygon,
  rectangle,
  region,
  sketch,
} from "cad-typescript"

test("embedded kernel initialization can recover after a failed compile", async () => {
  await assert.rejects(initialize({ wasmBinary: new Uint8Array([1, 2, 3]) }), WebAssembly.CompileError)
  const wasmBinary = await readFile(new URL(import.meta.resolve("replicad-opencascadejs/wasm")))
  await initialize({ wasmBinary })
  const p = await build(box(10, 6, 5))
  const edges = p.edgeLines()
  p[Symbol.dispose]()
  assert.ok(p.disposed)
  assert.equal(edges.length, 12 * 2 * 3)
  assert.ok(edges.every(Number.isFinite))
})

test("planar sketch measures the outer wire and bore and preserves analytic curves", async () => {
  const profile = region("cut", rectangle("width", 30, 3), circle("bore/2"))
  const dims = { width: 50, bore: 12 }
  const drawing = await sketch(profile, dims)
  assert.equal(drawing.regions, 1)
  assert.ok(Math.abs(drawing.area - (50 * 30 - (4 - Math.PI) * 9 - Math.PI * 36)) < 1e-8)
  assert.ok(Math.abs(drawing.perimeter - (2 * (50 + 30 - 12) + 18 * Math.PI)) < 1e-8)
  assert.equal(drawing.entities.length, 9)
  assert.match(drawingSVG(drawing), /width="52mm" height="32mm"/)
  assert.match(drawingDXF(drawing), /\r\nCIRCLE\r\n/)
  const solid = await build({
    name: "gasket",
    parameters: { width: { value: 50 }, bore: { value: 12 } },
    features: [{ name: "Sheet", op: "add", shape: extrude(profile, 2) }],
  })
  assert.ok(Math.abs(solid.measurements.volume / 2 - drawing.area) < 1e-7)
  solid.dispose()
})

test("sketch returns separate contours and rejects malformed or self-intersecting profiles", async () => {
  const drawing = await sketch(region("add", circle(5), { ...circle(5), center: [20, 0] }))
  assert.equal(drawing.regions, 2)
  assert.equal(drawing.entities.length, 2)
  assert.ok(Math.abs(drawing.area - 50 * Math.PI) < 1e-8)
  await assert.rejects(
    sketch(
      polygon([
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ]),
    ),
    /topology/,
  )
  await assert.rejects(sketch({ kind: "rectangle", width: 10 }), /Invalid profile/)
  await assert.rejects(sketch(circle("missing")), /Unknown dimension/)
})
