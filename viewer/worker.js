import { build, initialize, inspectMesh, readSTEP } from "cad-typescript"

let current
async function handle({ data }) {
  try {
    if (data.wasm) {
      const stream = new Blob([data.wasm]).stream().pipeThrough(new DecompressionStream("gzip"))
      await initialize({ wasmBinary: new Uint8Array(await new Response(stream).arrayBuffer()) })
      postMessage({ type: "ready" })
      return
    }
    if (data.format) {
      const bytes = await current.export(data.format, { plane: data.plane, hidden: data.hidden })
      postMessage({ type: "file", bytes, format: data.format }, [bytes.buffer])
      return
    }
    let part
    try {
      const { design, step, section } = data
      part = step ? await readSTEP(step, step.name) : await build(design)
      const whole = part.measurements
      if (section) {
        const i = { XY: 2, XZ: 1, YZ: 0 }[section.plane]
        const cut = part.section(
          section.plane,
          whole.min[i] + whole.size[i] * section.ratio,
          section.side,
        )
        part.dispose()
        part = cut
      }
      const mesh = part.mesh()
      const lines = part.edgeLines()
      const report = inspectMesh(mesh)
      const measurements = part.measurements
      postMessage({ type: "model", design: part.design, mesh, lines, whole, report, measurements }, [
        mesh.positions.buffer,
        mesh.normals.buffer,
        mesh.indices.buffer,
        lines.buffer,
      ])
      current?.dispose()
      current = part
      part = null
    } finally {
      part?.dispose()
    }
  } catch (error) {
    postMessage({
      type: "error",
      error: error instanceof Error ? error.message : "The geometry operation failed.",
    })
  }
}
let queue = Promise.resolve()
self.onmessage = (event) => {
  queue = queue.then(() => handle(event))
}
