export type RemoteMessageType =
  | 'mesh'
  | 'texUser'
  | 'texOriginal'
  | 'clearUser'
  | 'clearAllUser'
  | 'hidden'
  | 'paint'
  | 'paintClear'
  | 'paintClearAll'

export interface RemoteHeader {
  v: 1
  type: RemoteMessageType
  key: string
  seq: number
  meshRev: number
  slot?: number
  mime?: string
  meta?: unknown
  hidden?: number[]
  parts?: number[]
}

export function encodeRemoteMessage(
  header: RemoteHeader,
  parts: ArrayBuffer[]
): ArrayBuffer {
  const withParts: RemoteHeader = {
    ...header,
    parts: parts.map((p) => p.byteLength)
  }
  const headerBytes = new TextEncoder().encode(JSON.stringify(withParts))
  let partsLen = 0
  for (const p of parts) partsLen += p.byteLength
  const out = new ArrayBuffer(4 + headerBytes.byteLength + partsLen)
  const view = new DataView(out)
  view.setUint32(0, headerBytes.byteLength, true)
  new Uint8Array(out, 4, headerBytes.byteLength).set(headerBytes)
  let offset = 4 + headerBytes.byteLength
  for (const p of parts) {
    new Uint8Array(out, offset, p.byteLength).set(new Uint8Array(p))
    offset += p.byteLength
  }
  return out
}

export function decodeRemoteHeader(buf: ArrayBuffer): RemoteHeader {
  if (buf.byteLength < 4) throw new Error('remote message too short')
  const view = new DataView(buf)
  const headerLen = view.getUint32(0, true)
  if (headerLen <= 0 || 4 + headerLen > buf.byteLength) {
    throw new Error('remote header length invalid')
  }
  const json = new TextDecoder().decode(new Uint8Array(buf, 4, headerLen))
  return JSON.parse(json) as RemoteHeader
}

export function decodeRemoteMessage(buf: ArrayBuffer): {
  header: RemoteHeader
  parts: ArrayBuffer[]
} {
  const header = decodeRemoteHeader(buf)
  const view = new DataView(buf)
  const headerLen = view.getUint32(0, true)
  let offset = 4 + headerLen
  const sizes = header.parts ?? []
  const parts: ArrayBuffer[] = []
  for (const size of sizes) {
    if (size < 0 || offset + size > buf.byteLength) {
      throw new Error('remote part length invalid')
    }
    parts.push(buf.slice(offset, offset + size))
    offset += size
  }
  return { header, parts }
}
