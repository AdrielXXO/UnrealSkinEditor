import type { MeshData, MeshTriangleData } from '@shared/types'
import { t } from '@shared/i18n'
import { bindFileDropZone } from '../fileDrop'
import type { PaintShape, PaintTool } from '../paint/PaintLayers'
import { decodeTga } from './tga'

export type SlotImage = HTMLImageElement | HTMLCanvasElement

export interface SlotOriginal {
  image: HTMLCanvasElement
  width: number
  height: number
  name: string
  format: string
}

export interface SlotState {
  index: number
  defaultName: string | null
  pngPath: string | null
  sourceExt: string
  width: number
  height: number
  hasAlpha: boolean | null
  image: SlotImage | null
  original: SlotOriginal | null
  originalHidden: boolean
  lastReload: string | null
  error: string | null
  sizeChangeWarn: string | null
  sizeChangeFrom: { width: number; height: number } | null
}

const SUPPORTED_EXT = new Set(['png', 'bmp', 'jpg', 'jpeg', 'tga'])

function contrastStroke(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '#ffffff'
  const n = parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return luma < 0.6 ? '#ffffff' : '#000000'
}

export class TexturePanel {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private dropZone: HTMLElement | null = null
  private dropHint: HTMLElement | null = null
  private mesh: MeshData | null = null
  private slots = new Map<number, SlotState>()
  selectedSlot = 0
  showUv = true
  uvOutline = true
  showUvMarker = true
  markerColor = '#ff2a2a'
  markerRadius = 3
  uvColor = '#a0ff99'
  uvOpacity = 0.85
  private zoom = 1
  private panX = 0
  private panY = 0
  private dragging = false
  private lastX = 0
  private lastY = 0
  private downX = 0
  private downY = 0
  private pinnedUv: { u: number; v: number } | null = null
  private hoverUv: { u: number; v: number } | null = null
  private drawQueued = false
  globalOriginalsHidden = false
  compareActive = false
  compareSplit = 0.5
  paintTool: PaintTool = 'none'
  paintSize = 8
  paintColor = '#ff3344'
  paintShape: PaintShape = 'circle'
  followMode = false
  private draggingSplit = false
  private painting = false
  private panning = false
  private paintWasOutside = false
  private followAnim: number | null = null
  private followTargetX = 0
  private followTargetY = 0

  onSlotChange?: (slot: number) => void
  onDropTexture?: (slot: number, filePath: string, fileCount: number) => void
  onDropUnsupported?: (fileName: string) => void
  onDropLog?: (msg: string, cls?: string) => void
  getPathForFile?: (file: File) => string
  onUvHover?: (uv: { u: number; v: number } | null) => void
  onUvPin?: (uv: { u: number; v: number } | null) => void
  getPaintCanvas?: (slot: number) => HTMLCanvasElement | null
  getPaintLayerSize?: (slot: number) => { w: number; h: number }
  onCompareSplit?: (split: number) => void
  onPaintGestureBegin?: () => void
  onPaintPoint?: (slot: number, u01: number, v01: number, connect: boolean) => void
  onPaintBreak?: () => void
  onPaintGestureEnd?: () => void

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.bindCanvas()
    this.draw()
  }

  setDropZone(highlight: HTMLElement, listen?: HTMLElement): void {
    this.dropZone = highlight
    let hint = highlight.querySelector('.drop-hint') as HTMLElement | null
    if (!hint) {
      hint = document.createElement('div')
      hint.className = 'drop-hint'
      highlight.appendChild(hint)
    }
    this.dropHint = hint
    this.bindDropZone(listen ?? highlight, highlight)
  }

  handleDroppedFiles(files: File[], slot?: number, source = 'UV'): void {
    const targetSlot = slot ?? this.selectedSlot
    if (files.length === 0) {
      this.onDropLog?.(t('log.dropEmpty', { source, slot: targetSlot }), 'warn')
      this.onDropLog?.(t('log.dropNoFiles', { source }), 'warn')
      return
    }
    const file = files[0]
    const filePath = this.getPathForFile?.(file) ?? ''
    const ext = filePath ? extOf(filePath) : extOf(file.name)
    this.onDropLog?.(
      t('log.dropDetails', {
        source,
        count: files.length,
        path: filePath || '-',
        ext: ext || '?',
        slot: targetSlot
      })
    )
    if (!filePath) {
      this.onDropLog?.(t('log.dropNoPath', { source }), 'warn')
      this.onDropUnsupported?.(file.name)
      return
    }
    if (!SUPPORTED_EXT.has(ext)) {
      this.onDropLog?.(t('log.dropUnsupported', { source }), 'warn')
      this.onDropUnsupported?.(file.name)
      return
    }
    if (files.length > 1) {
      this.onDropLog?.(
        t('log.dropFirstOnly', { source, count: files.length }),
        'warn'
      )
    }
    this.onDropTexture?.(targetSlot, filePath, files.length)
  }

  setMesh(mesh: MeshData): void {
    this.mesh = mesh
    this.globalOriginalsHidden = false
    const used = new Set<number>()
    for (const t of mesh.triangles) used.add(t.textureIndex)
    this.slots.clear()
    for (const idx of [...used].sort((a, b) => a - b)) {
      const ref = mesh.textures[idx]
      this.slots.set(idx, emptySlot(idx, ref?.name ?? null))
    }
    this.selectedSlot = [...this.slots.keys()][0] ?? 0
    this.zoom = 1
    this.panX = 0
    this.panY = 0
    this.cancelFollowAnim()
    this.clearPin()
    this.hoverUv = null
    this.onUvHover?.(null)
    this.draw()
  }

  getSlots(): SlotState[] {
    for (const slot of this.slots.values()) {
      if (slot.sizeChangeFrom) {
        slot.sizeChangeWarn = t('slot.sizeChanged', {
          slot: slot.index,
          oldWidth: slot.sizeChangeFrom.width,
          oldHeight: slot.sizeChangeFrom.height,
          width: slot.width,
          height: slot.height
        })
      }
    }
    return [...this.slots.values()].sort((a, b) => a.index - b.index)
  }

  hasOriginal(slot = this.selectedSlot): boolean {
    return !!this.slots.get(slot)?.original
  }

  isOriginalVisible(slot = this.selectedSlot): boolean {
    const s = this.slots.get(slot)
    return !!s?.original && !s.originalHidden && !this.globalOriginalsHidden
  }

  setGlobalOriginalsHidden(v: boolean): void {
    this.globalOriginalsHidden = v
    if (!v) {
      for (const s of this.slots.values()) s.originalHidden = false
    }
    this.draw()
  }

  setSlotOriginalHidden(slot: number, hidden: boolean): void {
    const s = this.slots.get(slot)
    if (!s) return
    s.originalHidden = hidden
    this.draw()
  }

  clearSlotUserTexture(slot: number): void {
    const s = this.slots.get(slot)
    if (!s) return
    s.image = null
    s.pngPath = null
    s.sourceExt = ''
    s.lastReload = null
    s.error = null
    s.sizeChangeWarn = null
    s.sizeChangeFrom = null
    s.hasAlpha = null
    if (this.isOriginalVisible(slot) && s.original) {
      s.width = s.original.width
      s.height = s.original.height
    } else {
      s.width = 0
      s.height = 0
    }
    this.draw()
  }

  getDisplayImage(slot = this.selectedSlot): SlotImage | null {
    const s = this.slots.get(slot)
    if (!s) return null
    return s.image ?? (this.isOriginalVisible(slot) ? s.original!.image : null)
  }

  setSlotOriginal(
    slot: number,
    canvas: HTMLCanvasElement,
    info: { name: string; format: string }
  ): void {
    let state = this.slots.get(slot)
    if (!state) {
      state = emptySlot(slot, info.name)
      this.slots.set(slot, state)
    }
    state.original = {
      image: canvas,
      width: canvas.width,
      height: canvas.height,
      name: info.name,
      format: info.format
    }
    if (!state.image) {
      state.width = canvas.width
      state.height = canvas.height
    }
    this.draw()
  }

  selectSlot(index: number): void {
    this.selectedSlot = index
    this.clearPin()
    this.onSlotChange?.(index)
    this.draw()
  }

  clearPin(): void {
    this.pinnedUv = null
    this.onUvPin?.(null)
    this.requestDraw()
  }

  async setPng(slot: number, filePath: string, buffer: ArrayBuffer): Promise<SlotState> {
    const ext = extOf(filePath)
    if (!SUPPORTED_EXT.has(ext)) {
      throw new Error(t('slot.unsupportedExt', { ext: ext || '?' }))
    }

    let image: SlotImage
    if (ext === 'tga') {
      image = decodeTga(buffer)
    } else {
      const mime =
        ext === 'png'
          ? 'image/png'
          : ext === 'bmp'
            ? 'image/bmp'
            : 'image/jpeg'
      const blob = new Blob([buffer], { type: mime })
      const url = URL.createObjectURL(blob)
      try {
        image = await loadImage(url)
      } finally {
        URL.revokeObjectURL(url)
      }
    }

    const { width, height } = imageSize(image)
    const hasAlpha = await detectAlpha(image)
    const prev = this.slots.get(slot)
    const state = prev ?? emptySlot(slot, null)
    let sizeChangeWarn: string | null = null
    let sizeChangeFrom: { width: number; height: number } | null = null
    if (prev && prev.width > 0 && (prev.width !== width || prev.height !== height)) {
      sizeChangeFrom = { width: prev.width, height: prev.height }
      sizeChangeWarn = t('slot.sizeChanged', {
        slot,
        oldWidth: prev.width,
        oldHeight: prev.height,
        width,
        height
      })
    }

    state.pngPath = filePath
    state.sourceExt = ext
    state.image = image
    state.width = width
    state.height = height
    state.hasAlpha = hasAlpha
    state.lastReload = new Date().toLocaleTimeString()
    state.error = null
    state.sizeChangeWarn = sizeChangeWarn
    state.sizeChangeFrom = sizeChangeFrom
    this.slots.set(slot, state)
    this.draw()
    return state
  }

  markReloadError(slot: number, message: string): void {
    const s = this.slots.get(slot)
    if (!s) return
    s.error = message
    this.draw()
  }

  getSelectedTriangles(): MeshTriangleData[] {
    if (!this.mesh) return []
    return this.mesh.triangles.filter((t) => t.textureIndex === this.selectedSlot)
  }

  exportUvTemplate(
    size: number,
    opts?: { background?: CanvasImageSource; bgWidth?: number; bgHeight?: number }
  ): Promise<Blob> {
    const bgW = opts?.bgWidth && opts.bgWidth > 0 ? opts.bgWidth : size
    const bgH = opts?.bgHeight && opts.bgHeight > 0 ? opts.bgHeight : size
    const w = size
    const h = opts?.background ? Math.max(1, Math.round(size * (bgH / bgW))) : size
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, w, h)
    if (opts?.background) {
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(opts.background, 0, 0, w, h)
    }
    this.drawUvOverlay(ctx, w, h, 1)
    return new Promise((resolve, reject) => {
      c.toBlob((b) => (b ? resolve(b) : reject(new Error(t('error.toBlob')))), 'image/png')
    })
  }

  async imageToPngBuffer(image: SlotImage): Promise<ArrayBuffer> {
    const { width, height } = imageSize(image)
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    const ctx = c.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const blob = await new Promise<Blob>((resolve, reject) => {
      c.toBlob((b) => (b ? resolve(b) : reject(new Error(t('error.toBlob')))), 'image/png')
    })
    return blob.arrayBuffer()
  }

  resize(): void {
    const parent = this.canvas.parentElement
    const w = parent?.clientWidth || 0
    const h = parent?.clientHeight || 0
    if (w <= 0 || h <= 0) return
    this.canvas.width = w * devicePixelRatio
    this.canvas.height = h * devicePixelRatio
    this.canvas.style.width = `${w}px`
    this.canvas.style.height = `${h}px`
    this.ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    this.draw()
  }

  refreshThemeColors(): void {
    this.draw()
  }

  requestDraw(): void {
    if (this.drawQueued) return
    this.drawQueued = true
    requestAnimationFrame(() => {
      this.drawQueued = false
      this.draw()
    })
  }

  private imageRect(): { x: number; y: number; dw: number; dh: number } {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    const img = this.getDisplayImage()
    const base = img ? Math.min(w, h) * 0.85 : Math.min(w, h) * 0.7
    const size = img ? imageSize(img) : { width: 256, height: 256 }
    const scale = (base / Math.max(size.width, size.height)) * this.zoom
    const dw = size.width * scale
    const dh = size.height * scale
    const x = w / 2 - dw / 2 + this.panX
    const y = h / 2 - dh / 2 + this.panY
    return { x, y, dw, dh }
  }

  private clientToUv(clientX: number, clientY: number): { u: number; v: number } | null {
    const rect = this.canvas.getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    const { x, y, dw, dh } = this.imageRect()
    if (dw <= 0 || dh <= 0) return null
    const u = ((px - x) / dw) * 256
    const v = ((py - y) / dh) * 256
    if (u < 0 || u >= 256 || v < 0 || v >= 256) return null
    return { u, v }
  }

  canCompareSelected(): boolean {
    const s = this.slots.get(this.selectedSlot)
    return !!(s?.original && s.image)
  }

  setHoverUv(uv: { u: number; v: number } | null): void {
    this.hoverUv = uv
    this.requestDraw()
  }

  centerOnUv(u: number, v: number, smooth = true): void {
    const { dw, dh } = this.imageRectWithoutPan()
    const tx = dw * (0.5 - u / 256)
    const ty = dh * (0.5 - v / 256)
    const reduce =
      typeof matchMedia === 'function' &&
      matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!smooth || reduce) {
      this.cancelFollowAnim()
      this.panX = tx
      this.panY = ty
      this.requestDraw()
      return
    }
    this.followTargetX = tx
    this.followTargetY = ty
    if (this.followAnim != null) return
    const step = (): void => {
      const dx = this.followTargetX - this.panX
      const dy = this.followTargetY - this.panY
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
        this.panX = this.followTargetX
        this.panY = this.followTargetY
        this.followAnim = null
        this.requestDraw()
        return
      }
      this.panX += dx * 0.25
      this.panY += dy * 0.25
      this.requestDraw()
      this.followAnim = requestAnimationFrame(step)
    }
    this.followAnim = requestAnimationFrame(step)
  }

  private cancelFollowAnim(): void {
    if (this.followAnim != null) {
      cancelAnimationFrame(this.followAnim)
      this.followAnim = null
    }
  }

  private imageRectWithoutPan(): { dw: number; dh: number } {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    const img = this.getDisplayImage()
    const base = img ? Math.min(w, h) * 0.85 : Math.min(w, h) * 0.7
    const size = img ? imageSize(img) : { width: 256, height: 256 }
    const scale = (base / Math.max(size.width, size.height)) * this.zoom
    return { dw: size.width * scale, dh: size.height * scale }
  }

  draw(): void {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    if (w <= 0 || h <= 0) return
    this.ctx.clearRect(0, 0, w, h)
    this.drawChecker(w, h)

    const slot = this.slots.get(this.selectedSlot)
    const img = this.getDisplayImage()
    const { x, y, dw, dh } = this.imageRect()
    const css = getComputedStyle(document.documentElement)
    const emptyFill = css.getPropertyValue('--uv-empty').trim() || '#23262A'
    const textColor = css.getPropertyValue('--text').trim() || '#D6D9DD'
    const accent = css.getPropertyValue('--accent-line').trim() || '#6cf'
    const text2 = css.getPropertyValue('--text-2').trim() || '#9aa'

    this.ctx.imageSmoothingEnabled = false
    const comparing = this.compareActive && !!slot?.original && !!slot.image
    if (comparing) {
      const splitX = x + dw * this.compareSplit
      this.ctx.save()
      this.ctx.beginPath()
      this.ctx.rect(x, y, Math.max(0, splitX - x), dh)
      this.ctx.clip()
      this.ctx.drawImage(slot!.original!.image, x, y, dw, dh)
      this.ctx.restore()
      this.ctx.save()
      this.ctx.beginPath()
      this.ctx.rect(splitX, y, Math.max(0, x + dw - splitX), dh)
      this.ctx.clip()
      this.ctx.drawImage(slot!.image!, x, y, dw, dh)
      this.ctx.restore()
      this.ctx.fillStyle = accent
      this.ctx.fillRect(splitX - 0.5, y, 1, dh)
      this.ctx.fillStyle = text2
      this.ctx.font = '500 11px Inter, Segoe UI, sans-serif'
      this.ctx.textAlign = 'left'
      this.ctx.fillText(t('viewer.original'), x + 6, y + 14)
      this.ctx.textAlign = 'right'
      this.ctx.fillText(t('viewer.mine'), x + dw - 6, y + 14)
    } else if (img) {
      this.ctx.drawImage(img, x, y, dw, dh)
    } else {
      this.ctx.fillStyle = emptyFill
      this.ctx.globalAlpha = 0.85
      this.ctx.fillRect(x, y, dw, dh)
      this.ctx.globalAlpha = 1
      this.ctx.fillStyle = textColor
      this.ctx.font = '500 20px Inter, Segoe UI, sans-serif'
      this.ctx.textAlign = 'center'
      this.ctx.fillText(t('slot.status', { slot: this.selectedSlot }), x + dw / 2, y + dh / 2)
    }

    const paint = this.getPaintCanvas?.(this.selectedSlot)
    if (paint) {
      if (comparing) {
        const splitX = x + dw * this.compareSplit
        this.ctx.save()
        this.ctx.beginPath()
        this.ctx.rect(splitX, y, Math.max(0, x + dw - splitX), dh)
        this.ctx.clip()
        this.ctx.drawImage(paint, x, y, dw, dh)
        this.ctx.restore()
      } else {
        this.ctx.drawImage(paint, x, y, dw, dh)
      }
    }

    if (this.showUv) {
      this.ctx.save()
      this.ctx.translate(x, y)
      this.drawUvOverlay(this.ctx, dw, dh, this.uvOpacity)
      this.ctx.restore()
    }

    if (this.paintTool !== 'none' && this.hoverUv) {
      this.drawPaintCursor(x, y, dw, dh, this.hoverUv.u, this.hoverUv.v)
    } else {
      const markerR = Math.max(4, (this.markerRadius / 100) * Math.max(dw, dh))
      if (this.showUvMarker && this.hoverUv) {
        this.drawMarkerDot(
          x + (this.hoverUv.u / 256) * dw,
          y + (this.hoverUv.v / 256) * dh,
          markerR * 0.85,
          true
        )
      }
    }
    if (this.showUvMarker && this.pinnedUv) {
      const markerR = Math.max(4, (this.markerRadius / 100) * Math.max(dw, dh))
      this.drawMarkerDot(
        x + (this.pinnedUv.u / 256) * dw,
        y + (this.pinnedUv.v / 256) * dh,
        markerR,
        false
      )
    }
  }

  private drawPaintCursor(
    x: number,
    y: number,
    dw: number,
    dh: number,
    u: number,
    v: number
  ): void {
    const layerSize = this.getPaintLayerSize?.(this.selectedSlot) ?? { w: 256, h: 256 }
    const size = Math.max(1, Math.round(this.paintSize))
    const ix = Math.floor((u / 256) * layerSize.w)
    const iy = Math.floor((v / 256) * layerSize.h)
    const cxTex = size % 2 ? ix + 0.5 : ix
    const cyTex = size % 2 ? iy + 0.5 : iy
    const sx = dw / layerSize.w
    const sy = dh / layerSize.h
    const cx = x + (cxTex / layerSize.w) * dw
    const cy = y + (cyTex / layerSize.h) * dh
    const diam = size * sx
    const stroke = contrastStroke(this.paintColor)
    if (diam < 4) {
      this.drawCross(cx, cy, 5, stroke)
      return
    }
    this.ctx.save()
    if (this.paintTool === 'eraser') {
      this.ctx.setLineDash([4, 3])
      this.ctx.strokeStyle = stroke
      this.ctx.lineWidth = 1
      this.ctx.fillStyle = 'transparent'
      this.strokePaintShape(cx, cy, diam)
      this.ctx.stroke()
      this.ctx.setLineDash([])
      this.drawCross(cx, cy, 4, stroke)
    } else {
      this.ctx.globalAlpha = 0.3
      this.ctx.fillStyle = this.paintColor
      this.strokePaintShape(cx, cy, diam)
      this.ctx.fill()
      this.ctx.globalAlpha = 1
      this.ctx.strokeStyle = stroke
      this.ctx.lineWidth = 1
      this.strokePaintShape(cx, cy, diam)
      this.ctx.stroke()
    }
    this.ctx.restore()
  }

  private strokePaintShape(cx: number, cy: number, diam: number): void {
    const r = diam / 2
    this.ctx.beginPath()
    if (this.paintShape === 'square') {
      this.ctx.rect(cx - r, cy - r, diam, diam)
    } else {
      this.ctx.arc(cx, cy, r, 0, Math.PI * 2)
    }
  }

  private drawCross(cx: number, cy: number, arm: number, color: string): void {
    this.ctx.strokeStyle = color
    this.ctx.lineWidth = 1
    this.ctx.beginPath()
    this.ctx.moveTo(cx - arm, cy)
    this.ctx.lineTo(cx + arm, cy)
    this.ctx.moveTo(cx, cy - arm)
    this.ctx.lineTo(cx, cy + arm)
    this.ctx.stroke()
  }

  private drawMarkerDot(cx: number, cy: number, r: number, soft: boolean): void {
    this.ctx.beginPath()
    this.ctx.arc(cx, cy, r, 0, Math.PI * 2)
    this.ctx.fillStyle = this.markerColor
    this.ctx.globalAlpha = soft ? 0.55 : 1
    this.ctx.fill()
    this.ctx.globalAlpha = 1
    this.ctx.strokeStyle = contrastStroke(this.markerColor)
    this.ctx.lineWidth = soft ? 1 : 2
    this.ctx.stroke()
  }

  private nearCompareDivider(clientX: number): boolean {
    if (!this.compareActive || !this.canCompareSelected()) return false
    const rect = this.canvas.getBoundingClientRect()
    const { x, dw } = this.imageRect()
    const splitX = rect.left + x + dw * this.compareSplit
    return Math.abs(clientX - splitX) <= 4
  }

  private bindCanvas(): void {
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.1 : 0.9
      this.zoom = Math.min(32, Math.max(0.2, this.zoom * factor))
      this.requestDraw()
    })
    this.canvas.addEventListener('pointerdown', (e) => {
      this.lastX = e.clientX
      this.lastY = e.clientY
      this.downX = e.clientX
      this.downY = e.clientY
      if (e.button === 0 && this.nearCompareDivider(e.clientX)) {
        this.draggingSplit = true
        this.canvas.setPointerCapture(e.pointerId)
        return
      }
      if (this.paintTool !== 'none' && e.button === 0) {
        const uv = this.clientToUv(e.clientX, e.clientY)
        this.painting = true
        this.paintWasOutside = !uv
        this.onPaintGestureBegin?.()
        if (uv) {
          this.onPaintPoint?.(this.selectedSlot, uv.u / 256, uv.v / 256, false)
        }
        this.canvas.setPointerCapture(e.pointerId)
        return
      }
      const allowPan =
        this.paintTool === 'none' || e.button === 1 || e.button === 2
      if (allowPan) {
        this.cancelFollowAnim()
        this.dragging = true
        this.panning = true
        this.canvas.setPointerCapture(e.pointerId)
      }
    })
    this.canvas.addEventListener('pointermove', (e) => {
      const uv = this.clientToUv(e.clientX, e.clientY)
      this.hoverUv = uv
      this.onUvHover?.(uv)

      if (this.draggingSplit) {
        const rect = this.canvas.getBoundingClientRect()
        const { x, dw } = this.imageRect()
        if (dw > 0) {
          const split = Math.min(1, Math.max(0, (e.clientX - rect.left - x) / dw))
          this.compareSplit = split
          this.onCompareSplit?.(split)
        }
        this.requestDraw()
        return
      }

      if (this.painting) {
        if (!uv) {
          if (!this.paintWasOutside) {
            this.onPaintBreak?.()
            this.paintWasOutside = true
          }
        } else if (this.paintWasOutside) {
          this.paintWasOutside = false
          this.onPaintPoint?.(this.selectedSlot, uv.u / 256, uv.v / 256, false)
        } else {
          this.onPaintPoint?.(this.selectedSlot, uv.u / 256, uv.v / 256, true)
        }
        this.requestDraw()
        return
      }

      this.requestDraw()
      if (!this.dragging || !this.panning) return
      this.panX += e.clientX - this.lastX
      this.panY += e.clientY - this.lastY
      this.lastX = e.clientX
      this.lastY = e.clientY
      this.requestDraw()
    })
    this.canvas.addEventListener('pointerup', (e) => {
      if (this.draggingSplit) {
        this.draggingSplit = false
        return
      }
      if (this.painting) {
        this.painting = false
        this.paintWasOutside = false
        this.onPaintGestureEnd?.()
        this.requestDraw()
        return
      }
      const wasDragging = this.dragging
      this.dragging = false
      this.panning = false
      if (this.paintTool !== 'none') return
      if (!wasDragging || e.button !== 0) return
      const dist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY)
      if (dist >= 4) return
      const uv = this.clientToUv(e.clientX, e.clientY)
      if (!uv) return
      if (this.pinnedUv) {
        const { x, y, dw, dh } = this.imageRect()
        const px = x + (this.pinnedUv.u / 256) * dw
        const py = y + (this.pinnedUv.v / 256) * dh
        const rect = this.canvas.getBoundingClientRect()
        const cx = e.clientX - rect.left
        const cy = e.clientY - rect.top
        if (Math.hypot(cx - px, cy - py) < 6) {
          this.clearPin()
          return
        }
      }
      this.pinnedUv = uv
      this.onUvPin?.(uv)
      this.requestDraw()
    })
    this.canvas.addEventListener('pointerleave', () => {
      this.hoverUv = null
      this.onUvHover?.(null)
      this.requestDraw()
    })
    this.canvas.addEventListener('contextmenu', (e) => {
      if (this.paintTool !== 'none') e.preventDefault()
    })
  }

  private bindDropZone(listen: HTMLElement, highlight: HTMLElement): void {
    bindFileDropZone(listen, {
      setActive: (on) => {
        highlight.classList.toggle('drop-active', on)
        if (this.dropHint) {
          this.dropHint.textContent = on
            ? t('viewer.dropSlot', { slot: this.selectedSlot })
            : ''
        }
      },
      onFiles: (files) => this.handleDroppedFiles(files, this.selectedSlot, 'UV')
    })
  }

  private drawUvOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    opacity: number
  ): void {
    const tris = this.getSelectedTriangles()
    ctx.globalAlpha = opacity
    for (const t of tris) {
      const path = (): void => {
        ctx.beginPath()
        ctx.moveTo((t.u1 / 256) * w, (t.v1 / 256) * h)
        ctx.lineTo((t.u2 / 256) * w, (t.v2 / 256) * h)
        ctx.lineTo((t.u3 / 256) * w, (t.v3 / 256) * h)
        ctx.closePath()
      }
      if (this.uvOutline) {
        ctx.strokeStyle = 'rgba(0,0,0,0.8)'
        ctx.lineWidth = 2.5
        path()
        ctx.stroke()
      }
      ctx.strokeStyle = this.uvColor
      ctx.lineWidth = 1
      path()
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  private drawChecker(w: number, h: number): void {
    const css = getComputedStyle(document.documentElement)
    const a = css.getPropertyValue('--uv-check-a').trim() || '#1C1E21'
    const b = css.getPropertyValue('--uv-check-b').trim() || '#17191C'
    const s = 12
    for (let y = 0; y < h; y += s) {
      for (let x = 0; x < w; x += s) {
        const on = (x / s + y / s) % 2 === 0
        this.ctx.fillStyle = on ? a : b
        this.ctx.fillRect(x, y, s, s)
      }
    }
  }
}

function emptySlot(index: number, defaultName: string | null): SlotState {
  return {
    index,
    defaultName,
    pngPath: null,
    sourceExt: '',
    width: 0,
    height: 0,
    hasAlpha: null,
    image: null,
    original: null,
    originalHidden: false,
    lastReload: null,
    error: null,
    sizeChangeWarn: null,
    sizeChangeFrom: null
  }
}

export function extOf(filePath: string): string {
  const m = /\.([^.\\/]+)$/.exec(filePath)
  return (m?.[1] ?? '').toLowerCase()
}

function imageSize(img: SlotImage): { width: number; height: number } {
  if (img instanceof HTMLCanvasElement) {
    return { width: img.width, height: img.height }
  }
  return { width: img.naturalWidth, height: img.naturalHeight }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(t('error.imageLoad')))
    img.src = url
  })
}

async function detectAlpha(img: CanvasImageSource): Promise<boolean> {
  const c = document.createElement('canvas')
  const max = 128
  const w =
    img instanceof HTMLImageElement
      ? img.naturalWidth
      : img instanceof HTMLCanvasElement
        ? img.width
        : 0
  const h =
    img instanceof HTMLImageElement
      ? img.naturalHeight
      : img instanceof HTMLCanvasElement
        ? img.height
        : 0
  if (w <= 0 || h <= 0) return false
  const scale = Math.min(1, max / Math.max(w, h))
  c.width = Math.max(1, Math.floor(w * scale))
  c.height = Math.max(1, Math.floor(h * scale))
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, c.width, c.height)
  const data = ctx.getImageData(0, 0, c.width, c.height).data
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true
  }
  return false
}

export function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0
}

export { SUPPORTED_EXT }
