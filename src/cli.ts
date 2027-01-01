#!/usr/bin/env node
import { access, readFile, writeFile } from "node:fs/promises"
import { basename, extname, resolve } from "node:path"
import { parseArgs } from "node:util"
import {
  build,
  dimension,
  inspectMesh,
  parseDesign,
  readSTEP,
  type Format,
  type Plane,
} from "./index.js"
import { examples } from "./examples.js"

const help = `cad-ts  •  Parametric CAD in millimetres

Usage:
  cad-ts examples
  cad-ts inspect <example | design.json | solid.step> [--mesh]
  cad-ts export <example | design.json | solid.step> -o <file> [-o <file> ...]

Options
  -s, --set name=value   Override a parameter, repeat for more values
  -o, --output file      Choose .step, .stp, .stl, .obj, .svg, .dxf or .json
      --plane XY         Drawing plane, XY, XZ or YZ
      --hidden           Include hidden lines in drawings
      --tolerance mm     Linear deflection for meshes and drawing splines
      --mesh             Inspect triangulation, volume and edge incidence
  -f, --force            Replace existing output files
  -h, --help             Show usage
  -v, --version          Print the installed version

Examples:
  cad-ts export mount -s width=120 -o mount.step -o mount.stl
  cad-ts inspect mount.step --mesh
  cad-ts export bracket --plane YZ --hidden -o side.svg
  Use - as the input to read JSON from standard input.
`

function formatOf(file: string): Format {
  const format = extname(file).slice(1).toLowerCase()
  switch (format) {
    case "stp":
      return "step"
    case "step":
    case "stl":
    case "obj":
    case "dxf":
    case "svg":
    case "json":
      return format
    default:
      throw new Error("Unknown output extension in " + file)
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
      set: { type: "string", short: "s", multiple: true },
      output: { type: "string", short: "o", multiple: true },
      force: { type: "boolean", short: "f" },
      mesh: { type: "boolean" },
      hidden: { type: "boolean" },
      plane: { type: "string" },
      tolerance: { type: "string" },
    },
  })
  if (values.version) {
    console.log(JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version)
    return
  }
  if (values.help || !positionals.length) {
    process.stdout.write(help)
    return
  }
  const [cmd, input] = positionals
  if (cmd === "examples" && positionals.length === 1) {
    for (const [id, design] of Object.entries(examples)) console.log(id.padEnd(12) + design.name)
    return
  }
  if ((cmd !== "inspect" && cmd !== "export") || positionals.length !== 2)
    throw new Error("Expected inspect or export and one input. Run cad-ts --help")
  const out = values.output ?? []
  if (cmd === "export" && !out.length) throw new Error("Specify an output file with -o")
  if (cmd === "inspect" && out.length) throw new Error("Use export to write files")
  if (values.mesh && cmd !== "inspect") throw new Error("Use inspect --mesh for mesh statistics")
  const plane = (values.plane?.toUpperCase() ?? "XY") as Plane
  if (!["XY", "XZ", "YZ"].includes(plane)) throw new Error("Choose the XY, XZ or YZ plane")
  const tolerance = values.tolerance === undefined ? undefined : dimension(values.tolerance)
  if (tolerance !== undefined && tolerance < 0.00001)
    throw new Error("Tolerance must be at least 0.00001 mm")
  const options = { plane, tolerance, hidden: values.hidden }
  const paths = new Set<string>()
  const outputs = out.map((file) => {
    const path = resolve(file)
    if (paths.has(path)) throw new Error("Duplicate output path " + file)
    if (path === resolve(input)) throw new Error("Choose an output path distinct from the input")
    paths.add(path)
    return { file, format: formatOf(file) }
  })
  if (!values.force) {
    for (const { file } of outputs) {
      if (
        await access(file).then(
          () => true,
          () => false,
        )
      )
        throw new Error(file + " exists. Use --force to replace it")
    }
  }
  const overrides: Record<string, number> = Object.create(null)
  for (const value of values.set ?? []) {
    const i = value.indexOf("="),
      key = value.slice(0, i)
    if (i <= 0 || i === value.length - 1) throw new Error("Expected --set name=value")
    if (Object.hasOwn(overrides, key)) throw new Error("Duplicate override " + key)
    overrides[key] = dimension(value.slice(i + 1))
  }
  const step = /\.st(e)?p$/i.test(input)
  if (step && values.set?.length) throw new Error("Parameters require a JSON design or an example")
  const part = step
    ? await readSTEP(await readFile(input), basename(input))
    : await build(
        Object.hasOwn(examples, input)
          ? examples[input as keyof typeof examples]
          : parseDesign(input === "-" ? await stdin() : await readFile(input, "utf8")),
        overrides,
      )
  try {
    if (cmd === "inspect") {
      const mesh = values.mesh ? inspectMesh(part.mesh(options)) : undefined
      console.log(
        JSON.stringify(
          { name: part.name, unit: "mm", values: part.values, ...part.measurements, mesh },
          null,
          2,
        ),
      )
    } else {
      const files = await Promise.all(
        outputs.map(async ({ file, format }) => ({ file, bytes: await part.export(format, options) })),
      )
      for (const { file, bytes } of files) {
        await writeFile(file, bytes, { flag: values.force ? "w" : "wx" })
        console.log(file + "  " + bytes.length + " bytes")
      }
    }
  } finally {
    part.dispose()
  }
}

async function stdin() {
  let source = ""
  process.stdin.setEncoding("utf8")
  for await (const chunk of process.stdin) source += chunk
  return source
}

main().catch((error) => {
  if (error?.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
    error.message = error.message.split(". To specify a positional argument")[0] + "\nRun cad-ts --help for usage."
  }
  console.error("cad-ts: " + (error instanceof Error ? error.message : String(error)))
  process.exitCode = 1
})
