import * as T from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"

const views = {
  Isometric: [0.83, -1.25, 1.04],
  Top: [0, -0.000001, 1],
  Bottom: [0, -0.000001, -1],
  Front: [0, -1, 0],
  Back: [0, 1, 0],
  Right: [1, 0, 0],
  Left: [-1, 0, 0],
}
const $ = (id) => document.getElementById(id)

export function createViewport() {
  const canvas = $("canvas")
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 10000)
  camera.up.set(0, 0, 1)
  camera.position.set(...views.Isometric).setLength(400)
  const controls = new OrbitControls(camera, canvas)
  controls.zoomToCursor = true
  controls.minZoom = 0.04
  controls.maxZoom = 100
  controls.screenSpacePanning = true
  const room = new RoomEnvironment()
  const pmrem = new T.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(room, 0.035).texture
  scene.environmentIntensity = 0.85
  pmrem.dispose()
  room.dispose()
  const sun = new T.DirectionalLight(0xfffaf4, 2.35)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.radius = 3
  const sky = new T.HemisphereLight(0xf5f9ff, 0xbac7da, 0.95)
  sky.position.set(0, 0, 1)
  const fill = new T.DirectionalLight(0xc3d9ff, 1.2)
  fill.position.set(3, 1, 2)
  const floor = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.ShadowMaterial({ opacity: 0.12, depthWrite: false, color: 0x223551 }),
  )
  floor.receiveShadow = true
  scene.add(sun, sun.target, sky, fill, floor)
  const surface = new T.MeshStandardMaterial({
    color: 0x8da6c4,
    roughness: 0.33,
    metalness: 0.56,
    polygonOffset: true,
    polygonOffsetFactor: 1.25,
    polygonOffsetUnits: 1,
  })
  const lineMaterial = new T.LineBasicMaterial({ color: 0x172e4a, transparent: true, opacity: 0.74 })
  const body = new T.Mesh(new T.BufferGeometry(), surface)
  const edges = new T.LineSegments(new T.BufferGeometry(), lineMaterial)
  body.visible = edges.visible = floor.visible = false
  body.castShadow = body.receiveShadow = true
  scene.add(body, edges)
  let mode = "edges",
    ready = false,
    width = 0,
    height = 0,
    frame = 0,
    span = 100
  const center = new T.Vector3(),
    caster = new T.Raycaster()
  const picks = []
  let measuring = false
  function screen(pt) {
    const p = pt.clone().project(camera)
    return [((1 + p.x) * width) / 2, ((1 - p.y) * height) / 2]
  }
  function markers() {
    const points = picks.map(screen)
    const parts = points.map(
      ([x, y]) =>
        '<circle cx="' + x + '" cy="' + y + '" r="4.5" stroke="white" stroke-width="2" fill="#155efc"/>',
    )
    if (points.length === 2) {
      const [[x, y], [u, v]] = points
      const label = picks[0].distanceTo(picks[1]).toFixed(2) + " mm"
      parts.unshift(
        '<line x1="' +
          x +
          '" y1="' +
          y +
          '" x2="' +
          u +
          '" y2="' +
          v +
          '" stroke="#155efc" stroke-width="2"/>',
      )
      parts.push(
        '<g transform="translate(' +
          (x + u) / 2 +
          " " +
          ((y + v) / 2 - 18) +
          ')"><rect x="-47" y="-13" width="94" height="26" rx="6" fill="#215ce8"/><text fill="white" text-anchor="middle" y="4" font-size="12" font-weight="550">' +
          label +
          "</text></g>",
      )
    }
    $("marks").innerHTML = parts.join("")
    $("measurePrompt").textContent = [
      "Pick a point on the part",
      "Pick the second point",
      "Pick another point to measure again",
    ][picks.length]
  }
  function axes() {
    const q = camera.quaternion.clone().invert()
    const parts = [
      ["X", "#de5363", 1, 0, 0],
      ["Y", "#23a37d", 0, 1, 0],
      ["Z", "#356cf2", 0, 0, 1],
    ]
      .map(([label, color, ...xyz]) => ({ label, color, p: new T.Vector3(...xyz).applyQuaternion(q) }))
      .sort((a, b) => a.p.z - b.p.z)
    $("axes").innerHTML =
      parts
        .map(({ label, color, p }) => {
          if (Math.abs(p.z) > 0.995) return ""
          const x = p.x * 36,
            y = -p.y * 36
          return (
            '<line x1="0" y1="0" x2="' +
            x +
            '" y2="' +
            y +
            '" stroke="' +
            color +
            '" stroke-width="2"/><circle cx="' +
            x +
            '" cy="' +
            y +
            '" r="10" fill="' +
            color +
            '"/><text x="' +
            x +
            '" y="' +
            (y + 3.6) +
            '" fill="#fff" font-size="10" font-weight="650" text-anchor="middle">' +
            label +
            "</text>"
          )
        })
        .join("") + '<circle r="4" fill="#7c8a9e"/>'
  }
  function draw() {
    if (frame || !width || !height) return
    frame = requestAnimationFrame(() => {
      frame = 0
      floor.visible = ready && mode !== "wire" && camera.position.z > center.z
      renderer.render(scene, camera)
      markers()
      axes()
    })
  }
  controls.addEventListener("change", draw)
  controls.addEventListener("start", () => {
    const before = camera.quaternion.clone()
    function changed() {
      if (camera.quaternion.angleTo(before) > 1e-5) $("view").value = "Custom"
      controls.removeEventListener("change", changed)
    }
    controls.addEventListener("change", changed)
    controls.addEventListener("end", function clean() {
      controls.removeEventListener("change", changed)
      controls.removeEventListener("end", clean)
    })
  })
  function fit(view) {
    if (!ready || !width || !height) return
    const dir = view ? new T.Vector3(...views[view]) : camera.position.clone().sub(controls.target)
    controls.target.copy(center)
    camera.position.copy(center).add(dir.setLength(span * 3))
    camera.near = span * 0.002
    camera.far = span * 12
    camera.lookAt(center)
    const q = camera.quaternion.clone().invert()
    const pt = new T.Vector3(),
      attr = body.geometry.getAttribute("position")
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity
    for (let i = 0; i < attr.count; i++) {
      pt.fromBufferAttribute(attr, i).sub(center).applyQuaternion(q)
      x0 = Math.min(x0, pt.x)
      y0 = Math.min(y0, pt.y)
      x1 = Math.max(x1, pt.x)
      y1 = Math.max(y1, pt.y)
    }
    const offset = new T.Vector3((x0 + x1) / 2, (y0 + y1) / 2, 0).applyQuaternion(camera.quaternion)
    camera.position.add(offset)
    controls.target.add(offset)
    const scale = Math.max(
      (x1 - x0) / (width * (width < 600 ? 0.86 : 0.74)),
      (y1 - y0) / (height * 0.67),
      0.000001,
    )
    camera.left = (-width * scale) / 2
    camera.right = -camera.left
    camera.top = (height * scale) / 2
    camera.bottom = -camera.top
    camera.zoom = 1
    camera.updateProjectionMatrix()
    controls.update()
    draw()
  }

  const observer = new ResizeObserver(() => {
    width = canvas.clientWidth
    height = canvas.clientHeight
    renderer.setSize(width, height, false)
    fit()
    draw()
  })
  observer.observe(canvas)
  function display() {
    body.visible = ready && mode !== "wire"
    edges.visible = ready && mode !== "solid"
    lineMaterial.opacity = mode === "wire" ? 0.87 : 0.69
    draw()
  }
  function update({ mesh, lines, whole }, reset) {
    body.geometry.dispose()
    edges.geometry.dispose()
    body.geometry = new T.BufferGeometry()
    body.geometry.setAttribute("position", new T.BufferAttribute(mesh.positions, 3))
    body.geometry.setAttribute("normal", new T.BufferAttribute(mesh.normals, 3))
    body.geometry.setIndex(new T.BufferAttribute(mesh.indices, 1))
    edges.geometry = new T.BufferGeometry()
    edges.geometry.setAttribute("position", new T.BufferAttribute(lines, 3))
    const previousSpan = span
    span = Math.hypot(...whole.size)
    center.fromArray(whole.min).addScaledVector(new T.Vector3(...whole.size), 0.5)
    floor.position.set(center.x, center.y, whole.min[2] - span * 0.008)
    floor.scale.setScalar(span * 5)
    sun.target.position.copy(center)
    sun.position.copy(center).addScaledVector(new T.Vector3(-0.5, -0.65, 2), span)
    const c = sun.shadow.camera
    c.left = c.bottom = -span * 0.72
    c.right = c.top = span * 0.72
    c.near = span * 0.01
    c.far = span * 5
    c.updateProjectionMatrix()
    sun.shadow.normalBias = span * 0.001
    sun.shadow.bias = -0.0001
    ready = true
    picks.length = 0
    if (reset) {
      $("view").value = "Isometric"
      fit("Isometric")
    } else if (Math.abs(previousSpan - span) > 0.000001) fit()
    display()
  }
  function zoom(factor) {
    camera.zoom = T.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom)
    camera.updateProjectionMatrix()
    draw()
  }
  $("view").onchange = () => fit($("view").value)
  $("fit").onclick = () => fit()
  $("plus").onclick = () => zoom(1.25)
  $("minus").onclick = () => zoom(0.8)
  $("grid").onclick = () => $("grid").setAttribute("aria-pressed", !$("stage").classList.toggle("plain"))
  const modes = document.querySelectorAll("[data-mode]")
  for (const button of modes)
    button.onclick = () => {
      mode = button.dataset.mode
      for (const item of modes) item.setAttribute("aria-pressed", item === button)
      display()
    }
  function setMeasure(enabled) {
    measuring = enabled
    picks.length = 0
    $("measure").setAttribute("aria-pressed", enabled)
    canvas.classList.toggle("measuring", enabled)
    $("measurePrompt").hidden = !enabled
    draw()
  }
  let down
  canvas.addEventListener("pointerdown", (e) => {
    down = [e.clientX, e.clientY]
  })
  canvas.addEventListener("pointerup", (e) => {
    if (
      !ready ||
      !measuring ||
      !down ||
      e.button !== 0 ||
      Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4
    )
      return
    const rect = canvas.getBoundingClientRect()
    caster.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) * 2) / width - 1,
        1 - (2 * (e.clientY - rect.top)) / height,
      ),
      camera,
    )
    const hit = caster.intersectObject(body, false)[0]
    if (!hit) return
    if (picks.length === 2) picks.length = 0
    picks.push(hit.point)
    draw()
  })
  return { update, setMeasure }
}
