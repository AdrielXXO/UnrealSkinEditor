import * as THREE from 'three'

export type PaintTool = 'none' | 'brush' | 'eraser'
export type PaintShape = 'circle' | 'square'

export interface PaintGestureOpts {
  tool: 'brush' | 'eraser'
  color: string
  size: number
  opacity: number
  shape: PaintShape
}

interface PixelPatch {
  idx: number
  r: number
  g: number
  b: number
  a: number
}

interface UndoEntry {
  gestureId: number
  slot: number
  patches: PixelPatch[]
  bytes: number
}

interface PaintLayer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  texture: THREE.CanvasTexture
  image: ImageData
  dirty: boolean
  opaqueCount: number
  mask: Uint8Array | null
  gesturePatches: PixelPatch[]
  gestureOrig: Map<number, PixelPatch>
  dirtyMinX: number
  dirtyMinY: number
  dirtyMaxX: number
  dirtyMaxY: number
}

const MAX_UNDO_ENTRIES = 50
const MAX_UNDO_BYTES = 64 * 1024 * 1024

export class PaintLayers {
  private layers = new Map<number, PaintLayer>()
  private emptyTex: THREE.DataTexture
  private softFilter = true
  private updateQueued = false
  private dirtyTextures = new Set<THREE.CanvasTexture>()
  private undoStack: UndoEntry[] = []
  private redoStack: UndoEntry[] = []
  private undoBytes = 0
  private nextGestureId = 1
  private gesture: PaintGestureOpts | null = null
  private gestureId = 0
  private lastSlot: number | null = null
  private lastIx: number | null = null
  private lastIy: number | null = null
  private connectBroken = false

  onLayerChange?: (slot: number) => void

  constructor() {
    this.emptyTex = new THREE.DataTexture(
      new Uint8Array([0, 0, 0, 0]),
      1,
      1,
      THREE.RGBAFormat
    )
    this.emptyTex.needsUpdate = true
    this.emptyTex.colorSpace = THREE.SRGBColorSpace
    this.emptyTex.flipY = false
  }

  getEmptyTexture(): THREE.Texture {
    return this.emptyTex
  }

  getTexture(slot: number): THREE.Texture {
    return this.layers.get(slot)?.texture ?? this.emptyTex
  }

  getCanvas(slot: number): HTMLCanvasElement | null {
    return this.layers.get(slot)?.canvas ?? null
  }

  hasContent(slot: number): boolean {
    return !!this.layers.get(slot)?.dirty
  }

  setSoftFilter(v: boolean): void {
    this.softFilter = v
    for (const layer of this.layers.values()) this.applyFilter(layer.texture)
  }

  ensure(slot: number, width: number, height: number): PaintLayer {
    const w = Math.max(1, Math.round(width))
    const h = Math.max(1, Math.round(height))
    let layer = this.layers.get(slot)
    if (!layer) {
      layer = this.createLayer(w, h)
      this.layers.set(slot, layer)
      this.onLayerChange?.(slot)
      return layer
    }
    if (layer.canvas.width === w && layer.canvas.height === h) return layer

    const prevImage = layer.image
    const next = this.createLayer(w, h)
    next.ctx.imageSmoothingEnabled = false
    const tmp = document.createElement('canvas')
    tmp.width = prevImage.width
    tmp.height = prevImage.height
    tmp.getContext('2d')!.putImageData(prevImage, 0, 0)
    next.ctx.drawImage(tmp, 0, 0, w, h)
    next.image = next.ctx.getImageData(0, 0, w, h)
    next.opaqueCount = this.countOpaque(next.image)
    next.dirty = next.opaqueCount > 0
    layer.texture.dispose()
    this.discardUndoForSlot(slot)
    this.layers.set(slot, next)
    this.onLayerChange?.(slot)
    return next
  }

  setLayerImage(slot: number, image: CanvasImageSource, width: number, height: number): void {
    const layer = this.ensure(slot, width, height)
    const { ctx, canvas } = layer
    ctx.save()
    ctx.globalCompositeOperation = 'copy'
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    ctx.restore()
    layer.image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    layer.opaqueCount = this.countOpaque(layer.image)
    layer.dirty = true
    this.resetDirty(layer)
    layer.texture.needsUpdate = true
  }

  clearAll(): void {
    for (const layer of this.layers.values()) layer.texture.dispose()
    this.layers.clear()
    this.dirtyTextures.clear()
    this.undoStack = []
    this.redoStack = []
    this.undoBytes = 0
    this.gesture = null
    this.lastSlot = null
    this.lastIx = null
    this.lastIy = null
  }

  clearSlot(slot: number): void {
    const layer = this.layers.get(slot)
    if (!layer) return
    const patches: PixelPatch[] = []
    const data = layer.image.data
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue
      patches.push({
        idx: i,
        r: data[i],
        g: data[i + 1],
        b: data[i + 2],
        a: data[i + 3]
      })
      data[i] = 0
      data[i + 1] = 0
      data[i + 2] = 0
      data[i + 3] = 0
    }
    if (patches.length > 0) {
      this.pushUndo({
        gestureId: this.nextGestureId++,
        slot,
        patches,
        bytes: patches.length * 5
      })
      this.redoStack = []
    }
    layer.opaqueCount = 0
    layer.dirty = false
    this.markFullDirty(layer)
    this.flushDirtyRect(layer)
    this.queueTextureUpdate(layer.texture)
    this.onLayerChange?.(slot)
  }

  beginGesture(opts: PaintGestureOpts): void {
    if (this.gesture) this.endGesture()
    this.gesture = { ...opts, size: Math.max(1, Math.round(opts.size)) }
    this.gestureId = this.nextGestureId++
    this.lastSlot = null
    this.lastIx = null
    this.lastIy = null
    this.connectBroken = false
    this.redoStack = []
  }

  paintPoint(
    slot: number,
    w: number,
    h: number,
    x: number,
    y: number,
    connect: boolean
  ): void {
    if (!this.gesture) return
    const layer = this.ensure(slot, w, h)
    if (!layer.mask || layer.mask.length !== w * h) {
      layer.mask = new Uint8Array(w * h)
      layer.gesturePatches = []
      layer.gestureOrig.clear()
    }
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const canConnect =
      connect &&
      !this.connectBroken &&
      this.lastSlot === slot &&
      this.lastIx != null &&
      this.lastIy != null
    if (canConnect) {
      this.bresenham(this.lastIx!, this.lastIy!, ix, iy, (px, py) =>
        this.stamp(layer, px, py)
      )
    } else {
      this.stamp(layer, ix, iy)
    }
    this.lastSlot = slot
    this.lastIx = ix
    this.lastIy = iy
    this.connectBroken = false
    this.flushDirtyRect(layer)
    this.queueTextureUpdate(layer.texture)
  }

  breakStroke(): void {
    this.connectBroken = true
    this.lastSlot = null
    this.lastIx = null
    this.lastIy = null
  }

  endGesture(): void {
    if (!this.gesture) return
    const gid = this.gestureId
    for (const [slot, layer] of this.layers) {
      if (!layer.gesturePatches.length) {
        layer.mask = null
        layer.gestureOrig.clear()
        continue
      }
      this.pushUndo({
        gestureId: gid,
        slot,
        patches: layer.gesturePatches,
        bytes: layer.gesturePatches.length * 5
      })
      layer.gesturePatches = []
      layer.gestureOrig.clear()
      layer.mask = null
      layer.dirty = layer.opaqueCount > 0
      this.onLayerChange?.(slot)
    }
    this.gesture = null
    this.lastSlot = null
    this.lastIx = null
    this.lastIy = null
    this.connectBroken = false
  }

  undo(): boolean {
    if (this.undoStack.length === 0) return false
    const gid = this.undoStack[this.undoStack.length - 1].gestureId
    const batch: UndoEntry[] = []
    while (
      this.undoStack.length > 0 &&
      this.undoStack[this.undoStack.length - 1].gestureId === gid
    ) {
      batch.push(this.undoStack.pop()!)
    }
    for (const entry of batch) this.undoBytes -= entry.bytes
    const redoBatch: UndoEntry[] = []
    for (const entry of batch) {
      const layer = this.layers.get(entry.slot)
      if (!layer) continue
      const inverse = this.applyPatches(layer, entry.patches)
      redoBatch.push({
        gestureId: entry.gestureId,
        slot: entry.slot,
        patches: inverse,
        bytes: inverse.length * 5
      })
      layer.opaqueCount = this.countOpaque(layer.image)
      layer.dirty = layer.opaqueCount > 0
      this.flushDirtyRect(layer)
      this.queueTextureUpdate(layer.texture)
      this.onLayerChange?.(entry.slot)
    }
    for (const e of redoBatch.reverse()) this.redoStack.push(e)
    return true
  }

  redo(): boolean {
    if (this.redoStack.length === 0) return false
    const gid = this.redoStack[this.redoStack.length - 1].gestureId
    const batch: UndoEntry[] = []
    while (
      this.redoStack.length > 0 &&
      this.redoStack[this.redoStack.length - 1].gestureId === gid
    ) {
      batch.push(this.redoStack.pop()!)
    }
    for (const entry of batch) {
      const layer = this.layers.get(entry.slot)
      if (!layer) continue
      const inverse = this.applyPatches(layer, entry.patches)
      this.pushUndo({
        gestureId: entry.gestureId,
        slot: entry.slot,
        patches: inverse,
        bytes: inverse.length * 5
      })
      layer.opaqueCount = this.countOpaque(layer.image)
      layer.dirty = layer.opaqueCount > 0
      this.flushDirtyRect(layer)
      this.queueTextureUpdate(layer.texture)
      this.onLayerChange?.(entry.slot)
    }
    return true
  }

  flattenOnto(base: CanvasImageSource, slot: number): HTMLCanvasElement | null {
    const layer = this.layers.get(slot)
    if (!layer || !layer.dirty) return null
    let bw = layer.canvas.width
    let bh = layer.canvas.height
    if (base instanceof HTMLImageElement) {
      bw = base.naturalWidth || base.width
      bh = base.naturalHeight || base.height
    } else if (base instanceof HTMLCanvasElement) {
      bw = base.width
      bh = base.height
    } else if (typeof ImageBitmap !== 'undefined' && base instanceof ImageBitmap) {
      bw = base.width
      bh = base.height
    }
    const c = document.createElement('canvas')
    c.width = Math.max(1, bw)
    c.height = Math.max(1, bh)
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(base, 0, 0, c.width, c.height)
    if (layer.canvas.width !== c.width || layer.canvas.height !== c.height) {
      const tmp = document.createElement('canvas')
      tmp.width = c.width
      tmp.height = c.height
      const tctx = tmp.getContext('2d')!
      tctx.imageSmoothingEnabled = false
      tctx.drawImage(layer.canvas, 0, 0, c.width, c.height)
      ctx.drawImage(tmp, 0, 0)
    } else {
      ctx.drawImage(layer.canvas, 0, 0)
    }
    return c
  }

  dispose(): void {
    this.clearAll()
    this.emptyTex.dispose()
  }

  private createLayer(w: number, h: number): PaintLayer {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, w, h)
    const image = ctx.createImageData(w, h)
    const texture = new THREE.CanvasTexture(canvas)
    texture.flipY = false
    texture.colorSpace = THREE.SRGBColorSpace
    this.applyFilter(texture)
    texture.needsUpdate = true
    return {
      canvas,
      ctx,
      texture,
      image,
      dirty: false,
      opaqueCount: 0,
      mask: null,
      gesturePatches: [],
      gestureOrig: new Map(),
      dirtyMinX: w,
      dirtyMinY: h,
      dirtyMaxX: -1,
      dirtyMaxY: -1
    }
  }

  private applyFilter(texture: THREE.CanvasTexture): void {
    if (this.softFilter) {
      texture.magFilter = THREE.LinearFilter
      texture.minFilter = THREE.LinearMipmapLinearFilter
      texture.generateMipmaps = true
    } else {
      texture.magFilter = THREE.NearestFilter
      texture.minFilter = THREE.NearestFilter
      texture.generateMipmaps = false
    }
    texture.needsUpdate = true
  }

  private stamp(layer: PaintLayer, ix: number, iy: number): void {
    if (!this.gesture || !layer.mask) return
    const size = this.gesture.size
    const w = layer.image.width
    const h = layer.image.height
    const cx = size % 2 ? ix + 0.5 : ix
    const cy = size % 2 ? iy + 0.5 : iy
    const half = size / 2
    const x0 = Math.max(0, Math.floor(cx - half))
    const y0 = Math.max(0, Math.floor(cy - half))
    const x1 = Math.min(w - 1, Math.ceil(cx + half) - 1)
    const y1 = Math.min(h - 1, Math.ceil(cy + half) - 1)
    const r2 = half * half
    const color = parseHex(this.gesture.color)
    const op = Math.min(1, Math.max(0, this.gesture.opacity))
    const data = layer.image.data
    const square = this.gesture.shape === 'square'
    const eraser = this.gesture.tool === 'eraser'

    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const inside = square
          ? Math.abs(px + 0.5 - cx) <= half && Math.abs(py + 0.5 - cy) <= half
          : (px + 0.5 - cx) * (px + 0.5 - cx) + (py + 0.5 - cy) * (py + 0.5 - cy) <=
            r2
        if (!inside) continue
        const mi = py * w + px
        const di = mi * 4
        let patch = layer.gestureOrig.get(di)
        if (!patch) {
          layer.mask[mi] = 1
          patch = {
            idx: di,
            r: data[di],
            g: data[di + 1],
            b: data[di + 2],
            a: data[di + 3]
          }
          layer.gesturePatches.push(patch)
          layer.gestureOrig.set(di, patch)
        }
        const ad = patch.a / 255
        const rd = patch.r
        const gd = patch.g
        const bd = patch.b
        const prevA = data[di + 3]
        if (eraser) {
          const a = ad * (1 - op)
          const aa = Math.round(a * 255)
          data[di] = aa === 0 ? 0 : rd
          data[di + 1] = aa === 0 ? 0 : gd
          data[di + 2] = aa === 0 ? 0 : bd
          data[di + 3] = aa
        } else {
          const a = op + ad * (1 - op)
          const aa = Math.round(a * 255)
          if (aa === 0) {
            data[di] = 0
            data[di + 1] = 0
            data[di + 2] = 0
            data[di + 3] = 0
          } else {
            data[di] = Math.round((color.r * op + rd * ad * (1 - op)) / a)
            data[di + 1] = Math.round((color.g * op + gd * ad * (1 - op)) / a)
            data[di + 2] = Math.round((color.b * op + bd * ad * (1 - op)) / a)
            data[di + 3] = aa
          }
        }
        const nextA = data[di + 3]
        if (prevA === 0 && nextA > 0) layer.opaqueCount++
        else if (prevA > 0 && nextA === 0) layer.opaqueCount--
        this.expandDirty(layer, px, py)
      }
    }
    layer.dirty = layer.opaqueCount > 0
  }

  private bresenham(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    plot: (x: number, y: number) => void
  ): void {
    let x = x0
    let y = y0
    const dx = Math.abs(x1 - x0)
    const dy = Math.abs(y1 - y0)
    const sx = x0 < x1 ? 1 : -1
    const sy = y0 < y1 ? 1 : -1
    let err = dx - dy
    for (;;) {
      plot(x, y)
      if (x === x1 && y === y1) break
      const e2 = 2 * err
      if (e2 > -dy) {
        err -= dy
        x += sx
      }
      if (e2 < dx) {
        err += dx
        y += sy
      }
    }
  }

  private applyPatches(layer: PaintLayer, patches: PixelPatch[]): PixelPatch[] {
    const data = layer.image.data
    const inverse: PixelPatch[] = []
    this.resetDirty(layer)
    for (const p of patches) {
      inverse.push({
        idx: p.idx,
        r: data[p.idx],
        g: data[p.idx + 1],
        b: data[p.idx + 2],
        a: data[p.idx + 3]
      })
      data[p.idx] = p.r
      data[p.idx + 1] = p.g
      data[p.idx + 2] = p.b
      data[p.idx + 3] = p.a
      const px = (p.idx / 4) % layer.image.width
      const py = Math.floor(p.idx / 4 / layer.image.width)
      this.expandDirty(layer, px, py)
    }
    return inverse
  }

  private pushUndo(entry: UndoEntry): void {
    this.undoStack.push(entry)
    this.undoBytes += entry.bytes
    while (
      this.undoStack.length > MAX_UNDO_ENTRIES ||
      this.undoBytes > MAX_UNDO_BYTES
    ) {
      const old = this.undoStack.shift()
      if (!old) break
      this.undoBytes -= old.bytes
    }
  }

  private discardUndoForSlot(slot: number): void {
    const filter = (e: UndoEntry): boolean => e.slot !== slot
    const keptUndo = this.undoStack.filter(filter)
    const keptRedo = this.redoStack.filter(filter)
    this.undoBytes = keptUndo.reduce((n, e) => n + e.bytes, 0)
    this.undoStack = keptUndo
    this.redoStack = keptRedo
  }

  private countOpaque(image: ImageData): number {
    let n = 0
    const data = image.data
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) n++
    return n
  }

  private resetDirty(layer: PaintLayer): void {
    layer.dirtyMinX = layer.image.width
    layer.dirtyMinY = layer.image.height
    layer.dirtyMaxX = -1
    layer.dirtyMaxY = -1
  }

  private markFullDirty(layer: PaintLayer): void {
    layer.dirtyMinX = 0
    layer.dirtyMinY = 0
    layer.dirtyMaxX = layer.image.width - 1
    layer.dirtyMaxY = layer.image.height - 1
  }

  private expandDirty(layer: PaintLayer, x: number, y: number): void {
    if (x < layer.dirtyMinX) layer.dirtyMinX = x
    if (y < layer.dirtyMinY) layer.dirtyMinY = y
    if (x > layer.dirtyMaxX) layer.dirtyMaxX = x
    if (y > layer.dirtyMaxY) layer.dirtyMaxY = y
  }

  private flushDirtyRect(layer: PaintLayer): void {
    if (layer.dirtyMaxX < layer.dirtyMinX) return
    const dx = layer.dirtyMinX
    const dy = layer.dirtyMinY
    const dw = layer.dirtyMaxX - layer.dirtyMinX + 1
    const dh = layer.dirtyMaxY - layer.dirtyMinY + 1
    layer.ctx.putImageData(layer.image, 0, 0, dx, dy, dw, dh)
    this.resetDirty(layer)
  }

  private queueTextureUpdate(texture: THREE.CanvasTexture): void {
    this.dirtyTextures.add(texture)
    if (this.updateQueued) return
    this.updateQueued = true
    requestAnimationFrame(() => {
      this.updateQueued = false
      for (const tex of this.dirtyTextures) tex.needsUpdate = true
      this.dirtyTextures.clear()
    })
  }
}

function parseHex(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return { r: 255, g: 0, b: 0 }
  const n = parseInt(m[1], 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
