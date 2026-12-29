import {
  add,
  box,
  build,
  cut,
  cylinder,
  extrude,
  inspectMesh,
  meshOBJ,
  parseDesign,
  rectangle,
  translate,
  type Design,
  type SurfaceMesh,
  type Vector3,
} from "cad-typescript"
import { mount } from "cad-typescript/examples"

const model: Design = {
  name: "Fixture",
  parameters: { h: { value: 5, min: 2, max: 12 } },
  features: [
    add("Base", box(40, 30, "h")),
    cut("Slot", translate(extrude(rectangle(4, 10), "h"), [8, 0, 0])),
  ],
}
const p = await build(parseDesign(JSON.stringify(model)), { h: 6 })
const center: Vector3 = p.measurements.centerOfMass
const shared: SurfaceMesh = p.indexedMesh({ origin: center, weldTolerance: 1e-6 })
console.log(meshOBJ(shared).length)
console.log(mount.name, center, inspectMesh(p.mesh()).watertight)
p.dispose()
// @ts-expect-error A solid needs a three-dimensional translation.
translate(cylinder(2, 3), [0, 1])
// @ts-expect-error A profile becomes a solid through a feature such as extrude.
add("Sketch", rectangle(5, 6))
