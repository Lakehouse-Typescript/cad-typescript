# CAD TypeScript

Design a mechanical part in TypeScript and fine-tune its dimensions in an offline browser workbench. The workbench, Node.js API and `cad-ts` CLI all read the same feature list. Export the part as a STEP solid, an STL mesh or a 2D drawing.

Node.js 22+ · [Quick start](#quick-start) · [Install from source](#install-from-source) · [CLI](#command-line) · [Features](https://github.com/Lakehouse-Typescript/cad-typescript/blob/main/FEATURES.md) · [Guide](https://github.com/Lakehouse-Typescript/cad-typescript/blob/main/GUIDE.md) · [Ecosystem](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs) · [Apache 2.0](LICENSE)

![Bearing mount in the offline viewer with editable dimensions and solid measurements](examples/workbench.png)

<a id="open-the-workbench"></a>

## Quick start

Build the workbench from the repository root to try editing a bearing mount.

```sh
npm ci
npm run viewer
```

Open `build/viewer.html` in a WebGL 2 browser. The file bundles the geometry kernel, fonts and four examples. A worker in your browser handles each edit.

1. Choose **Bearing mount** and set **Plate width** to 128 mm. The mounting holes follow the plate edges.
2. Open **Features** and toggle **Bolt circle**. Use **Undo** to bring the holes back.
3. Press **S** to section the solid. Choose the plane and slide the cut to inspect the bearing seat. Press **S** again to return to the full part.
4. Choose **Export**. Save JSON to resume editing, STEP to exchange solid geometry, or STL for a slicer.

Run `npm run demo` to check that the bearing mount keeps its volume through a STEP round trip. The [export example](examples/demo.mjs) writes six files to `build/demo`, reads `mount.step` back and compares the two volumes.

[Build a part](GUIDE.md#make-a-part) · [Two-hole plate](examples/plate.ts) · [Modeling features](FEATURES.md) · [Development](GUIDE.md#development)

The project is licensed under [Apache 2.0](LICENSE). Dependencies carry their respective licenses. The standalone viewer embeds third-party notices, including the OpenCascade WebAssembly distribution's LGPL 2.1 license.

## Command line

After `npm run build`, use `node dist/cli.js --help` for options or `node dist/cli.js --version` to check the version. The installed command is `cad-ts`.

Run `node dist/cli.js inspect mount --mesh` to compare the bearing mount’s solid measurements with its triangle mesh. The [rendering example](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs/blob/main/docs/guides/independent-packages.md#exchange-rgba-frames) checks that a solid stays closed when it moves into a scene.

## Install from source

### Run the local CLI

After `npm install` and `npm run build` in the repository root, use these commands to see the options and version for `cad-ts`.

```sh
npm run --silent cli -- --help
npm run --silent cli -- --version
```

### Test the npm archive

Pack the checkout and install the archive in a temporary project. The final command prints the version of `cad-ts` from that project.

```sh
npm install
app=$(mktemp -d)
npm pack --silent --pack-destination "$app"
npm --prefix "$app" install "$app"/*.tgz
"$app/node_modules/.bin/cad-ts" --version
```
