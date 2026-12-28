import init from "replicad-opencascadejs"
import { roundedRectangle, ellipseInset, offsetDrawing, combineDrawings } from "./contours.js"
import * as cad from "replicad"
import { dimension, type Values } from "./dimensions.js"
import type {
  Axis,
  BooleanOp,
  Design,
  Dimension,
  EdgeSelection,
  Feature,
  Plane,
  Point2,
  Point3,
  Profile,
  Side,
  Solid,
} from "./model.js"

let ready: Promise<void> | undefined

/** The first call sets the WASM location. Node resolves the installed module automatically. */
export function initialize(options: { wasmBinary?: Uint8Array; wasmUrl?: string } = {}): Promise<void> {
  if (!ready) {
    const { wasmBinary, wasmUrl } = options
    ready = (async () => {
      // This kernel build resolves a URL even when given wasmBinary. Supply its
      // instantiation hook to keep embedded viewers entirely on local bytes.
      const module = wasmBinary && (await WebAssembly.compile(Uint8Array.from(wasmBinary)))
      const kernel = await init({
        ...(module
          ? {
              instantiateWasm(
                imports: WebAssembly.Imports,
                receive: (instance: WebAssembly.Instance) => void,
              ) {
                const instance = new WebAssembly.Instance(module, imports)
                receive(instance)
                return instance.exports
              },
            }
          : {}),
        ...(wasmUrl ? { locateFile: () => wasmUrl } : {}),
        print: () => {},
        printErr: () => {},
      })
      cad.setOC(kernel)
    })().catch((error) => {
      ready = undefined
      throw error
    })
  }
  return ready
}

type XYZ = [number, number, number]
const sides: Record<Side, [number, 0 | 1]> = {
  left: [0, 0],
  right: [0, 1],
  front: [1, 0],
  back: [1, 1],
  bottom: [2, 0],
  top: [2, 1],
}
const axes: Record<Axis, XYZ> = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }
const normals: Record<Plane, number> = { XY: 2, YZ: 0, XZ: 1 }

/** @internal */
export function bounds(shape: cad.AnyShape) {
  const box = shape.boundingBox
  try {
    return box.bounds
  } finally {
    box.delete()
  }
}

function onPlane(index: number, position: number) {
  return ({ element }: { element: cad.Edge | cad.Face }) =>
    bounds(element).every((pt) => Math.abs(pt[index] - position) < 1e-5)
}
function extreme(shape: cad.Shape3D, side: Side) {
  const [index, end] = sides[side]
  return onPlane(index, bounds(shape)[end][index])
}

function positive(x: number, label: string) {
  if (x < 1e-6) throw new Error(label + " must be at least 0.000001 mm")
  return x
}
function count(n: number, lower = 1, upper = 256) {
  if (!Number.isInteger(n) || n < lower || n > upper)
    throw new Error("Expected an integer from " + lower + " to " + upper)
  return n
}

/** @internal */
export function checkSolid(shape: cad.Shape3D) {
  if (shape.isNull) throw new Error("The result is empty")
  const solids = shape.solids
  if (!solids.length) throw new Error("The result contains no solid material")
  for (const solid of solids) solid.delete()
  checkTopology(shape)
}

/** @internal */
export function checkTopology(shape: cad.AnyShape) {
  const analyzer = new (cad.getOC().BRepCheck_Analyzer)(shape.wrapped, true, false, false)
  try {
    if (!analyzer.IsValid())
      throw new Error("Invalid topology. Check for self-intersections or coincident edges")
  } finally {
    analyzer.delete()
  }
}

class Builder {
  private owned = new Set<cad.Shape3D>()
  private copies = 0
  constructor(private readonly values: Values) {}
  private n(d: Dimension) {
    return dimension(d, this.values)
  }
  private xy([x, y]: Point2): [number, number] {
    return [this.n(x), this.n(y)]
  }
  private xyz([x, y, z]: Point3 = [0, 0, 0]): XYZ {
    return [this.n(x), this.n(y), this.n(z)]
  }
  private size(d: Dimension, label = "Size") {
    return positive(this.n(d), label)
  }
  private place(drawing: cad.Drawing, p: Profile) {
    if (p.angle !== undefined) drawing = drawing.rotate(this.n(p.angle), [0, 0])
    if (p.center) drawing = drawing.translate(this.xy(p.center))
    return drawing
  }

  draw(p: Profile, splitClosed = false): cad.Drawing {
    let drawing: cad.Drawing
    switch (p.kind) {
      case "rectangle": {
        const w = this.size(p.width),
          h = this.size(p.depth),
          r = this.n(p.radius ?? 0)
        if (r < 0 || r > Math.min(w, h) / 2)
          throw new Error("Corner radius must fit within half the smaller dimension")
        drawing = roundedRectangle(w, h, r, splitClosed)
        break
      }
      case "slot": {
        const l = this.size(p.length),
          w = this.size(p.width)
        if (l < w) throw new Error("Slot length must be at least its width")
        drawing = roundedRectangle(l, w, w / 2, splitClosed)
        break
      }
      case "circle":
        drawing = (splitClosed ? cad.drawCircle : cad.drawSingleCircle)(this.size(p.radius, "Radius"))
        break
      case "ellipse": {
        const rx = this.size(p.rx),
          ry = this.size(p.ry)
        // Split arcs use the major axis first to preserve the offset direction.
        if (!splitClosed) drawing = cad.drawSingleEllipse(rx, ry)
        else if (rx === ry) drawing = cad.drawCircle(rx)
        else if (rx < ry) drawing = cad.drawEllipse(ry, rx).rotate(90, [0, 0])
        else drawing = cad.drawEllipse(rx, ry)
        break
      }
      case "regularPolygon":
        drawing = cad.drawPolysides(this.size(p.radius), count(this.n(p.sides), 3, 2048))
        break
      case "polygon": {
        const pen = cad.draw(this.xy(p.points[0]))
        for (const pt of p.points.slice(1)) pen.lineTo(this.xy(pt))
        drawing = pen.close()
        break
      }
      case "path": {
        const pen = cad.draw(this.xy(p.start))
        for (const seg of p.segments) {
          if ("line" in seg) pen.lineTo(this.xy(seg.line))
          else if ("arc" in seg) pen.threePointsArcTo(this.xy(seg.arc), this.xy(seg.via))
          else
            pen.cubicBezierCurveTo(
              this.xy(seg.bezier),
              this.xy(seg.controls[0]),
              this.xy(seg.controls[1]),
            )
        }
        drawing = pen.close()
        break
      }
      case "offset": {
        // Offset joins need at least two segments, including on periodic curves.
        const distance = this.n(p.distance)
        if (p.profile.kind === "circle" && this.size(p.profile.radius) + distance < 1e-6)
          throw new Error("Offset consumes the circle")
        if (distance === 0) {
          drawing = this.draw(p.profile, splitClosed)
          break
        }
        // Offset in local coordinates so a rotation preserves the collapse limit.
        const source = { ...p.profile, angle: undefined, center: undefined }
        const inset =
          source.kind === "ellipse" && distance < 0
            ? ellipseInset(this.size(source.rx), this.size(source.ry), -distance)
            : undefined
        drawing = this.place(inset ?? offsetDrawing(this.draw(source, true), distance), p.profile)
        break
      }
      case "region":
        drawing = combineDrawings(
          p.op,
          p.profiles.map((q) => this.draw(q, splitClosed)),
        )
        break
    }
    return this.place(drawing, p)
  }

  // Transformations consume their input. Boolean operations retain both operands.
  private own(s: cad.Shape3D) {
    this.owned.add(s)
    return s
  }
  private release(s: cad.Shape3D) {
    this.owned.delete(s)
    s.delete()
  }
  private combine(a: cad.Shape3D, b: cad.Shape3D, op: BooleanOp) {
    const result = this.own(op === "add" ? a.fuse(b) : op === "cut" ? a.cut(b) : a.intersect(b))
    this.release(a)
    this.release(b)
    return result
  }
  private fuse(shapes: cad.Shape3D[]): cad.Shape3D {
    if (shapes.length === 1) return shapes[0]
    const split = Math.floor(shapes.length / 2)
    return this.combine(this.fuse(shapes.slice(0, split)), this.fuse(shapes.slice(split)), "add")
  }
  private solid(s: Solid): cad.Shape3D {
    return this.own(this.compile(s))
  }
  private compile(s: Solid): cad.Shape3D {
    switch (s.kind) {
      case "box": {
        const [w, h, z] = this.xyz(s.size).map((x) => positive(x, "Box dimension"))
        return cad.makeBox([-w / 2, -h / 2, 0], [w / 2, h / 2, z])
      }
      case "cylinder":
        return cad.makeCylinder(this.size(s.radius, "Radius"), this.size(s.height, "Height"))
      case "sphere":
        return cad.makeSphere(this.size(s.radius, "Radius"))
      case "cone": {
        const a = this.n(s.bottom),
          b = this.n(s.top),
          h = this.size(s.height)
        if (Math.min(a, b) < 0 || Math.max(a, b) < 1e-6)
          throw new Error("Provide non-negative radii with at least one positive radius")
        const pen = cad.draw([0, 0])
        if (a) pen.lineTo([a, 0])
        pen.lineTo([b, h])
        if (b) pen.lineTo([0, h])
        return pen.close().sketchOnPlane("XZ").revolve("Z").asShape3D()
      }
      case "torus": {
        const major = this.size(s.major),
          minor = this.size(s.minor)
        if (minor >= major) throw new Error("Minor radius must be smaller than major radius")
        return cad
          .drawSingleCircle(minor)
          .translate(major, 0)
          .sketchOnPlane("XZ")
          .revolve("Z")
          .asShape3D()
      }
      case "extrude": {
        const h = this.n(s.height),
          twist = this.n(s.twist ?? 0)
        positive(Math.abs(h), "Extrusion depth")
        const sketch = this.draw(s.profile).sketchOnPlane(s.plane ?? "XY")
        return sketch.extrude(h, twist ? { twistAngle: twist } : {}).asShape3D()
      }
      case "revolve": {
        const angle = this.n(s.angle ?? 360)
        if (angle <= 0 || angle > 360)
          throw new Error("Revolution angle must be greater than 0 and at most 360 degrees")
        const drawing = this.draw(s.profile)
        if (drawing.boundingBox.bounds[0][0] < -1e-6)
          throw new Error("Keep the profile on the non-negative side of the revolution axis")
        return drawing.sketchOnPlane("XZ").revolve("Z", { angle }).asShape3D()
      }
      case "loft": {
        let lastZ = -Infinity
        const sketches = s.sections.map((section) => {
          const z = this.n(section.z)
          if (z <= lastZ) throw new Error("Loft sections must have increasing heights")
          lastZ = z
          const sketch = this.draw(section.profile).sketchOnPlane("XY", z)
          if (!(sketch instanceof cad.Sketch))
            throw new Error("Each loft section needs a single closed outline")
          return sketch
        })
        return sketches[0].loftWith(sketches.slice(1), { ruled: s.ruled ?? false })
      }
      case "translate":
        return this.solid(s.shape).translate(this.xyz(s.by))
      case "rotate":
        return this.solid(s.shape).rotate(this.n(s.angle), this.xyz(s.origin), axes[s.axis])
      case "mirror":
        return this.solid(s.shape).mirror(s.plane, this.xyz(s.origin))
      case "scale":
        return this.solid(s.shape).scale(this.size(s.factor, "Scale factor"), this.xyz(s.origin))
      case "linearPattern":
      case "polarPattern": {
        const n = count(this.n(s.count))
        const child = this.solid(s.shape)
        const instances = [child]
        for (let i = 1; i < n; i++) {
          const copy = this.own(child.clone())
          if (s.kind === "linearPattern") {
            const [x, y, z] = this.xyz(s.step)
            instances.push(this.own(copy.translate([x * i, y * i, z * i])))
          } else {
            const pitch = this.n(s.pitch ?? 360 / n)
            instances.push(this.own(copy.rotate(i * pitch, this.xyz(s.origin), axes[s.axis ?? "Z"])))
          }
        }
        return this.fuse(instances)
      }
      case "combine": {
        const shapes = s.shapes.map((q) => this.solid(q))
        return s.op === "add" ? this.fuse(shapes) : shapes.reduce((a, b) => this.combine(a, b, s.op))
      }
    }
  }

  private checkPatternSize(s: Solid, multiplier = 1): void {
    if (s.kind === "combine") {
      for (const q of s.shapes) this.checkPatternSize(q, multiplier)
      return
    }
    if ("shape" in s) {
      this.checkPatternSize(s.shape, multiplier * ("count" in s ? count(this.n(s.count)) : 1))
      return
    }
    this.copies += multiplier
    if (this.copies > 2048) throw new Error("Design exceeds 2048 primitive instances")
  }
  private edges(finder: cad.EdgeFinder, shape: cad.Shape3D, selection: EdgeSelection) {
    if (typeof selection === "object") {
      if ("parallel" in selection) return finder.ofCurveType("LINE").inDirection(selection.parallel)
      return finder.when(onPlane(normals[selection.plane], this.n(selection.position)))
    }
    switch (selection) {
      case "all":
        return finder
      case "vertical":
        return finder.ofCurveType("LINE").inDirection("Z")
      case "circular":
        return finder.ofCurveType("CIRCLE")
      case "straight":
        return finder.ofCurveType("LINE")
      default:
        return finder.when(extreme(shape, selection))
    }
  }
  private hollow(body: cad.Shape3D, side: Side, thickness: number) {
    const isOpening = extreme(body, side)
    const faces = body.faces
    try {
      if (!faces.some((element) => isOpening({ element })))
        throw new Error("The " + side + " side has no planar face to open")
    } finally {
      for (const face of faces) face.delete()
    }
    const [lo, hi] = bounds(body)
    const axis = sides[side][0]
    if (hi.some((x, i) => x - lo[i] <= thickness * (axis === i ? 1 : 2)))
      throw new Error("Wall thickness leaves no room for a cavity")
    const result = this.own(body.shell(thickness, (f) => f.when(isOpening)))
    const before = cad.measureShapeVolumeProperties(body)
    const after = cad.measureShapeVolumeProperties(result)
    try {
      if (!(after.volume > 0 && after.volume < before.volume * (1 - 1e-12)))
        throw new Error("Shell did not form an interior cavity")
    } finally {
      before.delete()
      after.delete()
    }
    return result
  }
  private feature(feature: Feature, body?: cad.Shape3D): cad.Shape3D {
    if ("shape" in feature) {
      this.checkPatternSize(feature.shape)
      const tool = this.solid(feature.shape)
      return body ? this.combine(body, tool, feature.op) : tool
    }
    if (!body) throw new Error("Add a solid before applying a finishing feature")
    const result =
      feature.op === "shell"
        ? this.hollow(body, feature.open, this.size(feature.thickness, "Wall thickness"))
        : body[feature.op](this.size(feature.size), (f) => this.edges(f, body, feature.edges))
    this.release(body)
    return this.own(result)
  }
  build(design: Design) {
    let body: cad.Shape3D | undefined
    try {
      for (const [index, feature] of design.features.entries()) {
        if (feature.suppressed) continue
        try {
          body = this.feature(feature, body)
          checkSolid(body)
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "Geometry operation failed. Check dimensions and selection"
          throw new Error("Feature " + (index + 1) + " (“" + feature.name + "”): " + message, {
            cause: error,
          })
        }
      }
      if (!body) throw new Error("The design contains no active features")
      this.owned.delete(body)
      return body
    } finally {
      for (const s of this.owned) s.delete()
    }
  }
}

/** @internal */
export function buildShape(design: Design, values: Values) {
  return new Builder(values).build(design)
}

/** @internal */
export function profileFaces(profile: Profile, values: Values): cad.Face | cad.Shape3D {
  const sketch = new Builder(values).draw(profile).sketchOnPlane("XY")
  if (sketch instanceof cad.Sketches) {
    try {
      return sketch.faces().asShape3D()
    } finally {
      for (const s of sketch.sketches) s.delete()
    }
  }
  try {
    return sketch.face()
  } finally {
    if (sketch instanceof cad.Sketch || sketch instanceof cad.CompoundSketch) sketch.delete()
  }
}
