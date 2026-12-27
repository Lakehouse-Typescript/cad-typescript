import type { Design, Dimension } from "./model.js"

export type Values = Readonly<Record<string, number>>

const functions: Record<string, (...args: number[]) => number> = {
  abs: Math.abs,
  sqrt: Math.sqrt,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: (x) => Math.sin((x * Math.PI) / 180),
  cos: (x) => Math.cos((x * Math.PI) / 180),
  tan: (x) => Math.tan((x * Math.PI) / 180),
  inches: (x) => x * 25.4,
  min: Math.min,
  max: Math.max,
  hypot: Math.hypot,
}

function evaluate(input: Dimension, lookup: (key: string) => number): number {
  if (typeof input === "number" && Number.isFinite(input)) return input
  if (typeof input !== "string" || input.length > 512)
    throw new Error("Expected a finite number or a dimension expression up to 512 characters")
  const tokens = input.match(/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|[^\s]/g) ?? []
  let index = 0
  function fail(message: string): never {
    throw new Error(message + " in expression " + JSON.stringify(input))
  }
  function take(token: string) {
    if (tokens[index] !== token) return false
    index++
    return true
  }
  function close() {
    if (!take(")")) fail("Expected ')'")
  }
  function primary(): number {
    if (take("(")) {
      const value = sum()
      close()
      return value
    }
    const token = tokens[index++]
    if (!token) fail("Expected a value")
    if (/^[0-9.]/.test(token)) {
      const value = Number(token)
      if (!Number.isFinite(value)) fail("Invalid number")
      return value
    }
    if (!/^[a-zA-Z_]/.test(token)) fail("Unexpected token " + token)
    if (!take("(")) return token === "pi" ? Math.PI : lookup(token)
    if (!Object.hasOwn(functions, token)) fail("Unknown function " + token)
    const args = [sum()]
    while (take(",")) args.push(sum())
    close()
    if (!["min", "max", "hypot"].includes(token) && args.length !== 1)
      fail(token + " takes one argument")
    return functions[token](...args)
  }
  function power(): number {
    if (take("-")) return -power()
    if (take("+")) return power()
    const base = primary()
    return take("^") ? base ** power() : base
  }
  function product() {
    let value = power()
    while (true) {
      if (take("*")) value *= power()
      else if (take("/")) {
        const divisor = power()
        if (divisor === 0) fail("Division by zero")
        value /= divisor
      } else return value
    }
  }
  function sum() {
    let value = product()
    while (true) {
      if (take("+")) value += product()
      else if (take("-")) value -= product()
      else return value
    }
  }
  const result = sum()
  if (index !== tokens.length) fail("Unexpected token " + tokens[index])
  if (!Number.isFinite(result)) fail("Non-finite result")
  return result
}

/** Evaluate a dimension using arithmetic and named variables. Trigonometry uses degrees. */
export function dimension(expression: Dimension, values: Values = {}): number {
  return evaluate(expression, (name) => {
    if (!Object.hasOwn(values, name) || !Number.isFinite(values[name]))
      throw new Error("Unknown dimension " + name)
    return values[name]
  })
}

export function resolveParameters(design: Design, overrides: Values = {}): Values {
  const { parameters = {}, formulas = {}, constraints = [] } = design
  const values: Record<string, number> = Object.create(null)
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(parameters, key)) throw new Error("Unknown parameter " + key)
  }
  for (const key of [...Object.keys(parameters), ...Object.keys(formulas)]) {
    if (!/^[A-Za-z_]\w*$/.test(key) || ["pi", "constructor", "prototype", "__proto__"].includes(key))
      throw new Error("Invalid dimension name " + key)
  }
  for (const [key, p] of Object.entries(parameters)) {
    const value = Object.hasOwn(overrides, key) ? overrides[key] : p.value
    if (!Number.isFinite(value)) throw new Error(key + " must be finite")
    if (p.unit === "count" && !Number.isInteger(value)) throw new Error(key + " must be an integer")
    if (p.min !== undefined && value < p.min) throw new Error(key + " must be at least " + p.min)
    if (p.max !== undefined && value > p.max) throw new Error(key + " must be at most " + p.max)
    if (Object.hasOwn(formulas, key)) throw new Error("Duplicate dimension " + key)
    values[key] = value
  }
  const stack = new Set<string>()
  function resolve(name: string): number {
    if (Object.hasOwn(values, name)) return values[name]
    if (!Object.hasOwn(formulas, name)) throw new Error("Unknown dimension " + name)
    if (stack.has(name)) throw new Error("Circular dimension dependency " + [...stack, name].join(" → "))
    if (stack.size >= 64) throw new Error("Dimension dependencies exceed 64 levels")
    stack.add(name)
    const value = evaluate(formulas[name], resolve)
    stack.delete(name)
    return (values[name] = value)
  }
  for (const name of Object.keys(formulas)) resolve(name)
  for (const rule of constraints) {
    const value = dimension(rule.expression, values)
    if (value < (rule.min ?? -Infinity) || value > (rule.max ?? Infinity)) throw new Error(rule.message)
  }
  return Object.freeze({ ...values })
}
