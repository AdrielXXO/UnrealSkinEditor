import type { MeshData, MeshTriangleData } from '@shared/types'
import { decodeTga } from './tga'

export type SlotImage = HTMLImageElement | HTMLCanvasElement

export interface SlotState {
  index: number
  defaultName: string | null
  pngPath: string | null
  sourceExt: string
  width: number
  height: number
  hasAlpha: boolean | null
  image: SlotImage | null
  lastReload: string | null
  error: string | null
  sizeChangeWarn: string | null
}

const SUPPORTED_EXT = new Set(['png', 'bmp', 'jpg', 'jpeg', 'tga'])

export class TexturePanel {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private dropZone: HTMLElement | null = null
  private dropHint: HTMLElement | null = null
  private dragDepth = 0
  private mesh: MeshData | null = null
  private slots = new Map<number, SlotState>()
  selectedSlot = 0
  showUv = true
  uvOutline = true
  uvColor = '#00e5ff'
  uvOpacity = 0.85
  private zoom = 1
  private panX = 0
  private panY = 0
  private dragging = false
  private lastX = 0
  private lastY = 0

  onSlotChange?: (slot: number) => void
  onDropTexture?: (slot: number, filePath: string, fileCount: number) => void
  onDropUnsupported?: (fileName: string) => void
  getPathForFile?: (file: File) => string

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.bindCanvas()
    this.draw()
  }

  setDropZone(wrap: HTMLElement): void {
    this.dropZone = wrap
    let hint = wrap.querySelector('.drop-hint') as HTMLElement | null
    if (!hint) {
      hint = document.createElement('div')
      hint.className = 'drop-hint'
      wrap.appendChild(hint)
    }
    this.dropHint = hint
    this.bindDropZone(wrap)
  }

  setMesh(mesh: MeshData): void {
    this.mesh = mesh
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
    this.draw()
  }

  getSlots(): SlotState[] {
    return [...this.slots.values()].sort((a, b) => a.index - b.index)
  }

  selectSlot(index: number): void {
    this.selectedSlot = index
    this.onSlotChange?.(index)
    this.draw()
  }

  async setPng(slot: number, filePath: string, buffer: ArrayBuffer): Promise<SlotState> {
    const ext = extOf(filePath)
    if (!SUPPORTED_EXT.has(ext)) {
      throw new Error(`Archivo no soportado: .${ext || '?'}`)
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
    if (prev && prev.width > 0 && (prev.width !== width || prev.height !== height)) {
      sizeChangeWarn = `Slot ${slot}: la textura cambió de ${prev.width}×${prev.height} a ${width}×${height}.`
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

  exportUvTemplate(size: number): Promise<Blob> {
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, size, size)
    this.drawUvOverlay(ctx, size, size, 1)
    return new Promise((resolve, reject) => {
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob falló'))), 'image/png')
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
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob falló'))), 'image/png')
    })
    return blob.arrayBuffer()
  }

  resize(): void {
    const parent = this.canvas.parentElement
    const w = parent?.clientWidth || 400
    const h = parent?.clientHeight || 400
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

  draw(): void {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    this.ctx.clearRect(0, 0, w, h)
    this.drawChecker(w, h)

    const slot = this.slots.get(this.selectedSlot)
    const img = slot?.image
    const base = img ? Math.min(w, h) * 0.85 : Math.min(w, h) * 0.7
    const size = img ? imageSize(img) : { width: 256, height: 256 }
    const scale = (base / Math.max(size.width, size.height)) * this.zoom
    const dw = size.width * scale
    const dh = size.height * scale
    const x = w / 2 - dw / 2 + this.panX
    const y = h / 2 - dh / 2 + this.panY
    const css = getComputedStyle(document.documentElement)
    const emptyFill = css.getPropertyValue('--uv-empty').trim() || '#23262A'
    const textColor = css.getPropertyValue('--text').trim() || '#D6D9DD'

    if (img) {
      this.ctx.imageSmoothingEnabled = false
      this.ctx.drawImage(img, x, y, dw, dh)
    } else {
      this.ctx.fillStyle = emptyFill
      this.ctx.globalAlpha = 0.85
      this.ctx.fillRect(x, y, dw, dh)
      this.ctx.globalAlpha = 1
      this.ctx.fillStyle = textColor
      this.ctx.font = '500 20px Inter, Segoe UI, sans-serif'
      this.ctx.textAlign = 'center'
      this.ctx.fillText(`Slot ${this.selectedSlot}`, x + dw / 2, y + dh / 2)
    }

    if (this.showUv) {
      this.ctx.save()
      this.ctx.translate(x, y)
      this.drawUvOverlay(this.ctx, dw, dh, this.uvOpacity)
      this.ctx.restore()
    }
  }

  private bindCanvas(): void {
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.1 : 0.9
      this.zoom = Math.min(32, Math.max(0.2, this.zoom * factor))
      this.draw()
    })
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true
      this.lastX = e.clientX
      this.lastY = e.clientY
      this.canvas.setPointerCapture(e.pointerId)
    })
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return
      this.panX += e.clientX - this.lastX
      this.panY += e.clientY - this.lastY
      this.lastX = e.clientX
      this.lastY = e.clientY
      this.draw()
    })
    this.canvas.addEventListener('pointerup', () => {
      this.dragging = false
    })
  }

  private bindDropZone(wrap: HTMLElement): void {
    const setActive = (on: boolean): void => {
      wrap.classList.toggle('drop-active', on)
      if (this.dropHint) {
        this.dropHint.textContent = on
          ? `Soltá la imagen para el slot ${this.selectedSlot}`
          : ''
      }
    }

    wrap.addEventListener('dragenter', (e) => {
      e.preventDefault()
      this.dragDepth++
      setActive(true)
    })
    wrap.addEventListener('dragover', (e) => {
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
      setActive(true)
    })
    wrap.addEventListener('dragleave', (e) => {
      e.preventDefault()
      this.dragDepth = Math.max(0, this.dragDepth - 1)
      if (this.dragDepth === 0) setActive(false)
    })
    wrap.addEventListener('drop', (e) => {
      e.preventDefault()
      this.dragDepth = 0
      setActive(false)
      const files = e.dataTransfer?.files
      if (!files || files.length === 0) return
      const file = files[0]
      const filePath = this.getPathForFile?.(file) ?? ''
      if (!filePath) {
        this.onDropUnsupported?.(file.name)
        return
      }
      const ext = extOf(filePath)
      if (!SUPPORTED_EXT.has(ext)) {
        this.onDropUnsupported?.(file.name)
        return
      }
      this.onDropTexture?.(this.selectedSlot, filePath, files.length)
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
    lastReload: null,
    error: null,
    sizeChangeWarn: null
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
    img.onerror = () => reject(new Error('No se pudo cargar la imagen'))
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
