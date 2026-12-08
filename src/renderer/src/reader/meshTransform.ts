export interface Vec3 { x: number; y: number; z: number }
export interface Rot { pitch: number; yaw: number; roll: number }

/** FRotationMatrix de Unreal (convención de vector fila: v' = v · M). Unidades: 65536 = 360°. */
export function unrealRotationMatrix(r: Rot): number[] {
  const k = (Math.PI * 2) / 65536
  const SP = Math.sin(r.pitch * k), CP = Math.cos(r.pitch * k)
  const SY = Math.sin(r.yaw * k), CY = Math.cos(r.yaw * k)
  const SR = Math.sin(r.roll * k), CR = Math.cos(r.roll * k)
  return [
    CP * CY, CP * SY, SP,
    SR * SP * CY - CR * SY, SR * SP * SY + CR * CY, -SR * CP,
    -(CR * SP * CY + SR * SY), CY * SR - CR * SP * SY, CR * CP
  ]
}

/**
 * Convierte los vértices del lector (X/8, Y/8, Z/4) a unidades de Unreal ya orientadas:
 * raw = (x*8, y*8, z*4); p = (raw - Origin) * Scale; p = p · RotOrigin.
 * Si hay RemapAnimVerts, reordena como UE Viewer (UnMesh1.cpp).
 */
export function bakeMeshVertices(
  verts: ArrayLike<Vec3>, frameVerts: number, animFrames: number,
  origin: Vec3, scale: Vec3, rotOrigin: Rot,
  remap: ArrayLike<number> = [], oldFrameVerts = 0
): Float32Array {
  const M = unrealRotationMatrix(rotOrigin)
  const out = new Float32Array(frameVerts * animFrames * 3)
  const useRemap = remap.length > 0 && oldFrameVerts > 0
  for (let f = 0; f < animFrames; f++) {
    for (let k = 0; k < frameVerts; k++) {
      const src = useRemap ? f * oldFrameVerts + remap[k] : f * frameVerts + k
      const v = verts[src]
      if (!v) continue
      const x = (v.x * 8 - origin.x) * scale.x
      const y = (v.y * 8 - origin.y) * scale.y
      const z = (v.z * 4 - origin.z) * scale.z
      const o = (f * frameVerts + k) * 3
      out[o] = x * M[0] + y * M[3] + z * M[6]
      out[o + 1] = x * M[1] + y * M[4] + z * M[7]
      out[o + 2] = x * M[2] + y * M[5] + z * M[8]
    }
  }
  return out
}
