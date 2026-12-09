import type { Language, LightingMode, MarkerMode, UiTheme } from '@shared/types'

export type RemoteHello = {
  type: 'hello'
  version: number
  language: Language
  uiTheme: UiTheme
  defaults: {
    lightingMode: LightingMode
    markerMode: MarkerMode
    markerColor: string
    markerRadius: number
    meshDefaultColor: string
  }
}

export type RemotePrefs = {
  type: 'prefs'
  language: Language
  uiTheme: UiTheme
}

export type RemoteSocketState = 'connecting' | 'open' | 'reconnecting' | 'badToken' | 'offline'

export type RemoteHandlers = {
  onState?: (state: RemoteSocketState) => void
  onHello?: (msg: RemoteHello) => void
  onPrefs?: (msg: RemotePrefs) => void
  onBinary?: (data: ArrayBuffer) => void
}

export type RemoteConnection = {
  close: () => void
}

const RETRY_DELAYS = [1000, 2000, 5000, 5000]
const CLOSE_BAD_TOKEN = 4401

function socketUrl(token: string): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${location.host}/ws?t=${encodeURIComponent(token)}`
}

export function connectRemote(token: string, handlers: RemoteHandlers): RemoteConnection {
  let ws: WebSocket | null = null
  let attempt = 0
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let stopped = false
  let badToken = false

  const setState = (s: RemoteSocketState): void => handlers.onState?.(s)

  const dispatch = (raw: string): void => {
    let msg: unknown
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object') return
    const type = (msg as { type?: unknown }).type
    switch (type) {
      case 'hello':
        handlers.onHello?.(msg as RemoteHello)
        break
      case 'prefs':
        handlers.onPrefs?.(msg as RemotePrefs)
        break
      default:
        break
    }
  }

  const clearRetry = (): void => {
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
  }

  const scheduleRetry = (): void => {
    if (stopped || badToken) return
    clearRetry()
    const delay = RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]
    attempt++
    setState(navigator.onLine === false ? 'offline' : 'reconnecting')
    retryTimer = setTimeout(() => {
      retryTimer = null
      open()
    }, delay)
  }

  const open = (): void => {
    if (stopped || badToken) return
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return
    setState(attempt === 0 ? 'connecting' : 'reconnecting')
    let sock: WebSocket
    try {
      sock = new WebSocket(socketUrl(token))
    } catch {
      scheduleRetry()
      return
    }
    sock.binaryType = 'arraybuffer'
    ws = sock
    sock.onopen = () => {
      attempt = 0
      setState('open')
    }
    sock.onmessage = (e) => {
      if (typeof e.data === 'string') dispatch(e.data)
      else if (e.data instanceof ArrayBuffer) handlers.onBinary?.(e.data)
    }
    sock.onclose = (e) => {
      if (ws === sock) ws = null
      if (e.code === CLOSE_BAD_TOKEN) {
        badToken = true
        clearRetry()
        setState('badToken')
        return
      }
      scheduleRetry()
    }
    sock.onerror = () => {
      // onclose se dispara después y agenda el reintento
    }
  }

  const retryNow = (): void => {
    if (stopped || badToken) return
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return
    clearRetry()
    attempt = 0
    open()
  }

  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') retryNow()
  }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('online', retryNow)

  open()

  return {
    close: () => {
      stopped = true
      clearRetry()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', retryNow)
      if (ws) {
        try {
          ws.close()
        } catch {
          // ignorar
        }
        ws = null
      }
    }
  }
}
