import test from "node:test"
import assert from "node:assert/strict"
import { add, box, dimension, parseDesign, resolveParameters, withParameters } from "cad-typescript"
import { mount } from "cad-typescript/examples"

const basic = { name: "Design", features: [add("Block", box(20, 12, 4))] }

test("dimension arithmetic, signs, units, powers and function calls", () => {
  const cases = [
    ["2 + 4*(3-1)", 10],
    ["-2^2", -4],
    ["2^-2", 0.25],
    ["2^3^2", 512],
    ["inches(.5) + 1e-3", 12.701],
    ["2*pi*r", 6 * Math.PI],
    ["hypot(3, 4) + abs(-2)", 7],
    ["sqrt(16) / max(1, min(3, 2))", 2],
    ["round(1.6)+floor(.9)+ceil(4.1)", 7],
    ["sin(30)+cos(60)+tan(45)", 2],
  ]
  for (const [expression, expected] of cases)
    assert.ok(Math.abs(dimension(expression, { r: 3 }) - expected) < 1e-10, expression)
})

test("reject malformed expressions and identifiers outside the parameter scope", () => {
  for (const expr of [
    "",
    "1/0",
    "2 3",
    "1+",
    "sqrt(-1)",
    "unknown",
    "1e500",
    "constructor",
    "min()",
    "abs(1,2)",
    "alert(4)",
    "a.b",
    "1;2",
    "(5",
    "1".repeat(513),
    NaN,
    Infinity,
  ]) {
    assert.throws(() => dimension(expr))
  }
})

test("formulas resolve forward references once, with independent overrides", () => {
  const design = {
    ...basic,
    parameters: { r: { value: 3, min: 1, max: 7 } },
    formulas: { length: "pi*d", d: "2*r" },
  }
  assert.deepEqual(resolveParameters(design, { r: 5 }), { r: 5, d: 10, length: 10 * Math.PI })
  const copy = withParameters(design, { r: 6 })
  assert.equal(copy.parameters.r.value, 6)
  assert.equal(design.parameters.r.value, 3)
  assert.equal(parseDesign(JSON.stringify(copy)).version, 1)
  assert.throws(() => resolveParameters(design, { d: 12 }), /Unknown parameter/)
  assert.throws(() => resolveParameters(design, { r: 8 }), /at most/)
  assert.throws(() => resolveParameters(design, { r: -1 }), /at least/)
  assert.throws(() => resolveParameters({ ...design, formulas: { r: 4 } }), /Duplicate/)
  assert.throws(() => resolveParameters({ ...design, formulas: { a: "b", b: "a" } }), /a → b → a/)
  assert.throws(() => resolveParameters({ ...design, formulas: { a: "missing" } }), /Unknown dimension/)
  assert.throws(() => resolveParameters(mount, { bore: 35, seat: 36 }), /Leave at least/)
  assert.throws(() => resolveParameters(mount, { bolts: 5.8 }), /integer/)
})

test("versioned documents reject unknown fields, invalid tuples and ambiguous features", () => {
  assert.throws(() => parseDesign({ ...basic, version: 2 }), /version/)
  assert.throws(() => parseDesign({ ...basic, features: [] }), /features/)
  assert.throws(
    () => parseDesign({ ...basic, features: [...basic.features, ...basic.features] }),
    /Duplicate/,
  )
  assert.throws(
    () => parseDesign({ ...basic, features: [{ ...basic.features[0], suppressed: true }] }),
    /active add/,
  )
  assert.throws(() => parseDesign({ ...basic, typo: 1 }), /typo/)
  assert.throws(
    () => parseDesign({ ...basic, features: [add("Bad", { kind: "box", size: [1, 2] })] }),
    /size/,
  )
  assert.throws(() => parseDesign({ ...basic, parameters: { pi: { value: 5 } } }), /dimension name/)
  assert.throws(() => parseDesign({ ...basic, parameters: { width: { value: 3, step: 0 } } }), /step/)
  assert.throws(
    () => parseDesign({ ...basic, constraints: [{ expression: "2", message: "missing range" }] }),
    /constraint/,
  )
  const cycle = { ...basic }
  cycle.extra = cycle
  assert.throws(() => parseDesign(cycle), /nesting/)
})
