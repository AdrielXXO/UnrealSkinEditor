import type { MeshData, MeshTriangleData } from '@shared/types'

export interface SlotState {
  index: number
  defaultName: string | null
  pngPath: string | null
  width: number
  height: number
  hasAlpha: boolean | null
  image: HTMLImageElement | null
  lastReload: string | null
  error: string | null
}

export class TexturePanel {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private mesh: MeshData | null = null
  private slots = new Map<number, SlotState>()
  selectedSlot = 0
  showUv = true
  uvColor = '#00e5ff'
  uvOpacity = 0.85
  private zoom = 1
  private panX = 0
  private panY = 0
  private dragging = false
  private lastX = 0
  private lastY = 0

  onSlotChange?: (slot: number) => void
  onRequestLoadPng?: (slot: number) => void
  onDropPng?: (slot: number, filePath: string) => void

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.bind()
    this.draw()
  }

  setMesh(mesh: MeshData): void {
    this.mesh = mesh
    const used = new Set<number>()
    for (const t of mesh.triangles) used.add(t.textureIndex)
    this.slots.clear()
    for (const idx of [...used].sort((a, b) => a - b)) {
      const ref = mesh.textures[idx]
      this.slots.set(idx, {
        index: idx,
        defaultName: ref?.name ?? null,
        pngPath: null,
        width: 0,
        height: 0,
        hasAlpha: null,
        image: null,
        lastReload: null,
        error: null
      })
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
    const blob = new Blob([buffer], { type: 'image/png' })
    const url = URL.createObjectURL(blob)
    const img = await loadImage(url)
    URL.revokeObjectURL(url)

    const hasAlpha = await detectAlpha(img)
    const state = this.slots.get(slot) ?? {
      index: slot,
      defaultName: null,
      pngPath: null,
      width: 0,
      height: 0,
      hasAlpha: null,
      image: null,
      lastReload: null,
      error: null
    }
    state.pngPath = filePath
    state.image = img
    state.width = img.naturalWidth
    state.height = img.naturalHeight
    state.hasAlpha = hasAlpha
    state.lastReload = new Date().toLocaleTimeString()
    state.error = null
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

  private bind(): void {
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
    this.canvas.addEventListener('dragover', (e) => e.preventDefault())
    this.canvas.addEventListener('drop', (e) => {
      e.preventDefault()
      const f = e.dataTransfer?.files?.[0]
      if (!f) return
      // Electron File has path
      const filePath = (f as File & { path?: string }).path
      if (filePath) this.onDropPng?.(this.selectedSlot, filePath)
    })
  }

  draw(): void {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    this.ctx.clearRect(0, 0, w, h)
    this.drawChecker(w, h)

    const slot = this.slots.get(this.selectedSlot)
    const img = slot?.image
    const base = img ? Math.min(w, h) * 0.85 : Math.min(w, h) * 0.7
    const iw = img ? img.naturalWidth : 256
    const ih = img ? img.naturalHeight : 256
    const scale = (base / Math.max(iw, ih)) * this.zoom
    const dw = iw * scale
    const dh = ih * scale
    const x = w / 2 - dw / 2 + this.panX
    const y = h / 2 - dh / 2 + this.panY

    if (img) {
      this.ctx.imageSmoothingEnabled = false
      this.ctx.drawImage(img, x, y, dw, dh)
    } else {
      this.ctx.fillStyle = 'rgba(0,0,0,0.25)'
      this.ctx.fillRect(x, y, dw, dh)
      this.ctx.fillStyle = '#ddd'
      this.ctx.font = '20px sans-serif'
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

  private drawUvOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    opacity: number
  ): void {
    const tris = this.getSelectedTriangles()
    ctx.strokeStyle = this.uvColor
    ctx.globalAlpha = opacity
    ctx.lineWidth = 1
    for (const t of tris) {
      ctx.beginPath()
      ctx.moveTo((t.u1 / 256) * w, (t.v1 / 256) * h)
      ctx.lineTo((t.u2 / 256) * w, (t.v2 / 256) * h)
      ctx.lineTo((t.u3 / 256) * w, (t.v3 / 256) * h)
      ctx.closePath()
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  private drawChecker(w: number, h: number): void {
    const s = 12
    for (let y = 0; y < h; y += s) {
      for (let x = 0; x < w; x += s) {
        const on = ((x / s) + (y / s)) % 2 === 0
        this.ctx.fillStyle = on ? '#3a3a3a' : '#2a2a2a'
        this.ctx.fillRect(x, y, s, s)
      }
    }
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('No se pudo cargar la imagen'))
    img.src = url
  })
}

async function detectAlpha(img: HTMLImageElement): Promise<boolean> {
  const c = document.createElement('canvas')
  const max = 128
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
  c.width = Math.max(1, Math.floor(img.naturalWidth * scale))
  c.height = Math.max(1, Math.floor(img.naturalHeight * scale))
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
