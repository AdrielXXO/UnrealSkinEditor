import { UnrealPackageReader } from '@upr'
import { t } from '@shared/i18n'
import type {
  MeshAnimSequenceData,
  MeshData,
  MeshTextureRef,
  MeshTriangleData
} from '@shared/types'
import { bakeMeshVertices, type Vec3 } from './meshTransform'

type LodLike = {
  faces?: Array<{
    wedge_index_1: number
    wedge_index_2: number
    wedge_index_3: number
    material_index: number
  }>
  wedges?: Array<{ vertex_index: number; s: number; t: number }>
  materials?: Array<{ flags: number; texture_index: number }>
  special_vertices?: number
  remap_anim_vertices?: number[]
  old_frame_verts?: number
  frame_verts?: number
}

function safeScale(scale: Vec3): Vec3 {
  return {
    x: scale.x || 1,
    y: scale.y || 1,
    z: scale.z || 1
  }
}

function trianglesFromLodFaces(
  data: LodLike,
  specialVerts: number
): MeshTriangleData[] {
  const faces = data.faces ?? []
  const wedges = data.wedges ?? []
  const materials = data.materials ?? []
  const frameVerts = data.frame_verts ?? 0
  const out: MeshTriangleData[] = []

  for (const face of faces) {
    const w1 = wedges[face.wedge_index_1]
    const w2 = wedges[face.wedge_index_2]
    const w3 = wedges[face.wedge_index_3]
    if (!w1 || !w2 || !w3) continue
    const i1 = w1.vertex_index + specialVerts
    const i2 = w2.vertex_index + specialVerts
    const i3 = w3.vertex_index + specialVerts
    if (i1 >= frameVerts || i2 >= frameVerts || i3 >= frameVerts) continue
    const mat = materials[face.material_index] ?? { flags: 0, texture_index: 0 }
    out.push({
      vertexIndex1: i1,
      vertexIndex2: i2,
      vertexIndex3: i3,
      u1: w1.s,
      v1: w1.t,
      u2: w2.s,
      v2: w2.t,
      u3: w3.s,
      v3: w3.t,
      flags: mat.flags,
      textureIndex: mat.texture_index
    })
  }
  return out
}

function frame0HeightUu(vertices: Float32Array, frameVerts: number): number {
  if (frameVerts <= 0 || vertices.length < 3) return 0
  let minZ = Infinity
  let maxZ = -Infinity
  for (let i = 0; i < frameVerts; i++) {
    const z = vertices[i * 3 + 2]
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  return maxZ - minZ
}

export async function loadMeshFromPackageBuffer(
  buffer: ArrayBuffer,
  packagePath: string,
  objectName: string,
  className?: string
): Promise<MeshData> {
  const reader = await UnrealPackageReader.load(buffer)
  const entry = reader.exportTable.find(
    (e) =>
      e.objectName === objectName &&
      (className ? e.className === className : e.className === 'Mesh' || e.className === 'LodMesh')
  )
  if (!entry) {
    throw new Error(t('error.meshNotFound', {
      name: objectName,
      className: className ?? 'Mesh/LodMesh',
      path: packagePath
    }))
  }

  const raw = entry.readData() as {
    vertices: Array<{ x: number; y: number; z: number }>
    triangles: Array<{
      vertex_index_1: number
      vertex_index_2: number
      vertex_index_3: number
      vertex_1_u: number
      vertex_1_v: number
      vertex_2_u: number
      vertex_2_v: number
      vertex_3_u: number
      vertex_3_v: number
      flags: number
      texture_index: number
    }>
    anim_sequences: Array<{
      name: string
      group: string
      start_frame: number
      frame_count: number
      rate: number
    }>
    textures: Array<{
      isExportTableObject?: () => boolean
      objectName?: string
      className?: string | null
      packageName?: string
    } | null>
    frame_verts: number
    anim_frames: number
    scale: { x: number; y: number; z: number }
    origin: { x: number; y: number; z: number }
    rotation_origin: { pitch: number; yaw: number; roll: number }
  } & LodLike

  const specialVerts = raw.special_vertices ?? 0
  const scale = safeScale(raw.scale)
  const vertices = bakeMeshVertices(
    raw.vertices,
    raw.frame_verts,
    raw.anim_frames,
    raw.origin,
    scale,
    raw.rotation_origin,
    raw.remap_anim_vertices ?? [],
    raw.old_frame_verts ?? 0
  )
  const frame0Height = frame0HeightUu(vertices, raw.frame_verts)

  let triangles: MeshTriangleData[]
  let geometrySource: MeshData['geometrySource']

  if (raw.triangles && raw.triangles.length > 0) {
    triangles = raw.triangles.map((t) => ({
      vertexIndex1: t.vertex_index_1,
      vertexIndex2: t.vertex_index_2,
      vertexIndex3: t.vertex_index_3,
      u1: t.vertex_1_u,
      v1: t.vertex_1_v,
      u2: t.vertex_2_u,
      v2: t.vertex_2_v,
      u3: t.vertex_3_u,
      v3: t.vertex_3_v,
      flags: t.flags,
      textureIndex: t.texture_index
    }))
    geometrySource = {
      kind: 'triangles',
      note: t('mesh.geometryTriangles', {
        specialVerts,
        height: frame0Height.toFixed(1)
      })
    }
  } else if (raw.faces && raw.faces.length > 0) {
    // 227 LodMesh: triangles[] vacío; faces/wedges sí tienen geometría.
    // special_faces = arma invisible: no se usan.
    triangles = trianglesFromLodFaces(
      { ...raw, frame_verts: raw.frame_verts },
      specialVerts
    )
    geometrySource = {
      kind: 'lod-faces',
      note: t('mesh.geometryLod', {
        triangles: raw.triangles?.length ?? 0,
        faces: raw.faces.length,
        wedges: raw.wedges?.length ?? 0,
        specialVerts,
        height: frame0Height.toFixed(1)
      })
    }
  } else {
    throw new Error(t('error.meshGeometry', { name: objectName }))
  }

  const sequences: MeshAnimSequenceData[] = (raw.anim_sequences ?? []).map((s) => ({
    name: s.name,
    group: s.group,
    startFrame: s.start_frame,
    frameCount: s.frame_count,
    rate: s.rate
  }))

  const textures: MeshTextureRef[] = (raw.textures ?? []).map((t, index) => {
    if (!t) return { index, name: null, className: null, packageName: null }
    return {
      index,
      name: t.objectName ?? null,
      className: t.className ?? null,
      packageName: t.packageName ?? null
    }
  })

  const polyFlagNames = triangles.map((t) => reader.getPolyFlags(t.flags))

  return {
    objectName: entry.objectName,
    className: entry.className ?? className ?? 'LodMesh',
    packagePath,
    packageVersion: reader.version,
    frameVerts: raw.frame_verts,
    animFrames: raw.anim_frames,
    vertices,
    triangles,
    sequences,
    textures,
    scale: raw.scale,
    origin: raw.origin,
    rotationOrigin: raw.rotation_origin,
    specialVerts,
    geometrySource,
    polyFlagNames
  }
}

export async function summarizePackageMeshes(
  buffer: ArrayBuffer,
  detailNames?: string[]
): Promise<{
  version: number
  names: number
  exports: number
  imports: number
  meshes: Array<{
    objectName: string
    className: string
    frameVerts: number | null
    animFrames: number | null
    triangleCount: number | null
    sequenceCount: number | null
    geometryNote: string | null
  }>
}> {
  const reader = await UnrealPackageReader.load(buffer)
  const detail = new Set((detailNames ?? []).map((n) => n.toLowerCase()))
  const meshes = []

  for (const e of reader.exportTable) {
    if (e.className !== 'Mesh' && e.className !== 'LodMesh') continue
    const wantDetail = detail.size === 0 || detail.has(e.objectName.toLowerCase())
    if (!wantDetail) {
      meshes.push({
        objectName: e.objectName,
        className: e.className,
        frameVerts: null,
        animFrames: null,
        triangleCount: null,
        sequenceCount: null,
        geometryNote: null
      })
      continue
    }
    try {
      const d = e.readData() as {
        frame_verts: number
        anim_frames: number
        triangles: unknown[]
        anim_sequences: unknown[]
        faces?: unknown[]
        wedges?: unknown[]
        special_vertices?: number
      }
      const triCount =
        d.triangles?.length > 0 ? d.triangles.length : (d.faces?.length ?? 0)
      meshes.push({
        objectName: e.objectName,
        className: e.className,
        frameVerts: d.frame_verts,
        animFrames: d.anim_frames,
        triangleCount: triCount,
        sequenceCount: d.anim_sequences?.length ?? 0,
        geometryNote:
          d.triangles?.length > 0
            ? null
            : `triangles=0; faces=${d.faces?.length ?? 0}; specialVerts=${d.special_vertices ?? 0}`
      })
    } catch (err) {
      meshes.push({
        objectName: e.objectName,
        className: e.className ?? '?',
        frameVerts: 0,
        animFrames: 0,
        triangleCount: 0,
        sequenceCount: 0,
        geometryNote: err instanceof Error ? err.message : String(err)
      })
    }
  }

  return {
    version: reader.version,
    names: reader.nameTable.length,
    exports: reader.exportTable.length,
    imports: reader.importTable.length,
    meshes
  }
}

export { UnrealPackageReader }
