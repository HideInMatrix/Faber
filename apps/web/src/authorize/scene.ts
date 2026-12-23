import { AmbientLight, BoxGeometry, DirectionalLight, Fog, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, TorusGeometry, WebGLRenderer } from 'three'

export function startScene() {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  renderer.domElement.className = 'scene'
  renderer.domElement.setAttribute('aria-hidden', 'true')
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75))
  document.body.prepend(renderer.domElement)

  const scene = new Scene()
  scene.fog = new Fog(0x17130f, 12, 34)
  const camera = new PerspectiveCamera(48, 1, 0.1, 60)
  camera.position.z = 14
  const sun = new DirectionalLight(0xffd9a0, 2.6)
  sun.position.set(-4, 6, 8)
  scene.add(new AmbientLight(0x8a7a66, 1.4), sun)

  const paint = (color: number) => new MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15 })
  const shells = [paint(0xc9c1a9), paint(0xe4571f), paint(0x3a342d)]
  const label = paint(0xf1e7cc), stripe = paint(0xe0a526), dark = paint(0x14110d), hub = paint(0xf4efe0)
  const box = (w: number, height: number, d: number, m: MeshStandardMaterial, y = 0, z = 0) => {
    const mesh = new Mesh(new BoxGeometry(w, height, d), m)
    mesh.position.set(0, y, z)
    return mesh
  }
  const ring = new TorusGeometry(0.27, 0.07, 8, 24)
  const spoke = new BoxGeometry(0.5, 0.06, 0.06)

  const tapes = Array.from({ length: 18 }, (_, i) => {
    const tape = new Group()
    tape.add(box(3.2, 2, 0.42, shells[i % 3]!), box(2.75, 1.2, 0.04, label, 0.18, 0.22), box(2.75, 0.16, 0.05, stripe, 0.6, 0.23), box(1.9, 0.62, 0.05, dark, 0.05, 0.24))
    const reels = [-0.55, 0.55].map((x) => {
      const reel = new Group()
      reel.add(new Mesh(ring, hub))
      for (let k = 0; k < 3; k++) {
        const bar = new Mesh(spoke, hub)
        bar.rotation.z = (k * Math.PI) / 3
        reel.add(bar)
      }
      reel.position.set(x, 0.05, 0.3)
      tape.add(reel)
      return reel
    })
    // 黄金角分布，避免随机堆叠
    const angle = i * 2.39996, radius = 5 + (i % 6) * 1.5
    tape.position.set(Math.cos(angle) * radius * 1.3, Math.sin(angle) * radius * 0.8, -(i % 5) * 3)
    scene.add(tape)
    return { tape, reels, baseY: tape.position.y, phase: angle }
  })

  const pointer = { x: 0, y: 0 }
  addEventListener('pointermove', (e) => {
    pointer.x = e.clientX / innerWidth - 0.5
    pointer.y = e.clientY / innerHeight - 0.5
  })
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const draw = (time: number) => {
    const t = still ? 0 : time / 1000
    for (const { tape, reels, baseY, phase } of tapes) {
      tape.rotation.set(Math.sin(t * 0.3 + phase) * 0.45, Math.sin(t * 0.22 + phase * 2) * 0.7, Math.sin(phase) * 0.35)
      tape.position.y = baseY + Math.sin(t * 0.5 + phase) * 0.5
      for (const reel of reels) reel.rotation.z = -t * 2
    }
    if (!still) {
      camera.position.x += (pointer.x * 2.5 - camera.position.x) * 0.04
      camera.position.y += (-pointer.y * 1.8 - camera.position.y) * 0.04
    }
    camera.lookAt(0, 0, -3)
    renderer.render(scene, camera)
  }
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    draw(performance.now())
  }
  addEventListener('resize', resize)
  resize()
  if (!still) renderer.setAnimationLoop(draw)
}
