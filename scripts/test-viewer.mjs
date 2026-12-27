import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { readFile, mkdir } from "node:fs/promises"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright"
import { build, readSTEP } from "cad-typescript"

const dir = resolve("build/browser")
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({
  ...(existsSync("/usr/bin/google-chrome") ? { channel: "chrome" } : {}),
  args: ["--enable-unsafe-swiftshader"],
})
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true })
  page.setDefaultTimeout(60000)
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text())
  })
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push("Network request " + r.url())
  })
  const ui = (id) => page.locator("#" + id)
  const idle = async (allowError = false) => {
    await page
      .locator('#stage[aria-busy="false"],#notice:not([hidden])')
      .first()
      .waitFor({ state: "attached" })
    if (!allowError && (await ui("notice").isVisible())) throw new Error(await ui("notice").innerText())
    assert.deepEqual(errors, [])
  }
  const change = async (key, n, fail = false) => {
    await ui("param-" + key).fill(String(n))
    await ui("param-" + key).press("Enter")
    await idle(fail)
  }
  const click = async (id) => {
    await ui(id).click()
    await idle()
  }
  const download = async (format) => {
    await ui("export").click()
    await ui("format").selectOption(format)
    const event = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download", exact: true }).click()
    const file = await event
    const path = resolve(dir, file.suggestedFilename())
    await file.saveAs(path)
    await idle()
    return path
  }
  await page.goto(pathToFileURL(resolve("build/viewer.html")).href)
  await idle()
  assert.equal(await ui("size").innerText(), "112 × 76 × 32 mm")
  assert.equal(await ui("faces").innerText(), "58")
  assert.equal(await ui("volume").innerText(), "104,982.93 mm³")
  await page.screenshot({ path: resolve(dir, "desktop.png") })
  console.log("Loaded the self-contained viewer offline")
  await change("width", 128)
  assert.equal(await ui("size").innerText(), "128 × 76 × 32 mm")
  await click("undo")
  assert.equal(await ui("param-width").inputValue(), "112")
  await click("redo")
  assert.equal(await ui("param-width").inputValue(), "128")
  await change("width", 12, true)
  assert.match(await ui("notice").innerText(), /at least 104/)
  assert.equal(await ui("param-width").inputValue(), "128")
  await ui("notice").locator("button").click()
  await click("featuresTab")
  const feature = page.getByRole("checkbox", { name: /Bolt circle/ })
  await feature.uncheck()
  await idle()
  assert.equal(await ui("faces").innerText(), "46")
  await click("undo")
  assert.equal(await ui("faces").innerText(), "58")
  await click("paramsTab")
  console.log("Edited width, restored after an invalid edit, and toggled a feature")
  const json = await download("json")
  const design = JSON.parse(await readFile(json, "utf8"))
  assert.equal(design.parameters.width.value, 128)
  const part = await build(design)
  const step = await download("step")
  const restored = await readSTEP(await readFile(step))
  assert.ok(Math.abs(part.measurements.volume - restored.measurements.volume) < 1e-5)
  part.dispose()
  restored.dispose()
  await click("section")
  assert.equal(await ui("status").innerText(), "Section")
  assert.equal(await ui("size").innerText(), "128 × 38 × 32 mm")
  await click("flip")
  await page.screenshot({ path: resolve(dir, "section.png") })
  await click("section")
  await ui("view").selectOption("Top")
  await click("measure")
  const box = await ui("canvas").boundingBox()
  for (const sign of [-1, 1])
    await page.mouse.click(box.x + box.width * (0.5 + sign * 0.2), box.y + box.height * 0.5)
  await ui("marks").locator("text").waitFor({ state: "attached" })
  assert.match(await ui("marks").textContent(), /mm/)
  await click("measure")
  await click("grid")
  assert.equal(await ui("grid").getAttribute("aria-pressed"), "false")
  await click("grid")
  console.log("Reopened the exported STEP and JSON, sectioned the part and measured a span")
  await ui("project").selectOption("flange")
  await idle()
  assert.equal(await ui("size").innerText(), "104 × 104 × 40 mm")
  await ui("input").setInputFiles(step)
  await idle()
  assert.equal(await ui("size").innerText(), "128 × 76 × 32 mm")
  assert.equal(await ui("featuresTab").isDisabled(), true)
  await ui("input").setInputFiles(json)
  await idle()
  assert.equal(await ui("param-width").inputValue(), "128")
  await ui("project").selectOption("mount")
  await idle()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(() => document.querySelector("canvas").width < 500)
  await page.screenshot({ path: resolve(dir, "mobile.png") })
  await change("bolts", 8)
  assert.equal(await ui("faces").innerText(), "62")
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  await click("reset")
  assert.equal(await ui("param-bolts").inputValue(), "6")
  await ui("status").click()
  assert.match(await ui("measurements").innerText(), /Center of mass/)
  await ui("inspectClose").click()
  await ui("edit").click()
  await ui("starter").click()
  const template = JSON.parse(await ui("source").inputValue())
  template.parameters.width.value = 0
  await ui("source").fill(JSON.stringify(template))
  await ui("apply").click()
  await ui("sourceError").waitFor()
  assert.match(await ui("sourceError").innerText(), /at least 30/)
  assert.equal(await ui("size").innerText(), "112 × 76 × 32 mm")
  template.parameters.width.value = 92
  await ui("source").fill(JSON.stringify(template))
  await ui("apply").click()
  await idle()
  assert.equal(await ui("size").innerText(), "92 × 40 × 6 mm")
  await click("undo")
  assert.equal(await ui("size").innerText(), "112 × 76 × 32 mm")
  assert.deepEqual(errors, [])
  console.log("Built a new design in the mobile editor and verified validation and undo")
  console.log("Imported both files and verified mobile editing and reset")
} finally {
  await browser.close()
}
