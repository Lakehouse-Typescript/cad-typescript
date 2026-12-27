import { z } from "zod"
import { resolveParameters, type Values } from "./dimensions.js"
import type { Design, Feature, Profile, Solid } from "./model.js"

const object = z.strictObject
const name = z.string().trim().min(1).max(160)
const d = z.union([z.number(), z.string().trim().min(1).max(512)])
const xy = z.tuple([d, d])
const xyz = z.tuple([d, d, d])
const plane = z.enum(["XY", "XZ", "YZ"])
const axis = z.enum(["X", "Y", "Z"])
const side = z.enum(["top", "bottom", "left", "right", "front", "back"])
const op = z.enum(["add", "cut", "intersect"])
const position = { center: xy.optional(), angle: d.optional() }
const segment = z.union([
  object({ line: xy }),
  object({ arc: xy, via: xy }),
  object({ bezier: xy, controls: z.tuple([xy, xy]) }),
])

const profile: z.ZodType<Profile> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    object({ kind: z.literal("rectangle"), width: d, depth: d, radius: d.optional(), ...position }),
    object({ kind: z.literal("slot"), length: d, width: d, ...position }),
    object({ kind: z.literal("circle"), radius: d, ...position }),
    object({ kind: z.literal("ellipse"), rx: d, ry: d, ...position }),
    object({ kind: z.literal("regularPolygon"), radius: d, sides: d, ...position }),
    object({ kind: z.literal("polygon"), points: z.array(xy).min(3), ...position }),
    object({ kind: z.literal("path"), start: xy, segments: z.array(segment).min(1), ...position }),
    object({ kind: z.literal("offset"), profile, distance: d, ...position }),
    object({ kind: z.literal("region"), op, profiles: z.array(profile).min(2), ...position }),
  ]),
)

const origin = xyz.optional()
const solid: z.ZodType<Solid> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    object({ kind: z.literal("box"), size: xyz }),
    object({ kind: z.literal("cylinder"), radius: d, height: d }),
    object({ kind: z.literal("sphere"), radius: d }),
    object({ kind: z.literal("cone"), bottom: d, top: d, height: d }),
    object({ kind: z.literal("torus"), major: d, minor: d }),
    object({
      kind: z.literal("extrude"),
      profile,
      height: d,
      plane: plane.optional(),
      twist: d.optional(),
    }),
    object({ kind: z.literal("revolve"), profile, angle: d.optional() }),
    object({
      kind: z.literal("loft"),
      sections: z.array(object({ z: d, profile })).min(2),
      ruled: z.boolean().optional(),
    }),
    object({ kind: z.literal("translate"), by: xyz, shape: solid }),
    object({ kind: z.literal("rotate"), angle: d, axis, origin, shape: solid }),
    object({ kind: z.literal("mirror"), plane, origin, shape: solid }),
    object({ kind: z.literal("scale"), factor: d, origin, shape: solid }),
    object({ kind: z.literal("linearPattern"), count: d, step: xyz, shape: solid }),
    object({
      kind: z.literal("polarPattern"),
      count: d,
      pitch: d.optional(),
      axis: axis.optional(),
      origin,
      shape: solid,
    }),
    object({ kind: z.literal("combine"), op, shapes: z.array(solid).min(2) }),
  ]),
)
const edges = z.union([
  side,
  z.enum(["all", "vertical", "circular", "straight"]),
  object({ parallel: axis }),
  object({ plane, position: d }),
])
const metadata = { name, suppressed: z.boolean().optional() }
const feature: z.ZodType<Feature> = z.discriminatedUnion("op", [
  object({ op, shape: solid, ...metadata }),
  object({ op: z.enum(["fillet", "chamfer"]), size: d, edges, ...metadata }),
  object({ op: z.literal("shell"), thickness: d, open: side, ...metadata }),
])
const key = z
  .string()
  .regex(/^[a-zA-Z_]\w*$/)
  .max(128)
const parameter = object({
  value: z.number(),
  label: name.optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  unit: z.enum(["mm", "deg", "count", "ratio"]).optional(),
  step: z.number().positive().optional(),
})
const constraint = object({
  expression: d,
  min: z.number().optional(),
  max: z.number().optional(),
  message: name,
}).refine((r) => r.min !== undefined || r.max !== undefined, "Use min or max for the constraint")
const schema: z.ZodType<Design> = object({
  version: z.literal(1).optional(),
  name,
  parameters: z.record(key, parameter).optional(),
  formulas: z.record(key, d).optional(),
  constraints: z.array(constraint).optional(),
  features: z.array(feature).min(1),
})

function checkDepth(value: unknown, depth = 0, budget = { nodes: 50000 }) {
  if (--budget.nodes < 0 || depth > 64) throw new Error("Design exceeds the size or nesting limit")
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "__proto__") throw new Error("Invalid key __proto__")
      checkDepth(v, depth + 1, budget)
    }
  }
}

/** @internal */
export function parseProfile(source: unknown): Profile {
  checkDepth(source)
  const result = profile.safeParse(source)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new Error("Invalid profile at " + (issue.path.join(".") || "root") + ": " + issue.message)
  }
  return result.data
}

/** Parse a saved JSON file or validate a design object and return an independent copy. */
export function parseDesign(source: unknown): Design {
  const raw: unknown = typeof source === "string" ? JSON.parse(source) : source
  checkDepth(raw)
  const result = schema.safeParse(raw)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new Error("Invalid design at " + (issue.path.join(".") || "root") + ": " + issue.message)
  }
  const design = result.data
  const names = new Set<string>()
  for (const f of design.features) {
    if (names.has(f.name)) throw new Error("Duplicate feature name " + f.name)
    names.add(f.name)
  }
  if (design.features.find((f) => !f.suppressed)?.op !== "add")
    throw new Error("Start the design with an active add feature")
  resolveParameters(design)
  return { version: 1, ...design }
}

/** Return a new design with saved parameter values, retaining formulas and limits. */
export function withParameters(design: Design, overrides: Values): Design {
  const values = resolveParameters(design, overrides)
  const parameters = Object.fromEntries(
    Object.entries(design.parameters ?? {}).map(([key, info]) => [key, { ...info, value: values[key] }]),
  )
  return parseDesign({ ...design, parameters })
}
