import * as THREE from 'three'
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js'
import type { LightingMode, MeshData, MeshTriangleData } from '@shared/types'

export type MaterialModeKey = string

type TexturedMaterial = THREE.Material & {
  map: THREE.Texture | null
  wireframe: boolean
  needsUpdate: boolean
}

function unrealToThree(x: number, y: number, z: number): THREE.Vector3 {
  // UE1 left-handed: X forward, Y right, Z up → three.x=X, three.y=Z, three.z=Y
  return new THREE.Vector3(x, z, y)
}

function flagSet(names: string[]): Set<string> {
  const s = new Set<string>()
  for (const n of names) {
    s.add(n)
    if (n.startsWith('PF_')) s.add(n.slice(3))
  }
  return s
}

function materialKey(flags: number, textureIndex: number, flagNames: string[]): MaterialModeKey {
  const f = flagSet(flagNames)
  const parts = [`tex${textureIndex}`]
  if (f.has('Masked')) parts.push('masked')
  if (f.has('Translucent') || f.has('Modulated') || f.has('AlphaBlend')) parts.push('trans')
  if (f.has('TwoSided')) parts.push('2s')
  if (f.has('Invisible')) parts.push('inv')
  return `${parts.join('|')}|f${flags}`
}

interface GroupBuild {
  key: MaterialModeKey
  textureIndex: number
  flagNames: string[]
  flags: number
  positions: number[]
  uvs: number[]
  vertexIndices: number[]
}

export class MeshViewer {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly controls: TrackballControls

  private meshRoot = new THREE.Group()
  private grid: THREE.GridHelper
  private gridCenterColor = 0x2a2d31
  private gridLineColor = 0x1e2124
  private animId = 0
  private meshData: MeshData | null = null
  private groups: Array<{
    mesh: THREE.Mesh
    geometry: THREE.BufferGeometry
    vertexIndices: number[]
    material: TexturedMaterial
    textureIndex: number
    flagNames: string[]
  }> = []
  private textures = new Map<number, THREE.Texture>()
  private placeholderTex: THREE.Texture
  private lightingMode: LightingMode = 'matte'

  playing = true
  loop = true
  speed = 1
  private sequenceIndex = 0
  private sequenceTime = 0
  private scrubbing = false
  wireframe = false
  autoRotate = false
  softFilter = true
  drawScale = 1
  private clock = new THREE.Clock()

  onFrame?: (frame: number, total: number) => void

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x121315)
    this.scene.add(this.meshRoot)

    this.camera = new THREE.PerspectiveCamera(45, 1, 1, 10000)
    this.camera.position.set(0, 80, 160)

    this.controls = new TrackballControls(this.camera, canvas)
    this.controls.rotateSpeed = 3
    this.controls.zoomSpeed = 1.2
    this.controls.panSpeed = 0.8
    this.controls.noPan = false
    this.controls.staticMoving = true

    const ambient = new THREE.AmbientLight(0xffffff, 0.55)
    const dir = new THREE.DirectionalLight(0xffffff, 0.9)
    dir.position.set(60, 120, 40)
    this.scene.add(ambient, dir)

    this.grid = new THREE.GridHelper(200, 20, this.gridCenterColor, this.gridLineColor)
    this.scene.add(this.grid)

    this.placeholderTex = this.makePlaceholderTexture()
    this.resize()
    this.tick()
  }

  setBackground(hex: string): void {
    this.scene.background = new THREE.Color(hex)
  }

  setGridColors(centerHex: number, lineHex: number): void {
    this.gridCenterColor = centerHex
    this.gridLineColor = lineHex
    const visible = this.grid.visible
    this.scene.remove(this.grid)
    this.grid.geometry.dispose()
    const mats = this.grid.material
    if (Array.isArray(mats)) mats.forEach((m) => m.dispose())
    else mats.dispose()
    this.grid = new THREE.GridHelper(200, 20, centerHex, lineHex)
    this.grid.visible = visible
    this.scene.add(this.grid)
  }

  setGridVisible(v: boolean): void {
    this.grid.visible = v
  }

  setWireframe(v: boolean): void {
    this.wireframe = v
    for (const g of this.groups) {
      g.material.wireframe = v
      g.material.needsUpdate = true
    }
  }

  getLightingMode(): LightingMode {
    return this.lightingMode
  }

  setLightingMode(mode: LightingMode): void {
    this.lightingMode = mode
    for (const g of this.groups) {
      const next = this.createMaterial(flagSet(g.flagNames), g.textureIndex) as TexturedMaterial
      next.map = g.material.map
      g.material.dispose()
      g.material = next
      g.mesh.material = next
    }
  }

  private createMaterial(flags: Set<string>, textureIndex: number): THREE.Material {
    const map = this.textures.get(textureIndex) ?? this.placeholderTex
    const common = {
      color: 0xcccccc,
      map,
      wireframe: this.wireframe,
      side: flags.has('TwoSided') ? THREE.DoubleSide : THREE.FrontSide,
      transparent:
        flags.has('Translucent') || flags.has('Modulated') || flags.has('AlphaBlend'),
      alphaTest: flags.has('Masked') ? 0.5 : 0
    }
    if (this.lightingMode === 'unlit') {
      return new THREE.MeshBasicMaterial(common)
    }
    if (this.lightingMode === 'shiny') {
      return new THREE.MeshStandardMaterial({
        ...common,
        metalness: 0.05,
        roughness: 0.75
      })
    }
    return new THREE.MeshLambertMaterial(common)
  }

  setSoftFilter(v: boolean): void {
    this.softFilter = v
    for (const tex of this.textures.values()) {
      tex.magFilter = v ? THREE.LinearFilter : THREE.NearestFilter
      tex.minFilter = v ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter
      tex.needsUpdate = true
    }
  }

  setDrawScale(s: number): void {
    this.drawScale = s
    if (this.meshData) this.applyRootScale()
  }

  setSlotTexture(slot: number, image: HTMLImageElement | HTMLCanvasElement | ImageBitmap): void {
    const old = this.textures.get(slot)
    old?.dispose()
    const tex = new THREE.Texture(image as HTMLImageElement)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.flipY = false
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.magFilter = this.softFilter ? THREE.LinearFilter : THREE.NearestFilter
    tex.minFilter = this.softFilter ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter
    tex.generateMipmaps = true
    tex.needsUpdate = true
    this.textures.set(slot, tex)
    for (const g of this.groups) {
      if (g.textureIndex === slot) {
        g.material.map = tex
        g.material.needsUpdate = true
      }
    }
  }

  clearSlotTexture(slot: number): void {
    const old = this.textures.get(slot)
    old?.dispose()
    this.textures.delete(slot)
    for (const g of this.groups) {
      if (g.textureIndex === slot) {
        g.material.map = this.placeholderTex
        g.material.needsUpdate = true
      }
    }
  }

  setMesh(data: MeshData): void {
    this.clearMesh()
    this.meshData = data
    this.sequenceIndex = Math.max(
      0,
      data.sequences.findIndex((s) => s.name.toLowerCase() !== 'all')
    )
    if (this.sequenceIndex < 0) this.sequenceIndex = 0
    this.sequenceTime = 0

    const builds = new Map<MaterialModeKey, GroupBuild>()

    data.triangles.forEach((tri, ti) => {
      const names = data.polyFlagNames[ti] ?? []
      const f = flagSet(names)
      if (f.has('Invisible')) return

      const key = materialKey(tri.flags, tri.textureIndex, names)
      let g = builds.get(key)
      if (!g) {
        g = {
          key,
          textureIndex: tri.textureIndex,
          flagNames: names,
          flags: tri.flags,
          positions: [],
          uvs: [],
          vertexIndices: []
        }
        builds.set(key, g)
      }
      this.pushTriangle(g, data, tri)
    })

    for (const g of builds.values()) {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(new Float32Array(g.positions), 3)
      )
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.uvs), 2))
      geometry.computeVertexNormals()

      const material = this.createMaterial(
        flagSet(g.flagNames),
        g.textureIndex
      ) as TexturedMaterial

      const mesh = new THREE.Mesh(geometry, material)
      this.meshRoot.add(mesh)
      this.groups.push({
        mesh,
        geometry,
        vertexIndices: g.vertexIndices,
        material,
        textureIndex: g.textureIndex,
        flagNames: g.flagNames
      })
    }

    this.applyRootScale()
    this.frameCamera()
    this.applyFrame(this.currentFrame())
  }

  getSequences(): MeshData['sequences'] {
    return this.meshData?.sequences ?? []
  }

  setSequence(index: number): void {
    this.sequenceIndex = index
    this.sequenceTime = 0
    this.applyFrame(this.currentFrame())
  }

  getSequenceIndex(): number {
    return this.sequenceIndex
  }

  currentFrame(): number {
    const data = this.meshData
    if (!data) return 0
    const seq = data.sequences[this.sequenceIndex]
    if (!seq || seq.frameCount <= 0) {
      return Math.min(Math.floor(this.sequenceTime), Math.max(0, data.animFrames - 1))
    }
    const local = this.sequenceTime
    const frame = seq.startFrame + Math.floor(local)
    return Math.min(frame, seq.startFrame + seq.frameCount - 1)
  }

  sequenceFrameCount(): number {
    const data = this.meshData
    if (!data) return 0
    const seq = data.sequences[this.sequenceIndex]
    if (!seq || seq.frameCount <= 0) return data.animFrames
    return seq.frameCount
  }

  sequenceLocalFrame(): number {
    const data = this.meshData
    if (!data) return 0
    const seq = data.sequences[this.sequenceIndex]
    if (!seq || seq.frameCount <= 0) return Math.floor(this.sequenceTime)
    return Math.floor(this.sequenceTime)
  }

  scrubToLocalFrame(local: number): void {
    this.scrubbing = true
    this.playing = false
    this.sequenceTime = local
    this.applyFrame(this.currentFrame())
  }

  endScrub(): void {
    this.scrubbing = false
  }

  resetView(): void {
    this.frameCamera()
  }

  resize(): void {
    const parent = this.canvas.parentElement
    const w = parent?.clientWidth || this.canvas.clientWidth || 640
    const h = parent?.clientHeight || this.canvas.clientHeight || 480
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.controls.handleResize()
  }

  dispose(): void {
    cancelAnimationFrame(this.animId)
    this.clearMesh()
    this.placeholderTex.dispose()
    this.controls.dispose()
    this.renderer.dispose()
  }

  private clearMesh(): void {
    for (const g of this.groups) {
      g.geometry.dispose()
      g.material.dispose()
      this.meshRoot.remove(g.mesh)
    }
    this.groups = []
  }

  private applyRootScale(): void {
    this.meshRoot.scale.setScalar(this.drawScale)
  }

  private pushTriangle(g: GroupBuild, data: MeshData, tri: MeshTriangleData): void {
    // Reflection (axis swap) → reverse winding
    const corners = [
      { vi: tri.vertexIndex3, u: tri.u3, v: tri.v3 },
      { vi: tri.vertexIndex2, u: tri.u2, v: tri.v2 },
      { vi: tri.vertexIndex1, u: tri.u1, v: tri.v1 }
    ]
    for (const c of corners) {
      const base = this.frameVertexOffset(0, c.vi, data.frameVerts)
      const x = data.vertices[base]
      const y = data.vertices[base + 1]
      const z = data.vertices[base + 2]
      const p = unrealToThree(x, y, z)
      g.positions.push(p.x, p.y, p.z)
      g.uvs.push(c.u / 256, c.v / 256)
      g.vertexIndices.push(c.vi)
    }
  }

  private frameVertexOffset(frame: number, vertex: number, frameVerts: number): number {
    return (frame * frameVerts + vertex) * 3
  }

  private applyFrame(frameA: number): void {
    const data = this.meshData
    if (!data) return

    const seq = data.sequences[this.sequenceIndex]
    let local = this.sequenceTime
    let count = data.animFrames
    let start = 0
    if (seq && seq.frameCount > 0) {
      start = seq.startFrame
      count = seq.frameCount
    }
    if (count <= 0) return

    const fa = Math.floor(local)
    const fb = this.loop ? (fa + 1) % count : Math.min(fa + 1, count - 1)
    const t = local - fa
    const frame0 = start + Math.min(fa, count - 1)
    const frame1 = start + fb

    for (const g of this.groups) {
      const pos = g.geometry.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < g.vertexIndices.length; i++) {
        const vi = g.vertexIndices[i]
        const o0 = this.frameVertexOffset(frame0, vi, data.frameVerts)
        const o1 = this.frameVertexOffset(frame1, vi, data.frameVerts)
        const x0 = data.vertices[o0]
        const y0 = data.vertices[o0 + 1]
        const z0 = data.vertices[o0 + 2]
        const x1 = data.vertices[o1]
        const y1 = data.vertices[o1 + 1]
        const z1 = data.vertices[o1 + 2]
        const x = x0 + (x1 - x0) * t
        const y = y0 + (y1 - y0) * t
        const z = z0 + (z1 - z0) * t
        const p = unrealToThree(x, y, z)
        pos.setXYZ(i, p.x, p.y, p.z)
      }
      pos.needsUpdate = true
      g.geometry.computeVertexNormals()
    }

    this.onFrame?.(frameA, count)
  }

  private frameCamera(): void {
    const box = new THREE.Box3().setFromObject(this.meshRoot)
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const maxDim = Math.max(size.x, size.y, size.z, 1)
    const dist = maxDim * 2.2
    this.controls.target.copy(center)
    this.camera.position.set(center.x + dist * 0.35, center.y + dist * 0.45, center.z + dist)
    this.camera.near = Math.max(0.1, maxDim / 200)
    this.camera.far = Math.max(1000, maxDim * 50)
    this.camera.updateProjectionMatrix()
    this.controls.update()
  }

  private makePlaceholderTexture(): THREE.Texture {
    const c = document.createElement('canvas')
    c.width = 64
    c.height = 64
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#888'
    ctx.fillRect(0, 0, 64, 64)
    ctx.fillStyle = '#666'
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        if ((x + y) % 2 === 0) ctx.fillRect(x * 8, y * 8, 8, 8)
      }
    }
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.flipY = false
    return tex
  }

  private tick = (): void => {
    this.animId = requestAnimationFrame(this.tick)
    const dt = this.clock.getDelta()
    if (this.autoRotate) {
      this.meshRoot.rotation.y += dt * 0.4
    }
    if (this.playing && !this.scrubbing && this.meshData) {
      const seq = this.meshData.sequences[this.sequenceIndex]
      const rate = (seq?.rate || 30) * this.speed
      const count =
        seq && seq.frameCount > 0 ? seq.frameCount : this.meshData.animFrames
      this.sequenceTime += dt * rate
      if (this.loop) {
        if (count > 0) this.sequenceTime %= count
      } else if (this.sequenceTime >= count) {
        this.sequenceTime = Math.max(0, count - 0.0001)
        this.playing = false
      }
      this.applyFrame(this.currentFrame())
    }
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }
}
