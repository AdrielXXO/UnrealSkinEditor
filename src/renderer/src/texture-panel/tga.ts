import { t } from '@shared/i18n'

/**
 * Decodificador TGA mínimo: tipos 2 (sin comprimir) y 10 (RLE), 24/32 bits, sin colormap.
 * Bit 5 del descriptor = origen arriba.
 */
export function decodeTga(buffer: ArrayBuffer): HTMLCanvasElement {
  const view = new DataView(buffer)
  if (view.byteLength < 18) throw new Error(t('error.tgaShortHeader'))

  const idLength = view.getUint8(0)
  const colorMapType = view.getUint8(1)
  const imageType = view.getUint8(2)
  if (colorMapType !== 0) {
    throw new Error(t('error.tgaColorMap'))
  }
  if (imageType !== 2 && imageType !== 10) {
    throw new Error(t('error.tgaType', { type: imageType }))
  }

  const width = view.getUint16(12, true)
  const height = view.getUint16(14, true)
  const pixelDepth = view.getUint8(16)
  const descriptor = view.getUint8(17)
  if (pixelDepth !== 24 && pixelDepth !== 32) {
    throw new Error(t('error.tgaDepth', { depth: pixelDepth }))
  }
  if (width <= 0 || height <= 0) throw new Error(t('error.tgaSize'))

  const bytesPerPixel = pixelDepth / 8
  const topOrigin = (descriptor & 0x20) !== 0
  let offset = 18 + idLength
  if (offset > view.byteLength) throw new Error(t('error.tgaOffset'))

  const rgba = new Uint8ClampedArray(width * height * 4)

  const writePixel = (i: number, b: number, g: number, r: number, a: number): void => {
    const o = i * 4
    rgba[o] = r
    rgba[o + 1] = g
    rgba[o + 2] = b
    rgba[o + 3] = a
  }

  const readPixel = (): { b: number; g: number; r: number; a: number } => {
    const b = view.getUint8(offset++)
    const g = view.getUint8(offset++)
    const r = view.getUint8(offset++)
    const a = bytesPerPixel === 4 ? view.getUint8(offset++) : 255
    return { b, g, r, a }
  }

  const total = width * height
  if (imageType === 2) {
    for (let i = 0; i < total; i++) {
      const p = readPixel()
      writePixel(i, p.b, p.g, p.r, p.a)
    }
  } else {
    let i = 0
    while (i < total) {
      const packet = view.getUint8(offset++)
      const count = (packet & 0x7f) + 1
      if (packet & 0x80) {
        const p = readPixel()
        for (let n = 0; n < count && i < total; n++, i++) {
          writePixel(i, p.b, p.g, p.r, p.a)
        }
      } else {
        for (let n = 0; n < count && i < total; n++, i++) {
          const p = readPixel()
          writePixel(i, p.b, p.g, p.r, p.a)
        }
      }
    }
  }

  if (!topOrigin) {
    const row = width * 4
    const tmp = new Uint8ClampedArray(row)
    for (let y = 0; y < Math.floor(height / 2); y++) {
      const top = y * row
      const bot = (height - 1 - y) * row
      tmp.set(rgba.subarray(top, top + row))
      rgba.copyWithin(top, bot, bot + row)
      rgba.set(tmp, bot)
    }
  }

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.putImageData(new ImageData(rgba, width, height), 0, 0)
  return canvas
}
