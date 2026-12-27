/** Lengths are millimetres, angles are degrees. A string is a dimension expression. */
export type Dimension = number | string
export type Point2 = readonly [Dimension, Dimension]
export type Point3 = readonly [Dimension, Dimension, Dimension]
export type Axis = "X" | "Y" | "Z"
export type Plane = "XY" | "XZ" | "YZ"

export interface Parameter {
  value: number
  label?: string
  min?: number
  max?: number
  step?: number
  unit?: "mm" | "deg" | "count" | "ratio"
}

export type Segment =
  | { line: Point2 }
  | { arc: Point2; via: Point2 }
  | { bezier: Point2; controls: readonly [Point2, Point2] }

export type Profile = { center?: Point2; angle?: Dimension } & (
  | { kind: "rectangle"; width: Dimension; depth: Dimension; radius?: Dimension }
  | { kind: "slot"; length: Dimension; width: Dimension }
  | { kind: "circle"; radius: Dimension }
  | { kind: "ellipse"; rx: Dimension; ry: Dimension }
  | { kind: "regularPolygon"; sides: Dimension; radius: Dimension }
  | { kind: "polygon"; points: readonly Point2[] }
  | { kind: "path"; start: Point2; segments: readonly Segment[] }
  | { kind: "offset"; profile: Profile; distance: Dimension }
  | { kind: "region"; op: BooleanOp; profiles: readonly Profile[] }
)

export type BooleanOp = "add" | "cut" | "intersect"
export type Solid =
  | { kind: "box"; size: Point3 }
  | { kind: "cylinder"; radius: Dimension; height: Dimension }
  | { kind: "cone"; bottom: Dimension; top: Dimension; height: Dimension }
  | { kind: "sphere"; radius: Dimension }
  | { kind: "torus"; major: Dimension; minor: Dimension }
  | { kind: "extrude"; profile: Profile; height: Dimension; plane?: Plane; twist?: Dimension }
  | { kind: "revolve"; profile: Profile; angle?: Dimension }
  | { kind: "loft"; sections: readonly { z: Dimension; profile: Profile }[]; ruled?: boolean }
  | { kind: "translate"; shape: Solid; by: Point3 }
  | { kind: "rotate"; shape: Solid; angle: Dimension; axis: Axis; origin?: Point3 }
  | { kind: "mirror"; shape: Solid; plane: Plane; origin?: Point3 }
  | { kind: "scale"; shape: Solid; factor: Dimension; origin?: Point3 }
  | { kind: "linearPattern"; shape: Solid; count: Dimension; step: Point3 }
  | {
      kind: "polarPattern"
      shape: Solid
      count: Dimension
      axis?: Axis
      origin?: Point3
      pitch?: Dimension
    }
  | { kind: "combine"; op: BooleanOp; shapes: readonly Solid[] }

export type Side = "top" | "bottom" | "left" | "right" | "front" | "back"
export type EdgeSelection =
  | Side
  | "all"
  | "vertical"
  | "circular"
  | "straight"
  | { parallel: Axis }
  | { plane: Plane; position: Dimension }
export type Feature = { name: string; suppressed?: boolean } & (
  | { op: BooleanOp; shape: Solid }
  | { op: "fillet" | "chamfer"; size: Dimension; edges: EdgeSelection }
  | { op: "shell"; thickness: Dimension; open: Side }
)

export interface Design {
  name: string
  version?: 1
  parameters?: Readonly<Record<string, Parameter>>
  formulas?: Readonly<Record<string, Dimension>>
  constraints?: readonly { expression: Dimension; min?: number; max?: number; message: string }[]
  features: readonly Feature[]
}

export const rectangle = (width: Dimension, depth: Dimension, radius: Dimension = 0): Profile => ({
  kind: "rectangle",
  width,
  depth,
  radius,
})
export const circle = (radius: Dimension): Profile => ({ kind: "circle", radius })
export const ellipse = (rx: Dimension, ry: Dimension): Profile => ({ kind: "ellipse", rx, ry })
export const slot = (length: Dimension, width: Dimension): Profile => ({ kind: "slot", length, width })
export const polygon = (points: readonly Point2[]): Profile => ({ kind: "polygon", points })
export const regularPolygon = (sides: Dimension, radius: Dimension): Profile => ({
  kind: "regularPolygon",
  sides,
  radius,
})
export const path = (start: Point2, segments: readonly Segment[]): Profile => ({
  kind: "path",
  start,
  segments,
})
export const region = (op: BooleanOp, ...profiles: Profile[]): Profile => ({
  kind: "region",
  op,
  profiles,
})
export const offset = (profile: Profile, distance: Dimension): Profile => ({
  kind: "offset",
  profile,
  distance,
})

/** Boxes and cylinders sit on z=0 and are centred about the Z axis. */
export const box = (width: Dimension, depth: Dimension, height: Dimension): Solid => ({
  kind: "box",
  size: [width, depth, height],
})
export const cylinder = (radius: Dimension, height: Dimension): Solid => ({
  kind: "cylinder",
  radius,
  height,
})
export const cone = (bottom: Dimension, top: Dimension, height: Dimension): Solid => ({
  kind: "cone",
  bottom,
  top,
  height,
})
export const sphere = (radius: Dimension): Solid => ({ kind: "sphere", radius })
export const torus = (major: Dimension, minor: Dimension): Solid => ({ kind: "torus", major, minor })
export const extrude = (
  profile: Profile,
  height: Dimension,
  plane: Plane = "XY",
  twist: Dimension = 0,
): Solid => ({ kind: "extrude", profile, height, plane, twist })
/** Revolve an XZ profile about Z. Profile x is radius, profile y is height. */
export const revolve = (profile: Profile, angle: Dimension = 360): Solid => ({
  kind: "revolve",
  profile,
  angle,
})
export const loft = (sections: readonly { z: Dimension; profile: Profile }[], ruled = false): Solid => ({
  kind: "loft",
  sections,
  ruled,
})
export const translate = (shape: Solid, by: Point3): Solid => ({ kind: "translate", shape, by })
export const rotate = (shape: Solid, angle: Dimension, axis: Axis = "Z", origin?: Point3): Solid => ({
  kind: "rotate",
  shape,
  angle,
  axis,
  origin,
})
export const mirror = (shape: Solid, plane: Plane, origin?: Point3): Solid => ({
  kind: "mirror",
  shape,
  plane,
  origin,
})
export const scale = (shape: Solid, factor: Dimension, origin?: Point3): Solid => ({
  kind: "scale",
  shape,
  factor,
  origin,
})
export const linearPattern = (shape: Solid, count: Dimension, step: Point3): Solid => ({
  kind: "linearPattern",
  shape,
  count,
  step,
})
export const polarPattern = (
  shape: Solid,
  count: Dimension,
  options: { axis?: Axis; origin?: Point3; pitch?: Dimension } = {},
): Solid => ({ kind: "polarPattern", shape, count, ...options })
export const union = (...shapes: Solid[]): Solid => ({ kind: "combine", op: "add", shapes })
export const subtract = (...shapes: Solid[]): Solid => ({ kind: "combine", op: "cut", shapes })
export const intersect = (...shapes: Solid[]): Solid => ({ kind: "combine", op: "intersect", shapes })

export const add = (name: string, shape: Solid): Feature => ({ name, op: "add", shape })
export const cut = (name: string, shape: Solid): Feature => ({ name, op: "cut", shape })
export const common = (name: string, shape: Solid): Feature => ({ name, op: "intersect", shape })
export const fillet = (name: string, size: Dimension, edges: EdgeSelection = "all"): Feature => ({
  name,
  op: "fillet",
  size,
  edges,
})
export const chamfer = (name: string, size: Dimension, edges: EdgeSelection = "all"): Feature => ({
  name,
  op: "chamfer",
  size,
  edges,
})
export const shell = (name: string, thickness: Dimension, open: Side = "top"): Feature => ({
  name,
  op: "shell",
  thickness,
  open,
})
