import { build } from "esbuild"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { gzipSync } from "node:zlib"

const read = (path) => readFile(path, "utf8")
async function bundle(entry) {
  const result = await build({
    entryPoints: ["viewer/" + entry + ".js"],
    bundle: true,
    minify: true,
    format: entry === "worker" ? "iife" : "esm",
    define: { "import.meta.url": "self.location.href" },
    platform: "browser",
    target: "es2022",
    write: false,
    external: ["node:*"],
    legalComments: "inline",
  })
  return result.outputFiles[0]
}
const [app, worker, wasm, font, template, css] = await Promise.all([
  bundle("app"),
  bundle("worker"),
  readFile(new URL(import.meta.resolve("replicad-opencascadejs/wasm"))),
  readFile("node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"),
  read("viewer/index.html"),
  read("viewer/style.css"),
])
const names = [
  "replicad",
  "replicad-opencascadejs",
  "opentype.js",
  "flatbush",
  "zod",
  "three",
  "lucide",
  "@fontsource-variable/inter",
]
const notices = await Promise.all(
  names.map(async (name) => {
    const dir = "node_modules/" + name + "/"
    const { version, homepage } = JSON.parse(await read(dir + "package.json"))
    return [
      name + " " + version,
      homepage || "https://www.npmjs.com/package/" + name,
      await read(dir + "LICENSE"),
    ].join("\n")
  }),
)
const html = template
  .replace("/*STYLE*/", () => css.replace("__FONT__", font.toString("base64")))
  .replace("__WASM__", () => gzipSync(wasm, { level: 6 }).toString("base64"))
  .replace("__WORKER__", () => Buffer.from(worker.contents).toString("base64"))
  .replace("/*APP*/", () => app.text.replace(/<\/script/gi, "<\\/script"))
  .replace(
    "</body>",
    () =>
      '<pre hidden id="third-party-notices">' +
      notices.join("\n\n").replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
      "</pre></body>",
  )
await mkdir("build", { recursive: true })
await writeFile("build/viewer.html", html)
console.log("Open " + resolve("build/viewer.html") + " in a WebGL 2 browser.")
