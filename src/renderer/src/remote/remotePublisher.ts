import type { MeshData, RemoteStatus } from '@shared/types'
import {
  encodeRemoteMessage,
  type RemoteHeader,
  type RemoteMessageType
} from '@shared/remoteProtocol'
import type { MeshViewer, ViewerImage, ViewerSyncEvent } from '../viewer/MeshViewer'
import type { PaintLayers } from '../paint/PaintLayers'

export type RemotePublishInfo = {
  at: number
  meshName: string | null
  textures: number
  paintLayers: number
}

export type RemotePublisher = {
  markPaintDirty: (slot: number) => void
  flushPaint: () => void
  clearPaint: (slot?: number) => void
  setStatus: (status: RemoteStatus) => void
  publishSnapshot: () => void
}

const PAINT_INTERVAL_MS = 250

function canvasToPng(canvas: HTMLCanvasElement): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('toBlob failed'))
        return
      }
      blob.arrayBuffer().then(resolve, reject)
    }, 'image/png')
  })
}

function imageToPng(image: ViewerImage): Promise<ArrayBuffer> {
  if (image instanceof HTMLCanvasElement) return canvasToPng(image)
  const w = image instanceof HTMLImageElement ? image.naturalWidth || image.width : image.width
  const h = image instanceof HTMLImageElement ? image.naturalHeight || image.height : image.height
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, w)
  canvas.height = Math.max(1, h)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, 0, 0)
  return canvasToPng(canvas)
}

function meshPayload(data: MeshData): { meta: unknown; parts: ArrayBuffer[] } {
  const { vertices, triangles, ...meta } = data
  const n = triangles.length
  const idx = new Uint32Array(n * 5)
  const uv = new Float32Array(n * 6)
  for (let i = 0; i < n; i++) {
    const tri = triangles[i]
    const a = i * 5
    idx[a] = tri.vertexIndex1
    idx[a + 1] = tri.vertexIndex2
    idx[a + 2] = tri.vertexIndex3
    idx[a + 3] = tri.flags
    idx[a + 4] = tri.textureIndex
    const b = i * 6
    uv[b] = tri.u1
    uv[b + 1] = tri.v1
    uv[b + 2] = tri.u2
    uv[b + 3] = tri.v2
    uv[b + 4] = tri.u3
    uv[b + 5] = tri.v3
  }
  return { meta, parts: [vertices.slice().buffer, idx.buffer, uv.buffer] }
}

export function createRemotePublisher(opts: {
  viewer: MeshViewer
  paintLayers: PaintLayers
  publish: (buf: ArrayBuffer) => void
  onPublished?: (info: RemotePublishInfo) => void
}): RemotePublisher {
  const { viewer, paintLayers, publish } = opts
  let running = false
  let clients = 0
  let seq = 0
  let meshRev = 0
  let mesh: MeshData | null = null
  const userImages = new Map<number, ViewerImage>()
  const originalImages = new Map<number, ViewerImage>()
  let hidden: number[] = []
  const paintSlots = new Set<number>()
  const paintSent = new Set<number>()
  const paintDirty = new Set<number>()
  const paintTimers = new Map<number, ReturnType<typeof setTimeout>>()
  const paintLastAt = new Map<number, number>()
  // La codificación PNG es asíncrona: se publica en el orden en que se generó cada evento
  let queue: Promise<void> = Promise.resolve()

  function notePublished(type: RemoteMessageType, slot: number | undefined): void {
    if (type === 'paint' && slot != null) paintSent.add(slot)
    else if (type === 'paintClear' && slot != null) paintSent.delete(slot)
    else if (type === 'paintClearAll' || type === 'mesh') paintSent.clear()
    opts.onPublished?.({
      at: Date.now(),
      meshName: mesh?.objectName ?? null,
      textures: userImages.size + originalImages.size,
      paintLayers: paintSent.size
    })
  }

  function send(
    type: RemoteMessageType,
    key: string,
    extra: Partial<RemoteHeader> = {},
    parts: ArrayBuffer[] | Promise<ArrayBuffer[]> = []
  ): void {
    const header: RemoteHeader = { v: 1, type, key, seq: ++seq, meshRev, ...extra }
    const ready = Promise.resolve(parts).catch(() => null)
    queue = queue.then(async () => {
      const p = await ready
      if (!p || !running) return
      try {
        publish(encodeRemoteMessage(header, p))
      } catch {
        return
      }
      notePublished(type, header.slot)
    })
  }

  function sendMesh(): void {
    if (!mesh) return
    const { meta, parts } = meshPayload(mesh)
    send('mesh', 'mesh', { meta }, parts)
  }

  function sendImage(type: 'texUser' | 'texOriginal', slot: number, image: ViewerImage): void {
    const png = imageToPng(image).then((b) => [b])
    send(type, `${type}:${slot}`, { slot, mime: 'image/png' }, png)
  }

  function sendHidden(): void {
    send('hidden', 'hidden', { hidden: [...hidden] })
  }

  function cancelPaintSlot(slot: number): void {
    paintDirty.delete(slot)
    const timer = paintTimers.get(slot)
    if (timer) clearTimeout(timer)
    paintTimers.delete(slot)
  }

  function cancelAllPaint(): void {
    for (const timer of paintTimers.values()) clearTimeout(timer)
    paintTimers.clear()
    paintDirty.clear()
  }

  function sendPaint(slot: number): void {
    cancelPaintSlot(slot)
    paintLastAt.set(slot, performance.now())
    const canvas = paintLayers.getCanvas(slot)
    const key = `paint:${slot}`
    if (!canvas || !paintLayers.hasContent(slot)) {
      send('paintClear', key, { slot })
      return
    }
    // toBlob copia el bitmap del canvas en el momento de la llamada
    const png = canvasToPng(canvas).then((b) => [b])
    send('paint', key, { slot, mime: 'image/png' }, png)
  }

  function publishPaintLayers(): void {
    for (const slot of paintSlots) {
      if (paintLayers.hasContent(slot) || paintLayers.getCanvas(slot)) sendPaint(slot)
    }
  }

  function canSendPaint(): boolean {
    return running && clients > 0
  }

  function markPaintDirty(slot: number): void {
    paintSlots.add(slot)
    if (!canSendPaint()) return
    paintDirty.add(slot)
    if (paintTimers.has(slot)) return
    const last = paintLastAt.get(slot)
    const wait = last == null ? 0 : Math.max(0, last + PAINT_INTERVAL_MS - performance.now())
    paintTimers.set(
      slot,
      setTimeout(() => {
        paintTimers.delete(slot)
        if (paintDirty.has(slot) && canSendPaint()) sendPaint(slot)
      }, wait)
    )
  }

  function flushPaint(): void {
    if (!canSendPaint()) {
      cancelAllPaint()
      return
    }
    for (const slot of [...paintDirty]) sendPaint(slot)
  }

  function clearPaint(slot?: number): void {
    if (slot == null) {
      cancelAllPaint()
      paintSlots.clear()
      if (running) send('paintClearAll', 'paint:*')
      return
    }
    cancelPaintSlot(slot)
    if (running) send('paintClear', `paint:${slot}`, { slot })
  }

  function publishSnapshot(): void {
    if (!running) return
    if (mesh) sendMesh()
    for (const [slot, image] of originalImages) sendImage('texOriginal', slot, image)
    for (const [slot, image] of userImages) sendImage('texUser', slot, image)
    if (mesh) sendHidden()
    if (clients > 0) publishPaintLayers()
  }

  function setStatus(status: RemoteStatus): void {
    const wasRunning = running
    const prevClients = clients
    running = !!status.running
    clients = running ? status.clients : 0
    if (!running) {
      cancelAllPaint()
      return
    }
    if (!wasRunning) {
      publishSnapshot()
      return
    }
    if (prevClients === 0 && clients > 0) publishPaintLayers()
  }

  function onSync(ev: ViewerSyncEvent): void {
    switch (ev.kind) {
      case 'mesh':
        mesh = ev.data
        meshRev++
        userImages.clear()
        originalImages.clear()
        hidden = []
        if (running) sendMesh()
        break
      case 'texUser':
        userImages.set(ev.slot, ev.image)
        if (running) sendImage('texUser', ev.slot, ev.image)
        break
      case 'texOriginal':
        originalImages.set(ev.slot, ev.image)
        if (running) sendImage('texOriginal', ev.slot, ev.image)
        break
      case 'clearUser':
        userImages.delete(ev.slot)
        if (running) send('clearUser', `texUser:${ev.slot}`, { slot: ev.slot })
        break
      case 'clearAllUser':
        userImages.clear()
        if (running) send('clearAllUser', 'texUser:*')
        break
      case 'hidden':
        hidden = [...ev.hidden]
        if (running) sendHidden()
        break
    }
  }

  const prev = viewer.onSync
  viewer.onSync = (ev) => {
    prev?.(ev)
    onSync(ev)
  }

  return { markPaintDirty, flushPaint, clearPaint, setStatus, publishSnapshot }
}
