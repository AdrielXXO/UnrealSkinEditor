declare module 'gifenc' {
  export interface GifFrameOpts {
    palette?: number[][]
    delay?: number
    repeat?: number
    transparent?: number | boolean
    dispose?: number
  }

  export interface GifEncoder {
    writeFrame(
      index: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      opts?: GifFrameOpts
    ): void
    finish(): void
    bytes(): Uint8Array
    bytesView(): Uint8Array
    reset(): void
  }

  export function GIFEncoder(opts?: { initialCapacity?: number; auto?: boolean }): GifEncoder
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    opts?: object
  ): number[][]
  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: number[][],
    format?: string
  ): Uint8Array
}
