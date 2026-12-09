import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '../style.css'
import './remote.css'
import {
  LANGUAGES,
  LIGHTING_MODES,
  MARKER_MODES,
  UI_THEMES,
  type Language,
  type LightingMode,
  type MarkerMode,
  type MeshData,
  type MeshTriangleData,
  type UiTheme
} from '@shared/types'
import { setI18nLanguage, t } from '@shared/i18n'
import { decodeRemoteMessage, type RemoteHeader } from '@shared/remoteProtocol'
import { applyStaticI18n } from '../i18nDom'
import { hasModifier, isCycleControl, isTypingTarget } from '../keyboard'
import { ICON_SPRITE, icon } from '../icons'
import { MeshViewer } from '../viewer/MeshViewer'
import { PaintLayers } from '../paint/PaintLayers'
import { transportHtml, viewportWrapHtml } from '../ui/viewportHtml'
import { getCycleValue, setCycleValue } from '../ui/cycleControl'
import { mountViewCycleControls, refreshViewCycleControls, type TexFilter } from '../ui/viewCycleControls'
import { bindCompareDivider } from '../ui/compareDivider'
import { fillSequenceSelect } from '../ui/sequences'
import { connectRemote, type RemoteHello, type RemoteSocketState } from './remoteSocket'
import { bindTouchTwist } from './touchTwist'

type RemoteView = {
  toolsHidden?: boolean
  bg?: string
  wire?: boolean
  grid?: boolean
  lightingMode?: LightingMode
  texFilter?: 'soft' | 'pixel'
  speed?: number
  loop?: boolean
  drawScale?: number
  markerMode?: MarkerMode
  markerColor?: string
  markerRadius?: number
  meshDefaultColor?: string
  uvMarker?: boolean
}

const STORAGE_KEY = 'use-remote-view'
const HEX_RE = /^#[0-9a-f]{6}$/i

function loadView(): RemoteView {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const src = JSON.parse(raw) as Record<string, unknown>
    const out: RemoteView = {}
    if (typeof src.toolsHidden === 'boolean') out.toolsHidden = src.toolsHidden
    if (typeof src.bg === 'string' && HEX_RE.test(src.bg)) out.bg = src.bg
    if (typeof src.wire === 'boolean') out.wire = src.wire
    if (typeof src.grid === 'boolean') out.grid = src.grid
    if (typeof src.lightingMode === 'string' && (LIGHTING_MODES as string[]).includes(src.lightingMode)) {
      out.lightingMode = src.lightingMode as LightingMode
    }
    if (src.texFilter === 'soft' || src.texFilter === 'pixel') out.texFilter = src.texFilter
    if (typeof src.speed === 'number' && src.speed >= 0.1 && src.speed <= 3) out.speed = src.speed
    if (typeof src.loop === 'boolean') out.loop = src.loop
    if (typeof src.drawScale === 'number' && src.drawScale >= 0.05 && src.drawScale <= 10) {
      out.drawScale = src.drawScale
    }
    if (typeof src.markerMode === 'string' && (MARKER_MODES as string[]).includes(src.markerMode)) {
      out.markerMode = src.markerMode as MarkerMode
    }
    if (typeof src.markerColor === 'string' && HEX_RE.test(src.markerColor)) out.markerColor = src.markerColor
    if (typeof src.markerRadius === 'number' && src.markerRadius >= 0.5 && src.markerRadius <= 12) {
      out.markerRadius = src.markerRadius
    }
    if (typeof src.meshDefaultColor === 'string' && HEX_RE.test(src.meshDefaultColor)) {
      out.meshDefaultColor = src.meshDefaultColor
    }
    if (typeof src.uvMarker === 'boolean') out.uvMarker = src.uvMarker
    return out
  } catch {
    return {}
  }
}

const view = loadView()

function saveView(patch: Partial<RemoteView>): void {
  Object.assign(view, patch)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(view))
  } catch {
    // almacenamiento no disponible (modo privado)
  }
}

function themeTint(theme: UiTheme): string {
  if (theme === 'classic') return '#99c5ff'
  if (theme === 'gold') return '#ffee99'
  if (theme === 'ice') return '#99fdff'
  return '#a0ff99'
}

const token = new URLSearchParams(location.search).get('t') ?? ''
const initialLang: Language = navigator.language?.toLowerCase().startsWith('es') ? 'es' : 'en'
setI18nLanguage(initialLang)
document.documentElement.classList.add('remote')
document.documentElement.dataset.theme = 'unreal'

const app = document.getElementById('app')!
app.innerHTML =
  ICON_SPRITE +
  `
<div class="remote-layout">
  <header class="remote-bar">
    <span id="remoteBadge" class="remote-badge"><span class="status-dot" id="remoteBadgeDot"></span><span id="remoteBadgeText"></span></span>
    <span class="remote-title">UnrealSkinEditor</span>
    <span class="grow"></span>
    <button id="btnRemoteTools" type="button" class="ib lg" title="Show or hide overlays" data-i18n-title="remote.tools" data-i18n-aria="remote.tools">${icon('sliders')}</button>
    <button id="btnRemoteFullscreen" type="button" class="ib lg" title="Fullscreen" data-i18n-title="remote.fullscreen" data-i18n-aria="remote.fullscreen">${icon('fullscreen')}</button>
    <button id="btnRemoteMore" type="button" class="ib lg" title="More options" data-i18n-title="remote.more" data-i18n-aria="remote.more">${icon('more')}</button>
  </header>
  <div class="viewport-wrap">${viewportWrapHtml({ remote: true })}
    <div id="remoteWaiting" class="remote-waiting" data-i18n="remote.waitingMesh">Waiting for a mesh from the editor…</div>
  </div>
  <div id="remoteMore" class="remote-more" hidden>
    <div class="fr"><span data-i18n="mesh.sequence">Sequence</span><select id="seqSelect" disabled></select></div>
    <div class="fr"><span>DrawScale</span><input id="drawScale" type="number" min="0.05" max="10" step="0.05" value="1" inputmode="decimal" /></div>
    <div class="fr"><span data-i18n="slot.meshColor">Untextured color</span>
      <div class="fr-inline"><input id="meshDefaultColor" type="color" value="#a0ff99" /><span class="hex-val" id="meshDefaultColorHex">#a0ff99</span></div>
    </div>
    <div class="fr"><span data-cycle="markerMode"></span></div>
    <div class="fr"><span data-i18n="marker.color">Color</span>
      <div class="fr-inline"><input id="markerColor" type="color" value="#ff2a2a" /><span class="hex-val" id="markerColorHex">#ff2a2a</span></div>
    </div>
    <div class="fr"><span data-i18n="marker.radius">Radius</span>
      <div class="fr-inline"><input id="markerRadius" type="range" min="0.5" max="12" step="0.5" value="3" /><span id="markerRadiusVal">3%</span></div>
    </div>
  </div>
  ${transportHtml()}
</div>`
mountViewCycleControls()

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T

const layoutEl = document.querySelector('.remote-layout') as HTMLElement
const vpWrap = document.querySelector('.viewport-wrap') as HTMLElement
const canvas = $<HTMLCanvasElement>('viewport')
const viewer = new MeshViewer(canvas, { maxPixelRatio: 1.5 })
// el giro con dos dedos lo maneja bindTouchTwist
viewer.controls.rollSpeed = 0
const paintLayers = new PaintLayers()
viewer.setEmptyPaintTexture(paintLayers.getEmptyTexture())
bindTouchTwist(canvas, viewer)

let hasMesh = false
let socketState: RemoteSocketState = 'connecting'
let currentTheme: UiTheme = 'unreal'

function setPlayState(playing: boolean): void {
  const btn = $('btnPlay')
  btn.innerHTML = icon(playing ? 'pause' : 'play')
  const label = t(playing ? 'transport.pause' : 'transport.play')
  btn.title = label
  btn.setAttribute('aria-label', label)
}

function updateFrameUi(): void {
  const total = hasMesh ? viewer.sequenceFrameCount() : 0
  const local = hasMesh ? viewer.sequenceLocalFrame() : 0
  const last = Math.max(0, total - 1)
  const slider = $<HTMLInputElement>('frameSlider')
  slider.max = String(last)
  slider.value = String(local)
  $('frameLabel').textContent = `${local} / ${last}`
  const ab = document.querySelector('.ab-range') as HTMLElement
  const range = viewer.getLoopRange()
  if (range.a != null && range.b != null && range.a <= range.b && total > 0) {
    ab.hidden = false
    ab.style.left = `${(range.a / total) * 100}%`
    ab.style.width = `${((range.b - range.a + 1) / total) * 100}%`
  } else {
    ab.hidden = true
  }
  $('vpInfo').textContent = hasMesh ? `${local} / ${last}` : '-'
}

function updateWaiting(): void {
  $('remoteWaiting').hidden = hasMesh || socketState === 'badToken'
}

function updateBadge(): void {
  const dot = $('remoteBadgeDot')
  const text = $('remoteBadgeText')
  const badge = $('remoteBadge')
  dot.className = 'status-dot'
  badge.classList.remove('err')
  if (socketState === 'open') {
    dot.classList.add('ok')
    text.textContent = t('remote.status.connected')
  } else if (socketState === 'badToken') {
    dot.classList.add('err')
    badge.classList.add('err')
    text.textContent = t('remote.status.badToken')
  } else if (socketState === 'offline') {
    dot.classList.add('err')
    text.textContent = t('remote.status.offline')
  } else {
    text.textContent = t('remote.status.reconnecting')
  }
}

function refreshTexts(): void {
  applyStaticI18n()
  refreshViewCycleControls()
  setPlayState(viewer.playing)
  updateBadge()
  updateFrameUi()
}

function applyLanguage(lang: Language): void {
  if (!(LANGUAGES as string[]).includes(lang)) return
  setI18nLanguage(lang)
  refreshTexts()
}

function setMeshColor(hex: string): void {
  $<HTMLInputElement>('meshDefaultColor').value = hex
  $('meshDefaultColorHex').textContent = hex
  viewer.setMeshDefaultColor(hex)
}

function applyTheme(theme: UiTheme): void {
  if (!(UI_THEMES as string[]).includes(theme)) return
  const changed = theme !== currentTheme
  currentTheme = theme
  document.documentElement.dataset.theme = theme
  viewer.setGridColors(0x3a3f45, 0x23262a)
  if (changed && !view.meshDefaultColor) setMeshColor(themeTint(theme))
}

function setMarkerMode(mode: MarkerMode): void {
  setCycleValue($('markerMode'), mode)
  viewer.setUvMarkerMode(mode)
}

function setMarkerColor(hex: string): void {
  $<HTMLInputElement>('markerColor').value = hex
  $('markerColorHex').textContent = hex
  viewer.setUvMarkerColor(hex)
}

function setMarkerRadius(percent: number): void {
  $<HTMLInputElement>('markerRadius').value = String(percent)
  $('markerRadiusVal').textContent = `${percent}%`
  viewer.setUvMarkerRadius(percent)
}

function setLighting(mode: LightingMode): void {
  setCycleValue($('lightMode'), mode)
  viewer.setLightingMode(mode)
}

function setTexFilter(filter: TexFilter): void {
  setCycleValue($('texFilter'), filter)
  viewer.setSoftFilter(filter === 'soft')
  paintLayers.setSoftFilter(filter === 'soft')
}

function applyHello(msg: RemoteHello): void {
  applyTheme(msg.uiTheme)
  applyLanguage(msg.language)
  const d = msg.defaults
  if (!d) return
  if (!view.lightingMode && (LIGHTING_MODES as string[]).includes(d.lightingMode)) setLighting(d.lightingMode)
  if (!view.markerMode && (MARKER_MODES as string[]).includes(d.markerMode)) setMarkerMode(d.markerMode)
  if (!view.markerColor && HEX_RE.test(d.markerColor)) setMarkerColor(d.markerColor)
  if (view.markerRadius == null && Number.isFinite(d.markerRadius)) setMarkerRadius(d.markerRadius)
  if (!view.meshDefaultColor && HEX_RE.test(d.meshDefaultColor)) setMeshColor(d.meshDefaultColor)
}

function applyStoredView(): void {
  setToolsHidden(!!view.toolsHidden)
  const bg = view.bg ?? '#000000'
  $<HTMLInputElement>('bgColor').value = bg
  viewer.setBackground(bg)
  $<HTMLInputElement>('chkWire').checked = !!view.wire
  viewer.setWireframe(!!view.wire)
  const grid = view.grid ?? true
  $<HTMLInputElement>('chkGrid').checked = grid
  viewer.setGridVisible(grid)
  setLighting(view.lightingMode ?? 'matte')
  setTexFilter(view.texFilter ?? 'soft')
  const speed = view.speed ?? 1
  $<HTMLInputElement>('speed').value = String(speed)
  viewer.speed = speed
  $('speedVal').textContent = `${speed.toFixed(1)}×`
  const loop = view.loop ?? true
  $<HTMLInputElement>('chkLoop').checked = loop
  viewer.loop = loop
  const draw = view.drawScale ?? 1
  $<HTMLInputElement>('drawScale').value = String(draw)
  viewer.setDrawScale(draw)
  setMarkerMode(view.markerMode ?? '2d')
  setMarkerColor(view.markerColor ?? '#ff2a2a')
  setMarkerRadius(view.markerRadius ?? 3)
  setMeshColor(view.meshDefaultColor ?? themeTint(currentTheme))
  const uvMarker = view.uvMarker ?? true
  $<HTMLInputElement>('chkUvMarker').checked = uvMarker
  viewer.setUvMarkersVisible(uvMarker)
}

function setToolsHidden(hidden: boolean): void {
  layoutEl.classList.toggle('tools-hidden', hidden)
  $('btnRemoteTools').classList.toggle('on', !hidden)
}

function togglePlay(): void {
  viewer.playing = !viewer.playing
  setPlayState(viewer.playing)
}

function stepAnim(delta: number): void {
  viewer.stepFrame(delta)
  setPlayState(false)
  updateFrameUi()
}

function markLoopEnd(which: 'a' | 'b'): void {
  const cur = viewer.getLoopRange()
  const frame = viewer.sequenceLocalFrame()
  if (which === 'a') viewer.setLoopRange(frame, cur.b)
  else viewer.setLoopRange(cur.a, frame)
  updateFrameUi()
}

function clearLoopRange(): void {
  viewer.setLoopRange(null, null)
  updateFrameUi()
}

const compareDivider = document.querySelector('.vp-compare-divider') as HTMLElement

function syncCompareDivider(): void {
  compareDivider.style.left = `${viewer.compareSplit * 100}%`
}

function setCompareActive(on: boolean): void {
  viewer.setCompareActive(on)
  $('btnCompare').classList.toggle('on', on)
  ;(document.querySelector('.vp-compare-ui') as HTMLElement).hidden = !on
  syncCompareDivider()
}

function toggleCompare(): void {
  const btn = $<HTMLButtonElement>('btnCompare')
  if (btn.disabled) return
  setCompareActive(!viewer.getCompareActive())
}

bindCompareDivider({
  divider: compareDivider,
  area: vpWrap,
  isActive: () => viewer.getCompareActive(),
  onSplit: (split) => {
    viewer.compareSplit = split
    syncCompareDivider()
  }
})

// Estado recibido del editor. El viewer retiene cada ImageBitmap dentro de su
// THREE.Texture (y lo vuelve a subir al cambiar el filtro): solo se cierran los
// que se reemplazan o se borran.
let meshRev = -1
let meshEpoch = 0
const latestSeq = new Map<string, number>()
const userBitmaps = new Map<number, ImageBitmap>()
const originalBitmaps = new Map<number, ImageBitmap>()

function canCompare(): boolean {
  if (!hasMesh) return false
  for (const slot of userBitmaps.keys()) if (originalBitmaps.has(slot)) return true
  return false
}

function syncCompareButton(): void {
  const ok = canCompare()
  $<HTMLButtonElement>('btnCompare').disabled = !ok
  if (!ok && viewer.getCompareActive()) setCompareActive(false)
}

function replaceBitmap(map: Map<number, ImageBitmap>, slot: number, bmp: ImageBitmap | null): void {
  const old = map.get(slot)
  if (bmp) map.set(slot, bmp)
  else map.delete(slot)
  if (old && old !== bmp) old.close()
}

function closeBitmaps(map: Map<number, ImageBitmap>): void {
  for (const bmp of map.values()) bmp.close()
  map.clear()
}

function forgetSeqs(prefix: string, seq: number): void {
  for (const key of latestSeq.keys()) if (key.startsWith(prefix)) latestSeq.set(key, seq)
}

function decodePng(part: ArrayBuffer): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([part], { type: 'image/png' }), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none'
  })
}

function rebuildMesh(header: RemoteHeader, parts: ArrayBuffer[]): MeshData | null {
  const meta = header.meta as Omit<MeshData, 'vertices' | 'triangles'> | undefined
  if (!meta || typeof meta !== 'object' || parts.length < 3) return null
  const vertices = new Float32Array(parts[0])
  const idx = new Uint32Array(parts[1])
  const uv = new Float32Array(parts[2])
  const n = Math.min(Math.floor(idx.length / 5), Math.floor(uv.length / 6))
  const triangles: MeshTriangleData[] = new Array(n)
  for (let i = 0; i < n; i++) {
    const a = i * 5
    const b = i * 6
    triangles[i] = {
      vertexIndex1: idx[a],
      vertexIndex2: idx[a + 1],
      vertexIndex3: idx[a + 2],
      flags: idx[a + 3],
      textureIndex: idx[a + 4],
      u1: uv[b],
      v1: uv[b + 1],
      u2: uv[b + 2],
      v2: uv[b + 3],
      u3: uv[b + 4],
      v3: uv[b + 5]
    }
  }
  return { ...meta, vertices, triangles }
}

function reapplyLocalView(): void {
  viewer.setWireframe($<HTMLInputElement>('chkWire').checked)
  viewer.setGridVisible($<HTMLInputElement>('chkGrid').checked)
  viewer.setLightingMode(getCycleValue<LightingMode>($('lightMode')))
  const soft = getCycleValue<TexFilter>($('texFilter')) === 'soft'
  viewer.setSoftFilter(soft)
  paintLayers.setSoftFilter(soft)
  viewer.setUvMarkerMode(getCycleValue<MarkerMode>($('markerMode')))
  viewer.setUvMarkerColor($<HTMLInputElement>('markerColor').value)
  viewer.setUvMarkerRadius(Number($<HTMLInputElement>('markerRadius').value) || 3)
  viewer.setUvMarkersVisible($<HTMLInputElement>('chkUvMarker').checked)
  viewer.setMeshDefaultColor($<HTMLInputElement>('meshDefaultColor').value)
  viewer.setDrawScale(Number($<HTMLInputElement>('drawScale').value) || 1)
  viewer.speed = Number($<HTMLInputElement>('speed').value) || 1
  viewer.loop = $<HTMLInputElement>('chkLoop').checked
}

function applyMesh(data: MeshData): void {
  meshEpoch++
  latestSeq.clear()
  viewer.setMesh(data)
  closeBitmaps(userBitmaps)
  closeBitmaps(originalBitmaps)
  paintLayers.clearAll()
  viewer.clearPaintTextures()
  hasMesh = true
  const seqSel = $<HTMLSelectElement>('seqSelect')
  viewer.setSequence(fillSequenceSelect(seqSel, data))
  seqSel.disabled = false
  reapplyLocalView()
  syncCompareButton()
  updateFrameUi()
  updateWaiting()
}

async function applyImage(header: RemoteHeader, slot: number, part: ArrayBuffer): Promise<void> {
  const epoch = meshEpoch
  let bmp: ImageBitmap
  try {
    bmp = await decodePng(part)
  } catch {
    return
  }
  if (epoch !== meshEpoch || latestSeq.get(header.key) !== header.seq) {
    bmp.close()
    return
  }
  if (header.type === 'texUser') {
    viewer.setSlotTexture(slot, bmp)
    replaceBitmap(userBitmaps, slot, bmp)
    syncCompareButton()
  } else if (header.type === 'texOriginal') {
    viewer.setSlotOriginalTexture(slot, bmp)
    replaceBitmap(originalBitmaps, slot, bmp)
    syncCompareButton()
  } else {
    paintLayers.setLayerImage(slot, bmp, bmp.width, bmp.height)
    bmp.close()
    viewer.setSlotPaintTexture(slot, paintLayers.getTexture(slot))
  }
}

function onRemoteBinary(buf: ArrayBuffer): void {
  let header: RemoteHeader
  let parts: ArrayBuffer[]
  try {
    ;({ header, parts } = decodeRemoteMessage(buf))
  } catch {
    return
  }
  if (!header || header.v !== 1 || typeof header.key !== 'string') return
  if (header.type === 'mesh') {
    let data: MeshData | null = null
    try {
      data = rebuildMesh(header, parts)
    } catch {
      data = null
    }
    if (!data) return
    meshRev = header.meshRev
    applyMesh(data)
    latestSeq.set(header.key, header.seq)
    return
  }
  if (header.meshRev !== meshRev) return
  latestSeq.set(header.key, header.seq)
  const slot = typeof header.slot === 'number' ? header.slot : null
  switch (header.type) {
    case 'texUser':
    case 'texOriginal':
    case 'paint':
      if (slot != null && parts[0]) void applyImage(header, slot, parts[0])
      break
    case 'clearUser':
      if (slot == null) break
      viewer.clearSlotTexture(slot)
      replaceBitmap(userBitmaps, slot, null)
      syncCompareButton()
      break
    case 'clearAllUser':
      forgetSeqs('texUser:', header.seq)
      viewer.clearSlotTextures()
      closeBitmaps(userBitmaps)
      syncCompareButton()
      break
    case 'hidden':
      viewer.setAllOriginalsHidden(false)
      for (const s of header.hidden ?? []) viewer.setSlotOriginalHidden(s, true)
      break
    case 'paintClear':
      if (slot == null) break
      paintLayers.clearSlot(slot)
      viewer.setSlotPaintTexture(slot, null)
      break
    case 'paintClearAll':
      forgetSeqs('paint:', header.seq)
      paintLayers.clearAll()
      viewer.clearPaintTextures()
      break
  }
}

// Barra superior
$('btnRemoteTools').addEventListener('click', () => {
  const hidden = !layoutEl.classList.contains('tools-hidden')
  setToolsHidden(hidden)
  saveView({ toolsHidden: hidden })
})
{
  const btn = $<HTMLButtonElement>('btnRemoteFullscreen')
  if (!document.fullscreenEnabled) btn.hidden = true
  btn.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void document.documentElement.requestFullscreen().catch(() => {})
  })
  document.addEventListener('fullscreenchange', () => {
    btn.classList.toggle('on', !!document.fullscreenElement)
  })
}
$('btnRemoteMore').addEventListener('click', () => {
  const more = $('remoteMore')
  more.hidden = !more.hidden
  $('btnRemoteMore').classList.toggle('on', !more.hidden)
})

// Overlays del viewport
$('btnReset').addEventListener('click', () => viewer.resetView())
$('btnAutoRot').addEventListener('click', () => {
  viewer.autoRotate = !viewer.autoRotate
  $('btnAutoRot').classList.toggle('on', viewer.autoRotate)
})
$('chkWire').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked
  viewer.setWireframe(on)
  saveView({ wire: on })
})
$('chkGrid').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked
  viewer.setGridVisible(on)
  saveView({ grid: on })
})
$('bgColor').addEventListener('input', (e) => {
  const hex = (e.target as HTMLInputElement).value
  viewer.setBackground(hex)
  saveView({ bg: hex })
})
$('lightMode').addEventListener('change', (e) => {
  const mode = getCycleValue<LightingMode>(e.currentTarget as HTMLElement)
  viewer.setLightingMode(mode)
  saveView({ lightingMode: mode })
})
$('texFilter').addEventListener('change', (e) => {
  const filter = getCycleValue<TexFilter>(e.currentTarget as HTMLElement) === 'pixel' ? 'pixel' : 'soft'
  viewer.setSoftFilter(filter === 'soft')
  paintLayers.setSoftFilter(filter === 'soft')
  saveView({ texFilter: filter })
})
$('btnCompare').addEventListener('click', () => toggleCompare())
$('chkUvMarker').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked
  viewer.setUvMarkersVisible(on)
  saveView({ uvMarker: on })
})

// Transporte
$('btnPlay').addEventListener('click', () => togglePlay())
$('btnStepBack').addEventListener('click', () => stepAnim(-1))
$('btnStepFwd').addEventListener('click', () => stepAnim(1))
$('btnMarkA').addEventListener('click', () => markLoopEnd('a'))
$('btnMarkB').addEventListener('click', () => markLoopEnd('b'))
$('btnClearAB').addEventListener('click', () => clearLoopRange())
$('speed').addEventListener('input', (e) => {
  const v = Number((e.target as HTMLInputElement).value)
  viewer.speed = v
  $('speedVal').textContent = `${v.toFixed(1)}×`
  saveView({ speed: v })
})
$('speed').addEventListener('dblclick', () => {
  $<HTMLInputElement>('speed').value = '1'
  viewer.speed = 1
  $('speedVal').textContent = '1.0×'
  saveView({ speed: 1 })
})
$('chkLoop').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked
  viewer.loop = on
  saveView({ loop: on })
})
{
  const slider = $<HTMLInputElement>('frameSlider')
  slider.addEventListener('input', () => {
    if (!hasMesh) return
    viewer.scrubToLocalFrame(Number(slider.value))
    updateFrameUi()
  })
  slider.addEventListener('change', () => viewer.endScrub())
}

// Panel "más"
$('seqSelect').addEventListener('change', (e) => {
  viewer.setSequence(Number((e.target as HTMLSelectElement).value))
  updateFrameUi()
})
$('drawScale').addEventListener('change', (e) => {
  const v = Number((e.target as HTMLInputElement).value) || 1
  viewer.setDrawScale(v)
  saveView({ drawScale: v })
})
$('meshDefaultColor').addEventListener('input', (e) => {
  const hex = (e.target as HTMLInputElement).value
  setMeshColor(hex)
  saveView({ meshDefaultColor: hex })
})
$('markerMode').addEventListener('change', (e) => {
  const mode = getCycleValue<MarkerMode>(e.currentTarget as HTMLElement)
  viewer.setUvMarkerMode(mode)
  saveView({ markerMode: mode })
})
$('markerColor').addEventListener('input', (e) => {
  const hex = (e.target as HTMLInputElement).value
  setMarkerColor(hex)
  saveView({ markerColor: hex })
})
$('markerRadius').addEventListener('input', (e) => {
  const percent = Number((e.target as HTMLInputElement).value)
  setMarkerRadius(percent)
  saveView({ markerRadius: percent })
})

window.addEventListener(
  'keydown',
  (e) => {
    if (isTypingTarget(e.target)) return
    if (e.code === 'Space' || e.key === ' ') {
      if (e.repeat || hasModifier(e) || isCycleControl(e.target)) return
      e.preventDefault()
      togglePlay()
      return
    }
    if (hasModifier(e)) return
    if (e.key === 'r' || e.key === 'R') {
      viewer.resetView()
      return
    }
    if (e.repeat) return
    if (e.key === ',' || e.code === 'Comma') {
      e.preventDefault()
      stepAnim(e.shiftKey ? -10 : -1)
      return
    }
    if (e.key === '.' || e.code === 'Period') {
      e.preventDefault()
      stepAnim(e.shiftKey ? 10 : 1)
      return
    }
    if (e.key === '[') {
      e.preventDefault()
      markLoopEnd('a')
      return
    }
    if (e.key === ']') {
      e.preventDefault()
      markLoopEnd('b')
      return
    }
    if (e.key === '\\') {
      e.preventDefault()
      clearLoopRange()
      return
    }
    if (e.key === 'c' || e.key === 'C') {
      e.preventDefault()
      toggleCompare()
    }
  },
  { capture: true }
)

viewer.onFrame = () => updateFrameUi()

new ResizeObserver(() => viewer.resize()).observe(vpWrap)
window.addEventListener('resize', () => viewer.resize())

applyStoredView()
refreshTexts()
updateWaiting()
viewer.resize()

if (!token) {
  socketState = 'badToken'
  updateBadge()
  updateWaiting()
} else {
  connectRemote(token, {
    onState: (s) => {
      socketState = s
      updateBadge()
      updateWaiting()
    },
    onHello: (msg) => applyHello(msg),
    onPrefs: (msg) => {
      applyTheme(msg.uiTheme)
      applyLanguage(msg.language)
    },
    onBinary: (buf) => onRemoteBinary(buf)
  })
}
