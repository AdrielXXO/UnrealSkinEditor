import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import './style.css'
import type { LightingMode, MeshData, PackageScanResult, UiTheme } from '@shared/types'
import { packageStartsWithMesh, prettyDesc, resolvePlayerMeshInfo, sanitizeSkinName } from '@shared/names'
import { loadMeshFromPackageBuffer, summarizePackageMeshes } from './reader/convertMesh'
import { MeshViewer } from './viewer/MeshViewer'
import { TexturePanel, isPowerOfTwo } from './texture-panel/TexturePanel'

const api = window.skinEditor
const app = document.getElementById('app')!

app.innerHTML = `
<div class="layout">
  <header class="topbar">
    <h1>UnrealSkinEditor</h1>
    <span class="path" id="gamePath"></span>
    <button id="btnGameDir" type="button">Carpeta del juego…</button>
    <button id="btnScan" type="button" class="primary">Escanear System</button>
    <button id="btnSpike" type="button">Spike Fase 0</button>
    <button id="btnExport" type="button" class="primary" disabled>Exportar skin…</button>
    <label>Tema
      <select id="themeSelect">
        <option value="unreal">Unreal</option>
        <option value="classic">Clásico</option>
      </select>
    </label>
  </header>
  <aside class="sidebar">
    <div class="section-title">Paquetes y meshes</div>
    <div class="progress" id="scanProgress"></div>
    <div class="mesh-search">
      <input id="meshSearch" type="search" placeholder="Buscar mesh…" autocomplete="off" spellcheck="false" />
      <button id="meshSearchClear" type="button" title="Limpiar">×</button>
      <span id="meshSearchCount"></span>
    </div>
    <div id="packageList"></div>
  </aside>
  <main class="center">
    <div class="viewport-wrap"><canvas id="viewport"></canvas></div>
    <div class="viewer-toolbar">
      <button id="btnReset" type="button" title="Reset vista (R) · Inclinar: Q / E o Ctrl+arrastrar">Reset vista</button>
      <button id="btnAutoRot" type="button">Auto-rotar</button>
      <label><input id="chkWire" type="checkbox" /> Wireframe</label>
      <label><input id="chkGrid" type="checkbox" checked /> Grilla</label>
      <label>Fondo <input id="bgColor" type="color" value="#000000" /></label>
      <label>Color mesh <input id="meshDefaultColor" type="color" value="#a0a0a0" /></label>
      <label>Iluminación
        <select id="lightMode">
          <option value="matte">Sin brillo (mate)</option>
          <option value="shiny">Con brillo</option>
          <option value="unlit">Sin luz (textura pura)</option>
        </select>
      </label>
      <label>Filtro
        <select id="texFilter">
          <option value="soft">Suave</option>
          <option value="pixel">Pixelado</option>
        </select>
      </label>
      <label>DrawScale <input id="drawScale" type="number" min="0.05" max="10" step="0.05" value="1" style="width:64px" /></label>
    </div>
    <div class="anim-bar">
      <select id="seqSelect"></select>
      <button id="btnPlay" type="button">Pausa</button>
      <label>Vel.
        <input id="speed" type="range" min="0.1" max="3" step="0.1" value="1" />
        <span id="speedVal">1.0×</span>
      </label>
      <label><input id="chkLoop" type="checkbox" checked /> Loop</label>
      <input id="frameSlider" type="range" min="0" max="0" value="0" style="flex:1;min-width:120px" />
      <span id="frameLabel">0 / 0</span>
    </div>
  </main>
  <aside class="right">
    <div class="tex-toolbar">
      <button id="btnLoadTexture" type="button" class="primary">Cargar textura…</button>
      <label><input id="chkUv" type="checkbox" checked /> UV</label>
      <label><input id="chkUvOutline" type="checkbox" checked /> Borde</label>
      <label><input id="chkUvMarker" type="checkbox" checked /> Marcador</label>
      <label>Color marcador <input id="markerColor" type="color" value="#ff2a2a" /></label>
      <label>Modo <select id="markerMode"><option value="2d">2D pintado</option><option value="3d">3D esfera</option><option value="both">Ambos</option></select></label>
      <label>Radio <input id="markerRadius" type="range" min="0.5" max="12" step="0.5" value="3" /><span id="markerRadiusVal">3%</span></label>
      <input id="uvColor" type="color" value="#00e5ff" />
      <label>Opac. <input id="uvOpacity" type="range" min="0" max="1" step="0.05" value="0.85" /></label>
      <select id="uvSize">
        <option value="512">512</option>
        <option value="1024" selected>1024</option>
        <option value="2048">2048</option>
      </select>
      <button id="btnUvExport" type="button">Plantilla UV</button>
    </div>
    <div class="section-title">Slots</div>
    <div id="slotList" class="slot-list"></div>
    <div id="texWarn" class="warn"></div>
    <div id="texCanvasWrap"><canvas id="texCanvas"></canvas></div>
  </aside>
  <div class="log" id="log"></div>
</div>
<div id="exportModal" class="modal-back hidden">
  <div class="modal">
    <h2>Exportar skin</h2>
    <div class="row">
      <label>Tipo
        <select id="exType">
          <option value="player">Jugador</option>
          <option value="monster">Monstruo</option>
        </select>
      </label>
      <label>Mesh<input id="exMesh" readonly /></label>
    </div>
    <div class="row">
      <label>Nombre skin<input id="exName" /></label>
      <label>Descripción<input id="exDesc" /></label>
    </div>
    <div class="row">
      <label>Paquete<input id="exPackage" /></label>
      <label>Carpeta PNG<input id="exFolder" readonly /></label>
    </div>
    <label>Salida
      <div class="row">
        <input id="exOut" readonly />
        <button id="exChooseOut" type="button">…</button>
      </div>
    </label>
    <div id="exSlots"></div>
    <div id="exUbs" class="hidden">
      <label>Para UBS / CustomSkins</label>
      <textarea id="exUbsText" rows="3" readonly></textarea>
      <button id="exCopyUbs" type="button">Copiar</button>
    </div>
    <div id="exError" class="err"></div>
    <div class="row">
      <button id="exCancel" type="button">Cancelar</button>
      <button id="exDo" type="button" class="primary">Exportar</button>
    </div>
  </div>
</div>
`

const logEl = document.getElementById('log')!
const packageList = document.getElementById('packageList')!
const scanProgress = document.getElementById('scanProgress')!
const gamePathEl = document.getElementById('gamePath')!
const slotList = document.getElementById('slotList')!
const texWarn = document.getElementById('texWarn')!
const meshSearchInput = document.getElementById('meshSearch') as HTMLInputElement
const meshSearchCount = document.getElementById('meshSearchCount')!
const meshSearchClear = document.getElementById('meshSearchClear')!

function log(msg: string, cls?: string): void {
  const line = document.createElement('div')
  if (cls) line.className = cls
  const time = document.createElement('span')
  time.className = 'log-time'
  time.textContent = `[${new Date().toLocaleTimeString()}] `
  line.appendChild(time)
  line.appendChild(document.createTextNode(msg))
  logEl.appendChild(line)
  logEl.scrollTop = logEl.scrollHeight
  console.log(msg)
}

let userPickedBackground = false

function themeDefaults(theme: UiTheme): {
  bg: string
  gridCenter: number
  gridLine: number
} {
  if (theme === 'classic') {
    return { bg: '#000000', gridCenter: 0x444444, gridLine: 0x2a2a2a }
  }
  return { bg: '#000000', gridCenter: 0x3a3f45, gridLine: 0x23262a }
}

const viewer = new MeshViewer(document.getElementById('viewport') as HTMLCanvasElement)
const texPanel = new TexturePanel(document.getElementById('texCanvas') as HTMLCanvasElement)
texPanel.setDropZone(document.getElementById('texCanvasWrap')!)
texPanel.getPathForFile = (file) => api.getPathForFile(file)

function applyTheme(theme: UiTheme, updateBg = true): void {
  document.documentElement.dataset.theme = theme
  const defaults = themeDefaults(theme)
  viewer.setGridColors(defaults.gridCenter, defaults.gridLine)
  if (updateBg && !userPickedBackground) {
    const bgInput = document.getElementById('bgColor') as HTMLInputElement
    bgInput.value = defaults.bg
    viewer.setBackground(defaults.bg)
  }
  texPanel.refreshThemeColors()
}

let packages: PackageScanResult[] = []
let currentMesh: MeshData | null = null
let currentPackagePath: string | null = null
let activeMeshKey: string | null = null
let meshGeneration = 0
const openPackages = new Set<string>()
const packageBuffers = new Map<string, ArrayBuffer>()
const slotWatchPaths = new Map<number, string>()
const slotLoadTokens = new Map<number, number>()

texPanel.onUvHover = (uv) => viewer.setUvMarker('hover', texPanel.selectedSlot, uv)
texPanel.onUvPin = (uv) => viewer.setUvMarker('pin', texPanel.selectedSlot, uv)
texPanel.onSlotChange = () => {
  viewer.setUvMarker('hover', texPanel.selectedSlot, null)
  viewer.setUvMarker('pin', texPanel.selectedSlot, null)
}

function meshKey(packagePath: string, objectName: string): string {
  return `${packagePath}::${objectName}`
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function highlightMatch(name: string, query: string): string {
  if (!query) return escapeHtml(name)
  const lower = name.toLowerCase()
  const q = query.toLowerCase()
  const idx = lower.indexOf(q)
  if (idx < 0) return escapeHtml(name)
  return (
    escapeHtml(name.slice(0, idx)) +
    '<mark>' +
    escapeHtml(name.slice(idx, idx + q.length)) +
    '</mark>' +
    escapeHtml(name.slice(idx + q.length))
  )
}

async function refreshConfig(): Promise<void> {
  const cfg = await api.getConfig()
  gamePathEl.textContent = cfg.gameDir
  const lightSel = document.getElementById('lightMode') as HTMLSelectElement
  lightSel.value = cfg.lightingMode
  viewer.setLightingMode(cfg.lightingMode)
  const themeSel = document.getElementById('themeSelect') as HTMLSelectElement
  themeSel.value = cfg.uiTheme
  applyTheme(cfg.uiTheme)
  const markerInput = document.getElementById('markerColor') as HTMLInputElement
  markerInput.value = cfg.markerColor
  texPanel.markerColor = cfg.markerColor
  viewer.setUvMarkerColor(cfg.markerColor)
  const meshColorInput = document.getElementById('meshDefaultColor') as HTMLInputElement
  meshColorInput.value = cfg.meshDefaultColor
  viewer.setMeshDefaultColor(cfg.meshDefaultColor)
  const modeSel = document.getElementById('markerMode') as HTMLSelectElement
  modeSel.value = cfg.markerMode
  viewer.setUvMarkerMode(cfg.markerMode)
  const radiusInput = document.getElementById('markerRadius') as HTMLInputElement
  radiusInput.value = String(cfg.markerRadius)
  document.getElementById('markerRadiusVal')!.textContent = `${cfg.markerRadius}%`
  texPanel.markerRadius = cfg.markerRadius
  viewer.setUvMarkerRadius(cfg.markerRadius)
  texPanel.draw()
}

function totalMeshCount(): number {
  return packages.reduce((n, p) => n + (p.error ? 0 : p.meshes.length), 0)
}

function renderPackages(): void {
  const query = meshSearchInput.value.trim()
  const q = query.toLowerCase()
  packageList.innerHTML = ''

  let matchCount = 0
  const total = totalMeshCount()

  for (const pkg of packages) {
    if (!pkg.error && pkg.meshCount === 0) continue

    const pkgMatch =
      q.length > 0 &&
      (q.includes('.u') || pkg.packageFile.toLowerCase().includes(q))

    const meshes = pkg.error
      ? []
      : pkg.meshes.filter((m) => {
          if (!q) return true
          if (pkgMatch) return true
          return m.objectName.toLowerCase().includes(q)
        })

    if (q && !pkg.error && meshes.length === 0 && !pkgMatch) continue
    if (q && pkg.error && !pkg.packageFile.toLowerCase().includes(q)) continue

    matchCount += meshes.length

    const el = document.createElement('div')
    const forceOpen = q.length > 0
    const isOpen = forceOpen || openPackages.has(pkg.packagePath)
    el.className = 'pkg' + (isOpen ? ' open' : '')

    const head = document.createElement('div')
    head.className = 'pkg-head' + (pkg.error ? ' error' : '')
    head.innerHTML = `<span>${escapeHtml(pkg.packageFile)}</span><span>${
      pkg.error ? 'error' : `${meshes.length}${q ? ` / ${pkg.meshCount}` : ''} mesh`
    }${pkg.skeletalSkipped ? ` · ${pkg.skeletalSkipped} skel omit.` : ''}</span>`

    const body = document.createElement('div')
    body.className = 'pkg-body'
    if (pkg.error) {
      body.textContent = pkg.error
    } else {
      for (const m of meshes) {
        const item = document.createElement('div')
        const key = meshKey(pkg.packagePath, m.objectName)
        item.className = 'mesh-item' + (key === activeMeshKey ? ' active' : '')
        item.innerHTML = `${highlightMatch(m.objectName, q)} <span class="mesh-class">(${escapeHtml(m.className)})</span>`
        item.addEventListener('click', () => {
          void selectMesh(pkg.packagePath, m.objectName, m.className)
        })
        body.appendChild(item)
      }
    }

    head.addEventListener('click', () => {
      if (forceOpen) return
      if (openPackages.has(pkg.packagePath)) openPackages.delete(pkg.packagePath)
      else openPackages.add(pkg.packagePath)
      el.classList.toggle('open')
    })
    el.appendChild(head)
    el.appendChild(body)
    packageList.appendChild(el)
  }

  if (q) {
    meshSearchCount.textContent =
      matchCount === 0 ? '0 resultados' : `${matchCount} de ${total} meshes`
  } else {
    meshSearchCount.textContent = ''
  }
}

async function getPackageBuffer(packagePath: string): Promise<ArrayBuffer> {
  let buf = packageBuffers.get(packagePath)
  if (!buf) {
    buf = await api.readPackage(packagePath)
    packageBuffers.set(packagePath, buf)
  }
  return buf
}

async function selectMesh(
  packagePath: string,
  objectName: string,
  className: string
): Promise<void> {
  try {
    meshGeneration++
    await api.stopWatcher()
    slotWatchPaths.clear()
    slotLoadTokens.clear()
    viewer.clearSlotTextures()
    viewer.setUvMarker('hover', texPanel.selectedSlot, null)
    viewer.setUvMarker('pin', texPanel.selectedSlot, null)
    texPanel.clearPin()
    texWarn.textContent = ''
    activeMeshKey = meshKey(packagePath, objectName)
    renderPackages()
    log(`Cargando ${objectName} desde ${packagePath}…`)
    const buf = await getPackageBuffer(packagePath)
    const mesh = await loadMeshFromPackageBuffer(buf, packagePath, objectName, className)
    currentMesh = mesh
    currentPackagePath = packagePath
    viewer.setMesh(mesh)
    texPanel.setMesh(mesh)
    refreshSlotsUi()
    fillSequences(mesh)
    ;(document.getElementById('btnExport') as HTMLButtonElement).disabled = false
    log(
      `${mesh.objectName}: verts/frame=${mesh.frameVerts} frames=${mesh.animFrames} tris=${mesh.triangles.length} seqs=${mesh.sequences.length}`,
      'ok'
    )
    if (mesh.geometrySource.note) {
      log(`AVISO geometría: ${mesh.geometrySource.note}`, 'warn')
    }
  } catch (err) {
    log(err instanceof Error ? err.message : String(err), 'err')
  }
}

function fillSequences(mesh: MeshData): void {
  const sel = document.getElementById('seqSelect') as HTMLSelectElement
  sel.innerHTML = ''
  const seqs = mesh.sequences.length
    ? mesh.sequences
    : [{ name: '(todos los frames)', group: '', startFrame: 0, frameCount: mesh.animFrames, rate: 30 }]
  seqs.forEach((s, i) => {
    const opt = document.createElement('option')
    opt.value = String(i)
    opt.textContent = `${s.name}  [${s.startFrame}+${s.frameCount} @ ${s.rate}]`
    sel.appendChild(opt)
  })
  const prefer = mesh.sequences.findIndex((s) => s.name.toLowerCase() !== 'all')
  sel.value = String(prefer >= 0 ? prefer : 0)
  viewer.setSequence(Number(sel.value))
  updateFrameUi()
}

function updateFrameUi(): void {
  const total = viewer.sequenceFrameCount()
  const local = viewer.sequenceLocalFrame()
  const slider = document.getElementById('frameSlider') as HTMLInputElement
  slider.max = String(Math.max(0, total - 1))
  slider.value = String(local)
  document.getElementById('frameLabel')!.textContent = `${local} / ${Math.max(0, total - 1)}`
}

function refreshSlotsUi(): void {
  slotList.innerHTML = ''
  const warns: string[] = []
  for (const slot of texPanel.getSlots()) {
    const el = document.createElement('div')
    el.className = 'slot-item' + (slot.index === texPanel.selectedSlot ? ' active' : '')
    const size = slot.width > 0 ? `${slot.width}×${slot.height}` : 'sin textura'
    el.innerHTML = `<strong>Slot ${slot.index}</strong> · ${slot.defaultName ?? '(sin textura)'} · ${size}<br/><span class="slot-meta">${slot.pngPath ?? 'Arrastrá o cargá una textura'}${slot.lastReload ? ` · recargado ${slot.lastReload}` : ''}${slot.error ? ` · ${slot.error}` : ''}</span>`
    el.addEventListener('click', () => {
      texPanel.selectSlot(slot.index)
      refreshSlotsUi()
    })
    slotList.appendChild(el)

    if (
      slot.width > 0 &&
      (slot.width !== slot.height || !isPowerOfTwo(slot.width) || !isPowerOfTwo(slot.height))
    ) {
      warns.push(
        `Aviso slot ${slot.index}: conviene potencia de 2 y cuadrada (exportación igual posible).`
      )
    }
    if (slot.sizeChangeWarn) warns.push(slot.sizeChangeWarn)
  }
  checkMaskedAlpha(warns)
  texWarn.textContent = warns.join(' ')
}

function checkMaskedAlpha(warns: string[]): void {
  if (!currentMesh) return
  const hasMasked = currentMesh.polyFlagNames.some((names) =>
    names.some((n) => n === 'PF_Masked' || n === 'Masked')
  )
  if (!hasMasked) return
  for (const slot of texPanel.getSlots()) {
    if (slot.image && slot.hasAlpha === false) {
      warns.push(
        `El mesh tiene triángulos Masked y la textura del slot ${slot.index} no tiene alfa.`
      )
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function loadTextureForSlot(slot: number, filePath: string): Promise<void> {
  const gen = meshGeneration
  const token = (slotLoadTokens.get(slot) ?? 0) + 1
  slotLoadTokens.set(slot, token)
  const delays = [0, 150, 300, 600]
  let lastErr: unknown = null

  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt] > 0) await sleep(delays[attempt])
    if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) return
    try {
      const buf = await api.readFile(filePath)
      if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) return
      const state = await texPanel.setPng(slot, filePath, buf)
      if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) return
      if (state.image) viewer.setSlotTexture(slot, state.image)
      const pathChanged = slotWatchPaths.get(slot) !== filePath
      slotWatchPaths.set(slot, filePath)
      if (pathChanged) {
        await api.startWatcher(slot, filePath)
        if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) {
          await api.stopWatcher(slot)
          return
        }
      }
      refreshSlotsUi()
      log(`Textura slot ${slot}: ${filePath} (${state.width}×${state.height})`, 'ok')
      return
    } catch (err) {
      lastErr = err
    }
  }

  if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) return
  texPanel.markReloadError(slot, lastErr instanceof Error ? lastErr.message : String(lastErr))
  log(lastErr instanceof Error ? lastErr.message : String(lastErr), 'err')
  refreshSlotsUi()
}

texPanel.onDropTexture = (slot, filePath, fileCount) => {
  if (fileCount > 1) log(`Se usó el primer archivo de ${fileCount} soltados`, 'warn')
  void loadTextureForSlot(slot, filePath)
}
texPanel.onDropUnsupported = (fileName) => {
  texWarn.textContent = `Archivo no soportado: ${fileName}. Usá PNG, BMP, JPG o TGA.`
}

viewer.onFrame = () => updateFrameUi()

api.onWatcherEvent((ev) => {
  const watched = slotWatchPaths.get(ev.slot)
  if (!watched || watched !== ev.path) return
  if (ev.kind === 'unlink') {
    log(`Watcher slot ${ev.slot}: archivo ausente un instante (${ev.path})`, 'warn')
    return
  }
  if (ev.kind === 'error') {
    texPanel.markReloadError(ev.slot, ev.message ?? 'error')
    refreshSlotsUi()
    return
  }
  void loadTextureForSlot(ev.slot, watched)
})

document.getElementById('chkUvMarker')!.addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked
  texPanel.showUvMarker = on
  viewer.setUvMarkersVisible(on)
  texPanel.draw()
})
document.getElementById('markerColor')!.addEventListener('input', (e) => {
  const hex = (e.target as HTMLInputElement).value
  texPanel.markerColor = hex
  viewer.setUvMarkerColor(hex)
  texPanel.draw()
})
document.getElementById('markerColor')!.addEventListener('change', async (e) => {
  await api.setConfig({ markerColor: (e.target as HTMLInputElement).value })
})
document.getElementById('markerMode')!.addEventListener('change', async (e) => {
  const mode = (e.target as HTMLSelectElement).value as '2d' | '3d' | 'both'
  viewer.setUvMarkerMode(mode)
  await api.setConfig({ markerMode: mode })
})
document.getElementById('markerRadius')!.addEventListener('input', (e) => {
  const percent = Number((e.target as HTMLInputElement).value)
  document.getElementById('markerRadiusVal')!.textContent = `${percent}%`
  texPanel.markerRadius = percent
  viewer.setUvMarkerRadius(percent)
  texPanel.draw()
})
document.getElementById('markerRadius')!.addEventListener('change', async (e) => {
  await api.setConfig({ markerRadius: Number((e.target as HTMLInputElement).value) })
})
document.getElementById('meshDefaultColor')!.addEventListener('input', (e) => {
  viewer.setMeshDefaultColor((e.target as HTMLInputElement).value)
})
document.getElementById('meshDefaultColor')!.addEventListener('change', async (e) => {
  await api.setConfig({ meshDefaultColor: (e.target as HTMLInputElement).value })
})

window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => e.preventDefault())

document.getElementById('btnGameDir')!.addEventListener('click', async () => {
  const dir = await api.chooseGameDir()
  if (dir) {
    await refreshConfig()
    log(`Carpeta del juego: ${dir}`)
  }
})

document.getElementById('btnScan')!.addEventListener('click', async () => {
  const off = api.onScanProgress((p) => {
    scanProgress.textContent = `Escaneando ${p.done}/${p.total}: ${p.current}`
  })
  try {
    log('Escaneando System/*.u…')
    packages = await api.scanSystemPackages()
    renderPackages()
    const ok = packages.filter((p) => !p.error)
    log(`Escaneo listo: ${ok.length} paquetes con Mesh/LodMesh`, 'ok')
  } catch (err) {
    log(err instanceof Error ? err.message : String(err), 'err')
  } finally {
    off()
    scanProgress.textContent = ''
  }
})

meshSearchInput.addEventListener('input', () => renderPackages())
meshSearchClear.addEventListener('click', () => {
  meshSearchInput.value = ''
  renderPackages()
  meshSearchInput.focus()
})
meshSearchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    meshSearchInput.value = ''
    renderPackages()
  }
})

document.getElementById('btnSpike')!.addEventListener('click', async () => {
  const cfg = await api.getConfig()
  for (const file of ['UnrealShare.u', 'UnrealI.u']) {
    const p = `${cfg.gameDir}\\System\\${file}`
    try {
      log(`Spike: abriendo ${p} (solo lectura)…`)
      const buf = await api.readPackage(p)
      packageBuffers.set(p, buf)
      const detailNames =
        file === 'UnrealShare.u'
          ? ['Female1', 'Male3', 'Female2']
          : ['sktrooper', 'Male1', 'Male2', 'Female2']
      const summary = await summarizePackageMeshes(buf, detailNames)
      log(
        `${file}: versión ${summary.version}, names ${summary.names}, exports ${summary.exports}, imports ${summary.imports}, meshes ${summary.meshes.length}`
      )
      for (const m of summary.meshes) {
        if (m.frameVerts == null) {
          log(`  - ${m.objectName} ${m.className}`)
        } else {
          log(
            `  - ${m.objectName} ${m.className} fv=${m.frameVerts} af=${m.animFrames} tris=${m.triangleCount} seqs=${m.sequenceCount}${m.geometryNote ? ` [${m.geometryNote}]` : ''}`
          )
        }
      }

      const prefer =
        file === 'UnrealShare.u'
          ? summary.meshes.find((m) => m.objectName === 'Female1') ??
            summary.meshes.find((m) => m.objectName === 'Male3')
          : summary.meshes.find((m) => m.objectName === 'sktrooper') ??
            summary.meshes.find((m) => m.objectName === 'Male1')

      if (prefer) {
        await selectMesh(p, prefer.objectName, prefer.className)
        const breath = currentMesh?.sequences.findIndex((s) => /breath/i.test(s.name))
        if (breath != null && breath >= 0) {
          ;(document.getElementById('seqSelect') as HTMLSelectElement).value = String(breath)
          viewer.setSequence(breath)
        }
      }
    } catch (err) {
      log(`FALLO spike ${file}: ${err instanceof Error ? err.stack ?? err.message : String(err)}`, 'err')
      return
    }
  }
  log('Spike Fase 0 completado', 'ok')
})

document.getElementById('btnReset')!.addEventListener('click', () => viewer.resetView())
document.getElementById('btnAutoRot')!.addEventListener('click', () => {
  viewer.autoRotate = !viewer.autoRotate
})
document.getElementById('chkWire')!.addEventListener('change', (e) => {
  viewer.setWireframe((e.target as HTMLInputElement).checked)
})
document.getElementById('chkGrid')!.addEventListener('change', (e) => {
  viewer.setGridVisible((e.target as HTMLInputElement).checked)
})
document.getElementById('bgColor')!.addEventListener('input', (e) => {
  userPickedBackground = true
  viewer.setBackground((e.target as HTMLInputElement).value)
})
document.getElementById('themeSelect')!.addEventListener('change', async (e) => {
  const theme = (e.target as HTMLSelectElement).value as UiTheme
  applyTheme(theme)
  await api.setConfig({ uiTheme: theme })
})
document.getElementById('lightMode')!.addEventListener('change', async (e) => {
  const mode = (e.target as HTMLSelectElement).value as LightingMode
  viewer.setLightingMode(mode)
  await api.setConfig({ lightingMode: mode })
})
document.getElementById('texFilter')!.addEventListener('change', (e) => {
  viewer.setSoftFilter((e.target as HTMLSelectElement).value === 'soft')
})
document.getElementById('drawScale')!.addEventListener('change', (e) => {
  viewer.setDrawScale(Number((e.target as HTMLInputElement).value) || 1)
})

document.getElementById('seqSelect')!.addEventListener('change', (e) => {
  viewer.setSequence(Number((e.target as HTMLSelectElement).value))
  updateFrameUi()
})
document.getElementById('btnPlay')!.addEventListener('click', () => {
  viewer.playing = !viewer.playing
  document.getElementById('btnPlay')!.textContent = viewer.playing ? 'Pausa' : 'Play'
})
document.getElementById('speed')!.addEventListener('input', (e) => {
  const v = Number((e.target as HTMLInputElement).value)
  viewer.speed = v
  document.getElementById('speedVal')!.textContent = `${v.toFixed(1)}×`
})
document.getElementById('chkLoop')!.addEventListener('change', (e) => {
  viewer.loop = (e.target as HTMLInputElement).checked
})
const frameSlider = document.getElementById('frameSlider') as HTMLInputElement
frameSlider.addEventListener('input', () => {
  viewer.scrubToLocalFrame(Number(frameSlider.value))
  updateFrameUi()
})
frameSlider.addEventListener('change', () => viewer.endScrub())

document.getElementById('btnLoadTexture')!.addEventListener('click', async () => {
  const p = await api.chooseTexture()
  if (p) await loadTextureForSlot(texPanel.selectedSlot, p)
})
document.getElementById('chkUv')!.addEventListener('change', (e) => {
  texPanel.showUv = (e.target as HTMLInputElement).checked
  texPanel.draw()
})
document.getElementById('chkUvOutline')!.addEventListener('change', (e) => {
  texPanel.uvOutline = (e.target as HTMLInputElement).checked
  texPanel.draw()
})
document.getElementById('uvColor')!.addEventListener('input', (e) => {
  texPanel.uvColor = (e.target as HTMLInputElement).value
  texPanel.draw()
})
document.getElementById('uvOpacity')!.addEventListener('input', (e) => {
  texPanel.uvOpacity = Number((e.target as HTMLInputElement).value)
  texPanel.draw()
})
document.getElementById('btnUvExport')!.addEventListener('click', async () => {
  try {
    const size = Number((document.getElementById('uvSize') as HTMLSelectElement).value)
    const blob = await texPanel.exportUvTemplate(size)
    const path = await api.saveUvTemplatePath(`uv_slot${texPanel.selectedSlot}_${size}.png`)
    if (!path) return
    const buf = await blob.arrayBuffer()
    await api.writeFile(path, buf)
    log(`Plantilla UV guardada: ${path}`, 'ok')
  } catch (err) {
    log(err instanceof Error ? err.message : String(err), 'err')
  }
})

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  if (e.key === 'Escape') {
    texPanel.clearPin()
    return
  }
  if (e.key === 'r' || e.key === 'R') {
    viewer.resetView()
  }
})
window.addEventListener('resize', () => {
  viewer.resize()
  texPanel.resize()
})

const exportModal = document.getElementById('exportModal')!

document.getElementById('btnExport')!.addEventListener('click', async () => {
  if (!currentMesh) return
  const info = resolvePlayerMeshInfo(currentMesh.objectName)
  ;(document.getElementById('exType') as HTMLSelectElement).value = info.isPlayer
    ? 'player'
    : 'monster'
  ;(document.getElementById('exMesh') as HTMLInputElement).value = currentMesh.objectName
  ;(document.getElementById('exPackage') as HTMLInputElement).value = info.package
  ;(document.getElementById('exFolder') as HTMLInputElement).value = info.folder
  const nameInput = document.getElementById('exName') as HTMLInputElement
  if (!nameInput.value) nameInput.value = 'NuevaSkin'
  ;(document.getElementById('exDesc') as HTMLInputElement).value = prettyDesc(
    sanitizeSkinName(nameInput.value)
  )
  const cfg = await api.getConfig()
  ;(document.getElementById('exOut') as HTMLInputElement).value =
    cfg.lastExportDir ?? (await api.getDesktop())
  renderExportSlots()
  updateUbsBlock()
  document.getElementById('exError')!.textContent = ''
  exportModal.classList.remove('hidden')
})

function renderExportSlots(): void {
  const box = document.getElementById('exSlots')!
  box.innerHTML = ''
  for (const s of texPanel.getSlots()) {
    const row = document.createElement('div')
    row.textContent = `Slot ${s.index}: ${s.pngPath ?? '— falta textura —'} ${
      s.hasAlpha ? '(alfa → DXT=5)' : s.hasAlpha === false ? '(DXT=1)' : ''
    }${s.sourceExt && s.sourceExt !== 'png' ? ` · se convertirá a PNG` : ''}`
    if (!s.pngPath) row.className = 'err'
    box.appendChild(row)
  }
}

function updateUbsBlock(): void {
  const type = (document.getElementById('exType') as HTMLSelectElement).value
  const mesh = (document.getElementById('exMesh') as HTMLInputElement).value
  const pkg = (document.getElementById('exPackage') as HTMLInputElement).value
  const name = sanitizeSkinName((document.getElementById('exName') as HTMLInputElement).value)
  const block = document.getElementById('exUbs')!
  if (type === 'monster') {
    block.classList.remove('hidden')
    ;(document.getElementById('exUbsText') as HTMLTextAreaElement).value =
      `Skin(n)="${pkg}.${name}"\nSkinMesh(n)="${mesh}"`
  } else {
    block.classList.add('hidden')
  }
}

document.getElementById('exName')!.addEventListener('input', () => {
  const n = sanitizeSkinName((document.getElementById('exName') as HTMLInputElement).value)
  const desc = document.getElementById('exDesc') as HTMLInputElement
  if (!desc.dataset.touched) desc.value = prettyDesc(n)
  updateUbsBlock()
})
document.getElementById('exDesc')!.addEventListener('input', () => {
  ;(document.getElementById('exDesc') as HTMLInputElement).dataset.touched = '1'
})
document.getElementById('exType')!.addEventListener('change', updateUbsBlock)
document.getElementById('exPackage')!.addEventListener('input', updateUbsBlock)
document.getElementById('exCancel')!.addEventListener('click', () => {
  exportModal.classList.add('hidden')
})
document.getElementById('exChooseOut')!.addEventListener('click', async () => {
  try {
    const dir = await api.chooseExportDir()
    if (dir) (document.getElementById('exOut') as HTMLInputElement).value = dir
  } catch (err) {
    document.getElementById('exError')!.textContent =
      err instanceof Error ? err.message : String(err)
  }
})
document.getElementById('exCopyUbs')!.addEventListener('click', async () => {
  const t = (document.getElementById('exUbsText') as HTMLTextAreaElement).value
  await navigator.clipboard.writeText(t)
})
document.getElementById('exDo')!.addEventListener('click', async () => {
  const errEl = document.getElementById('exError')!
  errEl.textContent = ''
  if (!currentMesh) return
  try {
    const skinName = sanitizeSkinName((document.getElementById('exName') as HTMLInputElement).value)
    const packageName = (document.getElementById('exPackage') as HTMLInputElement).value.trim()
    const meshName = currentMesh.objectName
    if (!packageStartsWithMesh(packageName, meshName)) {
      throw new Error(
        `El paquete debe empezar con el nombre del mesh (${meshName}). Ej: ${meshName}Custom`
      )
    }
    const slots = texPanel.getSlots()
    if (slots.some((s) => !s.pngPath || !s.image)) throw new Error('Falta textura en algún slot.')

    const exportSlots: Array<{ slotIndex: number; pngPath: string; hasAlpha: boolean }> = []
    for (const s of slots) {
      let pngPath = s.pngPath!
      if (s.sourceExt !== 'png') {
        const buf = await texPanel.imageToPngBuffer(s.image!)
        pngPath = await api.writeTempPng(`slot${s.index}_${skinName}.png`, buf)
      }
      exportSlots.push({
        slotIndex: s.index,
        pngPath,
        hasAlpha: !!s.hasAlpha
      })
    }

    const pngSourceDir = slots[0]?.pngPath
      ? slots[0].pngPath.replace(/[/\\][^/\\]+$/, '')
      : ''
    const result = await api.exportSkin({
      skinType: (document.getElementById('exType') as HTMLSelectElement).value as
        | 'player'
        | 'monster',
      skinName,
      description:
        (document.getElementById('exDesc') as HTMLInputElement).value || prettyDesc(skinName),
      packageName,
      meshName,
      folderName: (document.getElementById('exFolder') as HTMLInputElement).value,
      outputDir: (document.getElementById('exOut') as HTMLInputElement).value,
      pngSourceDir,
      slots: exportSlots
    })
    exportModal.classList.add('hidden')
    log(`Exportado: ${result.rootDir}`, 'ok')
    await api.openPath(result.rootDir)
  } catch (err) {
    errEl.textContent = err instanceof Error ? err.message : String(err)
  }
})

void (async () => {
  await refreshConfig()
  viewer.resize()
  texPanel.resize()
  log('UnrealSkinEditor listo. Escaneá System o ejecutá Spike Fase 0.')
  document.getElementById('btnScan')!.dispatchEvent(new Event('click'))
})()
