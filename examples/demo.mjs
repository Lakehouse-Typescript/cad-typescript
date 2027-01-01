// Run `npm run demo` from the repository root.

import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { build, inspectMesh, readSTEP } from "cad-typescript"
import { mount } from "cad-typescript/examples"

const dir = process.argv[2] ?? "build/demo"
await mkdir(dir, { recursive: true })
const part = await build(mount)
try {
  for (const format of ["json", "step", "stl", "obj", "svg", "dxf"]) {
    const bytes = await part.export(format)
    await writeFile(join(dir, "mount." + format), bytes)
    if (format === "step") {
      const restored = await readSTEP(bytes)
      try {
        if (Math.abs(restored.measurements.volume - part.measurements.volume) > 1e-5)
          throw new Error("STEP volume mismatch")
      } finally {
        restored.dispose()
      }
    }
  }
  const { volume, size, faces } = part.measurements
  const mesh = inspectMesh(part.mesh())
  console.log(part.name + "  " + size.join(" × ") + " mm")
  console.log(volume.toFixed(3) + " mm³  ·  " + faces + " faces  ·  " + mesh.triangles + " triangles")
  console.log("Watertight mesh: " + mesh.watertight + "  ·  Files in " + dir)
} finally {
  part.dispose()
}
