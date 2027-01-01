# Modeling guide

[Project overview](README.md) · [Quick start](README.md#quick-start) · [CLI](README.md#command-line) · [Guide](GUIDE.md)

[Build and inspect a solid](#build-and-inspect-a-solid) · [Dimensions and design history](#dimensions-and-design-history) · [Draw a flat pattern](#draw-a-flat-pattern) · [Profiles and solids](#profiles-and-solids) · [Features](#features) · [File exchange](#file-exchange)

## Build and inspect a solid

```ts
import { build, inspectMesh, readSTEP } from "cad-typescript"
import { flange } from "cad-typescript/examples"

const part = await build(flange, { holes: 6 })
const copy = await readSTEP(await part.toSTEP())
try {
  console.log(part.measurements, copy.measurements)
  console.log(inspectMesh(part.mesh()))
} finally {
  copy.dispose()
  part.dispose()
}
```

`build` accepts a `Design` or a single `Solid`. Each build returns an independent `Part`. The first build initializes the kernel. A part owns kernel memory and supports both `dispose()` and TypeScript's `using` declaration. Measurements and mesh buffers remain usable after disposal.

`measurements` contains `min`, `max`, `size`, `centerOfMass`, `volume`, `area`, and counts of solids, faces and edges. The center of mass assumes uniform density. Use `distanceTo(other)` for surface separation and `intersectionVolume(other)` for shared material.

`part.section("XZ", 4, "+")` returns a new solid for the material at Y ≥ 4 mm. The other planes select X for YZ and Z for XY. Choose `"-"` for the lower coordinates. Section exports and properties describe the retained material.

## Dimensions and design history

`parseDesign` accepts JSON text or an object. It checks the version, structure, names, parameter ranges and formulas, and returns an independent design. Version 1 uses the following fields.

| Field         | Meaning                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `name`        | Display name for the part                                                                      |
| `parameters`  | Editable numbers with a required `value` and optional `label`, `min`, `max`, `step` and `unit` |
| `formulas`    | Derived dimensions that can refer to each other in any order                                   |
| `constraints` | Checks with an `expression`, a `min` or `max`, and an explanatory `message`                    |
| `features`    | Ordered operations with unique names. Set `suppressed: true` to skip a feature                 |

`resolveParameters(design, overrides)` returns the resolved values. `withParameters(design, overrides)` creates a design with new defaults. The original remains available for another variant. Parameter names start with a letter or underscore. Supported display units are `mm`, `deg`, `count` and `ratio`. Counts are integers. Step sizes control the viewer sliders.

The expression grammar includes decimal and scientific notation, parentheses, unary signs, `+`, `-`, `*`, `/`, right-associative `^`, and `pi`. Functions include `abs`, `min`, `max`, `sqrt`, `hypot`, `round`, `floor`, `ceil`, `sin`, `cos`, `tan` and `inches`. Angles use degrees. For example, `inches(1/4)` evaluates to 6.35 mm.

## Draw a flat pattern

`sketch` measures the material area, the combined perimeter of outer and inner contours, and the number of separate regions. It returns plain drawing data that can go directly into a DXF or SVG file.

```ts
import { writeFile } from "node:fs/promises"
import { circle, drawingDXF, drawingSVG, rectangle, region, sketch } from "cad-typescript"

const gasket = region("cut", rectangle("width", 30, 3), circle("bore / 2"))
const outline = await sketch(gasket, { width: 50, bore: 12 })
console.log(outline.area, outline.perimeter)
await writeFile("gasket.dxf", drawingDXF(outline))
await writeFile("gasket.svg", drawingSVG(outline))
```

## Profiles and solids

| Construction                                                                         | Convention                                                                                                                            |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `rectangle(width, depth, radius)`, `slot(length, width)`                             | Centered on the origin. Slot length spans both round ends. Equal length and width give a circle                                       |
| `circle(r)`, `ellipse(rx, ry)`, `regularPolygon(sides, radius)`                      | The polygon radius passes through its vertices                                                                                        |
| `polygon(points)`, `path(start, segments)`                                           | The last point connects back to the first. Segments take `{ line }`, `{ arc, via }` or `{ bezier, controls }` with two control points |
| `offset(profile, distance)`                                                          | Positive distances add material and shrink holes. Negative distances remove material and enlarge holes                                |
| `region(op, ...profiles)`                                                            | Combine closed profiles with `add`, `cut` or `intersect`                                                                              |
| `box(width, depth, height)`, `cylinder(radius, height)`, `cone(bottom, top, height)` | Centered on the Z axis, base at Z = 0. A cone may taper to a point                                                                    |
| `sphere(radius)`, `torus(major, minor)`                                              | Centered on the origin. The torus revolves around Z                                                                                   |
| `extrude(profile, height, plane, twist)`                                             | XY extrudes toward +Z, XZ toward −Y, YZ toward +X. Signed height reverses the direction                                               |
| `revolve(profile, angle)`                                                            | The XZ profile uses X as radius and Z as height. The default sweep is 360°                                                            |
| `loft(sections, ruled)`                                                              | Each section supplies `{ z, profile }` with one closed outline. Order sections by increasing Z                                        |

Rotate a profile around its origin and then translate it with `{ ...slot(24, 6), angle: 90, center: [30, 0] }`.

For a 1 mm allowance on both edges of a washer, use `offset(region("cut", circle(10), circle(4)), 1)`. The outside radius grows to 11 mm and the bore radius becomes 3 mm.

Use `translate(shape, by)`, `rotate(shape, degrees, axis, origin)`, `mirror(shape, plane, origin)`, and `scale(shape, factor, origin)` for placement. Rotation defaults to Z. Origins default to `[0, 0, 0]`.

`linearPattern(shape, count, step)` and `polarPattern(shape, count, { axis, origin, pitch })` include the original shape in the count and fuse overlapping copies. Polar pitch defaults to 360 divided by the count. Counts range from 1 to 256 per pattern. A build accepts up to 2,048 primitive instances.

## Features

Start with `add(name, shape)`. Continue with `add`, `cut` or `common` for union, difference and intersection. Nested tools use `union(...shapes)`, `subtract(...shapes)` and `intersect(...shapes)`. A result can contain several disjoint solids.

`fillet(name, radius, edges)` and `chamfer(name, size, edges)` select edges using geometry. Choose `all`, `vertical`, `circular`, `straight`, `{ parallel: "X" }`, `{ plane: "XY", position: 8 }`, or a side. The six sides are top (+Z), bottom (−Z), left (−X), right (+X), front (−Y) and back (+Y). Side selections match whole edges or faces on the bounding plane. `shell(name, thickness, open)` removes the selected side and offsets the walls inward.

Each active feature passes a solid topology check. Errors include the operation number and feature name. The viewer retains the previous successful build when an edit fails.

## File exchange

| Format     | Contents and intended use                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------- |
| JSON       | Editable versioned model, parameter values, formulas and feature history                                                  |
| STEP / STP | Kernel geometry for exchange with other CAD tools. Imported solids and sections can be measured, tessellated and exported |
| STL        | Binary triangles with facet normals. Set the receiving program to millimetres                                             |
| OBJ        | Shared position indices and one smoothing group per surface patch                                                         |
| DXF        | Millimetre drawing with LINE, ARC and CIRCLE entities on continuous VISIBLE and dashed HIDDEN layers                      |
| SVG        | Millimetre dimensions, scaled view box, paths and circles                                                                 |

`await part.export(format)` returns bytes for the six lowercase formats. `toSTEP()` returns a promise of bytes and `toSTL()` returns bytes. `toOBJ()`, `toSVG()` and `toDXF()` return strings. `readSTEP` accepts a Blob, byte array, ArrayBuffer or text.

The mesh settings default to 0.03 mm linear deflection and 0.12 radians angular deflection. `mesh()` returns indexed triangle buffers with normals and face ranges. `edgeLines()` returns pairs of 3D endpoints. `inspectMesh` welds coordinates on a 0.000001 mm grid and reports signed volume, area, open edges, non-manifold edges, and inconsistent orientation. Watertightness here means each undirected edge has exactly two opposing uses. Use solid measurements for design dimensions and mesh measurements to assess tessellation.

`indexedMesh()` returns a `SurfaceMesh` with shared positions, triangle indices and one range per original surface. Each range counts index entries from its zero-based `start`. The ranges follow the retained triangles when welding removes a collapsed facet. Use `weldTolerance` to set the grid in millimetres.

`mesh()`, `indexedMesh()`, `edgeLines()`, `toSTL()` and `toOBJ()` accept a local XYZ `origin` in millimetres. The default is `[0, 0, 0]`. Each part reuses its latest triangle tessellation for matching origin and deflection settings until disposal. Callers own their returned buffers and can transfer them to a worker.

`weldMesh` and `inspectMesh` count vertices used by triangles with positive area after welding. When every triangle collapses, `inspectMesh` returns zero triangles and `watertight: false`. `weldMesh`, `meshSTL` and `meshOBJ` report the collapse as an error.

`project({ plane: "XY", hidden: true })` returns orthographic drawing entities including hidden lines. Visible lines are the default. Circular profiles stay analytic where the projector returns circles or arcs. Ellipses and splines use adaptive line segments with a default sampled chord deviation of 0.02 mm. A projection includes visible steps, recesses and outlines. Select the intended contours when preparing toolpaths.
