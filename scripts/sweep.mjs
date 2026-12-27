import assert from "node:assert/strict"
import { build, inspectMesh, resolveParameters } from "cad-typescript"
import { examples } from "cad-typescript/examples"

let cases = 0
const failures = []
for (const model of Object.values(examples)) {
  const entries = Object.entries(model.parameters)
  const variants = [{}, ...entries.flatMap(([key, p]) => [{ [key]: p.min }, { [key]: p.max }])]
  for (const end of ["min", "max"])
    variants.push(Object.fromEntries(entries.map(([key, p]) => [key, p[end]])))
  for (const overrides of variants) {
    const id = model.name + " " + JSON.stringify(overrides)
    let part
    try {
      resolveParameters(model, overrides)
      part = await build(model, overrides)
      const m = part.measurements
      const mesh = inspectMesh(part.mesh())
      assert.equal(m.solids, 1, "Unexpected disconnected material")
      assert.ok(mesh.watertight, "Open or inconsistently oriented triangles")
      assert.ok(Math.abs(mesh.volume / m.volume - 1) < 0.002, "Tessellated volume differs by over 0.2%")
      cases++
    } catch (error) {
      failures.push([id, error.message])
    } finally {
      part?.dispose()
    }
  }
  console.log(model.name + ": " + variants.length + " variants checked")
}
assert.deepEqual(failures, [])
console.log(cases + " valid solids with watertight meshes")
