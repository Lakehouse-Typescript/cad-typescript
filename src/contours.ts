import * as cad from "replicad"
import type { BooleanOp } from "./model.js"

export function roundedRectangle(w: number, h: number, r: number, splitClosed: boolean) {
  // A fully rounded end has no straight edge for the first tangent arc.
  if (r < w / 2) return cad.drawRoundedRectangle(w, h, r)
  if (w === h) return splitClosed ? cad.drawCircle(r) : cad.drawSingleCircle(r)
  return cad.drawRoundedRectangle(h, w, r).rotate(90, [0, 0])
}

export function ellipseInset(rx: number, ry: number, depth: number) {
  const a = Math.max(rx, ry),
    b = Math.min(rx, ry)
  if (depth >= b) throw new Error("Offset consumes the ellipse")
  if (a === b || depth < (b * b) / a) return
  // Past the tightest radius of curvature the inward normals cross. Keep
  // the portion of each parallel curve between its two major-axis crossings.
  const sin2 = (((depth * a) / b) ** 2 - b ** 2) / (a ** 2 - b ** 2)
  const start = Math.asin(Math.sqrt(Math.max(0, Math.min(1, sin2))))
  const arc = cad.drawParametricFunction(
    (t) => {
      const x = Math.cos(t),
        y = Math.sin(t),
        k = depth / Math.hypot(b * x, a * y)
      return [x * (a - b * k), y * (b - a * k)]
    },
    { start, stop: Math.PI - start, pointsCount: 128 },
    { tolerance: 1e-7 },
  )
  const drawing = new cad.Drawing(
    new cad.Blueprint([...arc.blueprint.curves, ...arc.rotate(180, [0, 0]).blueprint.curves]),
  )
  return rx < ry ? drawing.rotate(90, [0, 0]) : drawing
}

// Replicad's Drawing.blueprint exposes only single outlines. Work with the
// underlying Shape2D for operations that must distinguish holes from islands.
function contours(drawing: cad.Drawing) {
  const shape = drawing["innerShape"]
  if (shape === undefined) throw new Error("Unable to resolve drawing contours")
  return shape
}

type Region = cad.Blueprint | cad.CompoundBlueprint

function regions(shape: cad.Shape2D): Region[] {
  if (!shape) return []
  return shape instanceof cad.Blueprints ? shape.blueprints : [shape]
}

function loops(region: Region) {
  return region instanceof cad.Blueprint ? [region] : region.blueprints
}

function group(parts: Region[]): cad.Shape2D {
  return parts.length > 1 ? new cad.Blueprints(parts) : (parts[0] ?? null)
}

// A periodic conic has a single endpoint. Five shared points distinguish
// coincident conics from two distinct conics, which intersect at most four times.
function sameConic(a: Region, b: Region) {
  if (!(a instanceof cad.Blueprint && b instanceof cad.Blueprint)) return false
  if (a.curves.length !== 1 || b.curves.length !== 1) return false
  const first = a.curves[0],
    second = b.curves[0]
  if (
    !["CIRCLE", "ELLIPSE"].includes(first.geomType) ||
    !["CIRCLE", "ELLIPSE"].includes(second.geomType)
  )
    return false
  const start = first.firstParameter,
    step = (first.lastParameter - start) / 5
  for (let i = 0; i < 5; i++) if (!second.isOnCurve(first.value(start + i * step))) return false
  return true
}

// When outlines do not cross, each complete loop is either part of the
// result or redundant. Keep it exactly when crossing it changes material.
function nestedRegions(op: BooleanOp, shapes: cad.Shape2D[]) {
  const boundaries: { loop: cad.Blueprint; owners: number[] }[] = []
  for (const [index, shape] of shapes.entries()) {
    for (const loop of regions(shape).flatMap(loops)) {
      let duplicate = false
      for (const other of boundaries) {
        if (loop.boundingBox.isOut(other.loop.boundingBox)) continue
        if (sameConic(loop, other.loop)) {
          other.owners.push(index)
          duplicate = true
          break
        }
        if (loop.intersects(other.loop)) return undefined
      }
      if (!duplicate) boundaries.push({ loop, owners: [index] })
    }
  }
  const inside = new Array<boolean>(shapes.length)
  const toggle = (owners: number[]) => {
    for (const i of owners) inside[i] = !inside[i]
  }
  const material = () => {
    if (op === "add") return inside.some(Boolean)
    if (op === "intersect") return inside.every(Boolean)
    return inside[0] && inside.indexOf(true, 1) < 0
  }
  const kept: cad.Blueprint[] = []
  for (const edge of boundaries) {
    inside.fill(false)
    const point = edge.loop.firstPoint
    for (const other of boundaries)
      if (edge !== other && other.loop.isInside(point)) toggle(other.owners)
    const before = material()
    toggle(edge.owners)
    if (before !== material()) kept.push(edge.loop)
  }
  return group(cad.organiseBlueprints(kept).blueprints)
}

// Fuse connected pairs explicitly. Contained contours need the same material
// union as intersecting ones, including an island that grows past a bore.
function fuseContours(shapes: cad.Shape2D[]) {
  const parts: Region[] = []
  for (let region of shapes.flatMap(regions)) {
    for (let i = parts.length - 1; i >= 0; i--) {
      if (region.boundingBox.isOut(parts[i].boundingBox)) continue
      const joined = sameConic(parts[i], region) ? [region] : regions(cad.fuse2D(parts[i], region))
      if (joined.length !== 1) continue
      region = joined[0]
      parts.splice(i, 1)
    }
    parts.push(region)
  }
  return group(parts)
}

function offsetLoop(shape: cad.Blueprint, distance: number): cad.Shape2D {
  // An inward offset can consume the whole outline, including a hole.
  if (distance < 0) {
    const { width, height } = shape.boundingBox
    if (Math.min(width, height) + 2 * distance < 1e-6) return null
  }
  return contours(new cad.Drawing(shape).offset(distance))
}

export function offsetDrawing(drawing: cad.Drawing, distance: number) {
  const parts = regions(contours(drawing)).map((region) => {
    const [outside, ...holes] = loops(region)
    const material = offsetLoop(outside, distance)
    const bores = fuseContours(holes.map((hole) => offsetLoop(hole, -distance)))
    return cad.cut2D(material, bores)
  })
  return new cad.Drawing(fuseContours(parts))
}

function cutContours(a: cad.Shape2D, b: cad.Shape2D) {
  return group(
    regions(a).flatMap((region) => {
      const [outside, ...holes] = loops(region)
      const tools = fuseContours([...holes, b])
      if (regions(tools).some((tool) => sameConic(outside, tool))) return []
      return regions(cad.cut2D(outside, tools))
    }),
  )
}

function intersectContours(a: cad.Shape2D, b: cad.Shape2D) {
  const parts: Region[] = []
  for (const first of regions(a)) {
    const [outerA, ...holesA] = loops(first)
    for (const second of regions(b)) {
      const [outerB, ...holesB] = loops(second)
      const common = sameConic(outerA, outerB) ? outerA : cad.intersect2D(outerA, outerB)
      // Subtract the union once so nested bores leave a single opening.
      if (common) parts.push(...regions(cutContours(common, fuseContours([...holesA, ...holesB]))))
    }
  }
  return group(parts)
}

export function combineDrawings(op: BooleanOp, drawings: cad.Drawing[]) {
  const shapes = drawings.map(contours)
  if (shapes.some((shape) => shape && !(shape instanceof cad.Blueprint))) {
    const nested = nestedRegions(op, shapes)
    if (nested !== undefined) return new cad.Drawing(nested)
  }
  switch (op) {
    case "add":
      return new cad.Drawing(fuseContours(shapes))
    case "cut":
      return new cad.Drawing(cutContours(shapes[0], fuseContours(shapes.slice(1))))
    case "intersect":
      return new cad.Drawing(shapes.reduce(intersectContours))
  }
}
