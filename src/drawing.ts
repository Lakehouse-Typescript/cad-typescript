import * as cad from "replicad"
import { bounds, initialize, profileFaces, checkTopology } from "./kernel.js"
import { parseProfile } from "./design.js"
import type { Values } from "./dimensions.js"
import type { Plane, Profile } from "./model.js"

export type XY = [number, number]
export type DrawingEntity = { hidden: boolean } & (
  | { kind: "line"; from: XY; to: XY }
  | { kind: "circle"; center: XY; radius: number }
  | { kind: "arc"; center: XY; radius: number; from: XY; to: XY; sweep: number }
)
export interface Drawing {
  plane: Plane
  min: XY
  max: XY
  entities: DrawingEntity[]
}
export interface ProjectionOptions {
  plane?: Plane
  hidden?: boolean
  /** Maximum sampled chord deviation for non-circular curves in mm. */
  tolerance?: number
}

const fmt = (x: number) => Number(x.toFixed(8)).toString()
const coord = (pt: XY) => pt.map(fmt).join(" ")
const angle = (p: XY, c: XY) => ((Math.atan2(p[1] - c[1], p[0] - c[0]) * 180) / Math.PI + 360) % 360
const distance = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

function projectEdge(
  edge: cad.Edge,
  hidden: boolean,
  tolerance: number,
  add: (entity: DrawingEntity) => void,
) {
  const curve = new (cad.getOC().BRepAdaptor_Curve)(edge.wrapped)
  try {
    function point(t: number): XY {
      const p = curve.Value(t)
      try {
        return [p.X(), p.Y()]
      } finally {
        p.delete()
      }
    }
    const first = curve.FirstParameter(),
      last = curve.LastParameter()
    const from = point(first),
      to = point(last)
    const type = edge.geomType
    if (type === "LINE") {
      add({ kind: "line", from, to, hidden })
      return
    }
    if (type === "CIRCLE") {
      const circle = curve.Circle(),
        origin = circle.Location(),
        axis = circle.Axis(),
        direction = axis.Direction()
      try {
        const center: XY = [origin.X(), origin.Y()],
          radius = circle.Radius()
        const sweep = last - first
        if (Math.abs(sweep - 2 * Math.PI) < 1e-8) add({ kind: "circle", center, radius, hidden })
        else {
          const [a, b] = direction.Z() > 0 ? [from, to] : [to, from]
          add({ kind: "arc", center, radius, from: a, to: b, sweep, hidden })
        }
      } finally {
        direction.delete()
        axis.delete()
        origin.delete()
        circle.delete()
      }
      return
    }
    // Subdivide other conics and splines in parameter space. Checking quarter
    // points also catches S-shaped spans whose midpoint lies on the chord.
    function trace(t0: number, a: XY, t1: number, b: XY, depth: number): void {
      const tm = (t0 + t1) / 2,
        mid = point(tm)
      const deviates = (t: number, p: XY) =>
        distance(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) > tolerance
      if (
        depth < 2 ||
        deviates(0.5, mid) ||
        deviates(0.25, point((t0 + tm) / 2)) ||
        deviates(0.75, point((tm + t1) / 2))
      ) {
        if (depth === 18) throw new Error("Projection tolerance requires too many segments")
        trace(t0, a, tm, mid, depth + 1)
        trace(tm, mid, t1, b, depth + 1)
      } else add({ kind: "line", from: a, to: b, hidden })
    }
    trace(first, from, last, to, 0)
  } finally {
    curve.delete()
  }
}

/** @internal */
export function projectShape(
  shape: cad.Shape3D,
  { plane = "XY", hidden = false, tolerance = 0.02 }: ProjectionOptions = {},
): Drawing {
  if (!["XY", "XZ", "YZ"].includes(plane)) throw new Error("Choose the XY, XZ or YZ plane")
  const camera = cad.lookFromPlane(plane)
  try {
    return collectEdges(cad.makeProjectedEdges(shape, camera, hidden), plane, tolerance)
  } finally {
    camera.delete()
  }
}

export interface Sketch extends Drawing {
  area: number
  perimeter: number
  regions: number
}

/** Measure closed profiles in the XY plane and extract their actual cutting contours. */
export async function sketch(profile: Profile, values: Values = {}, tolerance = 0.02): Promise<Sketch> {
  const checked = parseProfile(profile)
  await initialize()
  const shape = profileFaces(checked, values)
  try {
    checkTopology(shape)
    const surface = cad.measureShapeSurfaceProperties(shape)
    const outline = cad.measureShapeLinearProperties(shape)
    try {
      const faces = shape.faces
      for (const f of faces) f.delete()
      if (!faces.length || !(surface.area > 0))
        throw new Error("Expected a closed profile with positive area")
      const drawing = collectEdges({ visible: shape.edges, hidden: [] }, "XY", tolerance)
      return { ...drawing, area: surface.area, perimeter: outline.length, regions: faces.length }
    } finally {
      surface.delete()
      outline.delete()
    }
  } finally {
    shape.delete()
  }
}

function collectEdges(
  edges: { visible: cad.Edge[]; hidden: cad.Edge[] },
  plane: Plane,
  tolerance: number,
): Drawing {
  const min: XY = [Infinity, Infinity],
    max: XY = [-Infinity, -Infinity]
  const entities: DrawingEntity[] = []
  const seen = new Set<string>()
  const key = (p: XY) => p.map((v) => Math.round(v * 1e6)).join(",")
  function add(e: DrawingEntity) {
    if (e.kind === "line" && distance(e.from, e.to) < 1e-7) return
    const id =
      e.kind === "line"
        ? [key(e.from), key(e.to)].sort().join(";")
        : e.kind === "circle"
          ? "c" + key(e.center) + ";" + Math.round(e.radius * 1e6)
          : "a" + [key(e.center), key(e.from), key(e.to)].join(";")
    if (!seen.has(id)) {
      seen.add(id)
      entities.push(e)
    }
  }
  try {
    if (!Number.isFinite(tolerance) || tolerance < 1e-6)
      throw new Error("Drawing tolerance must be at least 0.000001 mm")
    for (const group of [edges.visible, edges.hidden]) {
      for (const edge of group) {
        const [lo, hi] = bounds(edge)
        for (let i = 0; i < 2; i++) {
          min[i] = Math.min(min[i], lo[i])
          max[i] = Math.max(max[i], hi[i])
        }
        projectEdge(edge, group === edges.hidden, tolerance, add)
      }
    }
  } finally {
    for (const e of [...edges.visible, ...edges.hidden]) e.delete()
  }
  if (!entities.length) throw new Error("Projection has no drawable edges")
  return { plane, min, max, entities }
}

export function drawingSVG({ min, max, entities }: Drawing, margin = 1) {
  if (!Number.isFinite(margin) || margin < 0) throw new Error("Margin must be non-negative")
  const w = max[0] - min[0] + 2 * margin,
    h = max[1] - min[1] + 2 * margin
  const view = [min[0] - margin, -max[1] - margin, w, h].map(fmt).join(" ")
  const paths = entities.map((e) => {
    const style = e.hidden ? ' stroke-dasharray="1.5 1" stroke="#77808c"' : ""
    if (e.kind === "circle")
      return (
        '<circle cx="' +
        fmt(e.center[0]) +
        '" cy="' +
        fmt(e.center[1]) +
        '" r="' +
        fmt(e.radius) +
        '"' +
        style +
        "/>"
      )
    const command =
      e.kind === "line"
        ? "L"
        : "A" + fmt(e.radius) + " " + fmt(e.radius) + " 0 " + Number(e.sweep > Math.PI) + " 1 "
    return '<path d="M' + coord(e.from) + command + coord(e.to) + '"' + style + "/>"
  })
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      fmt(w) +
      'mm" height="' +
      fmt(h) +
      'mm" viewBox="' +
      view +
      '">',
    '<g fill="none" stroke="#172434" stroke-width="0.2" stroke-linejoin="round" transform="scale(1 -1)">',
    ...paths,
    "</g>",
    "</svg>",
    "",
  ].join("\n")
}

export function drawingDXF({ entities }: Drawing) {
  const lines: (string | number)[] = []
  const section = (name: string) => lines.push(0, "SECTION", 2, name)
  const table = (name: string, handle: string, count: number) => {
    lines.push(0, "TABLE", 2, name, 5, handle, 330, "0", 100, "AcDbSymbolTable", 70, count)
  }
  const record = (type: string, handle: string, owner: string, subclass: string, name: string) => {
    lines.push(
      0,
      type,
      5,
      handle,
      330,
      owner,
      100,
      "AcDbSymbolTableRecord",
      100,
      subclass,
      2,
      name,
      70,
      0,
    )
  }
  section("HEADER")
  lines.push(9, "$ACADVER", 1, "AC1015", 9, "$INSUNITS", 70, 4, 9, "$MEASUREMENT", 70, 1)
  lines.push(9, "$HANDSEED", 5, (256 + entities.length).toString(16).toUpperCase(), 0, "ENDSEC")
  section("TABLES")
  table("LTYPE", "10", 4)
  for (const [i, name] of ["BYBLOCK", "BYLAYER", "CONTINUOUS", "HIDDEN"].entries()) {
    const dashed = name === "HIDDEN"
    record("LTYPE", String(11 + i), "10", "AcDbLinetypeTableRecord", name)
    lines.push(3, dashed ? "Hidden edges" : "", 72, 65, 73, dashed ? 2 : 0, 40, dashed ? 2.5 : 0)
    if (dashed) lines.push(49, 1.5, 74, 0, 49, -1, 74, 0)
  }
  lines.push(0, "ENDTAB")
  table("LAYER", "20", 3)
  for (const [i, name] of ["0", "VISIBLE", "HIDDEN"].entries()) {
    const hidden = name === "HIDDEN"
    record("LAYER", String(21 + i), "20", "AcDbLayerTableRecord", name)
    lines.push(62, hidden ? 8 : 7, 6, hidden ? "HIDDEN" : "CONTINUOUS")
  }
  lines.push(0, "ENDTAB", 0, "ENDSEC")
  section("ENTITIES")
  let handle = 256
  for (const e of entities) {
    lines.push(
      0,
      e.kind.toUpperCase(),
      5,
      (handle++).toString(16).toUpperCase(),
      100,
      "AcDbEntity",
      8,
      e.hidden ? "HIDDEN" : "VISIBLE",
    )
    if (e.kind === "line")
      lines.push(
        100,
        "AcDbLine",
        10,
        fmt(e.from[0]),
        20,
        fmt(e.from[1]),
        30,
        0,
        11,
        fmt(e.to[0]),
        21,
        fmt(e.to[1]),
        31,
        0,
      )
    else {
      lines.push(100, "AcDbCircle", 10, fmt(e.center[0]), 20, fmt(e.center[1]), 30, 0, 40, fmt(e.radius))
      if (e.kind === "arc")
        lines.push(100, "AcDbArc", 50, fmt(angle(e.from, e.center)), 51, fmt(angle(e.to, e.center)))
    }
  }
  lines.push(0, "ENDSEC", 0, "EOF", "")
  return lines.join("\r\n")
}
