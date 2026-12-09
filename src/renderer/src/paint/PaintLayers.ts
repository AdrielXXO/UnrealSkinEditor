import * as THREE from 'three'

export type PaintTool = 'none' | 'brush' | 'eraser'

interface PaintLayer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  texture: THREE.CanvasTexture
  undo: ImageData[]
  dirty: boolean
  strokeTemp: HTMLCanvasElement | null
  strokeCtx: CanvasRenderingContext2D | null
  strokeUndo: ImageData | null
  lastX: number | null
  lastY: number | null
  tool: PaintTool
  color: string
  size: number
  opacity: number
}

const MAX_UNDO = 10

export class PaintLayers {
  private layers = new Map<number, PaintLayer>()
  private emptyTex: THREE.DataTexture
  private updateQueued = false
  private dirtyTextures = new Set<THREE.CanvasTexture>()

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

  ensure(slot: number, width: number, height: number): PaintLayer {
    const w = Math.max(1, Math.round(width))
    const h = Math.max(1, Math.round(height))
    let layer = this.layers.get(slot)
    if (!layer) {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.clearRect(0, 0, w, h)
      const texture = new THREE.CanvasTexture(canvas)
      texture.flipY = false
      texture.colorSpace = THREE.SRGBColorSpace
      texture.needsUpdate = true
      layer = {
        canvas,
        ctx,
        texture,
        undo: [],
        dirty: false,
        strokeTemp: null,
        strokeCtx: null,
        strokeUndo: null,
        lastX: null,
        lastY: null,
        tool: 'brush',
        color: '#ff0000',
        size: 8,
        opacity: 1
      }
      this.layers.set(slot, layer)
      this.onLayerChange?.(slot)
      return layer
    }
    if (layer.canvas.width !== w || layer.canvas.height !== h) {
      const prev = layer.canvas
      const next = document.createElement('canvas')
      next.width = w
      next.height = h
      const nctx = next.getContext('2d', { willReadFrequently: true })!
      nctx.clearRect(0, 0, w, h)
      nctx.drawImage(prev, 0, 0, w, h)
      layer.canvas = next
      layer.ctx = nctx
      layer.texture.image = next
      layer.texture.needsUpdate = true
      layer.undo = []
      this.onLayerChange?.(slot)
    }
    return layer
  }

  clearAll(): void {
    for (const layer of this.layers.values()) {
      layer.texture.dispose()
    }
    this.layers.clear()
    this.dirtyTextures.clear()
  }

  clearSlot(slot: number): void {
    const layer = this.layers.get(slot)
    if (!layer) return
    layer.ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height)
    layer.undo = []
    layer.dirty = false
    layer.texture.needsUpdate = true
    this.onLayerChange?.(slot)
  }

  undo(slot: number): boolean {
    const layer = this.layers.get(slot)
    if (!layer || layer.undo.length === 0) return false
    const prev = layer.undo.pop()!
    layer.ctx.putImageData(prev, 0, 0)
    layer.dirty = this.scanDirty(layer)
    layer.texture.needsUpdate = true
    this.onLayerChange?.(slot)
    return true
  }

  beginStroke(
    slot: number,
    width: number,
    height: number,
    tool: PaintTool,
    color: string,
    size: number,
    opacity: number
  ): void {
    if (tool === 'none') return
    const layer = this.ensure(slot, width, height)
    layer.undo.push(layer.ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height))
    if (layer.undo.length > MAX_UNDO) layer.undo.shift()
    layer.strokeUndo = layer.undo[layer.undo.length - 1]
    const temp = document.createElement('canvas')
    temp.width = layer.canvas.width
    temp.height = layer.canvas.height
    const tctx = temp.getContext('2d')!
    tctx.clearRect(0, 0, temp.width, temp.height)
    layer.strokeTemp = temp
    layer.strokeCtx = tctx
    layer.lastX = null
    layer.lastY = null
    layer.tool = tool
    layer.color = color
    layer.size = size
    layer.opacity = opacity
  }

  strokeTo(slot: number, x: number, y: number): void {
    const layer = this.layers.get(slot)
    if (!layer?.strokeCtx || !layer.strokeTemp || !layer.strokeUndo) return
    const ctx = layer.strokeCtx
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = Math.max(1, layer.size)
    ctx.strokeStyle = layer.tool === 'eraser' ? '#ffffff' : layer.color
    ctx.fillStyle = ctx.strokeStyle
    if (layer.lastX == null || layer.lastY == null) {
      ctx.beginPath()
      ctx.arc(x, y, Math.max(1, layer.size) / 2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.moveTo(layer.lastX, layer.lastY)
      ctx.lineTo(x, y)
      ctx.stroke()
    }
    layer.lastX = x
    layer.lastY = y
    this.compositeStroke(layer)
    this.queueTextureUpdate(layer.texture)
  }

  endStroke(slot: number): void {
    const layer = this.layers.get(slot)
    if (!layer) return
    if (layer.strokeTemp) {
      this.compositeStroke(layer)
      layer.dirty = this.scanDirty(layer)
      layer.texture.needsUpdate = true
    }
    layer.strokeTemp = null
    layer.strokeCtx = null
    layer.strokeUndo = null
    layer.lastX = null
    layer.lastY = null
    this.onLayerChange?.(slot)
  }

  flattenOnto(base: CanvasImageSource, slot: number): HTMLCanvasElement | null {
    const layer = this.layers.get(slot)
    if (!layer || !layer.dirty) return null
    const w =
      'width' in base && typeof base.width === 'number'
        ? (base as HTMLImageElement).naturalWidth || base.width
        : layer.canvas.width
    const h =
      'height' in base && typeof base.height === 'number'
        ? (base as HTMLImageElement).naturalHeight || base.height
        : layer.canvas.height
    const c = document.createElement('canvas')
    c.width = Math.max(1, Number(w) || layer.canvas.width)
    c.height = Math.max(1, Number(h) || layer.canvas.height)
    const ctx = c.getContext('2d')!
    ctx.drawImage(base, 0, 0, c.width, c.height)
    ctx.drawImage(layer.canvas, 0, 0, c.width, c.height)
    return c
  }

  dispose(): void {
    this.clearAll()
    this.emptyTex.dispose()
  }

  private compositeStroke(layer: PaintLayer): void {
    if (!layer.strokeTemp || !layer.strokeUndo) return
    layer.ctx.putImageData(layer.strokeUndo, 0, 0)
    layer.ctx.save()
    layer.ctx.globalAlpha = layer.opacity
    layer.ctx.globalCompositeOperation =
      layer.tool === 'eraser' ? 'destination-out' : 'source-over'
    layer.ctx.drawImage(layer.strokeTemp, 0, 0)
    layer.ctx.restore()
  }

  private scanDirty(layer: PaintLayer): boolean {
    const data = layer.ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height).data
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) return true
    }
    return false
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
