import type { MeshData } from '@shared/types'

export interface UvHit {
  tri: number
  b1: number
  b2: number
  b3: number
}

export interface UvIndex {
  cells: number[][]
  grid: number
}

export function flagSet(names: string[]): Set<string> {
  const s = new Set<string>()
  for (const n of names) {
    s.add(n)
    if (n.startsWith('PF_')) s.add(n.slice(3))
  }
  return s
}

function barycentric(
  u: number,
  v: number,
  u1: number,
  v1: number,
  u2: number,
  v2: number,
  u3: number,
  v3: number
): { b1: number; b2: number; b3: number } | null {
  const den = (v2 - v3) * (u1 - u3) + (u3 - u2) * (v1 - v3)
  if (Math.abs(den) < 1e-6) return null
  const b1 = ((v2 - v3) * (u - u3) + (u3 - u2) * (v - v3)) / den
  const b2 = ((v3 - v1) * (u - u3) + (u1 - u3) * (v - v3)) / den
  const b3 = 1 - b1 - b2
  return { b1, b2, b3 }
}

export function buildUvIndex(
  data: MeshData,
  slot: number,
  isHidden: (ti: number) => boolean
): UvIndex {
  const grid = 32
  const cells: number[][] = Array.from({ length: grid * grid }, () => [])
  const cell = 256 / grid

  for (let ti = 0; ti < data.triangles.length; ti++) {
    const t = data.triangles[ti]
    if (t.textureIndex !== slot || isHidden(ti)) continue
    const area =
      (t.u2 - t.u1) * (t.v3 - t.v1) - (t.u3 - t.u1) * (t.v2 - t.v1)
    if (Math.abs(area) < 1e-6) continue

    const minU = Math.min(t.u1, t.u2, t.u3)
    const maxU = Math.max(t.u1, t.u2, t.u3)
    const minV = Math.min(t.v1, t.v2, t.v3)
    const maxV = Math.max(t.v1, t.v2, t.v3)
    const x0 = Math.max(0, Math.floor(minU / cell))
    const x1 = Math.min(grid - 1, Math.floor(maxU / cell))
    const y0 = Math.max(0, Math.floor(minV / cell))
    const y1 = Math.min(grid - 1, Math.floor(maxV / cell))
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        cells[gy * grid + gx].push(ti)
      }
    }
  }

  return { cells, grid }
}

export function queryUvIndex(
  idx: UvIndex,
  data: MeshData,
  u: number,
  v: number,
  max = 8
): UvHit[] {
  if (u < 0 || u >= 256 || v < 0 || v >= 256) return []
  const cell = 256 / idx.grid
  const gx = Math.min(idx.grid - 1, Math.floor(u / cell))
  const gy = Math.min(idx.grid - 1, Math.floor(v / cell))
  const candidates = idx.cells[gy * idx.grid + gx] ?? []
  const hits: UvHit[] = []

  for (const ti of candidates) {
    const t = data.triangles[ti]
    const b = barycentric(u, v, t.u1, t.v1, t.u2, t.v2, t.u3, t.v3)
    if (!b) continue
    if (b.b1 >= -1e-6 && b.b2 >= -1e-6 && b.b3 >= -1e-6) {
      hits.push({ tri: ti, b1: b.b1, b2: b.b2, b3: b.b3 })
      if (hits.length >= max) break
    }
  }
  return hits
}
