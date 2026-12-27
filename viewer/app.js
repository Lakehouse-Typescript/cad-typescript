import { add, box, cut, cylinder } from "cad-typescript"
import { examples } from "cad-typescript/examples"
import { createViewport } from "./scene.js"
import {
  createIcons,
  ArrowLeftRight,
  Box,
  Boxes,
  BoxSelect,
  ChevronDown,
  CodeXml,
  Info,
  Download,
  FolderOpen,
  Grid3x3,
  Layers,
  Minus,
  Plus,
  Redo2,
  RotateCcw,
  Ruler,
  Scan,
  Slice,
  SlidersHorizontal,
  Undo2,
  X,
} from "lucide"

const $ = (id) => document.getElementById(id)
const undo = [],
  redo = []
let current,
  pending,
  viewport,
  worker,
  busy = true
const project = $("project"),
  dialog = $("download")
const format = $("format")
const editor = $("editor"),
  inspect = $("inspect")
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 })
const attr = (id, value) => $(id).setAttribute("aria-pressed", value)
const pressed = (id) => $(id).getAttribute("aria-pressed") === "true"
createIcons({
  icons: {
    ArrowLeftRight,
    Box,
    Boxes,
    BoxSelect,
    ChevronDown,
    CodeXml,
    Info,
    Download,
    FolderOpen,
    Grid3x3,
    Layers,
    Minus,
    Plus,
    Redo2,
    RotateCcw,
    Ruler,
    Scan,
    Slice,
    SlidersHorizontal,
    Undo2,
    X,
  },
})
function message(text = "") {
  $("notice").hidden = !text
  $("notice").firstElementChild.textContent = text
}
$("notice").querySelector("button").onclick = () => message()

function setBusy(text) {
  busy = !!text
  $("load").hidden = !busy
  $("load").classList.toggle("initial", !current)
  $("loadtext").textContent = text
  $("stage").setAttribute("aria-busy", busy)
  $("undo").disabled = busy || !undo.length
  $("redo").disabled = busy || !redo.length
  $("export").disabled = $("status").disabled = busy || !current
  $("edit").disabled = busy
  $("apply").disabled = $("editorClose").disabled = $("starter").disabled = busy
  $("source").readOnly = busy
  $("apply").textContent = busy ? "Building…" : "Build part"
  $("open").disabled = project.disabled = busy
  $("section").disabled = $("measure").disabled = busy || !current
  $("sectionbar").inert = document.querySelector("aside").inert = busy
}
function load(state, action = "edit") {
  if (pending) return
  message()
  pending = { state, action }
  setBusy(current ? "Rebuilding…" : "Building part…")
  worker.postMessage({ design: state.design, step: state.step, section: state.section })
}
function example(id) {
  load({ id, design: examples[id], original: examples[id] }, "open")
}
function updateHistory() {
  const { state, action } = pending
  if (action === "undo") {
    redo.push(current)
    undo.pop()
  } else if (action === "redo") {
    undo.push(current)
    redo.pop()
  } else if (current) {
    undo.push(current)
    if (undo.length > 50) undo.shift()
    redo.length = 0
  }
  current = state
  pending = null
}
function setTab(showFeatures) {
  $("features").hidden = !showFeatures
  $("params").hidden = showFeatures
  attr("paramsTab", !showFeatures)
  attr("featuresTab", showFeatures)
  document.querySelector(".scroll").scrollTop = 0
}
function setRange(input) {
  const value = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min))
  input.style.setProperty("--pct", value * 100 + "%")
}
function el(tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text !== undefined) node.textContent = text
  return node
}
function renderControls() {
  if (!current) return
  const { design, step, id, section } = current
  const params = $("params"),
    features = $("features")
  project.querySelector('[value="file"]')?.remove()
  if (!id) project.add(new Option(design?.name ?? step.name, "file"))
  project.value = id ?? "file"
  document.title = (design?.name ?? step.name) + " · CAD TypeScript"
  params.replaceChildren()
  features.replaceChildren()
  const entries = Object.entries(design?.parameters ?? {})
  if (!entries.length)
    params.append(
      el(
        "p",
        "empty",
        step
          ? "STEP solid. Use the viewport tools to measure, section and export this part."
          : "This design uses fixed dimensions. Edit its features in the Features tab.",
      ),
    )
  for (const [key, p] of entries) {
    const row = el("div", "param")
    const top = el("div", "param-top")
    const label = el("label", "", p.label ?? key)
    const value = el("div", "value")
    const input = el("input")
    input.type = "number"
    input.value = p.value
    input.id = "param-" + key
    label.htmlFor = input.id
    input.step = p.step ?? (p.unit === "count" ? 1 : "any")
    if (p.min !== undefined) input.min = p.min
    if (p.max !== undefined) input.max = p.max
    value.append(input, el("span", "", { count: "", ratio: "", deg: "°" }[p.unit] ?? "mm"))
    top.append(label, value)
    row.append(top)
    function change() {
      const n = input.valueAsNumber
      if (!Number.isFinite(n)) {
        input.value = p.value
        message("Enter a number for " + label.textContent + ".")
        return
      }
      if (n === p.value) return
      const parameters = { ...design.parameters, [key]: { ...p, value: n } }
      load({ ...current, design: { ...design, parameters } })
    }
    input.onchange = change
    input.onkeydown = (e) => {
      if (e.key === "Enter") input.blur()
    }
    if (p.max > p.min) {
      const range = el("input")
      range.type = "range"
      range.min = p.min
      range.max = p.max
      range.step = p.step ?? (p.unit === "count" ? 1 : 0.1)
      range.value = p.value
      range.setAttribute("aria-label", (p.label ?? key) + " slider")
      setRange(range)
      range.oninput = () => {
        input.value = range.value
        setRange(range)
      }
      range.onchange = change
      row.append(range)
    }
    params.append(row)
  }
  $("resetRow").hidden = !design
  $("featuresTab").disabled = !design
  if (!design) setTab(false)
  for (const [i, feature] of (design?.features ?? []).entries()) {
    const row = el("label", "feature")
    const toggle = el("input")
    toggle.type = "checkbox"
    toggle.checked = !feature.suppressed
    toggle.disabled = i === 0 && feature.op === "add" && !feature.suppressed
    toggle.onchange = () => {
      const list = design.features.map((f, j) => (j === i ? { ...f, suppressed: !toggle.checked } : f))
      load({ ...current, design: { ...design, features: list } })
    }
    row.title = feature.op
    row.append(toggle, el("span", "", feature.name), el("small", "", feature.op))
    features.append(row)
  }
  $("sectionbar").hidden = !section
  attr("section", !!section)
  if (section) {
    setMeasure(false)
    $("plane").value = section.plane
    $("slice").value = Math.round(100 * section.ratio)
    $("slice").oninput()
  }
}
function stats({ measurements: m, report }) {
  $("volume").textContent = number.format(m.volume) + " mm³"
  $("area").textContent = number.format(m.area) + " mm²"
  $("faces").textContent = m.faces
  $("size").textContent = m.size.map((n) => number.format(n)).join(" × ") + " mm"
  $("status").className = report.watertight ? "ok" : "warning"
  $("status").querySelector("span").textContent = current.section
    ? "Section"
    : report.watertight
      ? "Watertight"
      : "Check mesh"
  const mm = (values) => values.map((v) => number.format(v)).join(" · ") + " mm"
  const rows = [
    ["Size", $("size").textContent],
    ["Volume", $("volume").textContent],
    ["Surface area", $("area").textContent],
    ["Center of mass", mm(m.centerOfMass)],
    ["Minimum", mm(m.min)],
    ["Maximum", mm(m.max)],
    ["Solids", m.solids],
    ["Faces", m.faces],
    ["Edges", m.edges],
    ["Triangles", number.format(report.triangles)],
    ["Open edges", report.boundaryEdges],
    ["Non-manifold edges", report.nonManifoldEdges],
    ["Winding conflicts", report.inconsistentEdges],
  ]
  $("measurements").replaceChildren(
    ...rows.flatMap(([label, value]) => [el("dt", "", label), el("dd", "", value)]),
  )
  $("status").title =
    report.triangles + " triangles · " + m.solids + " solid(s) · " + report.boundaryEdges + " open edges"
}
function onMessage({ data }) {
  switch (data.type) {
    case "ready":
      example("mount")
      return
    case "model": {
      const reset =
        !current ||
        pending.action === "open" ||
        current.original !== pending.state.original ||
        current.step !== pending.state.step
      if (reset) {
        setTab(false)
        setMeasure(false)
      }
      if (data.design) {
        if (pending.state.original === pending.state.design) pending.state.original = data.design
        pending.state.design = data.design
      }
      if (editor.open) editor.close()
      viewport.update(data, reset)
      updateHistory()
      renderControls()
      stats(data)
      break
    }
    case "error":
      pending = null
      renderControls()
      if (editor.open) showEditorError(data.error)
      else message(data.error)
      break
    case "file": {
      const url = URL.createObjectURL(new Blob([data.bytes], { type: "application/octet-stream" }))
      const a = el("a")
      a.download = filename(data.format)
      a.href = url
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      break
    }
  }
  setBusy("")
}
$("status").onclick = () => inspect.showModal()
$("inspectClose").onclick = () => inspect.close()
const starter = {
  version: 1,
  name: "New plate",
  parameters: {
    width: { value: 60, min: 30, max: 160 },
    depth: { value: 40, min: 30, max: 120 },
    thickness: { value: 6, min: 2, max: 20 },
  },
  features: [add("Blank", box("width", "depth", "thickness")), cut("Bore", cylinder(6, "thickness"))],
}
function showEditorError(text = "") {
  $("sourceError").textContent = text
  $("sourceError").hidden = !text
}
function setSource(design) {
  showEditorError()
  $("source").value = JSON.stringify(design, null, 2)
  $("source").scrollTop = 0
}
$("edit").onclick = () => {
  setSource(current?.design ?? starter)
  editor.showModal()
}
$("starter").onclick = () => setSource(starter)
$("editorClose").onclick = () => editor.close()
editor.oncancel = (e) => {
  if (busy) e.preventDefault()
}
$("source").oninput = () => showEditorError()
$("apply").onclick = () => {
  try {
    const design = JSON.parse($("source").value)
    showEditorError()
    load({ design, original: design }, "open")
  } catch (error) {
    showEditorError(error.message)
  }
}
function filename(ext) {
  const name = (current.design?.name ?? current.step.name)
    .replace(/\.(step|stp|json)$/i, "")
    .trim()
    .replace(/[^\w.-]+/g, "-")
    .toLowerCase()
  return (name || "part") + (current.section ? "-section" : "") + "." + ext
}
function showFormat() {
  $("drawingOptions").hidden = !["dxf", "svg"].includes(format.value)
  $("filename").textContent = filename(format.value)
}
format.onchange = showFormat
$("cancel").onclick = () => dialog.close()
$("export").onclick = () => {
  const editable = !!current.design && !current.section
  format.querySelector('[value="json"]').disabled = !editable
  if (!editable && format.value === "json") format.value = "step"
  showFormat()
  dialog.showModal()
}
$("exportForm").onsubmit = (e) => {
  e.preventDefault()
  dialog.close()
  setBusy("Exporting…")
  worker.postMessage({
    format: format.value,
    plane: $("projection").value,
    hidden: $("hiddenLines").checked,
  })
}
for (const [id, d] of Object.entries(examples)) project.add(new Option(d.name, id))
project.onchange = () => {
  if (project.value !== "file") example(project.value)
}
$("open").onclick = () => $("input").click()
$("input").onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ""
  try {
    if (/\.st(e)?p$/i.test(file.name)) load({ step: file }, "open")
    else {
      const design = JSON.parse(await file.text())
      load({ design, original: design }, "open")
    }
  } catch (error) {
    message(error.message)
  }
}
$("undo").onclick = () => load(undo.at(-1), "undo")
$("redo").onclick = () => load(redo.at(-1), "redo")
$("reset").onclick = () => load({ ...current, design: current.original, section: undefined })
$("paramsTab").onclick = () => setTab(false)
$("featuresTab").onclick = () => setTab(true)
function setMeasure(value) {
  viewport.setMeasure(value)
  attr("measure", value)
  $("sectionbar").hidden = value || !current?.section
}
$("measure").onclick = () => setMeasure(!pressed("measure"))
$("section").onclick = () => {
  setMeasure(false)
  load({ ...current, section: current.section ? undefined : { plane: "XZ", ratio: 0.5, side: "+" } })
}
$("plane").onchange = () =>
  load({ ...current, section: { ...current.section, plane: $("plane").value } })
$("slice").oninput = () => {
  setRange($("slice"))
  $("percent").textContent = $("slice").value + "%"
}
$("slice").onchange = () =>
  load({ ...current, section: { ...current.section, ratio: $("slice").valueAsNumber / 100 } })
$("flip").onclick = () =>
  load({ ...current, section: { ...current.section, side: current.section.side === "+" ? "-" : "+" } })
document.addEventListener("keydown", (e) => {
  if (dialog.open || editor.open || inspect.open || /INPUT|SELECT/.test(e.target.tagName) || e.altKey)
    return
  const key = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey) {
    if (key === "z") {
      e.preventDefault()
      $(e.shiftKey ? "redo" : "undo").click()
    }
    return
  }
  if (key === "escape") {
    setMeasure(false)
    message()
    return
  }
  const shortcut = { m: "measure", s: "section", g: "grid", f: "fit" }[key]
  if (shortcut) $(shortcut).click()
})
function bytes(id) {
  const script = $(id)
  const raw = atob(script.textContent)
  const data = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i)
  script.remove()
  return data
}
try {
  setBusy("Loading geometry…")
  viewport = createViewport()
  const url = URL.createObjectURL(new Blob([bytes("worker")], { type: "text/javascript" }))
  worker = new Worker(url)
  worker.addEventListener("message", () => URL.revokeObjectURL(url), { once: true })
  worker.onmessage = onMessage
  worker.onerror = (e) => {
    message(e.message || "Unable to start the geometry worker.")
    $("load").hidden = true
  }
  const wasm = bytes("wasm")
  worker.postMessage({ wasm }, [wasm.buffer])
} catch (error) {
  message(error.message)
  $("load").hidden = true
}
