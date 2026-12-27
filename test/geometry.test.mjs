import test from "node:test"
import assert from "node:assert/strict"
import * as cad from "cad-typescript"
import { examples } from "cad-typescript/examples"

const {
  build,
  box,
  cylinder,
  cone,
  sphere,
  torus,
  rectangle,
  circle,
  extrude,
  translate,
  rotate,
  add,
  cut,
  inspectMesh,
} = cad
const near = (n, v, tol = 1e-6) => assert.ok(Math.abs(n - v) <= tol, n + " ≈ " + v + " (±" + tol + ")")
const vector = (actual, expected, tol) => expected.forEach((x, i) => near(actual[i], x, tol))
const design = (...features) => ({ name: "Test part", features })
async function check(input, expected, options = {}) {
  const p = await build(input)
  try {
    const m = p.measurements
    near(m.volume, expected, options.tolerance)
    if (options.area) near(m.area, options.area)
    if (options.size) vector(m.size, options.size)
    if (options.center) vector(m.centerOfMass, options.center)
    if (options.solids) assert.equal(m.solids, options.solids)
    if (options.mesh) {
      const mesh = inspectMesh(p.mesh())
      assert.ok(mesh.watertight, JSON.stringify(mesh))
      near(mesh.volume, m.volume, m.volume * 0.004)
    }
  } finally {
    p.dispose()
  }
}

test("initialize once for concurrent callers", async () => {
  const a = cad.initialize(),
    b = cad.initialize()
  assert.equal(a, b)
  await Promise.all([a, b])
})

test("measured primitive volumes, areas and centroids match exact formulas", async () => {
  await check(box(6, 8, 10), 480, { area: 376, size: [6, 8, 10], center: [0, 0, 5], mesh: true })
  await check(cylinder(5, 8), 200 * Math.PI, { area: 130 * Math.PI, center: [0, 0, 4], mesh: true })
  await check(cone(5, 2, 9), 117 * Math.PI, { size: [10, 10, 9] })
  await check(cone(5, 0, 6), 50 * Math.PI, { center: [0, 0, 1.5] })
  await check(cone(0, 5, 6), 50 * Math.PI, { center: [0, 0, 4.5] })
  await check(sphere(4), (256 * Math.PI) / 3, { area: 64 * Math.PI, mesh: true })
  await check(torus(10, 2), 80 * Math.PI ** 2, { area: 80 * Math.PI ** 2, mesh: true })
})

test("sketch profiles, holes, offsets and alternate planes", async () => {
  await check(extrude(rectangle(20, 10, 2), 4), (200 - 4 * (4 - Math.PI)) * 4)
  await check(extrude(cad.slot(20, 6), 3), (14 * 6 + 9 * Math.PI) * 3)
  await check(extrude(cad.ellipse(4, 8), 4), 128 * Math.PI)
  await check(extrude(cad.regularPolygon(6, 8), 2), 192 * Math.sqrt(3))
  await check(
    extrude(
      cad.polygon([
        [0, 0],
        [6, 0],
        [6, 8],
      ]),
      -4,
    ),
    96,
    { center: [4, 8 / 3, -2] },
  )
  await check(extrude(cad.region("cut", rectangle(30, 20), circle(4)), 10), (600 - 16 * Math.PI) * 10, {
    mesh: true,
  })
  await check(
    extrude(cad.region("intersect", rectangle(10, 10), { ...rectangle(10, 10), center: [5, 0] }), 3),
    150,
  )
  await check(
    extrude(cad.region("add", rectangle(10, 10), { ...rectangle(10, 10), center: [5, 0] }), 3),
    450,
  )
  await check(extrude(cad.offset(circle(4), 1), 3), 75 * Math.PI)
  await check(extrude(cad.offset(circle(4), -1), 3), 27 * Math.PI)
  await check(extrude(cad.offset(rectangle(12, 6), 0), 2), 144)
  await check(extrude(cad.offset(rectangle(12, 6), -1), 2), 80)
  await check(extrude(rectangle(12, 8), 5, "XZ"), 480, { size: [12, 5, 8], center: [0, -2.5, 0] })
  await check(extrude(rectangle(12, 8), 5, "YZ"), 480, { size: [5, 12, 8], center: [2.5, 0, 0] })
})

test("closed curved paths, lofts, partial revolutions and twist", async () => {
  await check(extrude(cad.path([-5, 0], [{ arc: [5, 0], via: [0, 5] }]), 4), 50 * Math.PI)
  await check(
    extrude(
      cad.path(
        [0, 0],
        [
          { line: [10, 0] },
          { line: [10, 5] },
          {
            bezier: [0, 5],
            controls: [
              [7, 5],
              [3, 5],
            ],
          },
        ],
      ),
      2,
    ),
    100,
  )
  await check(
    cad.loft(
      [
        { z: 0, profile: circle(5) },
        { z: 6, profile: circle(2) },
      ],
      true,
    ),
    78 * Math.PI,
    { mesh: true },
  )
  await check(cad.revolve({ ...rectangle(4, 8), center: [10, 4] }, 180), 320 * Math.PI)
  await check(extrude(rectangle(8, 4), 12, "XY", 45), 384, { tolerance: 0.1, mesh: true })
})

test("transforms and patterns compose around explicit origins", async () => {
  const shape = translate(box(2, 4, 6), [4, 0, 0])
  await check(cad.scale(shape, 2, [4, 0, 0]), 384, { center: [4, 0, 6] })
  await check(rotate(shape, 90), 48, { size: [4, 2, 6], center: [0, 4, 3] })
  await check(cad.mirror(shape, "YZ", [1, 0, 0]), 48, { center: [-2, 0, 3] })
  await check(cad.linearPattern(shape, 3, [4, 0, 0]), 144, { center: [8, 0, 3], solids: 3 })
  await check(cad.linearPattern(shape, 3, [1, 0, 0]), 96, { solids: 1 })
  await check(cad.polarPattern(shape, 4), 192, { center: [0, 0, 3], solids: 4, mesh: true })
  await check(cad.polarPattern(shape, 2, { pitch: 90 }), 96, { center: [2, 2, 3], solids: 2 })
})

test("CSG union, difference, intersection and feature suppression", async () => {
  const a = box(10, 10, 10),
    b = translate(a, [5, 0, 0])
  await check(cad.union(a, b), 1500, { solids: 1 })
  await check(cad.subtract(a, b), 500, { center: [-2.5, 0, 5] })
  await check(cad.intersect(a, b), 500, { center: [2.5, 0, 5] })
  await check(design(add("A", a), cad.common("B", b)), 500)
  await check(design(add("A", a), { ...cut("B", b), suppressed: true }), 1000)
})

test("edge selection, fillets, chamfers and inward shell thickness", async () => {
  const base = add("Blank", box(30, 20, 8))
  await check(design(base, cad.fillet("Round", 2, "vertical")), (600 - 4 * (4 - Math.PI)) * 8)
  await check(design(base, cad.chamfer("Bevel", 1, { parallel: "Z" })), 4784)
  await check(design(base, cad.chamfer("Bevel", 1, { plane: "XY", position: 8 })), 4800 - 50 + 4 / 3)
  await check(design(base, cad.shell("Hollow", 2)), 4800 - 26 * 16 * 6, { mesh: true })
  await check(
    design(add("Rod", cylinder(5, 8)), cad.chamfer("Bevel", 1, "circular")),
    Math.PI * (25 * 6 + (2 * (25 + 20 + 16)) / 3),
  )
})

test("section coordinates, separation and shared volume", async () => {
  const p = await build(box(20, 10, 5))
  const far = await build(translate(box(10, 10, 5), [18, 0, 0]))
  const nearPart = await build(translate(box(10, 10, 5), [10, 0, 0]))
  try {
    near(p.distanceTo(far), 3)
    near(p.intersectionVolume(far), 0)
    near(p.intersectionVolume(nearPart), 250)
    for (const [plane, volume] of [
      ["XY", 800],
      ["XZ", 400],
      ["YZ", 450],
    ]) {
      const a = p.section(plane, 1),
        b = p.section(plane, 1, "-")
      near(a.measurements.volume, volume)
      near(a.measurements.volume + b.measurements.volume, p.measurements.volume)
      a.dispose()
      b.dispose()
    }
    assert.throws(() => p.section("XY", 20), /no solid/)
  } finally {
    p.dispose()
    far.dispose()
    nearPart.dispose()
  }
  p.dispose()
  assert.ok(p.disposed)
  assert.throws(() => p.mesh(), /disposed/)
})

test("geometric failures identify the feature and leave the kernel usable", async () => {
  for (const invalid of [
    box(0, 2, 3),
    sphere(-1),
    cone(0, 0, 1),
    torus(3, 4),
    extrude(cad.slot(2, 4), 3),
    extrude(rectangle(2, 2, 3), 1),
    extrude(circle(1), 0),
    cad.revolve(rectangle(2, 2)),
    cad.revolve(circle(2), 720),
    cad.polarPattern(box(1, 1, 1), 1.3),
    cad.linearPattern(cad.polarPattern(box(2, 3, 4), 128), 64, [1, 0, 0]),
    cad.loft([
      { z: 0, profile: circle(4) },
      { z: 0, profile: circle(5) },
    ]),
    cad.subtract(box(2, 2, 2), box(3, 3, 3)),
  ]) {
    await assert.rejects(build(design(add("Invalid tool", invalid))), /Feature 1 .*Invalid tool/)
  }
  await check(box(1, 1, 1), 1)
})

for (const [id, model] of Object.entries(examples)) {
  test(id + " withstands printable mesh, STEP and JSON round trips", async () => {
    const p = await build(model)
    const copy = await cad.readSTEP(await p.toSTEP())
    const saved = await build(cad.parseDesign(new TextDecoder().decode(await p.export("json"))))
    try {
      assert.equal(p.measurements.solids, 1)
      near(copy.measurements.volume, p.measurements.volume, 1e-5)
      near(saved.measurements.volume, p.measurements.volume, 1e-6)
      vector(copy.measurements.size, p.measurements.size)
      const mesh = inspectMesh(p.mesh())
      assert.ok(mesh.watertight)
      near(mesh.volume, p.measurements.volume, p.measurements.volume * 0.001)
      await assert.rejects(copy.export("json"), /parametric/)
    } finally {
      p.dispose()
      copy.dispose()
      saved.dispose()
    }
  })
}

test("shell requires an opening and space for the inner wall", async () => {
  await assert.rejects(
    build(design(add("Sphere", sphere(10)), cad.shell("Hollow", 1))),
    /no planar face/,
  )
  await assert.rejects(
    build(design(add("Box", box(10, 10, 10)), cad.shell("Hollow", 6))),
    /no room for a cavity/,
  )
  await check(
    design(add("Tub", box(20, 12, 6)), cad.shell("Open side", 2, "left")),
    20 * 12 * 6 - 18 * 8 * 2,
  )
})

test("all-edge and straight-edge blends agree on a rectangular prism", async () => {
  const blank = add("Stock", box(15, 18, 24))
  const a = await build(design(blank, cad.fillet("Round over", 1)))
  const b = await build(design(blank, cad.fillet("Round over", 1, "straight")))
  try {
    near(a.measurements.volume, b.measurements.volume)
    assert.ok(a.measurements.volume < 15 * 18 * 24)
    assert.throws(() => a.section("XY", NaN), /finite/)
    assert.throws(() => a.section("YY", 1), /plane/)
  } finally {
    a.dispose()
    b.dispose()
  }
})
