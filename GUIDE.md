# CAD modeling and file exchange

[Project overview](README.md) · [Quick start](README.md#quick-start) · [CLI quick reference](README.md#command-line) · [Features](FEATURES.md)

[Parts](#make-a-part) · [CLI](#use-the-command-line) · [Architecture](#architecture) · [Development](#development)

## Workbench controls

Select the **Edit design JSON** button beside Open to edit formulas or add features. Choose **New part** for a starter plate. **Build part** validates the design and updates the viewport. Click the mesh status in the lower left to inspect the center of mass, bounds and edge counts.

Drag to orbit, right-drag to pan, and scroll to zoom. Press **F** to fit, **G** to toggle the grid, or **M** to measure the distance between two points on the display mesh. Use **Open** for a saved design or a STEP solid.

## Make a part

`npm run demo` writes six bearing mount files into `build/demo`. The default part measures 112 × 76 × 32 mm. The demo reads the STEP file back and checks its volume against the original.

To use the local package in another project, run `npm pack` in this checkout and run `npm install /path/to/cad-typescript-0.1.0.tgz` in the consuming project.

```ts
import { writeFile } from "node:fs/promises"
import {
  add,
  build,
  cut,
  cylinder,
  extrude,
  inspectMesh,
  meshSTL,
  rectangle,
  type Design,
} from "cad-typescript"

const washer: Design = {
  name: "Square washer",
  parameters: {
    width: { value: 32, min: 24, max: 60 },
    bore: { value: 10, min: 4, max: 18 },
  },
  features: [
    add("Plate", extrude(rectangle("width", "width", 3), 4)),
    cut("Through hole", cylinder("bore / 2", 4)),
  ],
}

const part = await build(washer, { bore: 12 })
try {
  console.log(part.measurements.volume) // cubic millimetres
  await writeFile("washer.step", await part.toSTEP())
  const mesh = part.mesh({ tolerance: 0.02 })
  const report = inspectMesh(mesh)
  console.log(report.watertight, report.boundaryEdges) // true 0
  if (report.watertight) await writeFile("washer.stl", meshSTL(mesh))
  await writeFile("washer.json", await part.export("json"))
} finally {
  part.dispose()
}
```

A dimension is a number or an arithmetic expression. Formulas can reference parameters and other formulas. The model uses millimetres, degrees and a right-handed coordinate system with Z up.

Inspect and export the same mesh to tessellate the part once. The `tolerance` above controls how closely triangles follow curves, in millimetres. Use `part.measurements.volume` for the solid and `report.volume` for the printable approximation.

## Send a part to Blender

`part.indexedMesh()` shares vertices across adjacent surfaces. Pass its result directly to `fromIndexedMesh` in `blender-typescript`. Each CAD surface becomes a smoothing group with `faceGroups: true`.

```ts
import { build, box, translate } from "cad-typescript"
import { fromIndexedMesh, meshStats } from "blender-typescript"

const origin = [100_000_000, 100_000_000, 0] as const // millimetres
const plate = await build(translate(box(80, 40, 6), [...origin]))
try {
  const surface = plate.indexedMesh({ origin })
  const mesh = fromIndexedMesh(surface, { faceGroups: true })
  console.log(meshStats(mesh).volume) // 19200 mm³
} finally {
  plate.dispose()
}
```

For parts far from the world origin, choose a nearby point in millimetres. The kernel subtracts this point before packing coordinates into 32-bit floats, preserving small details. Use the same `origin` for `edgeLines`, `toSTL` and `toOBJ`. Keep the point alongside the mesh and add it once as the object's translation to restore its world placement. Solid measurements and STEP exports stay in world coordinates.

For existing buffers, `weldMesh(mesh)` returns shared XYZ positions in a `Float32Array` and triangle indices in a `Uint32Array`. Both `inspectMesh` and `meshSTL` accept this pair. Set the welding grid in millimetres with `weldMesh(mesh, tolerance)` or `part.indexedMesh({ weldTolerance: tolerance })`. The default is `1e-6`. Vertices in the same cell share the first position encountered. The result preserves triangle winding and keeps triangles with positive area.

## Use the command line

After `npm run build`, run these commands from the checkout. Installed packages expose the same command as `cad-ts`.

```sh
node dist/cli.js examples
node dist/cli.js inspect mount --mesh
node dist/cli.js export mount -s width=128 -o plate.json -o plate.step
node dist/cli.js export plate.json --plane XZ --hidden -o front.svg
node dist/cli.js export plate.step --tolerance 0.02 -o plate.stl
node dist/cli.js inspect plate.step
```

`inspect` prints JSON with measurements and resolved dimensions. Repeat `--set name=value` for multiple overrides. The CLI accepts JSON from standard input using `-` and protects existing files until you choose `--force`.

## Architecture

The TypeScript layer owns the design format, expression evaluator, feature ordering, validation, mesh analysis, drawing entities and file writers. [Replicad](https://replicad.xyz/) connects the geometry operations to [Open Cascade Technology](https://dev.opencascade.org/) compiled to WebAssembly. The kernel builds boundary representations, checks topology, computes physical properties, projects visible edges, and reads and writes STEP.

Node locates the installed kernel automatically. Browser applications can call `await initialize({ wasmUrl })` with the URL of the asset exported by `replicad-opencascadejs/wasm`, or supply `wasmBinary` as a `Uint8Array`. Call this once before the first build in each worker. The local viewer demonstrates embedding the bytes and keeping rendering on the main thread.

## Development

| Command                | Local check                                                                  |
| ---------------------- | ---------------------------------------------------------------------------- |
| `npm run build`        | Emit ESM and declarations into `dist`                                        |
| `npm run typecheck`    | Build the library and check consumer types                                   |
| `npm test`             | Check expressions, solid geometry, file formats and CLI behavior             |
| `npm run test:package` | Install the tarball in a temporary project and exercise the public API       |
| `npm run test:viewer`  | Build the offline viewer and exercise browser editing, downloads and imports |
| `npm run test:sweep`   | Exercise the default, minimum and maximum parameter values of all four parts |
| `npm run test:interop` | Reopen STEP, STL, OBJ, DXF and SVG using separate readers                    |

`npm run coverage` reports local line, branch and function coverage for the compiled library and CLI.

The interoperability check uses a Python environment with `cadquery-ocp-novtk`, `trimesh`, `scipy` and `ezdxf`. Install them with `python3 -m pip install cadquery-ocp-novtk trimesh scipy ezdxf` in a virtual environment. The check writes exports to `build/interop`.

The browser check uses system Chrome on Linux when available. Alternatively run `npx playwright install chromium`. Screenshots and exported samples go to `build/browser`.
