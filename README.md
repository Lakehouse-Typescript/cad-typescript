# CAD TypeScript

Design mechanical parts in TypeScript, edit dimensions in an offline viewer, and export solids, printable meshes and 2D drawings. A single feature list drives the Node.js API, the `cad-ts` command and the browser.

[Open the workbench](#open-the-workbench) · [Build a washer](#make-a-part) · [Modeling guide](FEATURES.md) · [Two-hole plate](examples/plate.ts) · [Export demo](examples/demo.mjs) · [Apache 2.0](LICENSE)

![Bearing mount in the offline viewer with editable dimensions and solid measurements](examples/workbench.png)

## Open the workbench

Using Node.js 22 or newer, run the following in this checkout.

```sh
npm ci
npm run viewer
```

Open `build/viewer.html` directly in a WebGL 2 browser. The file includes its fonts, geometry kernel and four examples. Edits run locally in a worker.

1. Choose **Bearing mount** and set **Plate width** to 128 mm. The mounting holes follow the plate edges.
2. Open **Features** and toggle **Bolt circle**. Use **Undo** to bring the holes back.
3. Press **S** to section the solid. Choose the plane and slide the cut to inspect the bearing seat. Press **S** again to return to the full part.
4. Choose **Export**. Save JSON to resume editing, STEP to exchange solid geometry, or STL for a slicer.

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

For a renderer that shares vertices across faces, `weldMesh(mesh)` returns an `IndexedMesh` with packed XYZ positions in a `Float32Array` and triangle indices in a `Uint32Array`. Pass it directly to `fromIndexedMesh` in `blender-typescript`. Both `inspectMesh` and `meshSTL` also accept these two buffers from other tools.

The optional second argument sets the welding grid size in millimetres, with a default of `1e-6`. Vertices in the same cell share the first position encountered. The result preserves triangle winding and keeps triangles with positive area.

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

## License

The project is licensed under [Apache 2.0](LICENSE). Dependencies carry their respective licenses. The standalone viewer embeds third-party notices, including the OpenCascade WebAssembly distribution's LGPL 2.1 license.
