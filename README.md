# CAD TypeScript — Parametric 3D modeling and STEP export

Design mechanical parts in TypeScript, edit dimensions in an offline viewer and export STEP solids, STL meshes or 2D drawings. The Node.js API, browser workbench and `cad-ts` CLI use the same feature list.

Node.js 22+ · [Quick start](#quick-start) · [Features](https://github.com/Lakehouse-Typescript/cad-typescript/blob/main/FEATURES.md) · [Guide](https://github.com/Lakehouse-Typescript/cad-typescript/blob/main/GUIDE.md) · [Ecosystem](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs) · [Apache 2.0](LICENSE)

![Bearing mount in the offline viewer with editable dimensions and solid measurements](examples/workbench.png)

<a id="open-the-workbench"></a>

## Quick start

Open the workbench from this checkout.

```sh
npm ci
npm run viewer
```

Open `build/viewer.html` directly in a WebGL 2 browser. The file includes its fonts, geometry kernel and four examples. Edits run locally in a worker.

1. Choose **Bearing mount** and set **Plate width** to 128 mm. The mounting holes follow the plate edges.
2. Open **Features** and toggle **Bolt circle**. Use **Undo** to bring the holes back.
3. Press **S** to section the solid. Choose the plane and slide the cut to inspect the bearing seat. Press **S** again to return to the full part.
4. Choose **Export**. Save JSON to resume editing, STEP to exchange solid geometry, or STL for a slicer.

Run `npm run demo` to write six bearing mount files to `build/demo`. The [export example](examples/demo.mjs) reads the STEP file back and checks its volume against the original part.

[Build a part](GUIDE.md#make-a-part) · [Two-hole plate](examples/plate.ts) · [Modeling features](FEATURES.md) · [Development](GUIDE.md#development)

The project is licensed under [Apache 2.0](LICENSE). Dependencies carry their respective licenses. The standalone viewer embeds third-party notices, including the OpenCascade WebAssembly distribution's LGPL 2.1 license.
