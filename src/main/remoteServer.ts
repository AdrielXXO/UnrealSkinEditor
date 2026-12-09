import http from 'node:http'
import https from 'node:https'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, type WebSocket } from 'ws'
import QRCode from 'qrcode'
import { t } from '@shared/i18n'
import { decodeRemoteHeader, type RemoteHeader } from '@shared/remoteProtocol'
import type {
  AppConfig,
  Language,
  LightingMode,
  MarkerMode,
  RemoteStatus,
  UiTheme
} from '@shared/types'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export function isPrivateAddress(addr: string): boolean {
  let a = addr.trim().toLowerCase()
  if (a.startsWith('::ffff:')) a = a.slice(7)
  if (a === '::1') return true
  if (a.includes(':')) {
    // fc00::/7 y fe80::/10
    if (a.startsWith('fc') || a.startsWith('fd')) return true
    if (a.startsWith('fe8') || a.startsWith('fe9') || a.startsWith('fea') || a.startsWith('feb')) {
      return true
    }
    return false
  }
  const parts = a.split('.').map((x) => Number(x))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false
  }
  const [b0, b1] = parts
  if (b0 === 127) return true
  if (b0 === 10) return true
  if (b0 === 192 && b1 === 168) return true
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true
  if (b0 === 169 && b1 === 254) return true
  return false
}

type RemoteOpts = {
  getConfig: () => AppConfig
  onStatusChange?: (status: RemoteStatus) => void
}

type ClientMeta = { alive: boolean; pendingPaint: Map<string, Buffer> }

const MAX_PUBLISH_BYTES = 64 * 1024 * 1024
const BACKPRESSURE_BYTES = 8 * 1024 * 1024
const PENDING_FLUSH_MS = 100

let opts: RemoteOpts | null = null
let server: http.Server | null = null
let wss: WebSocketServer | null = null
let heartbeatTimer: ReturnType<typeof setInterval> | null = null
let pendingTimer: ReturnType<typeof setInterval> | null = null
let desiredEnabled = false
let running = false
let listenPort = 0
let urls: string[] = []
let qrDataUrl = ''
let lastError: string | null = null
const clients = new Map<WebSocket, ClientMeta>()
// Último estado publicado por el editor; vive solo en memoria
const cache = new Map<string, Buffer>()

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.map': 'application/json'
}

function emitStatus(): void {
  opts?.onStatusChange?.(getRemoteStatus())
}

export function getRemoteStatus(): RemoteStatus {
  return {
    enabled: desiredEnabled,
    running,
    port: listenPort,
    urls: [...urls],
    qrDataUrl,
    clients: clients.size,
    error: lastError
  }
}

function tokenOk(candidate: string | null | undefined, expected: string): boolean {
  if (!candidate || !expected || candidate.length !== expected.length) return false
  try {
    return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(expected))
  } catch {
    return false
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const k = part.slice(0, i).trim()
    const v = part.slice(i + 1).trim()
    if (k) out[k] = decodeURIComponent(v)
  }
  return out
}

function queryToken(url: URL): string | null {
  return url.searchParams.get('t')
}

function requestAuthed(req: http.IncomingMessage, url: URL, token: string): boolean {
  if (tokenOk(queryToken(url), token)) return true
  const cookies = parseCookies(req.headers.cookie)
  return tokenOk(cookies.use_t, token)
}

function rejectPrivate(req: http.IncomingMessage, res?: http.ServerResponse): boolean {
  const addr = req.socket.remoteAddress || ''
  if (isPrivateAddress(addr)) return false
  if (res) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Forbidden')
  } else {
    req.socket.destroy()
  }
  return true
}

function unauthorizedHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>UnrealSkinEditor</title></head><body><p>${t('remote.badTokenPage')}</p></body></html>`
}

function setAuthCookie(res: http.ServerResponse, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `use_t=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/`
  )
}

function rendererRoot(): string {
  return path.join(__dirname, '../renderer')
}

function safeJoin(root: string, reqPath: string): string | null {
  const decoded = decodeURIComponent(reqPath.split('?')[0] || '/')
  const rel = decoded.replace(/^\/+/, '')
  const full = path.resolve(root, rel)
  const rootResolved = path.resolve(root)
  if (full !== rootResolved && !full.startsWith(rootResolved + path.sep)) return null
  return full
}

function collectUrls(port: number, token: string): string[] {
  const out: string[] = []
  const ifaces = os.networkInterfaces()
  for (const list of Object.values(ifaces)) {
    if (!list) continue
    for (const info of list) {
      if (info.internal) continue
      // Node 18.0-18.3 devolvía family numérico
      if (info.family !== 'IPv4' && (info.family as unknown) !== 4) continue
      if (!isPrivateAddress(info.address)) continue
      out.push(`http://${info.address}:${port}/?t=${token}`)
    }
  }
  out.sort((a, b) => {
    const aLocal = a.includes('://192.168.') ? 0 : 1
    const bLocal = b.includes('://192.168.') ? 0 : 1
    return aLocal - bLocal || a.localeCompare(b)
  })
  out.push(`http://localhost:${port}/?t=${token}`)
  return out
}

async function refreshUrlsAndQr(port: number, token: string): Promise<void> {
  urls = collectUrls(port, token)
  try {
    qrDataUrl = urls[0]
      ? await QRCode.toDataURL(urls[0], { margin: 1, width: 240 })
      : ''
  } catch {
    qrDataUrl = ''
  }
}

function helloPayload(cfg: AppConfig): string {
  return JSON.stringify({
    type: 'hello',
    version: 1,
    language: cfg.language,
    uiTheme: cfg.uiTheme,
    defaults: {
      lightingMode: cfg.lightingMode as LightingMode,
      markerMode: cfg.markerMode as MarkerMode,
      markerColor: cfg.markerColor,
      markerRadius: cfg.markerRadius,
      meshDefaultColor: cfg.meshDefaultColor
    }
  })
}

export function notifyPrefsChanged(): void {
  if (!opts) return
  const cfg = opts.getConfig()
  const msg = JSON.stringify({
    type: 'prefs',
    language: cfg.language as Language,
    uiTheme: cfg.uiTheme as UiTheme
  })
  broadcastRemote(msg)
}

export function broadcastRemote(data: string | Buffer): void {
  for (const ws of clients.keys()) {
    if (ws.readyState === ws.OPEN) ws.send(data)
  }
}

function sendSafe(ws: WebSocket, data: Buffer): void {
  if (ws.readyState !== ws.OPEN) return
  try {
    ws.send(data)
  } catch {
    /* ignore */
  }
}

function cacheKeyFor(header: RemoteHeader): string | null {
  const slot = header.slot
  const hasSlot = typeof slot === 'number' && Number.isInteger(slot) && slot >= 0
  switch (header.type) {
    case 'mesh':
      return 'mesh'
    case 'hidden':
      return 'hidden'
    case 'texUser':
    case 'clearUser':
      return hasSlot ? `texUser:${slot}` : null
    case 'texOriginal':
      return hasSlot ? `texOriginal:${slot}` : null
    case 'paint':
    case 'paintClear':
      return hasSlot ? `paint:${slot}` : null
    case 'clearAllUser':
      return 'texUser:*'
    case 'paintClearAll':
      return 'paint:*'
    default:
      return null
  }
}

function deleteKeysWithPrefix(map: Map<string, Buffer>, prefix: string): void {
  for (const k of [...map.keys()]) if (k.startsWith(prefix)) map.delete(k)
}

function stopPendingTimer(): void {
  if (pendingTimer) {
    clearInterval(pendingTimer)
    pendingTimer = null
  }
}

function flushPending(): void {
  let left = false
  for (const [ws, meta] of clients) {
    if (meta.pendingPaint.size === 0) continue
    if (ws.readyState !== ws.OPEN) {
      meta.pendingPaint.clear()
      continue
    }
    if (ws.bufferedAmount > BACKPRESSURE_BYTES) {
      left = true
      continue
    }
    for (const buf of meta.pendingPaint.values()) sendSafe(ws, buf)
    meta.pendingPaint.clear()
  }
  if (!left) stopPendingTimer()
}

function ensurePendingTimer(): void {
  if (!pendingTimer) pendingTimer = setInterval(flushPending, PENDING_FLUSH_MS)
}

function toArrayBuffer(data: ArrayBuffer | ArrayBufferView): ArrayBuffer | null {
  if (data instanceof ArrayBuffer) return data
  if (ArrayBuffer.isView(data)) {
    const copy = new Uint8Array(data.byteLength)
    copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    return copy.buffer
  }
  return null
}

export function publishRemote(data: ArrayBuffer | ArrayBufferView): void {
  if (!running) return
  const ab = toArrayBuffer(data)
  if (!ab || ab.byteLength > MAX_PUBLISH_BYTES) return
  let header: RemoteHeader
  try {
    header = decodeRemoteHeader(ab)
  } catch {
    return
  }
  if (!header || header.v !== 1) return
  const key = cacheKeyFor(header)
  if (!key) return
  const buf = Buffer.from(ab)

  switch (header.type) {
    case 'mesh':
      cache.clear()
      cache.set(key, buf)
      for (const meta of clients.values()) meta.pendingPaint.clear()
      break
    case 'clearUser':
    case 'paintClear':
      cache.delete(key)
      if (header.type === 'paintClear') {
        for (const meta of clients.values()) meta.pendingPaint.delete(key)
      }
      break
    case 'clearAllUser':
      deleteKeysWithPrefix(cache, 'texUser:')
      break
    case 'paintClearAll':
      deleteKeysWithPrefix(cache, 'paint:')
      for (const meta of clients.values()) meta.pendingPaint.clear()
      break
    default:
      cache.set(key, buf)
  }

  for (const [ws, meta] of clients) {
    if (ws.readyState !== ws.OPEN) continue
    if (header.type === 'paint') {
      if (ws.bufferedAmount > BACKPRESSURE_BYTES || meta.pendingPaint.size > 0) {
        meta.pendingPaint.set(key, buf)
        ensurePendingTimer()
        continue
      }
    }
    sendSafe(ws, buf)
  }
}

function sendCacheTo(ws: WebSocket): void {
  const send = (prefix: string): void => {
    for (const [k, buf] of cache) if (k.startsWith(prefix)) sendSafe(ws, buf)
  }
  const mesh = cache.get('mesh')
  if (mesh) sendSafe(ws, mesh)
  send('texOriginal:')
  send('texUser:')
  const hidden = cache.get('hidden')
  if (hidden) sendSafe(ws, hidden)
  send('paint:')
}

function dropClients(): void {
  for (const ws of [...clients.keys()]) {
    try {
      ws.close(4000, 'token regenerated')
    } catch {
      /* ignore */
    }
  }
  clients.clear()
}

function startHeartbeat(): void {
  stopHeartbeat()
  heartbeatTimer = setInterval(() => {
    for (const [ws, meta] of clients) {
      if (!meta.alive) {
        try {
          ws.terminate()
        } catch {
          /* ignore */
        }
        clients.delete(ws)
        continue
      }
      meta.alive = false
      try {
        ws.ping()
      } catch {
        clients.delete(ws)
      }
    }
    emitStatus()
  }, 15_000)
}

function stopHeartbeat(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
}

function proxyToVite(req: http.IncomingMessage, res: http.ServerResponse, url: URL): void {
  const base = process.env.ELECTRON_RENDERER_URL
  if (!base) {
    res.writeHead(500)
    res.end('No dev server')
    return
  }
  const target = new URL(base)
  let pathname = url.pathname
  if (pathname === '/' || pathname === '') pathname = '/remote.html'
  const headers = { ...req.headers, host: target.host }
  const lib = target.protocol === 'https:' ? https : http
  const upstream = lib.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      path: pathname + url.search,
      method: req.method,
      headers
    },
    (upRes) => {
      res.writeHead(upRes.statusCode || 502, upRes.headers)
      upRes.pipe(res)
    }
  )
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end('Bad gateway')
  })
  req.pipe(upstream)
}

function serveStatic(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  token: string
): void {
  const root = rendererRoot()
  let rel = url.pathname
  if (rel === '/' || rel === '/remote.html') rel = '/remote.html'
  if (rel === '/index.html') {
    res.writeHead(404)
    res.end('Not found')
    return
  }
  const filePath = safeJoin(root, rel)
  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404)
    res.end('Not found')
    return
  }
  const ext = path.extname(filePath).toLowerCase()
  const mime = MIME[ext] || 'application/octet-stream'
  const isHtml = ext === '.html'
  const headers: Record<string, string> = {
    'Content-Type': mime,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': isHtml ? 'no-store' : 'public, max-age=60'
  }
  if (tokenOk(queryToken(url), token)) setAuthCookie(res, token)
  if (req.method === 'HEAD') {
    res.writeHead(200, headers)
    res.end()
    return
  }
  res.writeHead(200, headers)
  fs.createReadStream(filePath).pipe(res)
}

function handleHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
  if (rejectPrivate(req, res)) return
  if (!opts) {
    res.writeHead(503)
    res.end('Unavailable')
    return
  }
  const cfg = opts.getConfig()
  const token = cfg.remote.token
  const host = req.headers.host || `127.0.0.1:${listenPort}`
  const url = new URL(req.url || '/', `http://${host}`)
  const method = req.method || 'GET'
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405)
    res.end('Method Not Allowed')
    return
  }

  const isPage = url.pathname === '/' || url.pathname === '/remote.html'
  if (isPage) {
    if (!tokenOk(queryToken(url), token)) {
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(unauthorizedHtml())
      return
    }
    setAuthCookie(res, token)
  } else if (!requestAuthed(req, url, token)) {
    res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(unauthorizedHtml())
    return
  }

  if (process.env.ELECTRON_RENDERER_URL) {
    proxyToVite(req, res, url)
    return
  }
  serveStatic(req, res, url, token)
}

function attachWs(req: http.IncomingMessage, socket: import('node:stream').Duplex, head: Buffer): void {
  if (!wss || !opts) {
    socket.destroy()
    return
  }
  if (rejectPrivate(req)) return
  const cfg = opts.getConfig()
  const token = cfg.remote.token
  const host = req.headers.host || `127.0.0.1:${listenPort}`
  const url = new URL(req.url || '/', `http://${host}`)
  if (url.pathname !== '/ws') {
    socket.destroy()
    return
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    if (!requestAuthed(req, url, token)) {
      ws.close(4401, 'unauthorized')
      return
    }
    clients.set(ws, { alive: true, pendingPaint: new Map() })
    ws.on('pong', () => {
      const meta = clients.get(ws)
      if (meta) meta.alive = true
    })
    ws.on('message', () => {
      // solo lectura: se ignoran mensajes del cliente
    })
    ws.on('close', () => {
      clients.delete(ws)
      emitStatus()
    })
    ws.on('error', () => {
      clients.delete(ws)
      emitStatus()
    })
    try {
      ws.send(helloPayload(cfg))
    } catch {
      /* ignore */
    }
    sendCacheTo(ws)
    emitStatus()
  })
}

async function listenOnPort(port: number): Promise<number> {
  if (!server) throw new Error('no server')
  const max = port + 10
  let lastErr: unknown = null
  for (let p = port; p <= max; p++) {
    try {
      await new Promise<void>((resolve, reject) => {
        const onErr = (err: Error): void => {
          server?.off('listening', onListen)
          reject(err)
        }
        const onListen = (): void => {
          server?.off('error', onErr)
          resolve()
        }
        server!.once('error', onErr)
        server!.once('listening', onListen)
        server!.listen(p, '0.0.0.0')
      })
      return p
    } catch (err) {
      lastErr = err
      const code = (err as NodeJS.ErrnoException)?.code
      if (code !== 'EADDRINUSE') throw err
      try {
        server.close()
      } catch {
        /* ignore */
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

export async function startRemoteServer(next: RemoteOpts): Promise<RemoteStatus> {
  await stopRemoteServer()
  opts = next
  desiredEnabled = true
  lastError = null
  const cfg = next.getConfig()
  const preferred = cfg.remote.port

  server = http.createServer((req, res) => handleHttp(req, res))
  wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 64 * 1024
  })
  server.on('upgrade', (req, socket, head) => attachWs(req, socket, head))

  try {
    listenPort = await listenOnPort(preferred)
    running = true
    await refreshUrlsAndQr(listenPort, cfg.remote.token)
    startHeartbeat()
  } catch (err) {
    running = false
    listenPort = 0
    urls = []
    qrDataUrl = ''
    lastError = t('remote.errorListen', {
      message: err instanceof Error ? err.message : String(err)
    })
    try {
      server.close()
    } catch {
      /* ignore */
    }
    server = null
    wss = null
  }
  emitStatus()
  return getRemoteStatus()
}

export async function stopRemoteServer(): Promise<RemoteStatus> {
  desiredEnabled = false
  stopHeartbeat()
  stopPendingTimer()
  dropClients()
  cache.clear()
  if (wss) {
    try {
      wss.close()
    } catch {
      /* ignore */
    }
    wss = null
  }
  if (server) {
    await new Promise<void>((resolve) => {
      server!.close(() => resolve())
    })
    server = null
  }
  running = false
  listenPort = 0
  urls = []
  qrDataUrl = ''
  lastError = null
  emitStatus()
  return getRemoteStatus()
}

export async function regenerateRemoteToken(save: (token: string) => void): Promise<RemoteStatus> {
  if (!opts) return getRemoteStatus()
  const token = crypto.randomBytes(16).toString('hex')
  save(token)
  dropClients()
  if (running && listenPort) {
    await refreshUrlsAndQr(listenPort, token)
  }
  emitStatus()
  return getRemoteStatus()
}
