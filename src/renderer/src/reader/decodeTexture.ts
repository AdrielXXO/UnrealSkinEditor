import { t } from '@shared/i18n'

/** Formatos de textura UE1 / OldUnreal 227 (valores numéricos + nombres). */
export const FORMAT = {
  P8: 0,
  RGBA7: 1,
  RGB16: 2,
  DXT1: 3,
  RGB8: 4,
  RGBA8: 5,
  NODATA: 6,
  DXT3: 7,
  DXT5: 8,
  L8: 9
} as const

export const FORMAT_NAMES: Record<number, string> = {
  [FORMAT.P8]: 'P8',
  [FORMAT.RGBA7]: 'RGBA7',
  [FORMAT.RGB16]: 'RGB16',
  [FORMAT.DXT1]: 'DXT1',
  [FORMAT.RGB8]: 'RGB8',
  [FORMAT.RGBA8]: 'RGBA8',
  [FORMAT.NODATA]: 'NODATA',
  [FORMAT.DXT3]: 'DXT3',
  [FORMAT.DXT5]: 'DXT5',
  [FORMAT.L8]: 'L8'
}

const NAME_TO_FORMAT: Record<string, number> = {
  p8: FORMAT.P8,
  texf_p8: FORMAT.P8,
  rgba7: FORMAT.RGBA7,
  texf_rgba7: FORMAT.RGBA7,
  rgb16: FORMAT.RGB16,
  texf_rgb16: FORMAT.RGB16,
  dxt1: FORMAT.DXT1,
  texf_dxt1: FORMAT.DXT1,
  rgb8: FORMAT.RGB8,
  texf_rgb8: FORMAT.RGB8,
  rgba8: FORMAT.RGBA8,
  texf_rgba8: FORMAT.RGBA8,
  bgra8: FORMAT.RGBA8,
  nodata: FORMAT.NODATA,
  texf_nodata: FORMAT.NODATA,
  dxt3: FORMAT.DXT3,
  texf_dxt3: FORMAT.DXT3,
  dxt5: FORMAT.DXT5,
  texf_dxt5: FORMAT.DXT5,
  l8: FORMAT.L8,
  texf_l8: FORMAT.L8
}

export interface MipLike {
  data: Uint8Array
  width: number
  height: number
  size: number
}

export function formatName(format: number): string {
  return FORMAT_NAMES[format] ?? `Format${format}`
}

export function resolveFormatId(raw: number | string | null | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string') {
    const key = raw.trim().toLowerCase()
    if (key in NAME_TO_FORMAT) return NAME_TO_FORMAT[key]
    const n = Number(key)
    if (Number.isFinite(n)) return n
  }
  return FORMAT.P8
}

function expectedSize(format: number, w: number, h: number): number | null {
  const bw = Math.max(1, Math.ceil(w / 4))
  const bh = Math.max(1, Math.ceil(h / 4))
  switch (format) {
    case FORMAT.P8:
    case FORMAT.L8:
      return w * h
    case FORMAT.RGB8:
      return w * h * 3
    case FORMAT.RGBA7:
    case FORMAT.RGBA8:
    case FORMAT.RGB16:
      return w * h * 4
    case FORMAT.DXT1:
      return bw * bh * 8
    case FORMAT.DXT3:
    case FORMAT.DXT5:
      return bw * bh * 16
    case FORMAT.NODATA:
      return 0
    default:
      return null
  }
}

function inferFormatFromSize(dataLen: number, w: number, h: number): number | null {
  const candidates = [
    FORMAT.P8,
    FORMAT.L8,
    FORMAT.RGB8,
    FORMAT.RGBA8,
    FORMAT.RGBA7,
    FORMAT.RGB16,
    FORMAT.DXT1,
    FORMAT.DXT3,
    FORMAT.DXT5
  ]
  for (const f of candidates) {
    const exp = expectedSize(f, w, h)
    if (exp != null && exp === dataLen) return f
  }
  return null
}

function rgb565(word: number): [number, number, number] {
  const r = (word >> 11) & 0x1f
  const g = (word >> 5) & 0x3f
  const b = word & 0x1f
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)]
}

function decodeP8(
  data: Uint8Array,
  w: number,
  h: number,
  palette: Uint8Array,
  masked: boolean
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const n = Math.min(data.length, w * h)
  for (let i = 0; i < n; i++) {
    const idx = data[i]
    const o = idx * 4
    const d = i * 4
    rgba[d] = palette[o] ?? 0
    rgba[d + 1] = palette[o + 1] ?? 0
    rgba[d + 2] = palette[o + 2] ?? 0
    rgba[d + 3] = masked && idx === 0 ? 0 : 255
  }
  return rgba
}

function decodeL8(data: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const n = Math.min(data.length, w * h)
  for (let i = 0; i < n; i++) {
    const v = data[i]
    const d = i * 4
    rgba[d] = v
    rgba[d + 1] = v
    rgba[d + 2] = v
    rgba[d + 3] = 255
  }
  return rgba
}

function decodeBgra8(data: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const n = Math.min(Math.floor(data.length / 4), w * h)
  for (let i = 0; i < n; i++) {
    const s = i * 4
    const d = i * 4
    rgba[d] = data[s + 2]
    rgba[d + 1] = data[s + 1]
    rgba[d + 2] = data[s]
    rgba[d + 3] = data[s + 3]
  }
  return rgba
}

function decodeRgba7(data: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const rgba = decodeBgra8(data, w, h)
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = Math.min(255, rgba[i] * 2)
    rgba[i + 1] = Math.min(255, rgba[i + 1] * 2)
    rgba[i + 2] = Math.min(255, rgba[i + 2] * 2)
  }
  return rgba
}

function decodeRgb8(data: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const n = Math.min(Math.floor(data.length / 3), w * h)
  for (let i = 0; i < n; i++) {
    const s = i * 3
    const d = i * 4
    rgba[d] = data[s + 2]
    rgba[d + 1] = data[s + 1]
    rgba[d + 2] = data[s]
    rgba[d + 3] = 255
  }
  return rgba
}

function decodeRgb16(data: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const n = Math.min(Math.floor(data.length / 2), w * h)
  for (let i = 0; i < n; i++) {
    const word = data[i * 2] | (data[i * 2 + 1] << 8)
    const [r, g, b] = rgb565(word)
    const d = i * 4
    rgba[d] = r
    rgba[d + 1] = g
    rgba[d + 2] = b
    rgba[d + 3] = 255
  }
  return rgba
}

function writeBlockColor(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  bx: number,
  by: number,
  data: Uint8Array,
  offset: number,
  alphaFn?: (col: number, row: number) => number
): void {
  const c0 = data[offset] | (data[offset + 1] << 8)
  const c1 = data[offset + 2] | (data[offset + 3] << 8)
  const colours: Array<[number, number, number, number]> = []
  const [r0, g0, b0] = rgb565(c0)
  const [r1, g1, b1] = rgb565(c1)
  colours[0] = [r0, g0, b0, 255]
  colours[1] = [r1, g1, b1, 255]
  if (c0 > c1) {
    colours[2] = [
      (2 * r0 + r1) / 3,
      (2 * g0 + g1) / 3,
      (2 * b0 + b1) / 3,
      255
    ]
    colours[3] = [
      (r0 + 2 * r1) / 3,
      (g0 + 2 * g1) / 3,
      (b0 + 2 * b1) / 3,
      255
    ]
  } else {
    colours[2] = [(r0 + r1) / 2, (g0 + g1) / 2, (b0 + b1) / 2, 255]
    colours[3] = [0, 0, 0, 0]
  }

  for (let row = 0; row < 4; row++) {
    const y = by * 4 + row
    if (y >= h) break
    let indices = data[offset + 4 + row]
    for (let col = 0; col < 4; col++, indices >>= 2) {
      const x = bx * 4 + col
      if (x >= w) break
      const ci = indices & 3
      const [r, g, b, aDef] = colours[ci]
      const i = (y * w + x) * 4
      rgba[i] = r
      rgba[i + 1] = g
      rgba[i + 2] = b
      rgba[i + 3] = alphaFn ? alphaFn(col, row) : aDef
    }
  }
}

function decodeDxt1(data: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const blocksAcross = Math.max(1, Math.ceil(w / 4))
  const blocksDown = Math.max(1, Math.ceil(h / 4))
  let offset = 0
  for (let by = 0; by < blocksDown; by++) {
    for (let bx = 0; bx < blocksAcross; bx++) {
      writeBlockColor(rgba, w, h, bx, by, data, offset)
      offset += 8
    }
  }
  return rgba
}

function decodeDxt3(data: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const blocksAcross = Math.max(1, Math.ceil(w / 4))
  const blocksDown = Math.max(1, Math.ceil(h / 4))
  let offset = 0
  for (let by = 0; by < blocksDown; by++) {
    for (let bx = 0; bx < blocksAcross; bx++) {
      const alphaBlock = offset
      const colorOffset = offset + 8
      const alphas: number[] = []
      for (let i = 0; i < 16; i++) {
        const byte = data[alphaBlock + (i >> 1)]
        const nibble = i & 1 ? byte >> 4 : byte & 0xf
        alphas[i] = nibble * 17
      }
      writeBlockColor(rgba, w, h, bx, by, data, colorOffset, (col, row) => alphas[row * 4 + col])
      offset += 16
    }
  }
  return rgba
}

function decodeDxt5(data: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  const blocksAcross = Math.max(1, Math.ceil(w / 4))
  const blocksDown = Math.max(1, Math.ceil(h / 4))
  let offset = 0
  for (let by = 0; by < blocksDown; by++) {
    for (let bx = 0; bx < blocksAcross; bx++) {
      const a0 = data[offset]
      const a1 = data[offset + 1]
      const alphaPalette = new Array<number>(8)
      alphaPalette[0] = a0
      alphaPalette[1] = a1
      if (a0 > a1) {
        for (let i = 1; i <= 6; i++) {
          alphaPalette[i + 1] = Math.round(((7 - i) * a0 + i * a1) / 7)
        }
      } else {
        for (let i = 1; i <= 4; i++) {
          alphaPalette[i + 1] = Math.round(((5 - i) * a0 + i * a1) / 5)
        }
        alphaPalette[6] = 0
        alphaPalette[7] = 255
      }
      let alphaBits = 0n
      for (let i = 0; i < 6; i++) {
        alphaBits |= BigInt(data[offset + 2 + i]) << BigInt(8 * i)
      }
      const alphas: number[] = []
      for (let i = 0; i < 16; i++) {
        const code = Number((alphaBits >> BigInt(3 * i)) & 7n)
        alphas[i] = alphaPalette[code]
      }
      writeBlockColor(rgba, w, h, bx, by, data, offset + 8, (col, row) => alphas[row * 4 + col])
      offset += 16
    }
  }
  return rgba
}

export function decodeMip(
  format: number,
  mip: MipLike,
  palette: Uint8Array | null,
  opts: { masked: boolean }
): { width: number; height: number; rgba: Uint8ClampedArray } {
  const w = mip.width
  const h = mip.height
  if (!mip.data || mip.size === 0 || mip.data.length === 0) {
    throw new Error(t('error.textureDataMissing'))
  }
  let fmt = format
  const exp = expectedSize(fmt, w, h)
  if (exp == null || exp !== mip.data.length) {
    const inferred = inferFormatFromSize(mip.data.length, w, h)
    if (inferred == null) {
      throw new Error(t('error.textureFormat', { format: fmt, size: mip.data.length }))
    }
    fmt = inferred
  }

  let rgba: Uint8ClampedArray
  switch (fmt) {
    case FORMAT.P8:
      if (!palette || palette.length < 256 * 4) {
        throw new Error(t('error.paletteMissing'))
      }
      rgba = decodeP8(mip.data, w, h, palette, opts.masked)
      break
    case FORMAT.DXT1:
      rgba = decodeDxt1(mip.data, w, h)
      break
    case FORMAT.DXT3:
      rgba = decodeDxt3(mip.data, w, h)
      break
    case FORMAT.DXT5:
      rgba = decodeDxt5(mip.data, w, h)
      break
    case FORMAT.RGBA8:
      rgba = decodeBgra8(mip.data, w, h)
      break
    case FORMAT.RGBA7:
      rgba = decodeRgba7(mip.data, w, h)
      break
    case FORMAT.RGB8:
      rgba = decodeRgb8(mip.data, w, h)
      break
    case FORMAT.RGB16:
      rgba = decodeRgb16(mip.data, w, h)
      break
    case FORMAT.L8:
      rgba = decodeL8(mip.data, w, h)
      break
    default:
      throw new Error(t('error.textureFormat', { format: fmt, size: mip.data.length }))
  }
  return { width: w, height: h, rgba }
}

export function paletteToRgbaBytes(
  colours: Array<{ r: number; g: number; b: number; a: number }>
): Uint8Array {
  const out = new Uint8Array(256 * 4)
  for (let i = 0; i < 256; i++) {
    const c = colours[i] ?? { r: 0, g: 0, b: 0, a: 255 }
    const o = i * 4
    out[o] = c.r
    out[o + 1] = c.g
    out[o + 2] = c.b
    out[o + 3] = 255
  }
  return out
}

export function rgbaToCanvas(
  width: number,
  height: number,
  rgba: Uint8ClampedArray
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const imageData = ctx.createImageData(width, height)
  imageData.data.set(rgba)
  ctx.putImageData(imageData, 0, 0)
  return canvas
}
