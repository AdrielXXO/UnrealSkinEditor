import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import './style.css'
import type {
  LightingMode,
  MarkerMode,
  MeshData,
  PackageScanResult,
  RemoteStatus,
  SkinProject,
  SkinProjectExport,
  UiTheme,
  ViewMode
} from '@shared/types'
import { packageStartsWithMesh, prettyDesc, resolvePlayerMeshInfo, sanitizeSkinName } from '@shared/names'
import { setI18nLanguage, t } from '@shared/i18n'
import { loadMeshFromPackageBuffer, UnrealPackageReader } from './reader/convertMesh'
import { resolveSlotTextures } from './reader/resolveTextures'
import { MeshViewer } from './viewer/MeshViewer'
import { TexturePanel, isPowerOfTwo } from './texture-panel/TexturePanel'
import { PaintLayers, type PaintShape, type PaintTool } from './paint/PaintLayers'
import { hasModifier, isCycleControl, isTypingTarget } from './keyboard'
import { ICON_SPRITE, icon } from './icons'
import {
  applyLayout,
  initLayout,
  updateLogToggleLabels,
  updatePanelMenuState
} from './layout'
import { bindFileDropZone } from './fileDrop'
import { runExportChecks, type ExportCheck } from './export/checks'
import { GIFEncoder, quantize, applyPalette } from 'gifenc'
import {
  applyStaticI18n,
  initLanguageMenu,
  onLanguageChange
} from './language'
import { transportHtml, viewportWrapHtml } from './ui/viewportHtml'
import { getCycleValue, setCycleValue } from './ui/cycleControl'
import { mountViewCycleControls, refreshViewCycleControls, type TexFilter } from './ui/viewCycleControls'
import { bindCompareDivider } from './ui/compareDivider'
import { fillSequenceSelect } from './ui/sequences'
import { createRemotePublisher, type RemotePublishInfo } from './remote/remotePublisher'

const api = window.skinEditor
const app = document.getElementById('app')!
setI18nLanguage(api.getLanguageSync())

app.innerHTML =
  ICON_SPRITE +
  `
<div class="layout">
  <header class="menubar">
    <div class="brand"><span class="brand-mark"></span>UnrealSkinEditor</div>
    <div class="menu">
      <button type="button" class="menu-btn" aria-haspopup="true" data-i18n="menu.view">View</button>
      <div class="menu-panel" role="menu">
        <button type="button" class="menu-item" role="menuitemcheckbox" data-action="toggle-explorer" aria-checked="true" data-i18n="menu.explorer">Explorer</button>
        <button type="button" class="menu-item" role="menuitemcheckbox" data-action="toggle-inspector" aria-checked="true" data-i18n="menu.inspector">Inspector</button>
        <button type="button" class="menu-item" role="menuitem" id="menuRemoteView" data-i18n="menu.view.remote">View on phone…</button>
        <div class="menu-sep"></div>
        <button type="button" class="menu-item" role="menuitem" data-action="toggle-log" data-i18n="menu.showLog">Show log</button>
        <button type="button" class="menu-item" role="menuitem" data-action="reset-layout" data-i18n="menu.resetLayout">Reset layout</button>
      </div>
    </div>
    <div class="menu">
      <button type="button" class="menu-btn" aria-haspopup="true" data-i18n="menu.settings">Settings</button>
      <div class="menu-panel" role="menu" id="settingsMenuPanel">
        <div class="menu-label" data-i18n="menu.language">Language</div>
        <button type="button" class="menu-item" role="menuitemradio" data-lang="en" aria-checked="false">English</button>
        <button type="button" class="menu-item" role="menuitemradio" data-lang="es" aria-checked="false">Español</button>
      </div>
    </div>
    <span class="path" id="gamePath"></span>
  </header>

  <div class="toolbar">
    <button id="btnGameDir" type="button" title="Game folder…" data-i18n-title="toolbar.gameDir">${icon('folder')}</button>
    <button id="btnScan" type="button" class="primary" title="Scan System" data-i18n-title="toolbar.scanSystem">${icon('scan')} <span data-i18n="toolbar.scan">Scan</span></button>
    <span class="sep"></span>
    <div class="menu tb-menu">
      <button type="button" class="menu-btn" id="btnProjectMenu" aria-haspopup="true">${icon('folder')} <span data-i18n="toolbar.project">Project ▾</span></button>
      <div class="menu-panel" role="menu">
        <button type="button" class="menu-item" role="menuitem" id="menuOpenProject" title="Open project (Ctrl+O)" data-i18n="toolbar.openProject" data-i18n-title="toolbar.openProjectTitle">Open project… (Ctrl+O)</button>
        <button type="button" class="menu-item" role="menuitem" id="menuSaveProject" title="Save project (Ctrl+S). Paint layers and hidden originals are not included." data-i18n="toolbar.saveProject" data-i18n-title="toolbar.saveProjectTitle">Save project (Ctrl+S)</button>
        <button type="button" class="menu-item" role="menuitem" id="menuSaveProjectAs" title="Save as… (Ctrl+Shift+S). Paint layers and hidden originals are not included." data-i18n="toolbar.saveProjectAs" data-i18n-title="toolbar.saveProjectAsTitle">Save as… (Ctrl+Shift+S)</button>
        <div class="menu-sep"></div>
        <div class="menu-label" data-i18n="toolbar.recent">Recent</div>
        <div id="recentProjectsMenu"></div>
        <button type="button" class="menu-item" role="menuitem" id="menuClearRecent" data-i18n="toolbar.clearRecent">Clear recent</button>
      </div>
    </div>
    <span class="sep"></span>
    <div class="crumb" id="crumb">-</div>
    <div class="toolbar-right">
      <label><span data-i18n="toolbar.theme">Theme</span>
        <select id="themeSelect">
          <option value="unreal" data-i18n="theme.unreal">Unreal</option>
          <option value="classic" data-i18n="theme.classic">Classic</option>
          <option value="gold" data-i18n="theme.gold">Gold</option>
          <option value="ice" data-i18n="theme.ice">Ice</option>
        </select>
      </label>
      <button id="btnExport" type="button" class="primary" disabled title="Export skin…" data-i18n-title="toolbar.exportSkin">${icon('export')} <span data-i18n="toolbar.export">Export</span></button>
    </div>
  </div>

  <aside class="left">
    <div class="panel-head"><span data-i18n="panel.explorer">Explorer</span> <span class="count" id="browserCount"></span></div>
    <div class="left-body">
      <div class="progress" id="scanProgress"></div>
      <div class="mesh-search">
        <div class="search-wrap">${icon('search')}<input id="meshSearch" type="search" placeholder="Search mesh…" data-i18n-placeholder="panel.searchMesh" autocomplete="off" spellcheck="false" /></div>
        <button id="meshSearchClear" type="button" class="ib" title="Clear" data-i18n-title="panel.clearSearch">×</button>
        <span id="meshSearchCount"></span>
      </div>
      <div id="packageList"></div>
    </div>
  </aside>

  <div class="splitter splitter-left" title="Drag · double-click to reset" data-i18n-title="panel.splitter"></div>

  <main class="center">
    <div class="viewport-wrap">${viewportWrapHtml({ remote: false })}
    </div>${transportHtml()}
  </main>

  <div class="splitter splitter-right" title="Drag · double-click to reset" data-i18n-title="panel.splitter"></div>

  <aside class="right">
    <div class="panel-head" data-i18n="panel.inspector">Inspector</div>

    <section class="sec" data-sec="mesh">
      <button type="button" class="sec-head" aria-expanded="true">${icon('chev')} <span data-i18n="sec.mesh">Mesh and animation</span> <span class="tag" id="tagMesh">-</span></button>
      <div class="sec-body">
        <div class="fr"><span data-i18n="mesh.sequence">Sequence</span><select id="seqSelect"></select></div>
        <div class="fr">
          <span>DrawScale</span>
          <div class="fr-inline">
            <input id="drawScale" type="number" min="0.05" max="10" step="0.05" value="1" style="width:64px" />
            <span id="meshInfo"></span>
          </div>
        </div>
      </div>
    </section>

    <section class="sec" data-sec="tex">
      <button type="button" class="sec-head" aria-expanded="true">${icon('chev')} <span data-i18n="sec.textures">Textures by slot</span> <span class="tag" id="tagTex">0 slots</span></button>
      <div class="sec-body">
        <button id="btnLoadTexture" type="button" class="primary full">${icon('img')} <span data-i18n="slot.loadTexture">Load texture…</span></button>
        <div class="fr-inline" style="gap:6px;flex-wrap:wrap">
          <button id="btnExportOriginal" type="button" disabled title="Export the original package texture" data-i18n="slot.exportOriginal" data-i18n-title="slot.exportOriginalTitle">Export original…</button>
          <button id="btnUseOriginalAsBase" type="button" disabled title="Save the original and use it as an editable texture" data-i18n="slot.useOriginal" data-i18n-title="slot.useOriginalTitle">Use as base…</button>
          <label class="tool-toggle" title="Show the original mesh textures" data-i18n-title="slot.showOriginalsTitle"><input id="chkShowOriginals" type="checkbox" checked /> <span data-i18n="slot.showOriginals">Show originals</span></label>
        </div>
        <div id="slotList" class="slot-list"></div>
        <div class="fr">
          <span data-i18n="slot.meshColor">Untextured color</span>
          <div class="fr-inline">
            <input id="meshDefaultColor" type="color" value="#a0ff99" />
            <span class="hex-val" id="meshDefaultColorHex">#a0ff99</span>
          </div>
        </div>
        <div id="texWarn" class="warn"></div>
      </div>
    </section>

    <section class="sec" data-sec="uv">
      <button type="button" class="sec-head" aria-expanded="true">${icon('chev')} <span data-i18n="sec.uv">UV</span> <span class="tag" id="tagUv">0 tris</span></button>
      <div class="sec-body">
        <div class="uv-tools">
          <label class="tool-toggle" title="Show UV" data-i18n-title="uv.show"><input id="chkUv" type="checkbox" checked /> UV</label>
          <label class="tool-toggle" title="UV border" data-i18n-title="uv.border"><input id="chkUvOutline" type="checkbox" checked /> <span data-i18n="uv.border">UV border</span></label>
          <label class="tool-toggle ib" title="Follow the 3D cursor: center the UV at the pointed position" data-i18n-title="uv.follow"><input id="chkUvFollow" type="checkbox" />${icon('pointer')}</label>
          <input id="uvColor" type="color" value="#a0ff99" title="UV color" data-i18n-title="uv.color" />
          <label class="fr-inline" title="Opacity" data-i18n-title="uv.opacity"><span data-i18n="uv.opacityShort">Opacity</span> <input id="uvOpacity" type="range" min="0" max="1" step="0.05" value="0.85" style="width:72px" /></label>
          <select id="uvSize" title="Template size" data-i18n-title="uv.templateSize">
            <option value="512">512</option>
            <option value="1024" selected>1024</option>
            <option value="2048">2048</option>
          </select>
          <select id="uvTemplateBg" title="Template background" data-i18n-title="uv.templateBackground">
            <option value="none" data-i18n="uv.noBackground">No background</option>
            <option value="original" selected data-i18n="uv.originalSkin">Original skin</option>
            <option value="user" data-i18n="uv.myTexture">My texture</option>
          </select>
          <button id="btnUvExport" type="button" title="UV template" data-i18n="uv.template" data-i18n-title="uv.template">UV template</button>
        </div>
        <div id="texCanvasWrap"><canvas id="texCanvas"></canvas></div>
      </div>
    </section>

    <section class="sec" data-sec="paint">
      <button type="button" class="sec-head" aria-expanded="true">${icon('chev')} <span data-i18n="sec.paint">Paint</span> <span class="tag" id="tagPaint">off</span></button>
      <div class="sec-body">
        <div class="fr-inline" style="gap:6px;flex-wrap:wrap">
          <button id="btnBrush" type="button" class="ib" title="Brush (B) · Alt+drag: move camera" data-i18n-title="paint.brushTitle">${icon('brush')}</button>
          <button id="btnEraser" type="button" class="ib" title="Eraser (Shift+B): erases only the paint layer, not the texture · Alt+drag: move camera" data-i18n-title="paint.eraserTitle">${icon('eraser')}</button>
          <input id="paintColor" type="color" value="#ff3344" title="Color" data-i18n-title="paint.color" />
          <label class="fr-inline" title="Size" data-i18n-title="paint.size"><span data-i18n="paint.sizeShort">Size</span>
            <input id="paintSize" type="range" min="1" max="64" step="1" value="8" style="width:72px" />
            <span id="paintSizeVal">8</span>
          </label>
          <select id="paintShape" title="Brush shape" data-i18n-title="paint.shape">
            <option value="circle" data-i18n="paint.circle">Circle</option>
            <option value="square" data-i18n="paint.square">Square</option>
          </select>
          <label class="fr-inline" title="Opacity" data-i18n-title="paint.opacity"><span data-i18n="paint.opacityShort">Opacity</span>
            <input id="paintOpacity" type="range" min="0.05" max="1" step="0.05" value="1" style="width:72px" />
            <span id="paintOpacityVal">1.00</span>
          </label>
        </div>
        <div class="fr-inline" style="gap:6px;flex-wrap:wrap;margin-top:6px">
          <button id="btnPaintUndo" type="button" title="Undo (Ctrl+Z)" data-i18n="paint.undo" data-i18n-title="paint.undoTitle">Undo</button>
          <button id="btnPaintClear" type="button" data-i18n="paint.clear">Clear layer</button>
          <button id="btnPaintExport" type="button" data-i18n="paint.exportLayer">Export PNG layer…</button>
        </div>
        <label class="tool-toggle" style="margin-top:6px" title="Flattens the paint layer onto the texture during export" data-i18n-title="paint.includeTitle">
          <input id="chkPaintInExport" type="checkbox" /> <span data-i18n="paint.include">Include paint when exporting skin</span>
        </label>
      </div>
    </section>

    <section class="sec" data-sec="marker">
      <button type="button" class="sec-head" aria-expanded="true">${icon('chev')} <span data-i18n="sec.marker">Marker</span> <span class="tag" id="tagMarker">Painted 2D · 3%</span></button>
      <div class="sec-body">
        <div class="fr"><span data-cycle="markerMode"></span></div>
        <div class="fr"><span data-i18n="marker.color">Color</span>
          <div class="fr-inline">
            <input id="markerColor" type="color" value="#ff2a2a" />
            <span class="hex-val" id="markerColorHex">#ff2a2a</span>
          </div>
        </div>
        <div class="fr"><span data-i18n="marker.radius">Radius</span>
          <div class="fr-inline">
            <input id="markerRadius" type="range" min="0.5" max="12" step="0.5" value="3" />
            <span id="markerRadiusVal">3%</span>
          </div>
        </div>
      </div>
    </section>

    <section class="sec" data-sec="export">
      <button type="button" class="sec-head" aria-expanded="false">${icon('chev')} <span data-i18n="sec.export">Export</span> <span class="tag" id="tagExport">0 / 0 slots ready</span></button>
      <div class="sec-body">
        <div id="exportSummary" data-i18n="export.readySummary">0 of 0 slots with texture</div>
        <button id="btnExportPanel" type="button" class="primary full" disabled>${icon('export')} <span data-i18n="toolbar.exportSkin">Export skin…</span></button>
      </div>
    </section>
  </aside>

  <div class="splitter splitter-log" title="Drag · double-click to reset" data-i18n-title="panel.splitter"></div>

  <div class="log-panel">
    <div class="panel-head" data-i18n="panel.log">Log</div>
    <div class="log" id="log"></div>
  </div>

  <footer class="status">
    <span id="stMesh">${icon('box')} -</span>
    <span id="stGeom">-</span>
    <span id="stSlot" data-i18n="status.slotEmpty">Slot -</span>
    <span id="stFile">${icon('eye')} -</span>
    <span id="stReload"><span class="status-dot" id="stReloadDot"></span><span id="stReloadText" data-i18n="status.noTexture">No texture</span></span>
    <span id="stMsg" class="grow">-</span>
    <button type="button" data-log-toggle data-i18n="status.logClosed">Log ▾</button>
    <button type="button" id="stRemote" class="st-remote"><span class="status-dot" id="stRemoteDot"></span><span id="stRemoteText" data-i18n="remote.status.off">Remote off</span></button>
    <span class="status-right">Unreal Gold 227</span>
  </footer>
</div>
<div id="remoteModal" class="modal-back hidden">
  <div class="modal remote-modal">
    <h2 data-i18n="remoteModal.title">View on phone</h2>
    <label class="tool-toggle"><input id="chkRemoteEnabled" type="checkbox" /> <span data-i18n="remoteModal.enabled">Server on</span></label>
    <div class="remote-body">
      <img id="remoteQr" alt="QR code" data-i18n-title="remoteModal.qr" hidden />
      <div class="remote-info">
        <div class="remote-label" data-i18n="remoteModal.urls">URLs</div>
        <div id="remoteUrlList" class="remote-url-list"></div>
        <div id="remoteClients" class="remote-clients"></div>
        <div id="remoteLastSend" class="remote-clients"></div>
      </div>
    </div>
    <div id="remoteError" class="err"></div>
    <p class="hint-line" data-i18n="remoteModal.help">Use the same Wi-Fi. Allow Windows Firewall for private networks when asked.</p>
    <div class="row">
      <button id="btnRemoteRegenToken" type="button" title="Creates a new token and disconnects phones that were already open" data-i18n="remoteModal.regen" data-i18n-title="remoteModal.regenTitle">Regenerate token</button>
      <button id="btnRemoteClose" type="button" class="primary" data-i18n="remoteModal.close">Close</button>
    </div>
  </div>
</div>
<div id="captureModal" class="modal-back hidden">
  <div class="modal">
    <h2 data-i18n="modal.capture.title">PNG capture</h2>
    <div class="row">
      <label><span data-i18n="modal.capture.size">Size</span>
        <select id="capSize">
          <option value="vp1" data-i18n="modal.capture.viewport1">Viewport ×1</option>
          <option value="vp2" data-i18n="modal.capture.viewport2">Viewport ×2</option>
          <option value="1024">1024×1024</option>
          <option value="2048">2048×2048</option>
        </select>
      </label>
      <label><span data-i18n="modal.capture.background">Background</span>
        <select id="capBg">
          <option value="actual" data-i18n="modal.capture.current">Current</option>
          <option value="transparent" data-i18n="modal.capture.transparent">Transparent</option>
        </select>
      </label>
    </div>
    <label class="tool-toggle"><input id="capGrid" type="checkbox" /> <span data-i18n="modal.capture.grid">Grid</span></label>
    <div id="capError" class="err"></div>
    <div class="row">
      <button id="capCancel" type="button" data-i18n="modal.cancel">Cancel</button>
      <button id="capDo" type="button" class="primary" data-i18n="modal.capture.save">Save PNG…</button>
    </div>
  </div>
</div>
<div id="gifModal" class="modal-back hidden">
  <div class="modal">
    <h2 data-i18n="modal.gif.title">Rotating GIF</h2>
    <div class="row">
      <label><span data-i18n="modal.gif.size">Size</span>
        <select id="gifSize">
          <option value="256">256</option>
          <option value="384" selected>384</option>
          <option value="512">512</option>
        </select>
      </label>
      <label><span data-i18n="modal.gif.frames">Frames</span>
        <select id="gifFrames">
          <option value="24">24</option>
          <option value="36" selected>36</option>
          <option value="48">48</option>
          <option value="72">72</option>
        </select>
      </label>
    </div>
    <div class="row">
      <label>FPS
        <select id="gifFps">
          <option value="15">15</option>
          <option value="20" selected>20</option>
          <option value="25">25</option>
          <option value="30">30</option>
        </select>
      </label>
      <label><span data-i18n="modal.gif.animation">Animation</span>
        <select id="gifAnim">
          <option value="pose" data-i18n="modal.gif.frozenPose">Frozen pose</option>
          <option value="anim" data-i18n="modal.gif.currentAnimation">Current animation</option>
        </select>
      </label>
    </div>
    <p class="hint-line" data-i18n="modal.gif.hint">Background: current viewport color (GIF without partial alpha).</p>
    <div class="gif-progress-wrap">
      <div class="gif-progress-bar"><div id="gifProgressFill"></div></div>
      <span id="gifProgressLabel">0 / 0</span>
    </div>
    <div id="gifError" class="err"></div>
    <div class="row">
      <button id="gifCancel" type="button" data-i18n="modal.cancel">Cancel</button>
      <button id="gifDo" type="button" class="primary" data-i18n="modal.gif.generate">Generate GIF…</button>
    </div>
  </div>
</div>
<div id="exportModal" class="modal-back hidden">
  <div class="modal">
    <h2 data-i18n="modal.export.title">Export skin</h2>
    <div class="row">
      <label><span data-i18n="export.type">Type</span>
        <select id="exType">
          <option value="player" data-i18n="export.player">Player</option>
          <option value="monster" data-i18n="export.monster">Monster</option>
        </select>
      </label>
      <label>Mesh<input id="exMesh" readonly /></label>
    </div>
    <div class="row">
      <label><span data-i18n="export.skinName">Skin name</span><input id="exName" /></label>
      <label><span data-i18n="export.description">Description</span><input id="exDesc" /></label>
    </div>
    <div class="row">
      <label><span data-i18n="export.package">Package</span><input id="exPackage" /></label>
      <label><span data-i18n="export.pngFolder">PNG folder</span><input id="exFolder" readonly /></label>
    </div>
    <label><span data-i18n="export.output">Output</span>
      <div class="row">
        <input id="exOut" readonly />
        <button id="exChooseOut" type="button">…</button>
      </div>
    </label>
    <div id="exSlots"></div>
    <div id="exUbs" class="hidden">
      <label data-i18n="export.ubs">For UBS / CustomSkins</label>
      <textarea id="exUbsText" rows="3" readonly></textarea>
      <button id="exCopyUbs" type="button" data-i18n="export.copy">Copy</button>
    </div>
    <div id="exChecks" class="checklist"></div>
    <div id="exError" class="err"></div>
    <div class="row">
      <button id="exCancel" type="button" data-i18n="modal.cancel">Cancel</button>
      <button id="exDo" type="button" class="primary" data-i18n="toolbar.export">Export</button>
    </div>
  </div>
</div>
`

mountViewCycleControls()
applyStaticI18n()

const logEl = document.getElementById('log')!
const packageList = document.getElementById('packageList')!
const scanProgress = document.getElementById('scanProgress')!
const gamePathEl = document.getElementById('gamePath')!
const slotList = document.getElementById('slotList')!
const texWarn = document.getElementById('texWarn')!
const meshSearchInput = document.getElementById('meshSearch') as HTMLInputElement
const meshSearchCount = document.getElementById('meshSearchCount')!
const meshSearchClear = document.getElementById('meshSearchClear')!
const btnExport = document.getElementById('btnExport') as HTMLButtonElement
const btnExportPanel = document.getElementById('btnExportPanel') as HTMLButtonElement
const btnScreenshot = document.getElementById('btnScreenshot') as HTMLButtonElement
const btnTurntable = document.getElementById('btnTurntable') as HTMLButtonElement

let lastLogMsg = ''
let lastLogCls = ''
let gifAbort = false
let gifRecording = false

function syncExportButtons(): void {
  btnExportPanel.disabled = btnExport.disabled
  btnScreenshot.disabled = btnExport.disabled
  btnTurntable.disabled = btnExport.disabled || gifRecording
}

function setPlayState(playing: boolean): void {
  const btn = document.getElementById('btnPlay')!
  btn.innerHTML = icon(playing ? 'pause' : 'play')
  const label = t(playing ? 'transport.pause' : 'transport.play')
  btn.title = label
  btn.setAttribute('aria-label', label)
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

function syncViewModeUi(): void {
  const triple = viewer.getViewMode() === 'triple'
  document.getElementById('btnViewMode')!.classList.toggle('on', triple)
  document.querySelector('.viewport-wrap')!.classList.toggle('view-triple', triple)
  const labels = document.querySelector('.vp-view-labels') as HTMLElement
  labels.hidden = !triple
}

async function toggleViewMode(): Promise<void> {
  const next = viewer.getViewMode() === 'triple' ? 'single' : 'triple'
  viewer.setViewMode(next)
  syncViewModeUi()
  if (next === 'triple') setCompareActive(false)
  syncCompareButton()
  markProjectDirty()
  await api.setConfig({ viewMode: next })
}

function resolveDropSlot(): number {
  const slots = texPanel.getSlots()
  if (slots.some((s) => s.index === texPanel.selectedSlot)) return texPanel.selectedSlot
  if (slots.some((s) => s.index === 0)) return 0
  return slots[0]?.index ?? 0
}

function markerModeLabel(mode: string): string {
  if (mode === '3d') return t('marker.3d')
  if (mode === 'both') return t('marker.both')
  return t('marker.2d')
}

function updateMarkerTag(): void {
  const mode = getCycleValue<MarkerMode>(document.getElementById('markerMode')!)
  const radius = (document.getElementById('markerRadius') as HTMLInputElement).value
  document.getElementById('tagMarker')!.textContent = `${markerModeLabel(mode)} · ${radius}%`
}

function updateStatusBar(): void {
  const stMesh = document.getElementById('stMesh')!
  const stGeom = document.getElementById('stGeom')!
  const stSlot = document.getElementById('stSlot')!
  const stFile = document.getElementById('stFile')!
  const stReloadDot = document.getElementById('stReloadDot')!
  const stReloadText = document.getElementById('stReloadText')!
  const stMsg = document.getElementById('stMsg')!

  if (currentMesh) {
    const pkg = currentPackagePath
      ? currentPackagePath.replace(/^.*[/\\]/, '')
      : ''
    stMesh.innerHTML = `${icon('box')} <strong>${escapeHtml(currentMesh.objectName)}</strong>${
      pkg ? ` · ${escapeHtml(pkg)}` : ''
    }`
    stGeom.textContent = t('mesh.statusStats', {
      verts: currentMesh.frameVerts,
      tris: currentMesh.triangles.length,
      frames: currentMesh.animFrames
    })
  } else {
    stMesh.innerHTML = `${icon('box')} -`
    stGeom.textContent = '-'
  }

  const slot = texPanel.selectedSlot
  stSlot.innerHTML = t('slot.status', { slot: `<strong>${slot}</strong>` })
  const slots = texPanel.getSlots()
  const state = slots.find((s) => s.index === slot)
  const watched = slotWatchPaths.get(slot) ?? state?.pngPath ?? null
  stFile.innerHTML = watched
    ? `${icon('eye')} ${escapeHtml(watched)}`
    : `${icon('eye')} -`

  stReloadDot.className = 'status-dot'
  if (state?.error) {
    stReloadDot.classList.add('err')
    stReloadText.textContent = t('status.error', { message: state.error })
    stReloadText.className = 'err'
  } else if (state?.lastReload) {
    stReloadDot.classList.add('ok')
    stReloadText.textContent = t('status.reloaded', { time: state.lastReload })
    stReloadText.className = 'ok'
  } else if (state?.pngPath) {
    stReloadText.textContent = t('status.textureLoaded')
    stReloadText.className = ''
  } else {
    stReloadText.textContent = t('status.noTexture')
    stReloadText.className = ''
  }

  stMsg.textContent = lastLogMsg || '-'
  stMsg.className = `grow${lastLogCls ? ` ${lastLogCls}` : ''}`
}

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
  lastLogMsg = msg
  lastLogCls = cls ?? ''
  updateStatusBar()
  console.log(msg)
}

let userPickedBackground = false

function themeDefaults(theme: UiTheme): {
  bg: string
  gridCenter: number
  gridLine: number
  meshColor: string
  uvColor: string
} {
  const tint =
    theme === 'classic'
      ? '#99c5ff'
      : theme === 'gold'
        ? '#ffee99'
        : theme === 'ice'
          ? '#99fdff'
          : '#a0ff99'
  return {
    bg: '#000000',
    gridCenter: 0x3a3f45,
    gridLine: 0x23262a,
    meshColor: tint,
    uvColor: tint
  }
}

const viewer = new MeshViewer(document.getElementById('viewport') as HTMLCanvasElement)
const texPanel = new TexturePanel(document.getElementById('texCanvas') as HTMLCanvasElement)
const paintLayers = new PaintLayers()
viewer.setEmptyPaintTexture(paintLayers.getEmptyTexture())
const publisher = createRemotePublisher({
  viewer,
  paintLayers,
  publish: (buf) => api.remotePublish(buf),
  onPublished: (info) => applyRemoteLastSend(info)
})
api.onRemoteStatus((s) => publisher.setStatus(s))
void api.remoteGetStatus().then((s) => publisher.setStatus(s))
texPanel.getPathForFile = (file) => api.getPathForFile(file)
texPanel.onDropLog = (msg, cls) => log(msg, cls)
texPanel.getPaintCanvas = (slot) => paintLayers.getCanvas(slot)
texPanel.getPaintLayerSize = (slot) => paintLayerSize(slot)
texPanel.setDropZone(
  document.getElementById('texCanvasWrap')!,
  document.querySelector<HTMLElement>('.sec[data-sec="uv"]') ?? undefined
)

let paintTool: PaintTool = 'none'
let compareSplit = 0.5

function paintLayerSize(slot: number): { w: number; h: number } {
  const s = texPanel.getSlots().find((x) => x.index === slot)
  if (s?.image && s.width > 0 && s.height > 0) return { w: s.width, h: s.height }
  if (s?.original) return { w: s.original.width, h: s.original.height }
  return { w: 512, h: 512 }
}

function syncPaintSlot(slot: number): void {
  if (paintLayers.getCanvas(slot) || paintLayers.hasContent(slot)) {
    const { w, h } = paintLayerSize(slot)
    paintLayers.ensure(slot, w, h)
    viewer.setSlotPaintTexture(slot, paintLayers.getTexture(slot))
    // ensure ya marcó el slot por onLayerChange si creó o redimensionó la capa
    publisher.flushPaint()
  }
  texPanel.requestDraw()
  syncPaintCursor()
}

function readPaintGestureOpts(): {
  tool: 'brush' | 'eraser'
  color: string
  size: number
  opacity: number
  shape: PaintShape
} | null {
  if (paintTool !== 'brush' && paintTool !== 'eraser') return null
  return {
    tool: paintTool,
    color: (document.getElementById('paintColor') as HTMLInputElement).value,
    size: Number((document.getElementById('paintSize') as HTMLInputElement).value),
    opacity: Number((document.getElementById('paintOpacity') as HTMLInputElement).value),
    shape: (document.getElementById('paintShape') as HTMLSelectElement).value as PaintShape
  }
}

function onPaintGestureBegin(): void {
  const opts = readPaintGestureOpts()
  if (!opts) return
  paintLayers.beginGesture(opts)
}

function onPaintPoint(slot: number, u01: number, v01: number, connect: boolean): void {
  if (paintTool === 'none') return
  const { w, h } = paintLayerSize(slot)
  paintLayers.paintPoint(slot, w, h, u01 * w, v01 * h, connect)
  viewer.setSlotPaintTexture(slot, paintLayers.getTexture(slot))
  texPanel.requestDraw()
  publisher.markPaintDirty(slot)
}

function onPaintBreak(): void {
  paintLayers.breakStroke()
}

function onPaintGestureEnd(): void {
  paintLayers.endGesture()
  texPanel.requestDraw()
  publisher.flushPaint()
}

function syncPaintCursor(): void {
  const opts = readPaintGestureOpts()
  if (!opts) {
    texPanel.paintSize = 8
    texPanel.requestDraw()
    return
  }
  texPanel.paintSize = opts.size
  texPanel.paintColor = opts.color
  texPanel.paintShape = opts.shape
  texPanel.requestDraw()
}

function applyTexFilterFromUi(): void {
  const soft = getCycleValue<TexFilter>(document.getElementById('texFilter')!) === 'soft'
  viewer.setSoftFilter(soft)
  paintLayers.setSoftFilter(soft)
}

paintLayers.onLayerChange = (slot) => {
  viewer.setSlotPaintTexture(slot, paintLayers.getTexture(slot))
  texPanel.requestDraw()
  // undo/redo y fin de trazo avisan acá qué slot cambió
  publisher.markPaintDirty(slot)
}

texPanel.onPaintGestureBegin = () => onPaintGestureBegin()
texPanel.onPaintPoint = (slot, u, v, connect) => onPaintPoint(slot, u, v, connect)
texPanel.onPaintBreak = () => onPaintBreak()
texPanel.onPaintGestureEnd = () => onPaintGestureEnd()
viewer.onPaintGestureBegin = () => onPaintGestureBegin()
viewer.onPaintPoint = (slot, u, v, connect) => onPaintPoint(slot, u, v, connect)
viewer.onPaintBreak = () => onPaintBreak()
viewer.onPaintGestureEnd = () => onPaintGestureEnd()
viewer.setPaintJumpInfo((slot) => {
  const { w, h } = paintLayerSize(slot)
  const size = Number((document.getElementById('paintSize') as HTMLInputElement).value)
  return { w, h, maxJump: Math.max(2 * size, 0.03 * Math.max(w, h)) }
})

viewer.onMeshHover = (hit) => {
  const follow = (document.getElementById('chkUvFollow') as HTMLInputElement).checked
  if (paintTool === 'none' && !follow) return
  if (!hit) {
    if (paintTool !== 'none' || follow) {
      texPanel.setHoverUv(null)
      viewer.setUvMarker('hover', texPanel.selectedSlot, null)
    }
    return
  }
  const uv = { u: hit.u * 256, v: hit.v * 256 }
  texPanel.setHoverUv(uv)
  if (paintTool === 'none') {
    viewer.setUvMarker('hover', hit.slot, uv)
  } else {
    viewer.setUvMarker('hover', texPanel.selectedSlot, null)
  }
  if (follow) {
    if (hit.slot !== texPanel.selectedSlot && paintTool === 'none') {
      texPanel.selectSlot(hit.slot)
      refreshSlotsUi()
    }
    texPanel.centerOnUv(uv.u, uv.v)
  }
}

texPanel.onCompareSplit = (split) => {
  compareSplit = split
  viewer.compareSplit = split
  syncCompareDivider()
}

function syncCompareDivider(): void {
  const ui = document.querySelector('.vp-compare-ui') as HTMLElement
  const div = ui.querySelector('.vp-compare-divider') as HTMLElement
  div.style.left = `${compareSplit * 100}%`
}

function canCompare(): boolean {
  return texPanel.canCompareSelected() && viewer.getViewMode() === 'single'
}

function setCompareActive(on: boolean): void {
  if (on && !canCompare()) on = false
  viewer.setCompareActive(on)
  texPanel.compareActive = on
  texPanel.compareSplit = compareSplit
  viewer.compareSplit = compareSplit
  const btn = document.getElementById('btnCompare')!
  btn.classList.toggle('on', on)
  const ui = document.querySelector('.vp-compare-ui') as HTMLElement
  ui.hidden = !on
  syncCompareDivider()
  texPanel.requestDraw()
  syncCompareButton()
}

function syncCompareButton(): void {
  const btn = document.getElementById('btnCompare') as HTMLButtonElement
  const ok = canCompare()
  btn.disabled = !ok
  if (!ok) {
    btn.title = viewer.getViewMode() === 'triple'
      ? t('viewer.compareTripleUnavailable')
      : t('viewer.compareNeedsBoth')
    if (viewer.getCompareActive()) setCompareActive(false)
  } else {
    btn.title = t('viewer.compare')
  }
}

function setPaintTool(tool: PaintTool): void {
  paintTool = tool
  viewer.setPaintTool(tool)
  texPanel.paintTool = tool
  document.getElementById('btnBrush')!.classList.toggle('on', tool === 'brush')
  document.getElementById('btnEraser')!.classList.toggle('on', tool === 'eraser')
  const tag = document.getElementById('tagPaint')!
  tag.textContent =
    tool === 'brush' ? t('paint.brush') : tool === 'eraser' ? t('paint.eraser') : t('paint.off')
  syncPaintCursor()
}

function doPaintUndo(): void {
  if (paintLayers.undo()) texPanel.requestDraw()
  publisher.flushPaint()
}

function doPaintRedo(): void {
  if (paintLayers.redo()) texPanel.requestDraw()
  publisher.flushPaint()
}

function clearPaintForMesh(): void {
  paintLayers.clearAll()
  publisher.clearPaint()
  viewer.clearPaintTextures()
  texPanel.requestDraw()
}

{
  const vpWrap = document.querySelector('.viewport-wrap') as HTMLElement
  const vpHint = vpWrap.querySelector('.vp-drop-hint') as HTMLElement
  bindFileDropZone(vpWrap, {
    setActive: (on) => {
      vpWrap.classList.toggle('drop-active', on)
      vpHint.textContent = on ? t('viewer.dropSlot', { slot: resolveDropSlot() }) : ''
    },
    onFiles: (files) => texPanel.handleDroppedFiles(files, resolveDropSlot(), '3D')
  })
}

initLayout({
  onPersist: (layout) => {
    void api.setConfig({ layout })
  },
  onResize: () => {
    viewer.resize()
    texPanel.resize()
  }
})

document.getElementById('btnExportPanel')!.addEventListener('click', () => {
  document.getElementById('btnExport')!.click()
})

document.getElementById('menuOpenProject')!.addEventListener('click', () => {
  void openProjectDialog()
})
document.getElementById('menuSaveProject')!.addEventListener('click', () => {
  void saveProject(false)
})
document.getElementById('menuSaveProjectAs')!.addEventListener('click', () => {
  void saveProject(true)
})
document.getElementById('menuClearRecent')!.addEventListener('click', () => {
  recentProjects = []
  void api.setConfig({ recentProjects: [] }).then(() => renderRecentProjectsMenu())
})

async function gatherExportCheckContext(): Promise<Parameters<typeof runExportChecks>[0] | null> {
  if (!currentMesh) return null
  const cfg = await api.getConfig()
  const skinType =
    ((document.getElementById('exType') as HTMLSelectElement | null)?.value as
      | 'player'
      | 'monster'
      | undefined) ?? savedExport.skinType
  const skinNameRaw =
    (document.getElementById('exName') as HTMLInputElement | null)?.value ?? savedExport.skinName
  const packageName =
    (document.getElementById('exPackage') as HTMLInputElement | null)?.value.trim() ??
    savedExport.packageName
  const outputDir =
    (document.getElementById('exOut') as HTMLInputElement | null)?.value ??
    cfg.lastExportDir ??
    ''
  const includePaint = (document.getElementById('chkPaintInExport') as HTMLInputElement).checked
  const paintSlots: number[] = []
  const slots = []
  for (const s of texPanel.getSlots()) {
    const path = s.pngPath
    const fileExists = path ? await api.pathExists(path) : false
    slots.push({ ...s, fileExists })
    if (includePaint && paintLayers.hasContent(s.index)) paintSlots.push(s.index)
  }
  return {
    slots,
    meshName: currentMesh.objectName,
    polyFlagNames: currentMesh.polyFlagNames,
    skinType,
    skinNameRaw,
    packageName,
    outputDir,
    gameDir: cfg.gameDir,
    paintIncluded: includePaint,
    paintSlots
  }
}

function renderExportChecks(checks: ExportCheck[]): void {
  lastExportChecks = checks
  const box = document.getElementById('exChecks')
  if (!box) return
  box.innerHTML = ''
  for (const c of checks) {
    const row = document.createElement('div')
    row.className = `check-row level-${c.level}`
    row.innerHTML = `<span class="check-dot"></span><span class="check-msg">${escapeHtml(c.message)}</span>`
    box.appendChild(row)
  }
  const hasError = checks.some((c) => c.level === 'error')
  ;(document.getElementById('exDo') as HTMLButtonElement).disabled = hasError
}

async function refreshExportChecks(): Promise<void> {
  const ctx = await gatherExportCheckContext()
  if (!ctx) {
    renderExportChecks([])
    return
  }
  renderExportChecks(runExportChecks(ctx))
}

async function updateExportSummary(ready: number, total: number): Promise<void> {
  const el = document.getElementById('exportSummary')
  if (!el) return
  const ctx = await gatherExportCheckContext()
  if (!ctx) {
    el.textContent = t('slot.summary', { ready, total })
    return
  }
  const checks = runExportChecks(ctx)
  lastExportChecks = checks
  const warns = checks.filter((c) => c.level === 'warn').length
  const errors = checks.filter((c) => c.level === 'error').length
  el.textContent = t('slot.summaryChecks', { ready, total, warns, errors })
}

function syncSavedExportFromForm(): void {
  savedExport = {
    skinType: (document.getElementById('exType') as HTMLSelectElement).value as
      | 'player'
      | 'monster',
    skinName: (document.getElementById('exName') as HTMLInputElement).value,
    description: (document.getElementById('exDesc') as HTMLInputElement).value,
    packageName: (document.getElementById('exPackage') as HTMLInputElement).value.trim()
  }
  markProjectDirty()
}

function applyTheme(theme: UiTheme, updateBg = true): void {
  document.documentElement.dataset.theme = theme
  const defaults = themeDefaults(theme)
  viewer.setGridColors(defaults.gridCenter, defaults.gridLine)
  if (updateBg && !userPickedBackground) {
    const bgInput = document.getElementById('bgColor') as HTMLInputElement
    bgInput.value = defaults.bg
    viewer.setBackground(defaults.bg)
  }
  const meshInput = document.getElementById('meshDefaultColor') as HTMLInputElement
  meshInput.value = defaults.meshColor
  document.getElementById('meshDefaultColorHex')!.textContent = defaults.meshColor
  viewer.setMeshDefaultColor(defaults.meshColor)
  const uvInput = document.getElementById('uvColor') as HTMLInputElement
  uvInput.value = defaults.uvColor
  texPanel.uvColor = defaults.uvColor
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
let currentProjectPath: string | null = null
let projectDirty = false
let suppressProjectDirty = false
let recentProjects: string[] = []
let savedExport: SkinProjectExport = {
  skinType: 'player',
  skinName: t('export.newSkin'),
  description: '',
  packageName: ''
}
let lastExportChecks: ExportCheck[] = []

function fileBasename(p: string): string {
  return p.replace(/^.*[/\\]/, '') || p
}

function markProjectDirty(): void {
  if (suppressProjectDirty) return
  if (!projectDirty) {
    projectDirty = true
    updateWindowTitle()
  }
}

function updateWindowTitle(): void {
  const name = currentProjectPath ? fileBasename(currentProjectPath) : t('project.untitled')
  document.title = `UnrealSkinEditor - ${name}${projectDirty ? '*' : ''}`
}

function setProjectClean(path: string | null): void {
  currentProjectPath = path
  projectDirty = false
  updateWindowTitle()
}

async function pushRecentProject(filePath: string): Promise<void> {
  const next = [filePath, ...recentProjects.filter((p) => p.toLowerCase() !== filePath.toLowerCase())]
  recentProjects = next.slice(0, 8)
  await api.setConfig({ recentProjects })
  void renderRecentProjectsMenu()
}

async function renderRecentProjectsMenu(): Promise<void> {
  const box = document.getElementById('recentProjectsMenu')
  if (!box) return
  box.innerHTML = ''
  if (recentProjects.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'menu-item disabled'
    empty.textContent = t('project.emptyRecent')
    box.appendChild(empty)
    return
  }
  for (const p of recentProjects) {
    const exists = await api.pathExists(p)
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'menu-item' + (exists ? '' : ' disabled')
    btn.setAttribute('role', 'menuitem')
    btn.title = p
    btn.textContent = exists
      ? fileBasename(p)
      : t('project.notFound', { name: fileBasename(p) })
    btn.disabled = !exists
    if (exists) {
      btn.addEventListener('click', () => {
        void openProjectFromPath(p)
      })
    }
    box.appendChild(btn)
  }
}

function collectSkinProject(): SkinProject | null {
  if (!currentMesh || !currentPackagePath) return null
  const slots: Array<{ index: number; path: string }> = []
  for (const s of texPanel.getSlots()) {
    const path = slotWatchPaths.get(s.index) ?? s.pngPath
    if (path) slots.push({ index: s.index, path })
  }
  const seqSel = document.getElementById('seqSelect') as HTMLSelectElement
  const seqIdx = Number(seqSel.value)
  const sequence =
    currentMesh.sequences[seqIdx]?.name ??
    (seqSel.selectedOptions[0]?.textContent?.split('  [')[0] ?? '')
  return {
    version: 1,
    app: 'UnrealSkinEditor',
    packagePath: currentPackagePath,
    meshName: currentMesh.objectName,
    className: currentMesh.className,
    slots,
    view: {
      lightingMode: getCycleValue<LightingMode>(document.getElementById('lightMode')!),
      texFilter:
        getCycleValue<TexFilter>(document.getElementById('texFilter')!) === 'pixel'
          ? 'pixel'
          : 'soft',
      drawScale: Number((document.getElementById('drawScale') as HTMLInputElement).value) || 1,
      bgColor: (document.getElementById('bgColor') as HTMLInputElement).value,
      sequence,
      speed: Number((document.getElementById('speed') as HTMLInputElement).value) || 1,
      loop: (document.getElementById('chkLoop') as HTMLInputElement).checked,
      viewMode: viewer.getViewMode(),
      markerMode: getCycleValue<MarkerMode>(document.getElementById('markerMode')!),
      markerRadius: Number((document.getElementById('markerRadius') as HTMLInputElement).value) || 3,
      markerColor: (document.getElementById('markerColor') as HTMLInputElement).value,
      meshDefaultColor: (document.getElementById('meshDefaultColor') as HTMLInputElement).value
    },
    export: { ...savedExport }
  }
}

function applyProjectView(view: SkinProject['view']): void {
  setCycleValue(document.getElementById('lightMode')!, view.lightingMode)
  viewer.setLightingMode(view.lightingMode)
  void api.setConfig({ lightingMode: view.lightingMode })

  setCycleValue(document.getElementById('texFilter')!, view.texFilter)
  applyTexFilterFromUi()

  const draw = document.getElementById('drawScale') as HTMLInputElement
  draw.value = String(view.drawScale)
  viewer.setDrawScale(view.drawScale)

  userPickedBackground = true
  const bg = document.getElementById('bgColor') as HTMLInputElement
  bg.value = view.bgColor
  viewer.setBackground(view.bgColor)

  const seqSel = document.getElementById('seqSelect') as HTMLSelectElement
  const seqIdx = currentMesh
    ? currentMesh.sequences.findIndex((s) => s.name === view.sequence)
    : -1
  if (seqIdx >= 0) {
    seqSel.value = String(seqIdx)
    viewer.setSequence(seqIdx)
  }

  const speed = document.getElementById('speed') as HTMLInputElement
  speed.value = String(view.speed)
  viewer.speed = view.speed
  document.getElementById('speedVal')!.textContent = `${Number(view.speed).toFixed(1)}×`

  const loop = document.getElementById('chkLoop') as HTMLInputElement
  loop.checked = view.loop
  viewer.loop = view.loop

  viewer.setViewMode(view.viewMode)
  syncViewModeUi()
  void api.setConfig({ viewMode: view.viewMode as ViewMode })

  setCycleValue(document.getElementById('markerMode')!, view.markerMode)
  viewer.setUvMarkerMode(view.markerMode)
  void api.setConfig({ markerMode: view.markerMode })

  const markerRadius = document.getElementById('markerRadius') as HTMLInputElement
  markerRadius.value = String(view.markerRadius)
  document.getElementById('markerRadiusVal')!.textContent = `${view.markerRadius}%`
  texPanel.markerRadius = view.markerRadius
  viewer.setUvMarkerRadius(view.markerRadius)
  void api.setConfig({ markerRadius: view.markerRadius })

  const markerColor = document.getElementById('markerColor') as HTMLInputElement
  markerColor.value = view.markerColor
  document.getElementById('markerColorHex')!.textContent = view.markerColor
  texPanel.markerColor = view.markerColor
  viewer.setUvMarkerColor(view.markerColor)
  void api.setConfig({ markerColor: view.markerColor })

  const meshColor = document.getElementById('meshDefaultColor') as HTMLInputElement
  meshColor.value = view.meshDefaultColor
  document.getElementById('meshDefaultColorHex')!.textContent = view.meshDefaultColor
  viewer.setMeshDefaultColor(view.meshDefaultColor)
  void api.setConfig({ meshDefaultColor: view.meshDefaultColor })

  updateMarkerTag()
  updateFrameUi()
  texPanel.draw()
}

async function confirmDiscardIfDirty(): Promise<boolean> {
  if (!projectDirty) return true
  return window.confirm(t('project.discardConfirm'))
}

async function saveProject(asNew: boolean): Promise<void> {
  const data = collectSkinProject()
  if (!data) {
    log(t('project.noMesh'), 'warn')
    return
  }
  let path = currentProjectPath
  if (asNew || !path) {
    const def =
      savedExport.skinName || data.meshName
        ? `${sanitizeSkinName(savedExport.skinName || data.meshName)}.usproj`
        : 'skin.usproj'
    path = await api.chooseSaveProject(def)
    if (!path) return
  }
  await api.writeProject(path, data)
  setProjectClean(path)
  await pushRecentProject(path)
  log(t('project.saved', { path }), 'ok')
}

async function openProjectAt(filePath: string): Promise<void> {
  try {
    const data = await api.readProject(filePath)
    suppressProjectDirty = true
    await selectMesh(data.packagePath, data.meshName, data.className)
    if (!currentMesh || currentMesh.objectName !== data.meshName) {
      throw new Error(t('project.loadMeshFailed'))
    }
    for (const slot of data.slots) {
      const ok = await api.pathExists(slot.path)
      if (!ok) {
        log(t('slot.fileMissing', { slot: slot.index, path: slot.path }), 'warn')
        continue
      }
      await loadTextureForSlot(slot.index, slot.path)
    }
    applyProjectView(data.view)
    savedExport = { ...data.export }
    setProjectClean(filePath)
    await pushRecentProject(filePath)
    log(t('project.opened', { path: filePath }), 'ok')
  } catch (err) {
    log(err instanceof Error ? err.message : String(err), 'err')
  } finally {
    suppressProjectDirty = false
    updateWindowTitle()
  }
}

async function openProjectFromPath(filePath: string): Promise<void> {
  if (!(await confirmDiscardIfDirty())) return
  await openProjectAt(filePath)
}

async function openProjectDialog(): Promise<void> {
  if (!(await confirmDiscardIfDirty())) return
  const path = await api.chooseOpenProject()
  if (!path) return
  await openProjectAt(path)
}

texPanel.onUvHover = (uv) => viewer.setUvMarker('hover', texPanel.selectedSlot, uv)
texPanel.onUvPin = (uv) => viewer.setUvMarker('pin', texPanel.selectedSlot, uv)
texPanel.onSlotChange = () => {
  viewer.setUvMarker('hover', texPanel.selectedSlot, null)
  viewer.setUvMarker('pin', texPanel.selectedSlot, null)
  syncOriginalButtons()
  refreshUvTemplateBgOptions()
  updateStatusBar()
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
  recentProjects = cfg.recentProjects ?? []
  void renderRecentProjectsMenu()
  updateWindowTitle()
  applyLayout(cfg.layout)
  setCycleValue(document.getElementById('lightMode')!, cfg.lightingMode)
  viewer.setLightingMode(cfg.lightingMode)
  const themeSel = document.getElementById('themeSelect') as HTMLSelectElement
  themeSel.value = cfg.uiTheme
  applyTheme(cfg.uiTheme)
  initLanguageMenu(cfg.language)
  const markerInput = document.getElementById('markerColor') as HTMLInputElement
  markerInput.value = cfg.markerColor
  document.getElementById('markerColorHex')!.textContent = cfg.markerColor
  texPanel.markerColor = cfg.markerColor
  viewer.setUvMarkerColor(cfg.markerColor)
  const meshColorInput = document.getElementById('meshDefaultColor') as HTMLInputElement
  meshColorInput.value = cfg.meshDefaultColor
  document.getElementById('meshDefaultColorHex')!.textContent = cfg.meshDefaultColor
  viewer.setMeshDefaultColor(cfg.meshDefaultColor)
  setCycleValue(document.getElementById('markerMode')!, cfg.markerMode)
  viewer.setUvMarkerMode(cfg.markerMode)
  const radiusInput = document.getElementById('markerRadius') as HTMLInputElement
  radiusInput.value = String(cfg.markerRadius)
  document.getElementById('markerRadiusVal')!.textContent = `${cfg.markerRadius}%`
  texPanel.markerRadius = cfg.markerRadius
  viewer.setUvMarkerRadius(cfg.markerRadius)
  viewer.setViewMode(cfg.viewMode)
  syncViewModeUi()
  updateMarkerTag()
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
  let pkgShown = 0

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
    pkgShown++

    const el = document.createElement('div')
    const forceOpen = q.length > 0
    const isOpen = forceOpen || openPackages.has(pkg.packagePath)
    el.className = 'pkg' + (isOpen ? ' open' : '')

    const head = document.createElement('div')
    head.className = 'pkg-head' + (pkg.error ? ' error' : '')
    head.tabIndex = 0
    head.innerHTML = `<span>${escapeHtml(pkg.packageFile)}</span><span>${
      pkg.error
        ? t('package.error')
        : t('package.meshCount', {
            count: `${meshes.length}${q ? ` / ${pkg.meshCount}` : ''}`
          })
    }${pkg.skeletalSkipped ? t('package.skeletalSkipped', { count: pkg.skeletalSkipped }) : ''}</span>`

    const body = document.createElement('div')
    body.className = 'pkg-body'
    if (pkg.error) {
      body.textContent = pkg.error
    } else {
      for (const m of meshes) {
        const item = document.createElement('div')
        const key = meshKey(pkg.packagePath, m.objectName)
        item.className = 'mesh-item' + (key === activeMeshKey ? ' active' : '')
        item.tabIndex = 0
        item.innerHTML = `${icon('box')} ${highlightMatch(m.objectName, q)} <span class="mesh-class">(${escapeHtml(m.className)})</span>`
        const activate = (): void => {
          void selectMesh(pkg.packagePath, m.objectName, m.className)
        }
        item.addEventListener('click', activate)
        item.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            activate()
          }
        })
        body.appendChild(item)
      }
    }

    const togglePkg = (): void => {
      if (forceOpen) return
      if (openPackages.has(pkg.packagePath)) openPackages.delete(pkg.packagePath)
      else openPackages.add(pkg.packagePath)
      el.classList.toggle('open')
    }
    head.addEventListener('click', togglePkg)
    head.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        togglePkg()
      }
    })
    el.appendChild(head)
    el.appendChild(body)
    packageList.appendChild(el)
  }

  document.getElementById('browserCount')!.textContent =
    packages.length === 0
      ? ''
      : t('package.summary', { packages: pkgShown, meshes: q ? matchCount : total })

  if (q) {
    meshSearchCount.textContent =
      matchCount === 0
        ? t('package.noResults')
        : t('package.searchResults', { matches: matchCount, total })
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
    clearPaintForMesh()
    viewer.setUvMarker('hover', texPanel.selectedSlot, null)
    viewer.setUvMarker('pin', texPanel.selectedSlot, null)
    texPanel.clearPin()
    setPaintTool('none')
    setCompareActive(false)
    texWarn.textContent = ''
    activeMeshKey = meshKey(packagePath, objectName)
    renderPackages()
    log(t('mesh.loading', { name: objectName, path: packagePath }))
    const buf = await getPackageBuffer(packagePath)
    const mesh = await loadMeshFromPackageBuffer(buf, packagePath, objectName, className)
    currentMesh = mesh
    currentPackagePath = packagePath
    const info = resolvePlayerMeshInfo(mesh.objectName)
    if (!suppressProjectDirty) {
      savedExport = {
        skinType: info.isPlayer ? 'player' : 'monster',
        skinName: savedExport.skinName || t('export.newSkin'),
        description: savedExport.description,
        packageName: info.package
      }
      markProjectDirty()
    }
    viewer.setMesh(mesh)
    texPanel.setMesh(mesh)
    const chkOrig = document.getElementById('chkShowOriginals') as HTMLInputElement
    chkOrig.checked = true
    texPanel.setGlobalOriginalsHidden(false)
    viewer.setAllOriginalsHidden(false)
    refreshSlotsUi()
    fillSequences(mesh)
    btnExport.disabled = false
    syncExportButtons()
    const pkgFile = packagePath.replace(/^.*[/\\]/, '')
    document.getElementById('crumb')!.innerHTML =
      `${escapeHtml(pkgFile)} › <strong>${escapeHtml(mesh.objectName)}</strong> ${escapeHtml(className)}`
    document.getElementById('tagMesh')!.textContent = mesh.objectName
    document.getElementById('meshInfo')!.textContent = t('mesh.stats', {
      verts: mesh.frameVerts,
      tris: mesh.triangles.length
    })
    document.getElementById('tagUv')!.textContent = `${mesh.triangles.length} tris`
    updateStatusBar()
    {
      const d = viewer.getDiagnostics()
      const [bw, bh, bd] = d.bbox
      const [cw, ch] = d.canvas
      const diag = t('viewer.diagnostics', {
        groups: d.groups,
        bbox: `${bw.toFixed(1)}x${bh.toFixed(1)}x${bd.toFixed(1)}`,
        canvas: `${cw}x${ch}`
      })
      const bad =
        d.groups === 0 ||
        cw === 0 ||
        ch === 0 ||
        !Number.isFinite(bw) ||
        !Number.isFinite(bh) ||
        !Number.isFinite(bd)
      log(diag, bad ? 'warn' : undefined)
    }
    log(t('mesh.logStats', {
      name: mesh.objectName,
      verts: mesh.frameVerts,
      frames: mesh.animFrames,
      tris: mesh.triangles.length,
      seqs: mesh.sequences.length
    }), 'ok')
    if (mesh.geometrySource.note) {
      log(t('mesh.geometryWarning', { note: mesh.geometrySource.note }), 'warn')
    }
    const gen = meshGeneration
    const originals = await resolveSlotTextures(mesh, packagePath, {
      loadReader: async (p) => {
        const b = await getPackageBuffer(p)
        return UnrealPackageReader.load(b)
      },
      findPackage: (name) => api.findPackage(name),
      log: (msg, cls) => log(msg, cls)
    })
    if (gen !== meshGeneration) return
    for (const [slot, tex] of originals) {
      viewer.setSlotOriginalTexture(slot, tex.canvas)
      texPanel.setSlotOriginal(slot, tex.canvas, {
        name: tex.name,
        format: tex.format
      })
    }
    refreshSlotsUi()
  } catch (err) {
    log(err instanceof Error ? err.message : String(err), 'err')
  }
}

function fillSequences(mesh: MeshData): void {
  const sel = document.getElementById('seqSelect') as HTMLSelectElement
  viewer.setSequence(fillSequenceSelect(sel, mesh))
  updateFrameUi()
}

function updateFrameUi(): void {
  const total = viewer.sequenceFrameCount()
  const local = viewer.sequenceLocalFrame()
  const slider = document.getElementById('frameSlider') as HTMLInputElement
  slider.max = String(Math.max(0, total - 1))
  slider.value = String(local)
  document.getElementById('frameLabel')!.textContent = `${local} / ${Math.max(0, total - 1)}`
  const ab = document.querySelector('.ab-range') as HTMLElement
  const range = viewer.getLoopRange()
  if (
    range.a != null &&
    range.b != null &&
    range.a <= range.b &&
    total > 0
  ) {
    ab.hidden = false
    ab.style.left = `${(range.a / total) * 100}%`
    ab.style.width = `${((range.b - range.a + 1) / total) * 100}%`
  } else {
    ab.hidden = true
  }
  const slot = texPanel.selectedSlot
  document.getElementById('vpInfo')!.textContent =
    currentMesh
      ? t('viewer.info', { slot, frame: local, total: Math.max(0, total - 1) })
      : '-'
}

function refreshSlotsUi(): void {
  slotList.innerHTML = ''
  const warns: string[] = []
  const slots = texPanel.getSlots()
  let ready = 0
  for (const slot of slots) {
    if (slot.pngPath && slot.image) ready++
    const el = document.createElement('div')
    el.className = 'slot-item' + (slot.index === texPanel.selectedSlot ? ' active' : '')
    const origVisible = texPanel.isOriginalVisible(slot.index)
    const hasUser = !!(slot.pngPath || slot.image)
    const size =
      hasUser && slot.width > 0
        ? `${slot.width}×${slot.height}`
        : origVisible && slot.original
          ? `${slot.original.width}×${slot.original.height}`
          : t('slot.none')
    const dotCls = slot.error
      ? 'err'
      : hasUser || origVisible
        ? 'ok'
        : ''
    let path = slot.pngPath ?? t('slot.dropOrLoad')
    if (!hasUser && slot.original) {
      path = origVisible
        ? t('slot.original', {
            name: slot.original.name,
            format: slot.original.format,
            width: slot.original.width,
            height: slot.original.height
          })
        : t('slot.originalHidden', { name: slot.original.name })
    }
    el.innerHTML = `<span class="slot-dot ${dotCls}"></span><div class="slot-main"><div class="slot-line1">${t('slot.status', { slot: slot.index })} · ${escapeHtml(slot.defaultName ?? `(${t('slot.none')})`)} · ${size}</div><div class="slot-line2">${escapeHtml(path)}${slot.error ? ` · ${escapeHtml(slot.error)}` : ''}</div></div><span class="slot-time">${slot.lastReload ? escapeHtml(slot.lastReload) : ''}</span>`

    const act = slotActionButton(slot.index, hasUser, !!slot.original, origVisible)
    if (act) el.appendChild(act)

    el.addEventListener('click', () => {
      texPanel.selectSlot(slot.index)
      refreshSlotsUi()
    })
    slotList.appendChild(el)

    if (
      slot.width > 0 &&
      (slot.width !== slot.height || !isPowerOfTwo(slot.width) || !isPowerOfTwo(slot.height))
    ) {
      warns.push(t('slot.sizeWarning', { slot: slot.index }))
    }
    if (slot.sizeChangeWarn) warns.push(slot.sizeChangeWarn)
  }
  checkMaskedAlpha(warns)
  texWarn.textContent = warns.join(' ')
  document.getElementById('tagTex')!.textContent = t('slot.count', { count: slots.length })
  document.getElementById('tagExport')!.textContent = t('slot.ready', {
    ready,
    total: slots.length
  })
  void updateExportSummary(ready, slots.length)
  syncOriginalButtons()
  syncCompareButton()
  refreshUvTemplateBgOptions()
  updateFrameUi()
  updateStatusBar()
  for (const s of slots) {
    if (paintLayers.getCanvas(s.index)) syncPaintSlot(s.index)
  }
}

function slotActionButton(
  slotIndex: number,
  hasUser: boolean,
  hasOriginal: boolean,
  origVisible: boolean
): HTMLButtonElement | null {
  if (!hasUser && !hasOriginal) return null
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'ib slot-act'
  if (hasUser) {
    btn.title = t('slot.removeUser')
    btn.innerHTML = icon('close')
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      void clearSlotUser(slotIndex)
    })
  } else if (origVisible) {
    btn.title = t('slot.hideOriginal')
    btn.innerHTML = icon('close')
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      texPanel.setSlotOriginalHidden(slotIndex, true)
      viewer.setSlotOriginalHidden(slotIndex, true)
      syncPaintSlot(slotIndex)
      refreshSlotsUi()
    })
  } else {
    btn.title = t('slot.showOriginal')
    btn.innerHTML = icon('restore')
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const chk = document.getElementById('chkShowOriginals') as HTMLInputElement
      if (!chk.checked) {
        chk.checked = true
        texPanel.setGlobalOriginalsHidden(false)
        viewer.setAllOriginalsHidden(false)
      }
      texPanel.setSlotOriginalHidden(slotIndex, false)
      viewer.setSlotOriginalHidden(slotIndex, false)
      syncPaintSlot(slotIndex)
      refreshSlotsUi()
    })
  }
  return btn
}

async function clearSlotUser(slot: number): Promise<void> {
  slotLoadTokens.set(slot, (slotLoadTokens.get(slot) ?? 0) + 1)
  await api.stopWatcher(slot)
  slotWatchPaths.delete(slot)
  viewer.clearSlotTexture(slot)
  texPanel.clearSlotUserTexture(slot)
  syncPaintSlot(slot)
  refreshSlotsUi()
  markProjectDirty()
}

function syncOriginalButtons(): void {
  const has = texPanel.hasOriginal()
  ;(document.getElementById('btnExportOriginal') as HTMLButtonElement).disabled = !has
  ;(document.getElementById('btnUseOriginalAsBase') as HTMLButtonElement).disabled = !has
}

function refreshUvTemplateBgOptions(): void {
  const sel = document.getElementById('uvTemplateBg') as HTMLSelectElement
  const slot = texPanel.getSlots().find((s) => s.index === texPanel.selectedSlot)
  const optOriginal = sel.querySelector('option[value="original"]') as HTMLOptionElement
  const optUser = sel.querySelector('option[value="user"]') as HTMLOptionElement
  optOriginal.disabled = !slot?.original
  optUser.disabled = !slot?.image
  if (sel.value === 'original' && optOriginal.disabled) sel.value = slot?.image ? 'user' : 'none'
  if (sel.value === 'user' && optUser.disabled) sel.value = slot?.original ? 'original' : 'none'
}

async function exportOriginalPng(thenLoad: boolean): Promise<void> {
  const slot = texPanel.getSlots().find((s) => s.index === texPanel.selectedSlot)
  if (!slot?.original) return
  const defaultName = `${slot.original.name || `slot${slot.index}`}.png`
  const path = await api.savePngPath(defaultName)
  if (!path) return
  const buf = await texPanel.imageToPngBuffer(slot.original.image)
  await api.writeFile(path, buf)
  log(t('slot.originalExported', { path }), 'ok')
  if (thenLoad) await loadTextureForSlot(slot.index, path)
}

function checkMaskedAlpha(warns: string[]): void {
  if (!currentMesh) return
  const hasMasked = currentMesh.polyFlagNames.some((names) =>
    names.some((n) => n === 'PF_Masked' || n === 'Masked')
  )
  if (!hasMasked) return
  for (const slot of texPanel.getSlots()) {
    if (slot.image && slot.hasAlpha === false) {
      warns.push(t('slot.maskedNoAlpha', { slot: slot.index }))
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function loadDiscarded(): boolean {
  log(t('slot.dropDiscarded'), 'warn')
  return true
}

async function loadTextureForSlot(slot: number, filePath: string): Promise<void> {
  const gen = meshGeneration
  const token = (slotLoadTokens.get(slot) ?? 0) + 1
  slotLoadTokens.set(slot, token)
  const delays = [0, 150, 300, 600]
  let lastErr: unknown = null

  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt] > 0) await sleep(delays[attempt])
    if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) {
      loadDiscarded()
      return
    }
    try {
      const buf = await api.readFile(filePath)
      if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) {
        loadDiscarded()
        return
      }
      const state = await texPanel.setPng(slot, filePath, buf)
      if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) {
        loadDiscarded()
        return
      }
      if (state.image) viewer.setSlotTexture(slot, state.image)
      syncPaintSlot(slot)
      const pathChanged = slotWatchPaths.get(slot) !== filePath
      slotWatchPaths.set(slot, filePath)
      if (pathChanged) {
        await api.startWatcher(slot, filePath)
        if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) {
          await api.stopWatcher(slot)
          loadDiscarded()
          return
        }
      }
      refreshSlotsUi()
      markProjectDirty()
      log(t('slot.textureLoaded', {
        slot,
        path: filePath,
        width: state.width,
        height: state.height
      }), 'ok')
      return
    } catch (err) {
      lastErr = err
    }
  }

  if (gen !== meshGeneration || slotLoadTokens.get(slot) !== token) {
    loadDiscarded()
    return
  }
  texPanel.markReloadError(slot, lastErr instanceof Error ? lastErr.message : String(lastErr))
  log(lastErr instanceof Error ? lastErr.message : String(lastErr), 'err')
  refreshSlotsUi()
}

texPanel.onDropTexture = (slot, filePath, _fileCount) => {
  void loadTextureForSlot(slot, filePath)
}
texPanel.onDropUnsupported = (fileName) => {
  texWarn.textContent = t('slot.unsupported', { file: fileName })
}

viewer.onFrame = () => updateFrameUi()
viewer.onShaderFailure = (msg) => log(msg, 'err')

api.onWatcherEvent((ev) => {
  const watched = slotWatchPaths.get(ev.slot)
  if (!watched || watched !== ev.path) return
  if (ev.kind === 'unlink') {
    log(t('log.watcherMissing', { slot: ev.slot, path: ev.path }), 'warn')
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
  document.getElementById('markerColorHex')!.textContent = hex
  texPanel.draw()
  markProjectDirty()
})
document.getElementById('markerColor')!.addEventListener('change', async (e) => {
  await api.setConfig({ markerColor: (e.target as HTMLInputElement).value })
})
document.getElementById('markerMode')!.addEventListener('change', async (e) => {
  const mode = getCycleValue<MarkerMode>(e.currentTarget as HTMLElement)
  viewer.setUvMarkerMode(mode)
  updateMarkerTag()
  markProjectDirty()
  await api.setConfig({ markerMode: mode })
})
document.getElementById('markerRadius')!.addEventListener('input', (e) => {
  const percent = Number((e.target as HTMLInputElement).value)
  document.getElementById('markerRadiusVal')!.textContent = `${percent}%`
  texPanel.markerRadius = percent
  viewer.setUvMarkerRadius(percent)
  updateMarkerTag()
  texPanel.draw()
  markProjectDirty()
})
document.getElementById('markerRadius')!.addEventListener('change', async (e) => {
  await api.setConfig({ markerRadius: Number((e.target as HTMLInputElement).value) })
})
document.getElementById('meshDefaultColor')!.addEventListener('input', (e) => {
  const hex = (e.target as HTMLInputElement).value
  viewer.setMeshDefaultColor(hex)
  document.getElementById('meshDefaultColorHex')!.textContent = hex
  markProjectDirty()
})
document.getElementById('meshDefaultColor')!.addEventListener('change', async (e) => {
  await api.setConfig({ meshDefaultColor: (e.target as HTMLInputElement).value })
})

window.addEventListener('dragenter', (e) => e.preventDefault())
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('dragleave', (e) => e.preventDefault())
window.addEventListener('drop', (e) => e.preventDefault())

document.getElementById('btnGameDir')!.addEventListener('click', async () => {
  const dir = await api.chooseGameDir()
  if (dir) {
    await refreshConfig()
    log(t('log.gameDir', { path: dir }))
  }
})

document.getElementById('btnScan')!.addEventListener('click', async () => {
  const off = api.onScanProgress((p) => {
    scanProgress.textContent = t('log.scanProgress', {
      done: p.done,
      total: p.total,
      current: p.current
    })
  })
  try {
    log(t('log.scanning'))
    packages = await api.scanSystemPackages()
    renderPackages()
    const ok = packages.filter((p) => !p.error)
    log(t('log.scanDone', { count: ok.length }), 'ok')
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

document.getElementById('btnReset')!.addEventListener('click', () => viewer.resetView())
document.getElementById('btnAutoRot')!.addEventListener('click', () => {
  viewer.autoRotate = !viewer.autoRotate
  document.getElementById('btnAutoRot')!.classList.toggle('on', viewer.autoRotate)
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
  markProjectDirty()
})
document.getElementById('themeSelect')!.addEventListener('change', async (e) => {
  const theme = (e.target as HTMLSelectElement).value as UiTheme
  applyTheme(theme)
  const meshColor = themeDefaults(theme).meshColor
  await api.setConfig({ uiTheme: theme, meshDefaultColor: meshColor })
})
document.getElementById('lightMode')!.addEventListener('change', async (e) => {
  const mode = getCycleValue<LightingMode>(e.currentTarget as HTMLElement)
  viewer.setLightingMode(mode)
  markProjectDirty()
  await api.setConfig({ lightingMode: mode })
})
document.getElementById('texFilter')!.addEventListener('change', () => {
  applyTexFilterFromUi()
  markProjectDirty()
})
document.getElementById('drawScale')!.addEventListener('change', (e) => {
  viewer.setDrawScale(Number((e.target as HTMLInputElement).value) || 1)
  markProjectDirty()
})

document.getElementById('seqSelect')!.addEventListener('change', (e) => {
  viewer.setSequence(Number((e.target as HTMLSelectElement).value))
  updateFrameUi()
  markProjectDirty()
})
document.getElementById('btnPlay')!.addEventListener('click', () => togglePlay())
document.getElementById('btnStepBack')!.addEventListener('click', () => stepAnim(-1))
document.getElementById('btnStepFwd')!.addEventListener('click', () => stepAnim(1))
document.getElementById('btnMarkA')!.addEventListener('click', () => markLoopEnd('a'))
document.getElementById('btnMarkB')!.addEventListener('click', () => markLoopEnd('b'))
document.getElementById('btnClearAB')!.addEventListener('click', () => clearLoopRange())
document.getElementById('btnViewMode')!.addEventListener('click', () => {
  void toggleViewMode()
})
document.getElementById('btnCompare')!.addEventListener('click', () => {
  if (!canCompare()) return
  setCompareActive(!viewer.getCompareActive())
})
document.getElementById('btnBrush')!.addEventListener('click', () => {
  setPaintTool(paintTool === 'brush' ? 'none' : 'brush')
})
document.getElementById('btnEraser')!.addEventListener('click', () => {
  setPaintTool(paintTool === 'eraser' ? 'none' : 'eraser')
})
document.getElementById('paintSize')!.addEventListener('input', (e) => {
  document.getElementById('paintSizeVal')!.textContent = String(
    (e.target as HTMLInputElement).value
  )
  syncPaintCursor()
})
document.getElementById('paintSize')!.addEventListener('change', (e) => {
  ;(e.target as HTMLInputElement).blur()
})
document.getElementById('paintOpacity')!.addEventListener('input', (e) => {
  document.getElementById('paintOpacityVal')!.textContent = Number(
    (e.target as HTMLInputElement).value
  ).toFixed(2)
})
document.getElementById('paintOpacity')!.addEventListener('change', (e) => {
  ;(e.target as HTMLInputElement).blur()
})
document.getElementById('paintColor')!.addEventListener('input', () => syncPaintCursor())
document.getElementById('paintColor')!.addEventListener('change', (e) => {
  ;(e.target as HTMLInputElement).blur()
})
document.getElementById('paintShape')!.addEventListener('change', () => {
  syncPaintCursor()
  ;(document.getElementById('paintShape') as HTMLSelectElement).blur()
})
document.getElementById('chkUvFollow')!.addEventListener('change', (e) => {
  texPanel.followMode = (e.target as HTMLInputElement).checked
})
document.getElementById('btnPaintUndo')!.addEventListener('click', () => doPaintUndo())
document.getElementById('btnPaintClear')!.addEventListener('click', () => {
  const slot = texPanel.selectedSlot
  const { w, h } = paintLayerSize(slot)
  paintLayers.ensure(slot, w, h)
  paintLayers.clearSlot(slot)
  publisher.clearPaint(slot)
  viewer.setSlotPaintTexture(slot, paintLayers.getTexture(slot))
  texPanel.requestDraw()
})
document.getElementById('btnPaintExport')!.addEventListener('click', async () => {
  const slot = texPanel.selectedSlot
  const canvas = paintLayers.getCanvas(slot)
  if (!canvas || !paintLayers.hasContent(slot)) {
    log(t('paint.empty'), 'warn')
    return
  }
  const path = await api.savePngPath(`paint_slot${slot}.png`)
  if (!path) return
  const buf = await texPanel.imageToPngBuffer(canvas)
  await api.writeFile(path, buf)
  log(t('paint.exported', { path }), 'ok')
})

bindCompareDivider({
  divider: document.querySelector('.vp-compare-divider') as HTMLElement,
  area: document.querySelector('.viewport-wrap') as HTMLElement,
  isActive: () => viewer.getCompareActive(),
  onSplit: (split) => {
    compareSplit = split
    viewer.compareSplit = compareSplit
    texPanel.compareSplit = compareSplit
    syncCompareDivider()
    texPanel.requestDraw()
  }
})
document.getElementById('speed')!.addEventListener('input', (e) => {
  const v = Number((e.target as HTMLInputElement).value)
  viewer.speed = v
  document.getElementById('speedVal')!.textContent = `${v.toFixed(1)}×`
  markProjectDirty()
})
document.getElementById('speed')!.addEventListener('dblclick', () => {
  const speed = document.getElementById('speed') as HTMLInputElement
  speed.value = '1'
  viewer.speed = 1
  document.getElementById('speedVal')!.textContent = '1.0×'
  markProjectDirty()
})
document.getElementById('chkLoop')!.addEventListener('change', (e) => {
  viewer.loop = (e.target as HTMLInputElement).checked
  markProjectDirty()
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
document.getElementById('btnExportOriginal')!.addEventListener('click', () => {
  void exportOriginalPng(false)
})
document.getElementById('btnUseOriginalAsBase')!.addEventListener('click', () => {
  void exportOriginalPng(true)
})
document.getElementById('chkShowOriginals')!.addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked
  texPanel.setGlobalOriginalsHidden(!on)
  viewer.setAllOriginalsHidden(!on)
  for (const s of texPanel.getSlots()) syncPaintSlot(s.index)
  refreshSlotsUi()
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
    refreshUvTemplateBgOptions()
    const bgMode = (document.getElementById('uvTemplateBg') as HTMLSelectElement).value
    const slot = texPanel.getSlots().find((s) => s.index === texPanel.selectedSlot)
    let background: CanvasImageSource | undefined
    let bgWidth: number | undefined
    let bgHeight: number | undefined
    let bgSuffix = ''
    if (bgMode === 'user' && slot?.image) {
      background = slot.image
      bgWidth = slot.width || undefined
      bgHeight = slot.height || undefined
      bgSuffix = '_bg'
    } else if (
      bgMode === 'original' &&
      slot?.original &&
      texPanel.isOriginalVisible(slot.index)
    ) {
      background = slot.original.image
      bgWidth = slot.original.width
      bgHeight = slot.original.height
      bgSuffix = '_bg'
    }
    const blob = await texPanel.exportUvTemplate(size, { background, bgWidth, bgHeight })
    const path = await api.saveUvTemplatePath(
      `uv_slot${texPanel.selectedSlot}_${size}${bgSuffix}.png`
    )
    if (!path) return
    const buf = await blob.arrayBuffer()
    await api.writeFile(path, buf)
    log(t('uv.saved', { path }), 'ok')
  } catch (err) {
    log(err instanceof Error ? err.message : String(err), 'err')
  }
})

window.addEventListener(
  'keydown',
  (e) => {
    if ((e.ctrlKey || e.metaKey) && !isExportModalOpen()) {
      const key = e.key.toLowerCase()
      if (key === 'o') {
        e.preventDefault()
        void openProjectDialog()
        return
      }
      if (key === 's') {
        e.preventDefault()
        void saveProject(e.shiftKey)
        return
      }
    }
    if (e.key === 'F9') {
      if (isTypingTarget(e.target)) return
      e.preventDefault()
      openCaptureModal()
      return
    }
    if (isTypingTarget(e.target)) return
    if (e.code === 'Space' || e.key === ' ') {
      if (e.repeat || hasModifier(e) || isCycleControl(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      togglePlay()
      return
    }
    if (e.key === 'Escape') {
      texPanel.clearPin()
      setPaintTool('none')
      return
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault()
      doPaintRedo()
      return
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault()
      if (e.shiftKey) doPaintRedo()
      else doPaintUndo()
      return
    }
    if (e.key === 'r' || e.key === 'R') {
      if (hasModifier(e)) return
      viewer.resetView()
      return
    }
    if (hasModifier(e) || e.repeat) return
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
    if (e.key === 'v' || e.key === 'V') {
      e.preventDefault()
      void toggleViewMode()
      return
    }
    if (e.key === 'c' || e.key === 'C') {
      e.preventDefault()
      if (!canCompare()) return
      setCompareActive(!viewer.getCompareActive())
      return
    }
    if (e.key === 'g' || e.key === 'G') {
      e.preventDefault()
      const chk = document.getElementById('chkUvFollow') as HTMLInputElement
      chk.checked = !chk.checked
      texPanel.followMode = chk.checked
      return
    }
    if (e.key === 'b' || e.key === 'B') {
      e.preventDefault()
      if (e.shiftKey) setPaintTool(paintTool === 'eraser' ? 'none' : 'eraser')
      else setPaintTool(paintTool === 'brush' ? 'none' : 'brush')
    }
  },
  { capture: true }
)
window.addEventListener('resize', () => {
  viewer.resize()
  texPanel.resize()
})

const exportModal = document.getElementById('exportModal')!
const captureModal = document.getElementById('captureModal')!
const gifModal = document.getElementById('gifModal')!

function isExportModalOpen(): boolean {
  return !exportModal.classList.contains('hidden')
}

function stampNow(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function safeMeshFileName(): string {
  const n = currentMesh?.objectName ?? 'mesh'
  return n.replace(/[^A-Za-z0-9_-]+/g, '_') || 'mesh'
}

function canvasToPngBuffer(canvas: HTMLCanvasElement): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error(t('error.pngEncode')))
        return
      }
      void blob.arrayBuffer().then(resolve, reject)
    }, 'image/png')
  })
}

function resolveCaptureSize(): { width: number; height: number } {
  const mode = (document.getElementById('capSize') as HTMLSelectElement).value
  const vp = viewer.getViewportSize()
  if (mode === 'vp2') return { width: vp.width * 2, height: vp.height * 2 }
  if (mode === '1024') return { width: 1024, height: 1024 }
  if (mode === '2048') return { width: 2048, height: 2048 }
  return { width: vp.width, height: vp.height }
}

function openCaptureModal(): void {
  if (!currentMesh) return
  ;(document.getElementById('capError') as HTMLElement).textContent = ''
  captureModal.classList.remove('hidden')
}

function openGifModal(): void {
  if (!currentMesh) return
  gifAbort = false
  ;(document.getElementById('gifError') as HTMLElement).textContent = ''
  document.getElementById('gifProgressFill')!.style.width = '0%'
  document.getElementById('gifProgressLabel')!.textContent = '0 / 0'
  ;(document.getElementById('gifDo') as HTMLButtonElement).disabled = false
  gifModal.classList.remove('hidden')
}

btnScreenshot.addEventListener('click', () => openCaptureModal())
btnTurntable.addEventListener('click', () => openGifModal())

document.getElementById('capCancel')!.addEventListener('click', () => {
  captureModal.classList.add('hidden')
})
document.getElementById('capDo')!.addEventListener('click', async () => {
  const errEl = document.getElementById('capError')!
  errEl.textContent = ''
  if (!currentMesh) return
  try {
    const size = resolveCaptureSize()
    const transparent =
      (document.getElementById('capBg') as HTMLSelectElement).value === 'transparent'
    const showGrid = (document.getElementById('capGrid') as HTMLInputElement).checked
    const canvas = viewer.renderToCanvas({
      width: size.width,
      height: size.height,
      transparent,
      showGrid
    })
    const defaultName = `${safeMeshFileName()}_${stampNow()}.png`
    const path = await api.savePngPath(defaultName)
    if (!path) return
    const buf = await canvasToPngBuffer(canvas)
    await api.writeFile(path, buf)
    captureModal.classList.add('hidden')
    log(t('log.pngSaved', {
      path,
      width: size.width,
      height: size.height
    }), 'ok')
  } catch (err) {
    errEl.textContent = err instanceof Error ? err.message : String(err)
  }
})

document.getElementById('gifCancel')!.addEventListener('click', () => {
  if (!(document.getElementById('gifDo') as HTMLButtonElement).disabled) {
    gifModal.classList.add('hidden')
    return
  }
  gifAbort = true
})

document.getElementById('gifDo')!.addEventListener('click', async () => {
  const errEl = document.getElementById('gifError')!
  errEl.textContent = ''
  if (!currentMesh) return
  const size = Number((document.getElementById('gifSize') as HTMLSelectElement).value)
  const frames = Number((document.getElementById('gifFrames') as HTMLSelectElement).value)
  const fps = Number((document.getElementById('gifFps') as HTMLSelectElement).value)
  const animMode = (document.getElementById('gifAnim') as HTMLSelectElement).value
  const doBtn = document.getElementById('gifDo') as HTMLButtonElement
  const fill = document.getElementById('gifProgressFill')!
  const label = document.getElementById('gifProgressLabel')!
  gifAbort = false
  doBtn.disabled = true
  const snap = viewer.snapshotAnimState()
  viewer.playing = false
  viewer.autoRotate = false
  document.getElementById('btnAutoRot')!.classList.toggle('on', false)
  setPlayState(false)
  try {
    gifRecording = true
    btnTurntable.disabled = true
    btnTurntable.classList.add('recording')
    btnTurntable.innerHTML = icon('stop')
    const gif = GIFEncoder()
    const delay = Math.round(1000 / fps)
    const rot0 = snap.rotY
    const rate = viewer.getAnimRate()
    let seqT = snap.sequenceTime
    for (let i = 0; i < frames; i++) {
      if (gifAbort) throw new Error(t('error.canceled'))
      viewer.setRootRotationY(rot0 + (Math.PI * 2 * i) / frames)
      if (animMode === 'anim') {
        seqT += rate / fps
        viewer.setSequenceTime(seqT)
      }
      const frameCanvas = viewer.renderToCanvas({
        width: size,
        height: size,
        transparent: false,
        showGrid: false
      })
      const ctx = frameCanvas.getContext('2d')!
      const imageData = ctx.getImageData(0, 0, size, size)
      const rgba = imageData.data
      const palette = quantize(rgba, 256)
      const index = applyPalette(rgba, palette)
      gif.writeFrame(index, size, size, {
        palette,
        delay,
        repeat: i === 0 ? 0 : undefined
      })
      fill.style.width = `${((i + 1) / frames) * 100}%`
      label.textContent = `${i + 1} / ${frames}`
      await new Promise<void>((r) => requestAnimationFrame(() => r()))
    }
    gif.finish()
    const bytes = gif.bytes()
    const defaultName = `${safeMeshFileName()}_turntable.gif`
    const path = await api.saveFilePath({
      defaultName,
      title: t('dialog.saveGif'),
      filters: [{ name: 'GIF', extensions: ['gif'] }]
    })
    if (!path) return
    await api.writeFile(path, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
    gifModal.classList.add('hidden')
    const kb = Math.round(bytes.byteLength / 1024)
    log(t('log.gifSaved', { path, frames, size, kb }), 'ok')
  } catch (err) {
    if (gifAbort) {
      errEl.textContent = t('error.canceled')
      log(t('log.gifCanceled'), 'warn')
    } else {
      errEl.textContent = err instanceof Error ? err.message : String(err)
    }
  } finally {
    viewer.restoreAnimState(snap)
    setPlayState(viewer.playing)
    document.getElementById('btnAutoRot')!.classList.toggle('on', viewer.autoRotate)
    doBtn.disabled = false
    gifAbort = false
    gifRecording = false
    btnTurntable.classList.remove('recording')
    btnTurntable.innerHTML = icon('gif')
    syncExportButtons()
    updateFrameUi()
  }
})

document.getElementById('btnExport')!.addEventListener('click', async () => {
  if (!currentMesh) return
  const info = resolvePlayerMeshInfo(currentMesh.objectName)
  const skinType = savedExport.skinType || (info.isPlayer ? 'player' : 'monster')
  const packageName = savedExport.packageName || info.package
  const skinName = savedExport.skinName || t('export.newSkin')
  ;(document.getElementById('exType') as HTMLSelectElement).value = skinType
  ;(document.getElementById('exMesh') as HTMLInputElement).value = currentMesh.objectName
  ;(document.getElementById('exPackage') as HTMLInputElement).value = packageName
  ;(document.getElementById('exFolder') as HTMLInputElement).value = info.folder
  const nameInput = document.getElementById('exName') as HTMLInputElement
  nameInput.value = skinName
  const desc = document.getElementById('exDesc') as HTMLInputElement
  desc.value = savedExport.description || prettyDesc(sanitizeSkinName(skinName))
  if (savedExport.description) desc.dataset.touched = '1'
  else delete desc.dataset.touched
  const cfg = await api.getConfig()
  ;(document.getElementById('exOut') as HTMLInputElement).value =
    cfg.lastExportDir ?? (await api.getDesktop())
  renderExportSlots()
  updateUbsBlock()
  document.getElementById('exError')!.textContent = ''
  exportModal.classList.remove('hidden')
  await refreshExportChecks()
})

function renderExportSlots(): void {
  const box = document.getElementById('exSlots')!
  box.innerHTML = ''
  for (const s of texPanel.getSlots()) {
    const row = document.createElement('div')
    row.textContent = `${t('slot.status', { slot: s.index })}: ${s.pngPath ?? t('export.slotMissing')} ${
      s.hasAlpha
        ? t('export.alphaDxt5')
        : s.hasAlpha === false
          ? t('export.dxt1')
          : ''
    }${s.sourceExt && s.sourceExt !== 'png' ? t('export.convertPng') : ''}`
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
  syncSavedExportFromForm()
  void refreshExportChecks()
})
document.getElementById('exDesc')!.addEventListener('input', () => {
  ;(document.getElementById('exDesc') as HTMLInputElement).dataset.touched = '1'
  syncSavedExportFromForm()
  void refreshExportChecks()
})
document.getElementById('exType')!.addEventListener('change', () => {
  updateUbsBlock()
  syncSavedExportFromForm()
  void refreshExportChecks()
})
document.getElementById('exPackage')!.addEventListener('input', () => {
  updateUbsBlock()
  syncSavedExportFromForm()
  void refreshExportChecks()
})
document.getElementById('exCancel')!.addEventListener('click', () => {
  exportModal.classList.add('hidden')
})
document.getElementById('exChooseOut')!.addEventListener('click', async () => {
  try {
    const dir = await api.chooseExportDir()
    if (dir) {
      ;(document.getElementById('exOut') as HTMLInputElement).value = dir
      void refreshExportChecks()
    }
  } catch (err) {
    document.getElementById('exError')!.textContent =
      err instanceof Error ? err.message : String(err)
  }
})
document.getElementById('exCopyUbs')!.addEventListener('click', async () => {
  const t = (document.getElementById('exUbsText') as HTMLTextAreaElement).value
  await navigator.clipboard.writeText(t)
})
document.getElementById('chkPaintInExport')!.addEventListener('change', () => {
  void refreshExportChecks()
  void updateExportSummary(
    texPanel.getSlots().filter((s) => s.pngPath && s.image).length,
    texPanel.getSlots().length
  )
})
document.getElementById('exDo')!.addEventListener('click', async () => {
  const errEl = document.getElementById('exError')!
  errEl.textContent = ''
  if (!currentMesh) return
  try {
    await refreshExportChecks()
    if (lastExportChecks.some((c) => c.level === 'error')) {
      throw new Error(lastExportChecks.find((c) => c.level === 'error')!.message)
    }
    const skinName = sanitizeSkinName((document.getElementById('exName') as HTMLInputElement).value)
    const packageName = (document.getElementById('exPackage') as HTMLInputElement).value.trim()
    const meshName = currentMesh.objectName
    const skinType = (document.getElementById('exType') as HTMLSelectElement).value as
      | 'player'
      | 'monster'
    if (skinType === 'player' && !packageStartsWithMesh(packageName, meshName)) {
      throw new Error(t('error.packagePrefixExample', { mesh: meshName }))
    }
    const slots = texPanel.getSlots()
    if (slots.some((s) => !s.pngPath || !s.image)) {
      throw new Error(t('error.missingSlotTexture'))
    }

    const includePaint = (document.getElementById('chkPaintInExport') as HTMLInputElement)
      .checked
    const exportSlots: Array<{ slotIndex: number; pngPath: string; hasAlpha: boolean }> = []
    for (const s of slots) {
      let pngPath = s.pngPath!
      const flat =
        includePaint && paintLayers.hasContent(s.index)
          ? paintLayers.flattenOnto(s.image!, s.index)
          : null
      if (flat) {
        const buf = await texPanel.imageToPngBuffer(flat)
        pngPath = await api.writeTempPng(`slot${s.index}_${skinName}_paint.png`, buf)
      } else if (s.sourceExt !== 'png') {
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
    syncSavedExportFromForm()
    const result = await api.exportSkin({
      skinType,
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
    log(t('export.done', { path: result.rootDir }), 'ok')
    await api.openPath(result.rootDir)
  } catch (err) {
    errEl.textContent = err instanceof Error ? err.message : String(err)
  }
})

const remoteModal = document.getElementById('remoteModal')!
const chkRemoteEnabled = document.getElementById('chkRemoteEnabled') as HTMLInputElement
let remoteStatus: RemoteStatus | null = null
let remoteBusy = false

function applyRemoteStatus(status: RemoteStatus | null): void {
  remoteStatus = status
  const dot = document.getElementById('stRemoteDot')!
  const text = document.getElementById('stRemoteText')!
  dot.className = 'status-dot'
  if (status?.error) {
    dot.classList.add('err')
    text.textContent = t('remote.status.off')
  } else if (status?.running) {
    dot.classList.add('ok')
    text.textContent = t('remote.status.on', { clients: status.clients })
  } else {
    text.textContent = t('remote.status.off')
  }

  chkRemoteEnabled.checked = !!status?.enabled
  chkRemoteEnabled.disabled = remoteBusy
  ;(document.getElementById('btnRemoteRegenToken') as HTMLButtonElement).disabled = remoteBusy

  const qr = document.getElementById('remoteQr') as HTMLImageElement
  if (status?.running && status.qrDataUrl) {
    qr.src = status.qrDataUrl
    qr.alt = t('remoteModal.qr')
    qr.hidden = false
  } else {
    qr.removeAttribute('src')
    qr.hidden = true
  }

  const list = document.getElementById('remoteUrlList')!
  list.innerHTML = ''
  const urls = status?.running ? status.urls : []
  if (status?.running && urls.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'remote-url-empty'
    empty.textContent = t('remoteModal.noUrls')
    list.appendChild(empty)
  }
  for (const url of urls) {
    const row = document.createElement('div')
    row.className = 'remote-url-row'
    const input = document.createElement('input')
    input.readOnly = true
    input.value = url
    input.spellcheck = false
    input.addEventListener('focus', () => input.select())
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = t('remoteModal.copy')
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url)
        btn.textContent = t('remoteModal.copied')
        setTimeout(() => {
          btn.textContent = t('remoteModal.copy')
        }, 1200)
      } catch {
        input.select()
      }
    })
    row.append(input, btn)
    list.appendChild(row)
  }

  document.getElementById('remoteClients')!.textContent = status?.running
    ? t('remoteModal.clients', { clients: status.clients })
    : ''
  document.getElementById('remoteError')!.textContent = status?.error ?? ''
  renderRemoteLastSend()
}

let remoteLastSend: RemotePublishInfo | null = null

function renderRemoteLastSend(): void {
  const el = document.getElementById('remoteLastSend')!
  if (!remoteStatus?.running) {
    el.textContent = ''
    return
  }
  const info = remoteLastSend
  el.textContent = info
    ? t('remoteModal.lastSend', {
        time: new Date(info.at).toLocaleTimeString(),
        mesh: info.meshName ?? '-',
        textures: info.textures,
        paint: info.paintLayers
      })
    : t('remoteModal.lastSendNone')
}

function applyRemoteLastSend(info: RemotePublishInfo): void {
  remoteLastSend = info
  renderRemoteLastSend()
}

async function runRemoteAction(fn: () => Promise<RemoteStatus>): Promise<void> {
  if (remoteBusy) return
  remoteBusy = true
  applyRemoteStatus(remoteStatus)
  try {
    const next = await fn()
    remoteBusy = false
    applyRemoteStatus(next)
  } catch (err) {
    remoteBusy = false
    applyRemoteStatus(remoteStatus)
    document.getElementById('remoteError')!.textContent =
      err instanceof Error ? err.message : String(err)
  }
}

function openRemoteModal(): void {
  remoteModal.classList.remove('hidden')
  void api.remoteGetStatus().then((s) => applyRemoteStatus(s))
}

function closeRemoteModal(): void {
  remoteModal.classList.add('hidden')
}

document.getElementById('menuRemoteView')!.addEventListener('click', () => openRemoteModal())
document.getElementById('stRemote')!.addEventListener('click', () => openRemoteModal())
document.getElementById('btnRemoteClose')!.addEventListener('click', () => closeRemoteModal())
remoteModal.addEventListener('click', (e) => {
  if (e.target === remoteModal) closeRemoteModal()
})
remoteModal.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeRemoteModal()
})
chkRemoteEnabled.addEventListener('change', () => {
  const on = chkRemoteEnabled.checked
  void runRemoteAction(() => api.remoteSetEnabled(on))
})
document.getElementById('btnRemoteRegenToken')!.addEventListener('click', () => {
  void runRemoteAction(() => api.remoteRegenerateToken())
})
api.onRemoteStatus((s) => {
  if (!remoteBusy) applyRemoteStatus(s)
})

function refreshAllTexts(): void {
  applyRemoteStatus(remoteStatus)
  refreshViewCycleControls()
  updateStatusBar()
  updateMarkerTag()
  setPlayState(viewer.playing)
  updateFrameUi()
  syncCompareButton()
  syncOriginalButtons()
  syncViewModeUi()
  setPaintTool(paintTool)
  refreshSlotsUi()
  renderPackages()
  void renderRecentProjectsMenu()
  renderExportSlots()
  updateUbsBlock()
  void refreshExportChecks()
  updateWindowTitle()
  updateLogToggleLabels()
  updatePanelMenuState()
  texPanel.requestDraw()
}

onLanguageChange(() => refreshAllTexts())

void (async () => {
  await refreshConfig()
  void api.remoteGetStatus().then((s) => applyRemoteStatus(s))
  applyTexFilterFromUi()
  viewer.resize()
  texPanel.resize()
  setPlayState(viewer.playing)
  syncExportButtons()
  updateStatusBar()
  log(t('log.ready'))
  document.getElementById('btnScan')!.dispatchEvent(new Event('click'))
})()
