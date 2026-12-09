import * as THREE from 'three'
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js'
import type { LightingMode, MarkerMode, MeshData, MeshTriangleData, ViewMode } from '@shared/types'
import { t } from '@shared/i18n'
import { isTypingTarget } from '../keyboard'
import {
  buildUvIndex,
  flagSet,
  queryUvIndex,
  type UvHit,
  type UvIndex
} from './uvIndex'

export type MaterialModeKey = string

export type ViewerImage = HTMLImageElement | HTMLCanvasElement | ImageBitmap

export type ViewerSyncEvent =
  | { kind: 'mesh'; data: MeshData }
  | { kind: 'texUser'; slot: number; image: ViewerImage }
  | { kind: 'texOriginal'; slot: number; image: ViewerImage }
  | { kind: 'clearUser'; slot: number }
  | { kind: 'clearAllUser' }
  | { kind: 'hidden'; hidden: number[] }

type TexturedMaterial = THREE.Material & {
  map: THREE.Texture | null
  wireframe: boolean
  needsUpdate: boolean
  color: THREE.Color
}

function unrealToThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, y)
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

function parseHex(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  return m ? parseInt(m[1], 16) : 0xff2a2a
}

function contrastRing(hex: string): number {
  const n = parseHex(hex)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return luma < 0.6 ? 0xffffff : 0x000000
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

interface MarkerItem {
  solid: THREE.Mesh
  ghost: THREE.Mesh
  ring: THREE.Mesh | null
}

const ROLL_SPEED = THREE.MathUtils.degToRad(70)
const MAX_MARKERS = 8

// GLSL no permite funciones dentro de main(); vMapUv se declara en map_pars_fragment.
const UV_MARK_DECL = `
uniform vec4 uMarkHover;
uniform vec4 uMarkPin;
uniform vec3 uMarkColor;
uniform vec3 uMarkRing;
uniform float uMarkRadius;
uniform float uMarkSlot;
uniform float uMarkOn;
uniform float uSlotId;
uniform vec2 uTexSize;
uniform sampler2D uPaintTex;
uniform float uPaintOn;
float markDisc(vec4 m, float rpx) {
  if (m.z < 0.5) return 0.0;
  float d = length((vMapUv - m.xy) * uTexSize);
  float soft = max(rpx * 0.35, 1.0);
  return 1.0 - smoothstep(rpx - soft, rpx, d);
}
`
const UV_PAINT_BODY = `
vec4 pc = texture2D(uPaintTex, vMapUv);
diffuseColor.rgb = mix(diffuseColor.rgb, pc.rgb, pc.a * uPaintOn);
diffuseColor.a = max(diffuseColor.a, pc.a * uPaintOn);
`
const UV_MARK_BODY = `
if (uMarkOn > 0.5 && abs(uMarkSlot - uSlotId) < 0.5) {
  float rpx = uMarkRadius * max(uTexSize.x, uTexSize.y);
  float h = markDisc(uMarkHover, rpx) * 0.65;
  float p = markDisc(uMarkPin, rpx);
  float ring = p > 0.0
    ? smoothstep(rpx * 0.78, rpx * 0.9, length((vMapUv - uMarkPin.xy) * uTexSize)) * p
    : 0.0;
  outgoingLight = mix(outgoingLight, uMarkColor, max(h, p * 0.92));
  outgoingLight = mix(outgoingLight, uMarkRing, ring * 0.9);
}
`

export class MeshViewer {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly controls: TrackballControls

  private meshRoot = new THREE.Group()
  private grid: THREE.GridHelper
  private gridCenterColor = 0x3a3f45
  private gridLineColor = 0x23262a
  private gridY = 0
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
  private originals = new Map<number, THREE.Texture>()
  private hiddenOriginals = new Set<number>()
  private placeholderTex: THREE.Texture
  private placeholderCanvas: HTMLCanvasElement
  private meshDefaultColor = '#a0ff99'
  private lightingMode: LightingMode = 'matte'

  playing = true
  loop = true
  speed = 1
  private sequenceIndex = 0
  private sequenceTime = 0
  private scrubbing = false
  private loopA: number | null = null
  private loopB: number | null = null
  wireframe = false
  autoRotate = false
  softFilter = true
  drawScale = 1
  private timer = new THREE.Timer()
  private uvMarkShaderDisabled = false

  private viewMode: ViewMode = 'single'
  private tripleCams: [THREE.PerspectiveCamera, THREE.PerspectiveCamera, THREE.PerspectiveCamera]
  private tripleCenter = new THREE.Vector3()
  private tripleDist = 120
  private tripleDistDefault = 120
  private canvasCssW = 1
  private canvasCssH = 1
  private compareActive = false
  compareSplit = 0.5
  private paintTool: 'none' | 'brush' | 'eraser' = 'none'
  private paintRaycaster = new THREE.Raycaster()
  private paintStrokeActive = false
  private paintLastUv: { slot: number; u: number; v: number } | null = null
  private emptyPaintTex: THREE.Texture | null = null
  private hoverRayQueued = false
  private pendingHoverClient: { x: number; y: number } | null = null
  private getPaintJumpInfo?: (slot: number) => { maxJump: number; w: number; h: number }
  private savedPinMark = new THREE.Vector4(0, 0, 0, 0)
  private pinHiddenForPaint = false

  private rollKeys = new Set<'KeyQ' | 'KeyE'>()
  private pointerInside = false
  private ctrlRollActive = false
  private ctrlRollLastX = 0
  private ctrlHeld = false
  private altHeld = false
  private cameraDragActive = false
  private onWheelTriple = (e: WheelEvent): void => this.handleWheelTriple(e)
  private onPaintPointerDown = (e: PointerEvent): void => this.handlePaintPointerDown(e)
  private onPaintPointerMove = (e: PointerEvent): void => this.handlePaintPointerMove(e)
  private onPaintPointerUp = (e: PointerEvent): void => this.handlePaintPointerUp(e)
  private onHoverPointerMove = (e: PointerEvent): void => this.handleHoverPointerMove(e)
  private onHoverPointerLeave = (): void => {
    this.pendingHoverClient = null
    this.onMeshHover?.(null)
  }

  onPaintGestureBegin?: () => void
  onPaintPoint?: (slot: number, u01: number, v01: number, connect: boolean) => void
  onPaintBreak?: () => void
  onPaintGestureEnd?: () => void
  onMeshHover?: (hit: { slot: number; u: number; v: number } | null) => void

  private uvIndexCache = new Map<number, UvIndex>()
  private markersVisible = true
  private markerMode: MarkerMode = '2d'
  private markerColorHex = '#ff2a2a'
  private hoverHits: UvHit[] = []
  private pinHits: UvHit[] = []
  private hoverUvActive = false
  private pinUvActive = false
  private activeMarkSlot = -1
  private hoverGroup = new THREE.Group()
  private pinGroup = new THREE.Group()
  private hoverPool: MarkerItem[] = []
  private pinPool: MarkerItem[] = []
  private hoverSolidMat!: THREE.MeshBasicMaterial
  private hoverGhostMat!: THREE.MeshBasicMaterial
  private pinSolidMat!: THREE.MeshBasicMaterial
  private pinGhostMat!: THREE.MeshBasicMaterial
  private pinRingMat!: THREE.MeshBasicMaterial
  private sphereGeo!: THREE.SphereGeometry
  private ringGeo!: THREE.RingGeometry

  private markHover = { value: new THREE.Vector4(0, 0, 0, 0) }
  private markPin = { value: new THREE.Vector4(0, 0, 0, 0) }
  private markColor = { value: new THREE.Color(0xff2a2a) }
  private markRing = { value: new THREE.Color(0xffffff) }
  private markRadius = { value: 0.03 }
  private markSlot = { value: -1 }
  private markOn = { value: 1 }
  private slotUniformCache = new Map<
    number,
    {
      uSlotId: { value: number }
      uTexSize: { value: THREE.Vector2 }
      uPaintTex: { value: THREE.Texture }
      uPaintOn: { value: number }
    }
  >()

  private onKeyDown = (e: KeyboardEvent): void => this.handleKeyDown(e)
  private onKeyUp = (e: KeyboardEvent): void => this.handleKeyUp(e)
  private shiftHeld = false

  private onBlur = (): void => {
    this.rollKeys.clear()
    this.ctrlHeld = false
    this.shiftHeld = false
    this.altHeld = false
    this.cameraDragActive = false
    this.updateCursor()
  }
  private onPointerEnter = (): void => {
    this.pointerInside = true
  }
  private onPointerLeave = (): void => {
    this.pointerInside = false
    this.updateCursor()
  }
  private onCtrlPointerDown = (e: PointerEvent): void => this.handleCtrlPointerDown(e)
  private onCtrlPointerMove = (e: PointerEvent): void => this.handleCtrlPointerMove(e)
  private onCtrlPointerUp = (e: PointerEvent): void => this.handleCtrlPointerUp(e)
  private onCanvasPointerDownFocus = (): void => {
    this.canvas.focus()
  }

  onFrame?: (frame: number, total: number) => void
  onShaderFailure?: (msg: string) => void
  onSync?: (ev: ViewerSyncEvent) => void
  // setMesh limpia texturas por dentro: solo emite la llamada de afuera
  private syncSuppress = 0

  private emitSync(ev: ViewerSyncEvent): void {
    if (this.syncSuppress === 0) this.onSync?.(ev)
  }

  constructor(
    private canvas: HTMLCanvasElement,
    opts?: { maxPixelRatio?: number }
  ) {
    const maxPixelRatio = opts?.maxPixelRatio ?? 2
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPixelRatio))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.debug.checkShaderErrors = true
    this.renderer.debug.onShaderError = () => this.handleShaderError()

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x000000)
    this.scene.add(this.meshRoot)

    this.camera = new THREE.PerspectiveCamera(45, 1, 1, 10000)
    this.camera.position.set(120, 0, 0)
    this.camera.up.set(0, 1, 0)

    this.tripleCams = [
      new THREE.PerspectiveCamera(45, 1, 1, 10000),
      new THREE.PerspectiveCamera(45, 1, 1, 10000),
      new THREE.PerspectiveCamera(45, 1, 1, 10000)
    ]
    for (const cam of this.tripleCams) cam.up.set(0, 1, 0)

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

    this.placeholderCanvas = document.createElement('canvas')
    this.placeholderCanvas.width = 64
    this.placeholderCanvas.height = 64
    this.placeholderTex = new THREE.CanvasTexture(this.placeholderCanvas)
    this.placeholderTex.colorSpace = THREE.SRGBColorSpace
    this.placeholderTex.flipY = false
    this.paintPlaceholder(this.meshDefaultColor)

    this.initMarkers()
    this.bindInput()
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
    this.grid.position.y = this.gridY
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
    this.rebuildMaterials()
  }

  getDiagnostics(): {
    groups: number
    bbox: [number, number, number]
    canvas: [number, number]
  } {
    const size = this.computeFrameBounds().getSize(new THREE.Vector3())
    return {
      groups: this.groups.length,
      bbox: [size.x, size.y, size.z],
      canvas: [this.renderer.domElement.width, this.renderer.domElement.height]
    }
  }

  private rebuildMaterials(): void {
    for (const g of this.groups) {
      const next = this.createMaterial(flagSet(g.flagNames), g.textureIndex) as TexturedMaterial
      next.map = g.material.map
      g.material.dispose()
      g.material = next
      g.mesh.material = next
    }
  }

  private handleShaderError(): void {
    if (this.uvMarkShaderDisabled) return
    this.uvMarkShaderDisabled = true
    console.error(`[viewer] ${t('error.shaderMarker')}`)
    this.onShaderFailure?.(t('error.shaderMarker'))
    this.syncMarkOn()
    queueMicrotask(() => {
      this.rebuildMaterials()
      this.refreshUvHitsFromUniforms()
      this.updateMarkerVisibility()
      this.updateMarkerPositions()
    })
  }

  private refreshUvHitsFromUniforms(): void {
    if (!this.meshData || this.activeMarkSlot < 0) return
    const idx = this.getUvIndex(this.activeMarkSlot)
    if (this.hoverUvActive) {
      this.hoverHits = queryUvIndex(
        idx,
        this.meshData,
        this.markHover.value.x * 256,
        this.markHover.value.y * 256,
        MAX_MARKERS
      )
    }
    if (this.pinUvActive) {
      this.pinHits = queryUvIndex(
        idx,
        this.meshData,
        this.markPin.value.x * 256,
        this.markPin.value.y * 256,
        MAX_MARKERS
      )
    }
  }

  setMeshDefaultColor(hex: string): void {
    this.meshDefaultColor = hex
    this.paintPlaceholder(hex)
    this.placeholderTex.needsUpdate = true
  }

  setUvMarkerColor(hex: string): void {
    this.markerColorHex = hex
    const c = new THREE.Color(parseHex(hex))
    this.hoverSolidMat.color.copy(c)
    this.hoverGhostMat.color.copy(c)
    this.pinSolidMat.color.copy(c)
    this.pinGhostMat.color.copy(c)
    this.pinRingMat.color.setHex(contrastRing(hex))
    this.markColor.value.copy(c)
    this.markRing.value.setHex(contrastRing(hex))
  }

  setUvMarkerMode(mode: MarkerMode): void {
    this.markerMode = mode
    this.syncMarkOn()
    if ((mode === '2d' && !this.uvMarkShaderDisabled) || !this.meshData || this.activeMarkSlot < 0) {
      if (mode === '2d' && !this.uvMarkShaderDisabled) {
        this.hoverHits = []
        this.pinHits = []
      }
    } else {
      this.refreshUvHitsFromUniforms()
    }
    this.updateMarkerVisibility()
    this.updateMarkerPositions()
  }

  setUvMarkerRadius(percent: number): void {
    this.markRadius.value = percent / 100
  }

  private syncMarkOn(): void {
    if (this.paintTool !== 'none') {
      this.markOn.value = 0
      return
    }
    this.markOn.value =
      this.markersVisible && this.markerMode !== '3d' && !this.uvMarkShaderDisabled ? 1 : 0
  }

  private slotUniforms(slot: number): {
    uSlotId: { value: number }
    uTexSize: { value: THREE.Vector2 }
    uPaintTex: { value: THREE.Texture }
    uPaintOn: { value: number }
  } {
    let u = this.slotUniformCache.get(slot)
    if (!u) {
      u = {
        uSlotId: { value: slot },
        uTexSize: { value: new THREE.Vector2(256, 256) },
        uPaintTex: { value: this.emptyPaintTex ?? this.placeholderTex },
        uPaintOn: { value: 0 }
      }
      this.slotUniformCache.set(slot, u)
    }
    return u
  }

  setEmptyPaintTexture(tex: THREE.Texture): void {
    this.emptyPaintTex = tex
    for (const u of this.slotUniformCache.values()) {
      if (u.uPaintOn.value < 0.5) u.uPaintTex.value = tex
    }
  }

  setSlotPaintTexture(slot: number, texture: THREE.Texture | null): void {
    const u = this.slotUniforms(slot)
    u.uPaintTex.value = texture ?? this.emptyPaintTex ?? this.placeholderTex
    u.uPaintOn.value = texture ? 1 : 0
  }

  clearPaintTextures(): void {
    const empty = this.emptyPaintTex ?? this.placeholderTex
    for (const u of this.slotUniformCache.values()) {
      u.uPaintTex.value = empty
      u.uPaintOn.value = 0
    }
  }

  private patchUvMarkShader(material: THREE.Material, textureIndex: number): void {
    if (this.uvMarkShaderDisabled) return
    const slotU = this.slotUniforms(textureIndex)
    const shared = {
      uMarkHover: this.markHover,
      uMarkPin: this.markPin,
      uMarkColor: this.markColor,
      uMarkRing: this.markRing,
      uMarkRadius: this.markRadius,
      uMarkSlot: this.markSlot,
      uMarkOn: this.markOn,
      uSlotId: slotU.uSlotId,
      uTexSize: slotU.uTexSize,
      uPaintTex: slotU.uPaintTex,
      uPaintOn: slotU.uPaintOn
    }
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${UV_MARK_DECL}`)
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>\n${UV_PAINT_BODY}`
        )
        .replace('#include <opaque_fragment>', `${UV_MARK_BODY}\n#include <opaque_fragment>`)
    }
    material.customProgramCacheKey = () => 'uvmark5'
  }

  private mapForSlot(textureIndex: number): THREE.Texture {
    // usuario > original (si visible) > placeholder (el parche del marcador necesita map: vMapUv solo existe con USE_MAP)
    if (this.textures.has(textureIndex)) return this.textures.get(textureIndex)!
    if (!this.hiddenOriginals.has(textureIndex) && this.originals.has(textureIndex)) {
      return this.originals.get(textureIndex)!
    }
    return this.placeholderTex
  }

  private materialColorForSlot(textureIndex: number): number {
    return this.textures.has(textureIndex) ? 0xcccccc : 0xffffff
  }

  private applySlotMap(slot: number): void {
    const map = this.mapForSlot(slot)
    const color = this.materialColorForSlot(slot)
    const img = map.image as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number } | undefined
    const w = img?.naturalWidth || img?.width || 256
    const h = img?.naturalHeight || img?.height || 256
    this.slotUniforms(slot).uTexSize.value.set(w, h)
    for (const g of this.groups) {
      if (g.textureIndex !== slot) continue
      g.material.map = map
      g.material.color.setHex(color)
      g.material.needsUpdate = true
    }
  }

  private createMaterial(flags: Set<string>, textureIndex: number): THREE.Material {
    const map = this.mapForSlot(textureIndex)
    const common = {
      color: this.materialColorForSlot(textureIndex),
      map,
      wireframe: this.wireframe,
      side: flags.has('TwoSided') ? THREE.DoubleSide : THREE.FrontSide,
      transparent:
        flags.has('Translucent') || flags.has('Modulated') || flags.has('AlphaBlend'),
      alphaTest: flags.has('Masked') ? 0.5 : 0
    }
    let mat: THREE.Material
    if (this.lightingMode === 'unlit') {
      mat = new THREE.MeshBasicMaterial(common)
    } else if (this.lightingMode === 'shiny') {
      mat = new THREE.MeshStandardMaterial({
        ...common,
        metalness: 0.05,
        roughness: 0.75
      })
    } else {
      mat = new THREE.MeshLambertMaterial(common)
    }
    this.patchUvMarkShader(mat, textureIndex)
    return mat
  }

  setSoftFilter(v: boolean): void {
    this.softFilter = v
    const apply = (tex: THREE.Texture): void => {
      tex.magFilter = v ? THREE.LinearFilter : THREE.NearestFilter
      tex.minFilter = v ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter
      tex.needsUpdate = true
    }
    for (const tex of this.textures.values()) apply(tex)
    for (const tex of this.originals.values()) apply(tex)
  }

  setDrawScale(s: number): void {
    this.drawScale = s
    if (this.meshData) {
      this.applyRootScale()
      this.frameCamera()
    }
  }

  private makeTexFromImage(
    image: HTMLImageElement | HTMLCanvasElement | ImageBitmap
  ): THREE.Texture {
    const tex = new THREE.Texture(image as HTMLImageElement)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.flipY = false
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.magFilter = this.softFilter ? THREE.LinearFilter : THREE.NearestFilter
    tex.minFilter = this.softFilter ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter
    tex.generateMipmaps = true
    tex.needsUpdate = true
    return tex
  }

  setSlotTexture(slot: number, image: HTMLImageElement | HTMLCanvasElement | ImageBitmap): void {
    const old = this.textures.get(slot)
    old?.dispose()
    this.textures.set(slot, this.makeTexFromImage(image))
    this.applySlotMap(slot)
    this.emitSync({ kind: 'texUser', slot, image })
  }

  setSlotOriginalTexture(
    slot: number,
    image: HTMLImageElement | HTMLCanvasElement | ImageBitmap
  ): void {
    const old = this.originals.get(slot)
    old?.dispose()
    this.originals.set(slot, this.makeTexFromImage(image))
    if (!this.textures.has(slot)) this.applySlotMap(slot)
    this.emitSync({ kind: 'texOriginal', slot, image })
  }

  setSlotOriginalHidden(slot: number, hidden: boolean): void {
    if (hidden) this.hiddenOriginals.add(slot)
    else this.hiddenOriginals.delete(slot)
    this.applySlotMap(slot)
    this.emitSync({ kind: 'hidden', hidden: [...this.hiddenOriginals] })
  }

  setAllOriginalsHidden(hidden: boolean): void {
    if (hidden) {
      for (const slot of this.originals.keys()) this.hiddenOriginals.add(slot)
    } else {
      this.hiddenOriginals.clear()
    }
    for (const slot of this.originals.keys()) this.applySlotMap(slot)
    for (const g of this.groups) {
      if (!this.originals.has(g.textureIndex)) this.applySlotMap(g.textureIndex)
    }
    this.emitSync({ kind: 'hidden', hidden: [...this.hiddenOriginals] })
  }

  clearSlotTexture(slot: number): void {
    const old = this.textures.get(slot)
    old?.dispose()
    this.textures.delete(slot)
    this.applySlotMap(slot)
    this.emitSync({ kind: 'clearUser', slot })
  }

  clearSlotTextures(): void {
    for (const tex of this.textures.values()) tex.dispose()
    this.textures.clear()
    this.resetMarkUniforms()
    const slots = new Set<number>([
      ...this.originals.keys(),
      ...this.groups.map((g) => g.textureIndex)
    ])
    if (slots.size === 0) {
      for (const u of this.slotUniformCache.values()) u.uTexSize.value.set(256, 256)
      for (const g of this.groups) {
        g.material.map = this.placeholderTex
        g.material.color.setHex(0xffffff)
        g.material.needsUpdate = true
      }
    } else {
      for (const slot of slots) this.applySlotMap(slot)
    }
    this.emitSync({ kind: 'clearAllUser' })
  }

  private clearOriginals(): void {
    for (const tex of this.originals.values()) tex.dispose()
    this.originals.clear()
    this.hiddenOriginals.clear()
  }

  setMesh(data: MeshData): void {
    this.syncSuppress++
    try {
      this.clearSlotTextures()
      this.clearOriginals()
    } finally {
      this.syncSuppress--
    }
    this.clearMesh()
    this.clearUvMarkers()
    this.uvIndexCache.clear()
    this.meshData = data
    this.sequenceIndex = Math.max(
      0,
      data.sequences.findIndex((s) => s.name.toLowerCase() !== 'all')
    )
    if (this.sequenceIndex < 0) this.sequenceIndex = 0
    this.sequenceTime = 0
    this.loopA = null
    this.loopB = null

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
    this.applyFrame(this.currentFrame())
    this.frameCamera()
    this.emitSync({ kind: 'mesh', data })
  }

  getSequences(): MeshData['sequences'] {
    return this.meshData?.sequences ?? []
  }

  setSequence(index: number): void {
    this.sequenceIndex = index
    this.sequenceTime = 0
    this.loopA = null
    this.loopB = null
    this.applyFrame(this.currentFrame())
  }

  setLoopRange(a: number | null, b: number | null): void {
    this.loopA = a
    this.loopB = b
  }

  getLoopRange(): { a: number | null; b: number | null } {
    return { a: this.loopA, b: this.loopB }
  }

  stepFrame(delta: number): void {
    this.playing = false
    const count = this.sequenceFrameCount()
    if (count <= 0) {
      this.applyFrame(this.currentFrame())
      return
    }
    let frame = Math.floor(this.sequenceTime) + delta
    const range = this.activeLoopRange(count)
    if (this.loop) {
      if (range) {
        const len = range.b - range.a + 1
        frame = range.a + ((((frame - range.a) % len) + len) % len)
      } else {
        frame = ((frame % count) + count) % count
      }
    } else if (range) {
      frame = Math.min(Math.max(frame, range.a), range.b)
    } else {
      frame = Math.min(Math.max(frame, 0), count - 1)
    }
    this.sequenceTime = frame
    this.applyFrame(this.currentFrame())
  }

  private activeLoopRange(count: number): { a: number; b: number } | null {
    if (this.loopA == null || this.loopB == null || this.loopA > this.loopB) return null
    if (count <= 0) return null
    const a = Math.max(0, Math.min(this.loopA, count - 1))
    const b = Math.max(0, Math.min(this.loopB, count - 1))
    if (a > b) return null
    return { a, b }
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
    this.rollKeys.clear()
    this.ctrlRollActive = false
    this.tripleDist = this.tripleDistDefault
    this.frameCamera()
  }

  getViewMode(): ViewMode {
    return this.viewMode
  }

  setViewMode(mode: ViewMode): void {
    if (this.viewMode === mode) return
    this.viewMode = mode
    if (mode === 'triple') {
      this.compareActive = false
      this.controls.enabled = false
      this.rollKeys.clear()
      this.ctrlRollActive = false
      this.canvas.addEventListener('wheel', this.onWheelTriple, { passive: false })
      this.refreshTripleDistanceFromBounds()
      this.layoutTripleCameras()
    } else {
      this.controls.enabled = true
      this.canvas.removeEventListener('wheel', this.onWheelTriple)
      this.renderer.setScissorTest(false)
      this.renderer.setViewport(0, 0, this.canvasCssW, this.canvasCssH)
      this.controls.handleResize()
    }
    this.updateCursor()
  }

  getCompareActive(): boolean {
    return this.compareActive
  }

  setCompareActive(v: boolean): void {
    if (v && this.viewMode === 'triple') return
    this.compareActive = v
  }

  setPaintTool(tool: 'none' | 'brush' | 'eraser'): void {
    if (this.paintStrokeActive) this.endPaintStroke()
    const prev = this.paintTool
    this.paintTool = tool
    if (tool !== 'none' && prev === 'none') this.hidePinForPaint()
    else if (tool === 'none' && prev !== 'none') this.restorePinAfterPaint()
    this.syncMarkOn()
    this.updateMarkerVisibility()
    if (this.viewMode === 'single') this.controls.enabled = true
    this.updateCursor()
  }

  getPaintTool(): 'none' | 'brush' | 'eraser' {
    return this.paintTool
  }

  setPaintJumpInfo(
    fn: (slot: number) => { maxJump: number; w: number; h: number }
  ): void {
    this.getPaintJumpInfo = fn
  }

  private hidePinForPaint(): void {
    if (this.pinHiddenForPaint) return
    this.savedPinMark.copy(this.markPin.value)
    this.markPin.value.set(0, 0, 0, 0)
    this.pinHiddenForPaint = true
    this.updateMarkerVisibility()
  }

  private restorePinAfterPaint(): void {
    if (!this.pinHiddenForPaint) return
    const saved = this.savedPinMark.clone()
    this.pinHiddenForPaint = false
    if (saved.z > 0.5) {
      this.setUvMarker('pin', this.activeMarkSlot, {
        u: saved.x * 256,
        v: saved.y * 256
      })
    } else {
      this.markPin.value.set(0, 0, 0, 0)
      this.pinHits = []
      this.pinUvActive = false
      this.updateMarkerVisibility()
    }
  }

  pickView(
    clientX: number,
    clientY: number
  ): { camera: THREE.Camera; ndc: THREE.Vector2 } | null {
    const rect = this.canvas.getBoundingClientRect()
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null
    }
    const x = clientX - rect.left
    const y = clientY - rect.top
    const w = Math.max(1, rect.width)
    const h = Math.max(1, rect.height)
    if (this.viewMode === 'single') {
      return {
        camera: this.camera,
        ndc: new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1)
      }
    }
    const col = w / 3
    const i = Math.min(2, Math.max(0, Math.floor(x / col)))
    const lx = x - i * col
    return {
      camera: this.tripleCams[i],
      ndc: new THREE.Vector2((lx / col) * 2 - 1, -(y / h) * 2 + 1)
    }
  }

  setUvMarkersVisible(v: boolean): void {
    this.markersVisible = v
    this.syncMarkOn()
    this.updateMarkerVisibility()
  }

  setUvMarker(
    kind: 'hover' | 'pin',
    slot: number,
    uv: { u: number; v: number } | null
  ): void {
    if (kind === 'hover' && this.paintTool !== 'none') {
      this.markHover.value.set(0, 0, 0, 0)
      this.hoverHits = []
      this.hoverUvActive = false
      this.updateMarkerVisibility()
      return
    }
    const markVec = kind === 'hover' ? this.markHover : this.markPin
    if (uv == null) {
      markVec.value.set(0, 0, 0, 0)
      if (kind === 'hover') {
        this.hoverHits = []
        this.hoverUvActive = false
      } else {
        this.pinHits = []
        this.pinUvActive = false
        if (this.pinHiddenForPaint) this.savedPinMark.set(0, 0, 0, 0)
      }
      if (!this.hoverUvActive && !this.pinUvActive) {
        this.activeMarkSlot = -1
        this.markSlot.value = -1
      }
      this.updateMarkerVisibility()
      return
    }

    if (kind === 'pin' && this.pinHiddenForPaint) {
      this.savedPinMark.set(uv.u / 256, uv.v / 256, 1, 0)
      this.pinUvActive = true
      this.activeMarkSlot = slot
      return
    }

    markVec.value.set(uv.u / 256, uv.v / 256, 1, 0)
    if (kind === 'hover') this.hoverUvActive = true
    else this.pinUvActive = true
    this.activeMarkSlot = slot
    this.markSlot.value = slot

    if (!this.meshData || (this.markerMode === '2d' && !this.uvMarkShaderDisabled)) {
      if (kind === 'hover') this.hoverHits = []
      else this.pinHits = []
      this.updateMarkerVisibility()
      return
    }

    const idx = this.getUvIndex(slot)
    const hits = queryUvIndex(idx, this.meshData, uv.u, uv.v, MAX_MARKERS)
    if (kind === 'hover') this.hoverHits = hits
    else this.pinHits = hits
    this.updateMarkerVisibility()
    this.updateMarkerPositions()
  }

  resize(): void {
    const parent = this.canvas.parentElement
    const rawW = parent?.clientWidth || this.canvas.clientWidth || 0
    const rawH = parent?.clientHeight || this.canvas.clientHeight || 0
    if (rawW <= 0 || rawH <= 0) return
    const w = Math.max(1, rawW)
    const h = Math.max(1, rawH)
    this.canvasCssW = w
    this.canvasCssH = h
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.controls.handleResize()
    if (this.viewMode === 'triple') {
      this.layoutTripleCameras()
    }
  }

  getViewportSize(): { width: number; height: number } {
    return { width: this.canvasCssW, height: this.canvasCssH }
  }

  getRootRotationY(): number {
    return this.meshRoot.rotation.y
  }

  setRootRotationY(y: number): void {
    this.meshRoot.rotation.y = y
  }

  getSequenceTime(): number {
    return this.sequenceTime
  }

  setSequenceTime(t: number): void {
    this.sequenceTime = t
    this.applyFrame(this.currentFrame())
  }

  /** (seq.rate || 30) * speed - unidades de cuadro por segundo */
  getAnimRate(): number {
    const seq = this.meshData?.sequences[this.sequenceIndex]
    return (seq?.rate || 30) * this.speed
  }

  snapshotAnimState(): {
    rotY: number
    playing: boolean
    sequenceTime: number
    autoRotate: boolean
  } {
    return {
      rotY: this.meshRoot.rotation.y,
      playing: this.playing,
      sequenceTime: this.sequenceTime,
      autoRotate: this.autoRotate
    }
  }

  restoreAnimState(s: {
    rotY: number
    playing: boolean
    sequenceTime: number
    autoRotate: boolean
  }): void {
    this.meshRoot.rotation.y = s.rotY
    this.playing = s.playing
    this.autoRotate = s.autoRotate
    this.sequenceTime = s.sequenceTime
    this.applyFrame(this.currentFrame())
  }

  /** Captura offscreen (sin comparar; en triple usa la cámara Frente). Restaura estado en finally. */
  renderToCanvas(opts: {
    width: number
    height: number
    transparent: boolean
    showGrid: boolean
  }): HTMLCanvasElement {
    const w = Math.max(1, Math.floor(opts.width))
    const h = Math.max(1, Math.floor(opts.height))
    const prevBg = this.scene.background
    const prevGrid = this.grid.visible
    const prevMarkOn = this.markOn.value
    const prevHoverVis = this.hoverGroup.visible
    const prevPinVis = this.pinGroup.visible
    const prevClear = new THREE.Color()
    this.renderer.getClearColor(prevClear)
    const prevClearAlpha = this.renderer.getClearAlpha()
    const prevTarget = this.renderer.getRenderTarget()
    const prevScissor = this.renderer.getScissorTest()
    const prevVp = new THREE.Vector4()
    this.renderer.getViewport(prevVp)

    const rt = new THREE.WebGLRenderTarget(w, h)
    rt.texture.colorSpace = THREE.SRGBColorSpace

    const camSrc = this.viewMode === 'triple' ? this.tripleCams[0] : this.camera
    const cam = camSrc.clone()
    cam.aspect = w / h
    cam.updateProjectionMatrix()

    try {
      this.markOn.value = 0
      this.hoverGroup.visible = false
      this.pinGroup.visible = false
      this.grid.visible = opts.showGrid
      if (opts.transparent) {
        this.scene.background = null
        this.renderer.setClearColor(0x000000, 0)
      }
      this.renderer.setScissorTest(false)
      this.renderer.setRenderTarget(rt)
      this.renderer.setViewport(0, 0, w, h)
      this.renderer.clear()
      this.renderer.render(this.scene, cam)

      const pixels = new Uint8Array(w * h * 4)
      this.renderer.readRenderTargetPixels(rt, 0, 0, w, h, pixels)
      const flipped = new Uint8ClampedArray(w * h * 4)
      const rowBytes = w * 4
      for (let y = 0; y < h; y++) {
        const src = (h - 1 - y) * rowBytes
        flipped.set(pixels.subarray(src, src + rowBytes), y * rowBytes)
      }
      const out = document.createElement('canvas')
      out.width = w
      out.height = h
      const ctx = out.getContext('2d')!
      ctx.putImageData(new ImageData(flipped, w, h), 0, 0)
      return out
    } finally {
      rt.dispose()
      this.scene.background = prevBg
      this.grid.visible = prevGrid
      this.markOn.value = prevMarkOn
      this.hoverGroup.visible = prevHoverVis
      this.pinGroup.visible = prevPinVis
      this.syncMarkOn()
      this.updateMarkerVisibility()
      this.renderer.setClearColor(prevClear, prevClearAlpha)
      this.renderer.setRenderTarget(prevTarget)
      this.renderer.setScissorTest(prevScissor)
      this.renderer.setViewport(prevVp.x, prevVp.y, prevVp.z, prevVp.w)
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.animId)
    this.canvas.removeEventListener('wheel', this.onWheelTriple)
    this.unbindInput()
    this.clearSlotTextures()
    this.clearOriginals()
    this.clearMesh()
    this.clearUvMarkers()
    this.disposeMarkers()
    this.placeholderTex.dispose()
    this.controls.dispose()
    this.renderer.dispose()
  }

  private initMarkers(): void {
    this.sphereGeo = new THREE.SphereGeometry(1, 16, 12)
    this.ringGeo = new THREE.RingGeometry(1.1, 1.4, 24)
    this.hoverSolidMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a })
    this.hoverGhostMat = new THREE.MeshBasicMaterial({
      color: 0xff2a2a,
      transparent: true,
      opacity: 0.3,
      depthTest: false,
      depthWrite: false
    })
    this.pinSolidMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a })
    this.pinGhostMat = new THREE.MeshBasicMaterial({
      color: 0xff2a2a,
      transparent: true,
      opacity: 0.3,
      depthTest: false,
      depthWrite: false
    })
    this.pinRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false
    })
    for (let i = 0; i < MAX_MARKERS; i++) {
      this.hoverPool.push(this.makeMarker(false))
      this.pinPool.push(this.makeMarker(true))
    }
    this.hoverGroup.visible = false
    this.pinGroup.visible = false
    this.scene.add(this.hoverGroup, this.pinGroup)
  }

  private makeMarker(withRing: boolean): MarkerItem {
    const solid = new THREE.Mesh(
      this.sphereGeo,
      withRing ? this.pinSolidMat : this.hoverSolidMat
    )
    const ghost = new THREE.Mesh(
      this.sphereGeo,
      withRing ? this.pinGhostMat : this.hoverGhostMat
    )
    ghost.renderOrder = 999
    const group = withRing ? this.pinGroup : this.hoverGroup
    group.add(solid, ghost)
    let ring: THREE.Mesh | null = null
    if (withRing) {
      ring = new THREE.Mesh(this.ringGeo, this.pinRingMat)
      ring.renderOrder = 1000
      group.add(ring)
    }
    solid.visible = false
    ghost.visible = false
    if (ring) ring.visible = false
    return { solid, ghost, ring }
  }

  private disposeMarkers(): void {
    this.scene.remove(this.hoverGroup, this.pinGroup)
    this.sphereGeo.dispose()
    this.ringGeo.dispose()
    this.hoverSolidMat.dispose()
    this.hoverGhostMat.dispose()
    this.pinSolidMat.dispose()
    this.pinGhostMat.dispose()
    this.pinRingMat.dispose()
  }

  private resetMarkUniforms(): void {
    this.markHover.value.set(0, 0, 0, 0)
    this.markPin.value.set(0, 0, 0, 0)
    this.markSlot.value = -1
    this.hoverUvActive = false
    this.pinUvActive = false
    this.activeMarkSlot = -1
  }

  private clearUvMarkers(): void {
    this.hoverHits = []
    this.pinHits = []
    this.resetMarkUniforms()
    this.updateMarkerVisibility()
  }

  private updateMarkerVisibility(): void {
    const show3d =
      this.markersVisible &&
      this.paintTool === 'none' &&
      (this.markerMode !== '2d' || this.uvMarkShaderDisabled)
    this.hoverGroup.visible = show3d && this.hoverHits.length > 0
    this.pinGroup.visible = show3d && this.pinHits.length > 0
  }

  private getUvIndex(slot: number): UvIndex {
    let idx = this.uvIndexCache.get(slot)
    if (!idx && this.meshData) {
      idx = buildUvIndex(this.meshData, slot, (ti) =>
        flagSet(this.meshData!.polyFlagNames[ti] ?? []).has('Invisible')
      )
      this.uvIndexCache.set(slot, idx)
    }
    return idx ?? { cells: [], grid: 32 }
  }

  private frameBlend(): { f0: number; f1: number; t: number } | null {
    const data = this.meshData
    if (!data) return null
    const seq = data.sequences[this.sequenceIndex]
    let local = this.sequenceTime
    let count = data.animFrames
    let start = 0
    if (seq && seq.frameCount > 0) {
      start = seq.startFrame
      count = seq.frameCount
    }
    if (count <= 0) return null
    const fa = Math.floor(local)
    const fb = this.loop ? (fa + 1) % count : Math.min(fa + 1, count - 1)
    const t = local - fa
    return {
      f0: start + Math.min(fa, count - 1),
      f1: start + fb,
      t
    }
  }

  private vertexPos(vi: number, blend: { f0: number; f1: number; t: number }): THREE.Vector3 {
    const data = this.meshData!
    const o0 = this.frameVertexOffset(blend.f0, vi, data.frameVerts)
    const o1 = this.frameVertexOffset(blend.f1, vi, data.frameVerts)
    const x = data.vertices[o0] + (data.vertices[o1] - data.vertices[o0]) * blend.t
    const y = data.vertices[o0 + 1] + (data.vertices[o1 + 1] - data.vertices[o0 + 1]) * blend.t
    const z = data.vertices[o0 + 2] + (data.vertices[o1 + 2] - data.vertices[o0 + 2]) * blend.t
    return unrealToThree(x, y, z)
  }

  private updateMarkerPositions(): void {
    const blend = this.frameBlend()
    if (!blend || !this.meshData) return
    this.placeHits(this.hoverHits, this.hoverPool, blend)
    this.placeHits(this.pinHits, this.pinPool, blend)
    this.updateMarkerScales(
      this.viewMode === 'triple' ? this.tripleCams[0] : this.camera
    )
  }

  private placeHits(
    hits: UvHit[],
    pool: MarkerItem[],
    blend: { f0: number; f1: number; t: number }
  ): void {
    for (let i = 0; i < pool.length; i++) {
      const item = pool[i]
      const hit = hits[i]
      if (!hit) {
        item.solid.visible = false
        item.ghost.visible = false
        if (item.ring) item.ring.visible = false
        continue
      }
      const tri = this.meshData!.triangles[hit.tri]
      const p1 = this.vertexPos(tri.vertexIndex1, blend)
      const p2 = this.vertexPos(tri.vertexIndex2, blend)
      const p3 = this.vertexPos(tri.vertexIndex3, blend)
      const local = new THREE.Vector3()
        .addScaledVector(p1, hit.b1)
        .addScaledVector(p2, hit.b2)
        .addScaledVector(p3, hit.b3)
      const world = this.meshRoot.localToWorld(local)
      for (const m of [item.solid, item.ghost]) {
        m.visible = true
        m.position.copy(world)
      }
      if (item.ring) {
        item.ring.visible = true
        item.ring.position.copy(world)
      }
    }
  }

  private updateMarkerScales(camera: THREE.Camera): void {
    this.scaleMarkerPool(this.hoverPool, camera, false)
    this.scaleMarkerPool(this.pinPool, camera, true)
  }

  private scaleMarkerPool(
    pool: MarkerItem[],
    camera: THREE.Camera,
    withRing: boolean
  ): void {
    for (const item of pool) {
      if (!item.solid.visible) continue
      const scale =
        camera.position.distanceTo(item.solid.position) * 0.012 * (withRing ? 1.4 : 1)
      item.solid.scale.setScalar(scale)
      item.ghost.scale.setScalar(scale)
      if (item.ring) {
        item.ring.scale.setScalar(scale)
        item.ring.quaternion.copy(camera.quaternion)
      }
    }
  }

  private bindInput(): void {
    this.canvas.tabIndex = 0
    this.canvas.style.outline = 'none'
    this.canvas.addEventListener('pointerenter', this.onPointerEnter)
    this.canvas.addEventListener('pointerleave', this.onPointerLeave)
    this.canvas.addEventListener('pointerdown', this.onCanvasPointerDownFocus)
    this.canvas.addEventListener('pointerdown', this.onPaintPointerDown, { capture: true })
    this.canvas.addEventListener('pointermove', this.onPaintPointerMove)
    this.canvas.addEventListener('pointerup', this.onPaintPointerUp)
    this.canvas.addEventListener('pointercancel', this.onPaintPointerUp)
    this.canvas.addEventListener('pointermove', this.onHoverPointerMove)
    this.canvas.addEventListener('pointerleave', this.onHoverPointerLeave)
    this.canvas.addEventListener('pointerdown', this.onCtrlPointerDown, { capture: true })
    this.canvas.addEventListener('pointermove', this.onCtrlPointerMove)
    this.canvas.addEventListener('pointerup', this.onCtrlPointerUp)
    this.canvas.addEventListener('pointercancel', this.onCtrlPointerUp)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
  }

  private unbindInput(): void {
    this.canvas.removeEventListener('pointerenter', this.onPointerEnter)
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave)
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDownFocus)
    this.canvas.removeEventListener('pointerdown', this.onPaintPointerDown, {
      capture: true
    } as EventListenerOptions)
    this.canvas.removeEventListener('pointermove', this.onPaintPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPaintPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onPaintPointerUp)
    this.canvas.removeEventListener('pointermove', this.onHoverPointerMove)
    this.canvas.removeEventListener('pointerleave', this.onHoverPointerLeave)
    this.canvas.removeEventListener('pointerdown', this.onCtrlPointerDown, {
      capture: true
    } as EventListenerOptions)
    this.canvas.removeEventListener('pointermove', this.onCtrlPointerMove)
    this.canvas.removeEventListener('pointerup', this.onCtrlPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onCtrlPointerUp)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
  }

  private handlePaintPointerDown(e: PointerEvent): void {
    if (this.paintTool === 'none') return
    if (e.button !== 0) return
    if (e.ctrlKey) {
      this.cameraDragActive = true
      this.updateCursor()
      return
    }
    if ((e.altKey || this.altHeld) && this.viewMode === 'single') {
      this.cameraDragActive = true
      this.updateCursor()
      return
    }
    e.preventDefault()
    e.stopImmediatePropagation()
    this.paintStrokeActive = true
    this.paintLastUv = null
    this.canvas.setPointerCapture(e.pointerId)
    this.onPaintGestureBegin?.()
    const hit = this.raycastPaint(e.clientX, e.clientY)
    if (hit) {
      this.paintLastUv = hit
      this.onPaintPoint?.(hit.slot, hit.u, hit.v, false)
    }
  }

  private handlePaintPointerMove(e: PointerEvent): void {
    if (!this.paintStrokeActive) return
    const hit = this.raycastPaint(e.clientX, e.clientY)
    if (!hit) {
      if (this.paintLastUv) {
        this.onPaintBreak?.()
        this.paintLastUv = null
      }
      return
    }
    if (!this.paintLastUv) {
      this.paintLastUv = hit
      this.onPaintPoint?.(hit.slot, hit.u, hit.v, false)
      return
    }
    if (this.paintLastUv.slot !== hit.slot) {
      this.onPaintBreak?.()
      this.paintLastUv = hit
      this.onPaintPoint?.(hit.slot, hit.u, hit.v, false)
      return
    }
    const info = this.getPaintJumpInfo?.(hit.slot)
    const w = info?.w ?? 256
    const h = info?.h ?? 256
    const maxJump = info?.maxJump ?? Math.max(16, 0.08 * Math.max(w, h))
    const dist = Math.hypot(
      (hit.u - this.paintLastUv.u) * w,
      (hit.v - this.paintLastUv.v) * h
    )
    if (dist >= maxJump) {
      this.onPaintBreak?.()
      this.paintLastUv = hit
      this.onPaintPoint?.(hit.slot, hit.u, hit.v, false)
      return
    }
    this.onPaintPoint?.(hit.slot, hit.u, hit.v, true)
    this.paintLastUv = hit
  }

  private handlePaintPointerUp(e: PointerEvent): void {
    if (this.cameraDragActive) {
      this.cameraDragActive = false
      this.updateCursor()
      this.emitHoverAt(e.clientX, e.clientY)
    }
    if (!this.paintStrokeActive) return
    this.endPaintStroke()
    try {
      this.canvas.releasePointerCapture(e.pointerId)
    } catch {
      // el pointer ya no está capturado
    }
  }

  private endPaintStroke(): void {
    if (!this.paintStrokeActive) return
    this.onPaintGestureEnd?.()
    this.paintStrokeActive = false
    this.paintLastUv = null
  }

  private handleHoverPointerMove(e: PointerEvent): void {
    if (this.paintStrokeActive) return
    if (this.cameraDragActive || (this.altHeld && this.paintTool !== 'none' && e.buttons !== 0)) {
      return
    }
    this.pendingHoverClient = { x: e.clientX, y: e.clientY }
    if (this.hoverRayQueued) return
    this.hoverRayQueued = true
    requestAnimationFrame(() => {
      this.hoverRayQueued = false
      const p = this.pendingHoverClient
      if (!p) return
      this.onMeshHover?.(this.raycastPaint(p.x, p.y))
    })
  }

  private emitHoverAt(clientX: number, clientY: number): void {
    this.onMeshHover?.(this.raycastPaint(clientX, clientY))
  }

  private raycastPaint(
    clientX: number,
    clientY: number
  ): { slot: number; u: number; v: number } | null {
    const pick = this.pickView(clientX, clientY)
    if (!pick) return null
    for (const g of this.groups) g.geometry.computeBoundingSphere()
    this.paintRaycaster.setFromCamera(pick.ndc, pick.camera)
    const meshes = this.groups.map((g) => g.mesh)
    const hits = this.paintRaycaster.intersectObjects(meshes, false)
    if (hits.length === 0 || !hits[0].uv) return null
    const mesh = hits[0].object as THREE.Mesh
    const group = this.groups.find((g) => g.mesh === mesh)
    if (!group) return null
    return { slot: group.textureIndex, u: hits[0].uv.x, v: hits[0].uv.y }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.shiftHeld = e.shiftKey
    if (e.key === 'Control') {
      this.ctrlHeld = true
      this.updateCursor()
    }
    if (this.isCameraAltKey(e)) {
      e.preventDefault()
      this.altHeld = true
      this.updateCursor()
    }
    if (this.viewMode === 'triple') return
    if (isTypingTarget(e.target)) return
    if (e.ctrlKey || e.metaKey) return
    if (e.code !== 'KeyQ' && e.code !== 'KeyE') return
    if (!this.pointerInside && document.activeElement !== this.canvas) return
    this.rollKeys.add(e.code)
    e.preventDefault()
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.shiftHeld = e.shiftKey
    if (e.key === 'Control') {
      this.ctrlHeld = false
      this.updateCursor()
    }
    if (this.isCameraAltKey(e) || e.key === 'Alt') {
      e.preventDefault()
      this.altHeld = false
      this.updateCursor()
    }
    if (e.code === 'KeyQ' || e.code === 'KeyE') this.rollKeys.delete(e.code)
  }

  private isCameraAltKey(e: KeyboardEvent): boolean {
    if (e.code === 'AltLeft') return true
    if (e.code === 'AltRight') return !e.ctrlKey
    return e.key === 'Alt' && !e.ctrlKey
  }

  private handleCtrlPointerDown(e: PointerEvent): void {
    if (this.viewMode === 'triple') return
    if (e.button !== 0 || !e.ctrlKey) return
    e.stopImmediatePropagation()
    e.preventDefault()
    this.ctrlRollActive = true
    this.cameraDragActive = true
    this.ctrlRollLastX = e.clientX
    this.canvas.setPointerCapture(e.pointerId)
    this.updateCursor()
  }

  private handleCtrlPointerMove(e: PointerEvent): void {
    if (!this.ctrlRollActive) {
      this.ctrlHeld = e.ctrlKey
      this.updateCursor()
      return
    }
    const dx = e.clientX - this.ctrlRollLastX
    this.ctrlRollLastX = e.clientX
    this.rollCamera(-dx * 0.008)
  }

  private handleCtrlPointerUp(e: PointerEvent): void {
    if (this.cameraDragActive && !this.ctrlRollActive) {
      this.cameraDragActive = false
      this.updateCursor()
    }
    if (!this.ctrlRollActive) return
    this.ctrlRollActive = false
    this.cameraDragActive = false
    try {
      this.canvas.releasePointerCapture(e.pointerId)
    } catch {
      // el pointer ya no está capturado
    }
    this.updateCursor()
    this.emitHoverAt(e.clientX, e.clientY)
  }

  private updateCursor(): void {
    if (this.viewMode === 'triple') {
      this.canvas.style.cursor = ''
      return
    }
    if (this.ctrlRollActive || (this.ctrlHeld && this.pointerInside)) {
      this.canvas.style.cursor = 'ew-resize'
      return
    }
    if (
      this.paintTool !== 'none' &&
      this.pointerInside &&
      (this.altHeld || this.cameraDragActive)
    ) {
      this.canvas.style.cursor = this.cameraDragActive ? 'grabbing' : 'grab'
      return
    }
    this.canvas.style.cursor = ''
  }

  private handleWheelTriple(e: WheelEvent): void {
    if (this.viewMode !== 'triple') return
    e.preventDefault()
    const factor = e.deltaY > 0 ? 1.1 : 0.9
    const min = this.tripleDistDefault * 0.15
    const max = this.tripleDistDefault * 8
    this.tripleDist = Math.min(max, Math.max(min, this.tripleDist * factor))
    this.placeTripleCameras()
  }

  rollBy(angle: number): void {
    this.rollCamera(angle)
  }

  private rollCamera(angle: number): void {
    const dir = this.controls.target.clone().sub(this.camera.position).normalize()
    this.camera.up.applyAxisAngle(dir, angle).normalize()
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
    const blend = this.frameBlend()
    if (!blend) return

    for (const g of this.groups) {
      const pos = g.geometry.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < g.vertexIndices.length; i++) {
        const p = this.vertexPos(g.vertexIndices[i], blend)
        pos.setXYZ(i, p.x, p.y, p.z)
      }
      pos.needsUpdate = true
      g.geometry.computeVertexNormals()
    }

    const seq = data.sequences[this.sequenceIndex]
    const count = seq && seq.frameCount > 0 ? seq.frameCount : data.animFrames
    this.onFrame?.(frameA, count)
  }

  private computeFrameBounds(): THREE.Box3 {
    const box = new THREE.Box3()
    const data = this.meshData
    if (!data || data.frameVerts <= 0) return box
    const seq = data.sequences[this.sequenceIndex]
    const frame =
      seq && seq.frameCount > 0 ? seq.startFrame : 0
    const s = this.drawScale
    for (let vi = 0; vi < data.frameVerts; vi++) {
      const o = this.frameVertexOffset(frame, vi, data.frameVerts)
      const p = unrealToThree(data.vertices[o], data.vertices[o + 1], data.vertices[o + 2])
      box.expandByPoint(new THREE.Vector3(p.x * s, p.y * s, p.z * s))
    }
    return box
  }

  private distanceForAspect(aspect: number): number {
    const box = this.computeFrameBounds()
    if (box.isEmpty()) return this.tripleDistDefault
    const size = box.getSize(new THREE.Vector3())
    const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    return (
      size.x / 2 +
      1.25 * Math.max(size.y / (2 * tanH), size.z / (2 * tanH * Math.max(aspect, 0.01)))
    )
  }

  private refreshTripleDistanceFromBounds(): void {
    const aspect = this.canvasCssW / 3 / Math.max(this.canvasCssH, 1)
    this.tripleDistDefault = this.distanceForAspect(aspect)
    this.tripleDist = this.tripleDistDefault
  }

  private layoutTripleCameras(): void {
    const aspect = this.canvasCssW / 3 / Math.max(this.canvasCssH, 1)
    for (const cam of this.tripleCams) {
      cam.aspect = aspect
      cam.fov = this.camera.fov
    }
    this.placeTripleCameras()
  }

  private placeTripleCameras(): void {
    const box = this.computeFrameBounds()
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(this.tripleCenter)
    const maxDim = Math.max(size.x, size.y, size.z, 1)
    const near = Math.max(0.1, maxDim / 200)
    const far = Math.max(1000, maxDim * 50)
    const d = this.tripleDist
    const placements: Array<[number, number, number]> = [
      [center.x + d, center.y, center.z],
      [center.x, center.y, center.z + d],
      [center.x - d, center.y, center.z]
    ]
    for (let i = 0; i < 3; i++) {
      const cam = this.tripleCams[i]
      cam.up.set(0, 1, 0)
      cam.position.set(placements[i][0], placements[i][1], placements[i][2])
      cam.near = near
      cam.far = far
      cam.lookAt(center)
      cam.updateProjectionMatrix()
    }
  }

  private frameCamera(): void {
    this.camera.up.set(0, 1, 0)
    this.meshRoot.rotation.set(0, 0, 0)

    const box = this.computeFrameBounds()
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const maxDim = Math.max(size.x, size.y, size.z, 1)
    const dist = this.distanceForAspect(this.camera.aspect)

    this.gridY = box.min.y
    this.grid.position.y = this.gridY

    this.controls.target.copy(center)
    this.camera.position.set(center.x + dist, center.y, center.z)
    this.camera.near = Math.max(0.1, maxDim / 200)
    this.camera.far = Math.max(1000, maxDim * 50)
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(center)
    this.controls.update()

    this.refreshTripleDistanceFromBounds()
    this.layoutTripleCameras()
  }

  private renderViews(): void {
    if (this.viewMode === 'triple') {
      const w = this.canvasCssW
      const h = this.canvasCssH
      const col = w / 3
      this.renderer.setScissorTest(true)
      for (let i = 0; i < 3; i++) {
        const x = Math.floor(i * col)
        const cw = (i === 2 ? w : Math.floor((i + 1) * col)) - x
        this.renderer.setViewport(x, 0, cw, h)
        this.renderer.setScissor(x, 0, cw, h)
        this.updateMarkerScales(this.tripleCams[i])
        this.renderer.render(this.scene, this.tripleCams[i])
      }
      return
    }

    if (this.compareActive) {
      this.renderCompareSplit()
      return
    }

    this.renderer.setScissorTest(false)
    this.renderer.setViewport(0, 0, this.canvasCssW, this.canvasCssH)
    this.renderer.render(this.scene, this.camera)
  }

  private renderCompareSplit(): void {
    const w = this.canvasCssW
    const h = this.canvasCssH
    const split = Math.round(Math.min(1, Math.max(0, this.compareSplit)) * w)
    const saved = this.snapshotGroupMaps()
    const paintOn = [...this.slotUniformCache.values()].map((u) => u.uPaintOn.value)
    this.renderer.setScissorTest(true)
    try {
      for (const u of this.slotUniformCache.values()) u.uPaintOn.value = 0
      this.applyCompareMaps('original')
      this.renderer.setViewport(0, 0, w, h)
      this.renderer.setScissor(0, 0, Math.max(1, split), h)
      this.updateMarkerScales(this.camera)
      this.renderer.render(this.scene, this.camera)

      let i = 0
      for (const u of this.slotUniformCache.values()) u.uPaintOn.value = paintOn[i++]
      this.applyCompareMaps('user')
      this.renderer.setViewport(0, 0, w, h)
      this.renderer.setScissor(split, 0, Math.max(1, w - split), h)
      this.updateMarkerScales(this.camera)
      this.renderer.render(this.scene, this.camera)
    } finally {
      let i = 0
      for (const u of this.slotUniformCache.values()) u.uPaintOn.value = paintOn[i++]
      this.restoreGroupMaps(saved)
      this.renderer.setScissorTest(false)
    }
  }

  private snapshotGroupMaps(): Array<THREE.Texture | null> {
    return this.groups.map((g) => g.material.map)
  }

  private restoreGroupMaps(maps: Array<THREE.Texture | null>): void {
    for (let i = 0; i < this.groups.length; i++) {
      this.groups[i].material.map = maps[i]
    }
  }

  private applyCompareMaps(side: 'original' | 'user'): void {
    for (const g of this.groups) {
      const orig = this.originals.get(g.textureIndex)
      const user = this.textures.get(g.textureIndex)
      if (orig && user) {
        g.material.map = side === 'original' ? orig : user
      }
    }
  }

  private paintPlaceholder(hex: string): void {
    const ctx = this.placeholderCanvas.getContext('2d')!
    ctx.fillStyle = hex
    ctx.fillRect(0, 0, 64, 64)
  }

  private tick = (): void => {
    this.animId = requestAnimationFrame(this.tick)
    this.timer.update()
    const dt = this.timer.getDelta()
    if (this.autoRotate) {
      this.meshRoot.rotation.y += dt * 0.4
    }

    if (this.viewMode !== 'triple' && this.rollKeys.size > 0) {
      const mul = this.shiftHeld ? 0.25 : 1
      if (this.rollKeys.has('KeyE')) this.rollCamera(-ROLL_SPEED * dt * mul)
      if (this.rollKeys.has('KeyQ')) this.rollCamera(+ROLL_SPEED * dt * mul)
    }

    if (this.playing && !this.scrubbing && this.meshData) {
      const seq = this.meshData.sequences[this.sequenceIndex]
      const rate = (seq?.rate || 30) * this.speed
      const count =
        seq && seq.frameCount > 0 ? seq.frameCount : this.meshData.animFrames
      this.sequenceTime += dt * rate
      const range = this.activeLoopRange(count)
      if (this.loop) {
        if (range) {
          const span = range.b + 1 - range.a
          if (span > 0) {
            let t = this.sequenceTime
            if (t < range.a) t = range.a
            if (t >= range.b + 1) {
              t = range.a + ((t - range.a) % span)
            }
            this.sequenceTime = t
          }
        } else if (count > 0) {
          this.sequenceTime %= count
        }
      } else {
        const limit = range ? range.b + 1 : count
        if (range && this.sequenceTime < range.a) this.sequenceTime = range.a
        if (this.sequenceTime >= limit) {
          this.sequenceTime = Math.max(0, limit - 0.0001)
          this.playing = false
        }
      }
      this.applyFrame(this.currentFrame())
    }

    if (this.markersVisible && (this.hoverHits.length > 0 || this.pinHits.length > 0)) {
      this.updateMarkerPositions()
    }

    if (this.viewMode === 'single') this.controls.update()
    this.renderViews()
  }
}
