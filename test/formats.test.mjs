import { test } from "node:test"
import assert from "node:assert/strict"
import {
  build,
  box,
  cylinder,
  extrude,
  ellipse,
  rectangle,
  translate,
  cut,
  add,
  readSTEP,
  inspectMesh,
  meshOBJ,
  meshSTL,
  weldMesh,
} from "cad-typescript"

test("a local mesh origin keeps a distant bore precise across indexed buffers, OBJ and STL", async () => {
  const origin = [1e8, -1e8, 100]
  const part = await build({
    name: "Inspection plate",
    features: [
      add("Blank", translate(extrude(rectangle(80, 40), 6), origin)),
      cut("Hole", translate(cylinder(5, 6), origin)),
    ],
  })
  try {
    const packed = part.indexedMesh({ origin })
    const raw = part.mesh({ origin })
    const report = inspectMesh(packed)
    assert.equal(report.watertight, true)
    assert.ok(Math.abs(report.volume - (80 * 40 - Math.PI * 25) * 6) < 0.5)
    assert.ok(Math.abs(report.area - part.measurements.area) < 0.1)
    assert.deepEqual(packed.faces, raw.faces)
    assert.equal(packed.faces.length, 7)
    assert.deepEqual(weldMesh(raw), { positions: packed.positions, indices: packed.indices })
    assert.equal(meshOBJ(packed), part.toOBJ({ origin }))
    assert.deepEqual(meshSTL(packed), await part.export("stl", { origin }))
    const lines = part.edgeLines({ origin })
    assert.ok(lines.length && lines.every((v) => Math.abs(v) <= 40))

    const coarse = part.indexedMesh({ origin, weldTolerance: 1 })
    assert.ok(coarse.indices.length < packed.indices.length)
    assert.equal(coarse.faces.length, packed.faces.length)
    let offset = 0
    for (const face of coarse.faces) {
      assert.equal(face.start, offset)
      assert.equal(face.count % 3, 0)
      offset += face.count
    }
    assert.equal(offset, coarse.indices.length)
    const fine = part.indexedMesh({ origin, angularTolerance: 0.03 })
    assert.ok(fine.indices.length > packed.indices.length)
    assert.deepEqual(part.measurements.min, [1e8 - 40, -1e8 - 20, 100])
    assert.ok(part.mesh().positions[0] > 9e7)
  } finally {
    part.dispose()
  }
})

test("mesh and export reuse survives caller edits, transfers and option changes", async () => {
  const part = await build(box(4, 5, 6))
  const origin = [1, 2, 3]
  try {
    const raw = part.mesh({ origin })
    const packed = part.indexedMesh({ origin })
    const obj = part.toOBJ({ origin })
    raw.faces[0].count = 0
    structuredClone(raw, { transfer: [raw.positions.buffer, raw.indices.buffer, raw.normals.buffer] })
    packed.positions.fill(0)
    packed.indices.fill(0)
    packed.faces[0].count = 0
    const next = part.mesh({ origin })
    assert.ok(next.normals.length && next.faces[0].count)
    assert.equal(meshOBJ(next), obj)
    assert.equal(meshOBJ(part.indexedMesh({ origin })), obj)
    origin[0] += 10
    assert.equal(part.mesh({ origin }).positions[0], next.positions[0] - 10)
    for (const invalid of [[1, 2], [1, Infinity, 3], Array(3)]) {
      assert.throws(() => part.indexedMesh({ origin: invalid }), /origin/)
    }
    assert.throws(() => part.indexedMesh({ weldTolerance: 0 }), /positive/)
    part.mesh()
  } finally {
    part.dispose()
  }
  assert.throws(() => part.indexedMesh(), /disposed/)
})

test("welded triangle buffers preserve topology independently of surface normals", async () => {
  const part = await build(box(4, 5, 6))
  try {
    const mesh = part.mesh()
    const packed = weldMesh(mesh)
    assert.equal(packed.positions.length, 8 * 3)
    assert.equal(packed.indices.length, 12 * 3)
    assert.deepEqual(inspectMesh(packed), inspectMesh(mesh))
    assert.deepEqual(meshSTL(packed), meshSTL(mesh))
    mesh.positions.fill(0)
    mesh.indices.fill(0)
    assert.equal(inspectMesh(packed).watertight, true)
    assert.throws(() => weldMesh(mesh), /collapsed/)
    assert.throws(() => weldMesh(packed, 0), /positive/)
  } finally {
    part.dispose()
  }
})

test("binary STL facets have consistent winding, zero attributes and unit normals", async () => {
  const part = await build(box(12, 7, 4))
  try {
    const data = part.toSTL()
    const f = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const triangles = f.getUint32(80, true)
    assert.equal(triangles, 12)
    assert.equal(data.length, 84 + 50 * triangles)
    for (let i = 84; i < data.length; i += 50) {
      const [nx, ny, nz, x, y, z] = Array.from({ length: 6 }, (_, j) => f.getFloat32(i + 4 * j, true))
      assert.equal(Math.hypot(nx, ny, nz), 1)
      assert.ok(nx * x + ny * y + nz * (z - 2) > 0)
      assert.equal(f.getUint16(i + 48, true), 0)
    }
  } finally {
    part.dispose()
  }
})

test("OBJ positions are shared across sharp edges", async () => {
  const part = await build(box(4, 4, 4))
  const lines = part.toOBJ().split("\n")
  const vertices = lines.filter((line) => line.startsWith("v ")).length
  const indices = lines
    .filter((line) => line.startsWith("f "))
    .flatMap((line) => line.slice(2).split(" ").map(Number))
  assert.equal(vertices, 8)
  assert.equal(indices.length, 36)
  assert.ok(indices.every((i) => Number.isInteger(i) && i >= 1 && i <= vertices))
  part.dispose()
})

test("mesh reports identify openings, flipped triangles and repeated faces", async () => {
  const part = await build(box(4, 4, 4))
  const mesh = part.mesh()
  part.dispose()
  assert.ok(Math.abs(inspectMesh(mesh).volume - 64) < 1e-10)
  const t = mesh.indices
  const open = inspectMesh({ ...mesh, indices: t.slice(3) })
  assert.equal(open.boundaryEdges, 3)
  assert.equal(open.watertight, false)
  const overlap = inspectMesh({ ...mesh, indices: new Uint32Array([...t, ...t.slice(0, 3)]) })
  assert.equal(overlap.nonManifoldEdges, 3)
  ;[t[0], t[1]] = [t[1], t[0]]
  assert.equal(inspectMesh(mesh).inconsistentEdges, 3)
  assert.throws(() => inspectMesh({ ...mesh, indices: Uint32Array.of(0, 1, 100) }), /Invalid mesh/)
  assert.throws(() => inspectMesh(mesh, 0), /positive/)
})

test("a very fine weld grid keeps distinct vertices and joins exact duplicates", () => {
  const mesh = {
    positions: Float32Array.of(1, 1, 0, 2, 1, 0, 2, 2, 0, 1, 2, 0, 1, 1, 0),
    indices: Uint32Array.of(0, 1, 2, 4, 2, 3),
    normals: new Float32Array(0),
    faces: [],
  }
  const result = inspectMesh(mesh, Number.MIN_VALUE)
  assert.equal(result.vertices, 4)
  assert.equal(result.triangles, 2)
  assert.equal(result.boundaryEdges, 4)
  assert.equal(result.area, 1)
  assert.deepEqual(result, inspectMesh(mesh))
})

test("unused positions and collapsed facets stay out of mesh measurements and exports", () => {
  const mesh = {
    positions: Float32Array.of(0.1, 0, 0, 0.4, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0),
    indices: Uint32Array.of(1, 1, 1, 2, 3, 4),
    normals: new Float32Array(),
    faces: [
      { start: 0, count: 3 },
      { start: 3, count: 3 },
    ],
  }
  const packed = weldMesh(mesh, 1)
  assert.deepEqual(packed.positions, mesh.positions.slice(6))
  assert.deepEqual(packed.indices, Uint32Array.of(0, 1, 2))
  assert.deepEqual(inspectMesh(mesh, 1), inspectMesh(packed))
  assert.equal(inspectMesh(mesh, 1).area, 0.5)
  assert.equal(inspectMesh(mesh).vertices, 3)
  assert.deepEqual(meshSTL(mesh), meshSTL(packed))
  assert.match(meshOBJ(mesh), /\nv 0 0 0\nv 1 0 0\nv 0 1 0\ns 2\nf 1 2 3\n$/)

  const collapsed = { ...mesh, indices: Uint32Array.of(2, 2, 4) }
  const report = inspectMesh(collapsed)
  assert.equal(report.vertices, 0)
  assert.equal(report.triangles, 0)
  assert.equal(report.watertight, false)
  for (const write of [meshSTL, meshOBJ, weldMesh]) assert.throws(() => write(collapsed), /collapsed/)
})

test("2D projection preserves analytic lines, arcs and holes in millimetres", async () => {
  const p = await build({
    name: "Blank",
    features: [add("Profile", extrude(rectangle(36, 18, 3), 5)), cut("Bore", cylinder(4, 5))],
  })
  try {
    const { entities } = p.project()
    assert.equal(entities.filter((e) => e.kind === "circle").length, 1)
    assert.equal(entities.filter((e) => e.kind === "arc").length, 4)
    assert.equal(entities.filter((e) => e.kind === "line").length, 4)
    assert.match(p.toSVG({ margin: 2 }), /width="40mm" height="22mm"/)
    const dxf = p.toDXF()
    assert.match(dxf, /\$INSUNITS\r\n70\r\n4/)
    assert.match(dxf, /AcDbArc/)
    assert.match(dxf, /AcDbCircle/)
    assert.ok(dxf.endsWith("0\r\nEOF\r\n"))
    const side = p.project({ plane: "XZ", hidden: true })
    assert.ok(side.entities.some((e) => e.hidden))
    assert.match(p.toSVG({ plane: "XZ", hidden: true }), /stroke-dasharray/)
    const hidden = p.toDXF({ plane: "YZ", hidden: true })
    assert.match(hidden, /8\r\nHIDDEN\r\n/)
    assert.match(hidden, /AcDbLinetypeTableRecord/)
    assert.match(hidden, /AcDbLayerTableRecord/)
    assert.throws(() => p.project({ plane: "ZX" }), /plane/)
    assert.throws(() => p.toSVG({ margin: -1 }), /Margin/)
    assert.throws(() => p.mesh({ angularTolerance: 0 }), /Angular/)
    assert.throws(() => p.toSTL({ tolerance: NaN }), /tolerance/)
    assert.throws(() => p.project({ tolerance: 0 }), /tolerance/)
  } finally {
    p.dispose()
  }
})

test("spline and ellipse projection responds to chord tolerance", async () => {
  const p = await build(extrude(ellipse(8, 4), 3))
  const coarse = p.project({ tolerance: 0.1 }),
    fine = p.project({ tolerance: 0.01 })
  assert.ok(coarse.entities.length >= 8)
  assert.ok(fine.entities.length > coarse.entities.length)
  p.dispose()
})

test("STEP rejects malformed files and keeps later operations available", async () => {
  await assert.rejects(readSTEP("not a STEP file"), /ISO-10303/)
  await assert.rejects(readSTEP("ISO-10303-21;\nEND-ISO-10303-21;"), /valid STEP/)
  const a = await build(box(2, 3, 4))
  const b = await readSTEP(new Blob([await a.toSTEP()]))
  assert.equal(Math.round(b.measurements.volume), 24)
  await assert.rejects(b.export("other"), /format/)
  a.dispose()
  b.dispose()
})

test("exporters reject broken index buffers before writing invalid facets", async () => {
  const p = await build(box(5, 5, 5))
  const broken = { ...p.mesh(), indices: Uint32Array.of(0, 1, 100) }
  p.dispose()
  assert.throws(() => meshSTL(broken), /Invalid mesh/)
  assert.throws(() => meshOBJ(broken), /Invalid mesh/)
})
