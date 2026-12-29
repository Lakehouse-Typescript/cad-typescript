/// <reference lib="esnext.disposable" preserve="true" />
import * as cad from "replicad"
import { buildShape, checkSolid, initialize, bounds } from "./kernel.js"
import { add, type Design, type Solid, type Plane } from "./model.js"
import { parseDesign, withParameters } from "./design.js"
import { resolveParameters, type Values } from "./dimensions.js"
import {
  meshSettings,
  meshOBJ,
  meshSTL,
  triangulate,
  weldSurface,
  type Mesh,
  type SurfaceMesh,
  type Tessellation,
} from "./mesh.js"
import { drawingDXF, drawingSVG, projectShape, type Drawing, type ProjectionOptions } from "./drawing.js"

export type Vector3 = [number, number, number]
export interface Measurements {
  min: Vector3
  max: Vector3
  size: Vector3
  centerOfMass: Vector3
  volume: number
  area: number
  solids: number
  faces: number
  edges: number
}
export type Format = "step" | "stl" | "obj" | "svg" | "dxf" | "json"

function meshOrigin({ origin = [0, 0, 0] }: Tessellation): Vector3 {
  if (!Array.isArray(origin) || origin.length !== 3 || ![...origin].every(Number.isFinite))
    throw new Error("Expected a finite XYZ mesh origin")
  return [origin[0], origin[1], origin[2]]
}

function count(items: { delete(): void }[]) {
  for (const item of items) item.delete()
  return items.length
}

function measure(shape: cad.Shape3D): Measurements {
  const [min, max] = bounds(shape)
  const mass = cad.measureShapeVolumeProperties(shape),
    surface = cad.measureShapeSurfaceProperties(shape)
  try {
    if (!(mass.volume > 0) || !Number.isFinite(mass.volume))
      throw new Error("Expected a solid with positive volume")
    return {
      min,
      max,
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      centerOfMass: mass.centerOfMass,
      volume: mass.volume,
      area: surface.area,
      solids: count(shape.solids),
      faces: count(shape.faces),
      edges: count(shape.edges),
    }
  } finally {
    mass.delete()
    surface.delete()
  }
}

/** A solid result owns its kernel resources. Call dispose() after the last export. */
export class Part {
  #shape: cad.Shape3D | undefined
  #lastMesh?: { settings: ReturnType<typeof meshSettings>; origin: Vector3; mesh: Mesh }
  readonly measurements: Measurements
  readonly name: string
  readonly design?: Design
  readonly values: Values

  /** @internal */
  static create(shape: cad.Shape3D, name: string, design?: Design, values?: Values) {
    return new Part(shape, name, design, values)
  }
  private constructor(shape: cad.Shape3D, name: string, design?: Design, values: Values = {}) {
    this.name = name
    this.design = design
    this.values = values
    this.#shape = shape
    try {
      this.measurements = measure(shape)
    } catch (error) {
      this.dispose()
      throw error
    }
  }

  get disposed() {
    return !this.#shape
  }
  get #live() {
    if (!this.#shape) throw new Error("Part has been disposed")
    return this.#shape
  }
  dispose() {
    this.#lastMesh = undefined
    this.#shape?.delete()
    this.#shape = undefined
  }
  [Symbol.dispose]() {
    this.dispose()
  }
  distanceTo(other: Part): number {
    return cad.measureDistanceBetween(this.#live, other.#live)
  }
  intersectionVolume(other: Part): number {
    const intersection = this.#live.intersect(other.#live)
    try {
      const mass = cad.measureShapeVolumeProperties(intersection)
      try {
        return mass.volume
      } finally {
        mass.delete()
      }
    } finally {
      intersection.delete()
    }
  }
  /** Keep the half-space above (+) or below (-) an axis coordinate. */
  section(plane: Plane, position: number, keep: "+" | "-" = "+"): Part {
    if (!Number.isFinite(position)) throw new Error("Position must be finite")
    if (!["XY", "XZ", "YZ"].includes(plane) || !["+", "-"].includes(keep))
      throw new Error("Invalid section plane or side")
    const reverse = plane === "XZ"
    const result = this.#live.cutPlane(
      plane,
      reverse ? -position : position,
      (keep === "+") !== reverse ? "positive" : "negative",
    )
    if (!result) throw new Error("Section contains no solid material")
    return new Part(result, this.name + " section")
  }
  #local<T>([x, y, z]: Vector3, read: (shape: cad.Shape3D) => T): T {
    const shape = this.#live
    if (x === 0 && y === 0 && z === 0) return read(shape)
    // The mesh extractor already rounds to Float32. Move the solid first.
    const copy = shape.clone()
    try {
      const local = copy.translate([-x, -y, -z])
      try {
        return read(local)
      } finally {
        local.delete()
      }
    } finally {
      copy.delete()
    }
  }
  #tessellate(options: Tessellation): Mesh {
    const settings = meshSettings(options)
    const origin = meshOrigin(options)
    const cached = this.#lastMesh
    if (
      cached &&
      settings.tolerance === cached.settings.tolerance &&
      settings.angularTolerance === cached.settings.angularTolerance &&
      origin.every((value, i) => value === cached.origin[i])
    )
      return cached.mesh
    const mesh = this.#local(origin, (shape) => triangulate(shape, settings))
    this.#lastMesh = { settings, origin, mesh }
    return mesh
  }
  mesh(options: Tessellation = {}): Mesh {
    const { positions, indices, normals, faces } = this.#tessellate(options)
    // A viewer can transfer these buffers to a worker and detach them.
    return {
      positions: positions.slice(),
      indices: indices.slice(),
      normals: normals.slice(),
      faces: faces.map(({ start, count }) => ({ start, count })),
    }
  }
  /** Share positions across surface patches and retain each surface's index range. */
  indexedMesh(options: Tessellation & { weldTolerance?: number } = {}): SurfaceMesh {
    return weldSurface(this.#tessellate(options), options.weldTolerance)
  }
  edgeLines(options: Tessellation = {}): Float32Array {
    return this.#local(meshOrigin(options), (shape) =>
      Float32Array.from(shape.meshEdges(meshSettings(options)).lines),
    )
  }
  project(options: ProjectionOptions = {}): Drawing {
    return projectShape(this.#live, options)
  }
  toSVG(options: ProjectionOptions & { margin?: number } = {}): string {
    return drawingSVG(this.project(options), options.margin)
  }
  toDXF(options: ProjectionOptions = {}): string {
    return drawingDXF(this.project(options))
  }
  toSTL(options: Tessellation = {}): Uint8Array {
    return meshSTL(this.#tessellate(options))
  }
  toOBJ(options: Tessellation = {}): string {
    return meshOBJ(this.#tessellate(options))
  }
  async toSTEP(): Promise<Uint8Array> {
    return new Uint8Array(await this.#live.blobSTEP().arrayBuffer())
  }

  async export(format: Format, options: ProjectionOptions & Tessellation = {}): Promise<Uint8Array> {
    const encode = (s: string) => new TextEncoder().encode(s)
    switch (format) {
      case "step":
        return this.toSTEP()
      case "stl":
        return this.toSTL(options)
      case "obj":
        return encode(this.toOBJ(options))
      case "dxf":
        return encode(this.toDXF(options))
      case "svg":
        return encode(this.toSVG(options))
      case "json":
        if (!this.design) throw new Error("Editable JSON requires a parametric design")
        return encode(JSON.stringify(this.design, null, 2) + "\n")
      default:
        throw new Error("Unknown export format " + String(format))
    }
  }
}

export async function build(input: Design | Solid, overrides: Values = {}): Promise<Part> {
  const source = parseDesign(
    input && typeof input === "object" && "kind" in input
      ? { name: "Part", features: [add("Solid", input)] }
      : input,
  )
  const design = Object.keys(overrides).length ? withParameters(source, overrides) : source
  const values = resolveParameters(design)
  await initialize()
  return Part.create(buildShape(design, values), design.name, design, values)
}

export async function readSTEP(
  input: Uint8Array | ArrayBuffer | Blob | string,
  name = "Imported STEP",
): Promise<Part> {
  const blob =
    input instanceof Blob
      ? input
      : new Blob([input instanceof Uint8Array ? Uint8Array.from(input) : input])
  if (!(await blob.slice(0, 256).text()).trimStart().startsWith("ISO-10303-21;"))
    throw new Error("Expected an ISO-10303-21 STEP file")
  await initialize()
  let shape: cad.AnyShape | undefined
  try {
    shape = await cad.importSTEP(blob)
    if (!cad.isShape3D(shape)) throw new Error("Expected a solid STEP shape")
    checkSolid(shape)
    return Part.create(shape, name)
  } catch (error) {
    shape?.delete()
    throw new Error("Unable to read a valid STEP solid", { cause: error })
  }
}
