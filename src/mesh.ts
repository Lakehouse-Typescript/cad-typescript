import type { Shape3D } from "replicad"

export interface Tessellation {
  /** Position in millimetres to subtract before converting vertices to Float32. */
  origin?: readonly [number, number, number]
  /** Linear deflection in millimetres. */
  tolerance?: number
  /** Angular deflection in radians. */
  angularTolerance?: number
}
export interface IndexedMesh {
  positions: Float32Array
  indices: Uint32Array
}
export interface SurfaceMesh extends IndexedMesh {
  /** Face ranges in the index buffer, useful for selecting surfaces. */
  faces: { start: number; count: number }[]
}
export interface Mesh extends SurfaceMesh {
  normals: Float32Array
}

export function meshSettings({ tolerance = 0.03, angularTolerance = 0.12 }: Tessellation = {}) {
  if (!Number.isFinite(tolerance) || tolerance < 0.00001)
    throw new Error("Mesh tolerance must be at least 0.00001 mm")
  if (!Number.isFinite(angularTolerance) || angularTolerance < 0.005 || angularTolerance > Math.PI)
    throw new Error("Angular tolerance must be between 0.005 and pi radians")
  return { tolerance, angularTolerance }
}

/** @internal */
export function triangulate(shape: Shape3D, settings: ReturnType<typeof meshSettings>): Mesh {
  const raw = shape.mesh(settings)
  if (
    !raw.triangles.length ||
    !raw.vertices.every(Number.isFinite) ||
    !raw.normals.every(Number.isFinite)
  )
    throw new Error("Tessellation failed")
  return {
    positions: Float32Array.from(raw.vertices),
    normals: Float32Array.from(raw.normals),
    indices: Uint32Array.from(raw.triangles),
    faces: raw.faceGroups.map(({ start, count }) => ({ start, count })),
  }
}

function validateMesh(mesh: IndexedMesh) {
  const { positions: p, indices: t } = mesh
  if (
    p.length % 3 ||
    !t.length ||
    t.length % 3 ||
    !p.every(Number.isFinite) ||
    !t.every((i) => Number.isSafeInteger(i) && i >= 0 && 3 * i < p.length)
  )
    throw new Error("Invalid mesh buffers")
}

function facets(
  mesh: IndexedMesh,
  tolerance: number,
  visit: (
    a: number,
    b: number,
    c: number,
    nx: number,
    ny: number,
    nz: number,
    area2: number,
    offset: number,
    vertices: number[],
  ) => void,
) {
  if (!Number.isFinite(tolerance) || tolerance <= 0) throw new Error("Weld tolerance must be positive")
  validateMesh(mesh)
  const { positions, indices: t } = mesh
  // Weld surface patches independently of their normal indices. Only triangles
  // with positive area can contribute positions to subsequent welds.
  const p: number[] = []
  const lookup = new Map<string, number>()
  const offsets = new Uint32Array(positions.length / 3)
  const pending: string[] = []
  function cell(value: number) {
    const index = Math.round(value / tolerance)
    // Beyond exact integer precision the grid is finer than the Float32 spacing.
    return Number.isSafeInteger(index) ? index : "v" + value
  }
  function vertex(i: number) {
    if (offsets[i]) return offsets[i] - 1
    const j = i * 3,
      x = positions[j],
      y = positions[j + 1],
      z = positions[j + 2]
    const key = cell(x) + "," + cell(y) + "," + cell(z)
    const offset = lookup.get(key)
    if (offset !== undefined) return offset
    pending.push(key)
    lookup.set(key, p.length)
    p.push(x, y, z)
    return p.length - 3
  }
  let count = 0
  for (let i = 0; i < t.length; i += 3) {
    const start = p.length
    pending.length = 0
    const a = vertex(t[i]),
      b = vertex(t[i + 1]),
      c = vertex(t[i + 2])
    const x = p[b] - p[a],
      y = p[b + 1] - p[a + 1],
      z = p[b + 2] - p[a + 2]
    const u = p[c] - p[a],
      v = p[c + 1] - p[a + 1],
      w = p[c + 2] - p[a + 2]
    const nx = y * w - z * v,
      ny = z * u - x * w,
      nz = x * v - y * u
    const area2 = Math.hypot(nx, ny, nz)
    if (area2 === 0) {
      for (const key of pending) lookup.delete(key)
      p.length = start
      continue
    }
    offsets[t[i]] = a + 1
    offsets[t[i + 1]] = b + 1
    offsets[t[i + 2]] = c + 1
    visit(a, b, c, nx, ny, nz, area2, i, p)
    count++
  }
  return { vertices: p, count }
}

/** Share positions across surface patches and keep the winding of each printable triangle. */
export function weldMesh(mesh: IndexedMesh, tolerance = 1e-6): IndexedMesh {
  return packMesh(mesh, tolerance)
}

function packMesh(mesh: IndexedMesh, tolerance: number, faces?: SurfaceMesh["faces"]) {
  const indices = new Uint32Array(mesh.indices.length)
  let offset = 0
  let group = 0
  const { vertices } = facets(mesh, tolerance, (a, b, c, _nx, _ny, _nz, _area2, i) => {
    if (faces?.length) {
      while (group + 1 < faces.length && faces[group + 1].start <= i) group++
      faces[group].count += 3
    }
    indices[offset++] = a / 3
    indices[offset++] = b / 3
    indices[offset++] = c / 3
  })
  if (!offset) throw new Error("Welding collapsed every triangle")
  if (faces) {
    let start = 0
    for (const face of faces) {
      face.start = start
      start += face.count
    }
  }
  return { positions: Float32Array.from(vertices), indices: indices.subarray(0, offset) }
}

/** @internal */
export function weldSurface(mesh: SurfaceMesh, tolerance = 1e-6): SurfaceMesh {
  const faces = mesh.faces.map(({ start }) => ({ start, count: 0 }))
  return { ...packMesh(mesh, tolerance, faces), faces }
}

export function inspectMesh(mesh: IndexedMesh, tolerance = 1e-6) {
  const edges = new Map<number | string, { count: number; balance: number }>()
  const stride = mesh.positions.length / 3
  const numericKeys = Number.isSafeInteger(stride * stride)
  function link(a: number, b: number) {
    const lo = Math.min(a, b) / 3,
      hi = Math.max(a, b) / 3
    const key = numericKeys ? lo * stride + hi : lo + "," + hi
    const state = edges.get(key)
    const direction = a < b ? 1 : -1
    if (state) {
      state.count++
      state.balance += direction
    } else edges.set(key, { count: 1, balance: direction })
  }
  let area = 0,
    volume = 0
  const { vertices, count } = facets(mesh, tolerance, (a, b, c, nx, ny, nz, area2, _i, p) => {
    link(a, b)
    link(b, c)
    link(c, a)
    area += area2 / 2
    volume += ((p[a] - p[0]) * nx + (p[a + 1] - p[1]) * ny + (p[a + 2] - p[2]) * nz) / 6
  })
  let boundaryEdges = 0,
    nonManifoldEdges = 0,
    inconsistentEdges = 0
  for (const e of edges.values()) {
    if (e.count === 1) boundaryEdges++
    else if (e.count > 2) nonManifoldEdges++
    else if (e.balance) inconsistentEdges++
  }
  return {
    vertices: vertices.length / 3,
    triangles: count,
    area,
    volume,
    boundaryEdges,
    nonManifoldEdges,
    inconsistentEdges,
    watertight: count > 0 && boundaryEdges === 0 && nonManifoldEdges === 0 && inconsistentEdges === 0,
  }
}

export function meshSTL(mesh: IndexedMesh): Uint8Array {
  const bytes = new Uint8Array(84 + 50 * (mesh.indices.length / 3))
  const view = new DataView(bytes.buffer)
  bytes.set(new TextEncoder().encode("cad-typescript | mm"))
  let offset = 84
  const write = (n: number) => {
    view.setFloat32(offset, n, true)
    offset += 4
  }
  const { count } = facets(mesh, 1e-6, (a, b, c, nx, ny, nz, area2, _i, p) => {
    write(nx / area2)
    write(ny / area2)
    write(nz / area2)
    for (const j of [a, b, c]) {
      write(p[j])
      write(p[j + 1])
      write(p[j + 2])
    }
    offset += 2
  })
  if (!count) throw new Error("Welding collapsed every triangle")
  view.setUint32(80, count, true)
  return bytes.subarray(0, offset)
}

export function meshOBJ(mesh: SurfaceMesh): string {
  const faces: string[] = []
  // Smoothing groups preserve hard edges while keeping a single position index
  // at each shared vertex, including in readers that split on normal indices.
  let group = -1
  const { vertices } = facets(mesh, 1e-6, (a, b, c, _nx, _ny, _nz, _area2, i) => {
    if (mesh.faces.length && (group === -1 || i >= mesh.faces[group].start + mesh.faces[group].count)) {
      while (group + 1 < mesh.faces.length && mesh.faces[group + 1].start <= i) group++
      faces.push("s " + (group + 1))
    }
    faces.push("f " + (a / 3 + 1) + " " + (b / 3 + 1) + " " + (c / 3 + 1))
  })
  if (!vertices.length) throw new Error("Welding collapsed every triangle")
  const lines = ["# cad-typescript | mm"]
  for (let i = 0; i < vertices.length; i += 3) lines.push("v " + vertices.slice(i, i + 3).join(" "))
  return lines.join("\n") + "\n" + faces.join("\n") + "\n"
}
