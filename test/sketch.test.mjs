import { test } from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import {
  build,
  box,
  circle,
  drawingDXF,
  drawingSVG,
  ellipse,
  extrude,
  initialize,
  inspectMesh,
  offset,
  polygon,
  rectangle,
  region,
  sketch,
  slot,
} from "cad-typescript"

const near = (actual, expected, tolerance = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < tolerance, actual + " ≈ " + expected)

async function checkArea(profile, area) {
  const outline = await sketch(profile)
  near(outline.area, area)
  const part = await build(extrude(profile, 3))
  try {
    near(part.measurements.volume, area * 3)
    assert.equal(inspectMesh(part.mesh()).watertight, true)
  } finally {
    part.dispose()
  }
  return outline
}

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

test("fully rounded rectangles and slots retain their limiting geometry", async () => {
  for (const profile of [rectangle(10, 10, 5), slot(10, 10)]) {
    const outline = await checkArea(profile, 25 * Math.PI)
    assert.deepEqual(
      outline.entities.map((e) => e.kind),
      ["circle"],
    )
    await checkArea(offset(profile, -1), 16 * Math.PI)
  }
  const vertical = await checkArea(rectangle(6, 10, 3), 24 + 9 * Math.PI)
  near(vertical.max[0], 3)
  near(vertical.max[1], 5)
  const rotated = await sketch({ ...rectangle(6, 10, 3), angle: 90, center: [3, 2] })
  near(rotated.max[0], 8)
  near(rotated.max[1], 5)
  await assert.rejects(sketch(offset({ ...slot(12, 6), angle: 45 }, -3.5)), /empty/)
})

test("ellipse offset direction is independent of the major axis", async () => {
  for (const [rx, ry] of [
    [4, 8],
    [8, 4],
  ]) {
    for (const distance of [-1, 1]) {
      const outline = await sketch(offset(ellipse(rx, ry), distance))
      near(outline.max[0], rx + distance, 1e-5)
      near(outline.max[1], ry + distance, 1e-5)
    }
  }
  const deep = await sketch(offset({ ...ellipse(4, 8), center: [2, 3] }, -3))
  near(deep.max[0], 3, 1e-5)
  near(deep.max[1], 3 + Math.sqrt(21), 1e-5)
  await assert.rejects(sketch(offset(ellipse(4, 8), -4)), /consumes/)
})

test("offsets grow material around holes, close small bores and preserve islands", async () => {
  const ring = region("cut", circle(10), circle(4))
  await checkArea(offset(ring, 1), (11 ** 2 - 3 ** 2) * Math.PI)
  await checkArea(offset(ring, -1), (9 ** 2 - 5 ** 2) * Math.PI)
  await checkArea(offset(ring, 5), 15 ** 2 * Math.PI)
  await assert.rejects(sketch(offset(ring, -3)), /empty/)
  const pair = region("add", ring, { ...ring, center: [30, 0] })
  const outline = await checkArea(offset(pair, 1), 2 * (11 ** 2 - 3 ** 2) * Math.PI)
  assert.equal(outline.regions, 2)
})

test("intersections preserve every through hole in either operand", async () => {
  const plate = region(
    "cut",
    rectangle(20, 20),
    { ...circle(2), center: [-5, 0] },
    { ...circle(2), center: [5, 0] },
  )
  const crop = rectangle(18, 18)
  for (const pair of [
    [plate, crop],
    [crop, plate],
  ]) {
    const outline = await checkArea(region("intersect", ...pair), 18 ** 2 - 8 * Math.PI)
    assert.equal(outline.entities.filter((e) => e.kind === "circle").length, 2)
  }
  await checkArea(offset(plate, -1), 18 ** 2 - 18 * Math.PI)
  await checkArea(region("intersect", plate, plate), 20 ** 2 - 8 * Math.PI)
  await checkArea(region("intersect", plate, rectangle(18, 22)), 18 * 20 - 8 * Math.PI)
})

test("concentric regions preserve the union of bores and merge growing islands", async () => {
  const ring = (outer, inner) => region("cut", circle(outer), circle(inner))
  const body = ring(10, 4)
  for (const radius of [3, 4, 6]) {
    const profile = region("intersect", body, ring(8, radius))
    const outline = await checkArea(profile, (8 ** 2 - Math.max(radius, 4) ** 2) * Math.PI)
    assert.equal(outline.regions, 1)
  }
  const withIsland = region("add", body, circle(1))
  const separate = await checkArea(offset(withIsland, 1), (11 ** 2 - 3 ** 2 + 2 ** 2) * Math.PI)
  assert.equal(separate.regions, 2)
  const merged = await checkArea(offset(withIsland, 1.6), 11.6 ** 2 * Math.PI)
  assert.equal(merged.regions, 1)
})

test("booleans recognize coincident periodic curves at different seams", async () => {
  const a = circle(4),
    b = { ...a, angle: 68 }
  await checkArea(region("add", a, b), 16 * Math.PI)
  await checkArea(region("intersect", a, b), 16 * Math.PI)
  await assert.rejects(sketch(region("cut", a, b)), /empty/)
})

test("nested cuts and unions agree with the exact overlap of two annuli", async () => {
  const annulus = (inner, outer) => (inner ? region("cut", circle(outer), circle(inner)) : circle(outer))
  const left = [
    [2, 8],
    [3, 7],
    [1, 5],
    [0, 6],
    [1, 8],
  ]
  const right = [
    [1, 7],
    [0, 8],
    [4, 6],
    [5, 7],
    [9, 10],
    [2, 8],
    [0, 5],
  ]
  for (const [a, b] of left) {
    for (const [c, d] of right) {
      const common = Math.max(0, Math.min(b, d) ** 2 - Math.max(a, c) ** 2)
      const remaining = b ** 2 - a ** 2 - common
      const areas = { intersect: common, cut: remaining, add: remaining + d ** 2 - c ** 2 }
      for (const [op, area] of Object.entries(areas)) {
        const drawing = sketch(region(op, annulus(a, b), annulus(c, d)))
        if (area === 0) await assert.rejects(drawing, /empty/)
        else near((await drawing).area, area * Math.PI)
      }
    }
  }
})
