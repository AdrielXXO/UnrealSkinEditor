import { UnrealPackageReader } from '@upr'
import type {
  MeshAnimSequenceData,
  MeshData,
  MeshTextureRef,
  MeshTriangleData
} from '@shared/types'

type LodLike = {
  faces?: Array<{
    wedge_index_1: number
    wedge_index_2: number
    wedge_index_3: number
    material_index: number
  }>
  wedges?: Array<{ vertex_index: number; s: number; t: number }>
  materials?: Array<{ flags: number; texture_index: number }>
}

function trianglesFromLodFaces(data: LodLike): MeshTriangleData[] {
  const faces = data.faces ?? []
  const wedges = data.wedges ?? []
  const materials = data.materials ?? []
  const out: MeshTriangleData[] = []

  for (const face of faces) {
    const w1 = wedges[face.wedge_index_1]
    const w2 = wedges[face.wedge_index_2]
    const w3 = wedges[face.wedge_index_3]
    if (!w1 || !w2 || !w3) continue
    const mat = materials[face.material_index] ?? { flags: 0, texture_index: 0 }
    out.push({
      vertexIndex1: w1.vertex_index,
      vertexIndex2: w2.vertex_index,
      vertexIndex3: w3.vertex_index,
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

function packVertices(
  vertices: Array<{ x: number; y: number; z: number }>,
  frameVerts: number,
  animFrames: number
): Float32Array {
  const expected = frameVerts * animFrames
  const count = Math.min(vertices.length, expected)
  const out = new Float32Array(expected * 3)
  for (let i = 0; i < count; i++) {
    const v = vertices[i]
    const o = i * 3
    out[o] = v.x
    out[o + 1] = v.y
    out[o + 2] = v.z
  }
  return out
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
    throw new Error(`No se encontró ${objectName} (${className ?? 'Mesh/LodMesh'}) en ${packagePath}`)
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
    geometrySource = { kind: 'triangles', note: null }
  } else if (raw.faces && raw.faces.length > 0) {
    // 227 LodMesh: triangles[] vacío; faces/wedges sí tienen geometría.
    triangles = trianglesFromLodFaces(raw)
    geometrySource = {
      kind: 'lod-faces',
      note: `triangles vacío (${raw.triangles?.length ?? 0}); geometría desde faces/wedges (${raw.faces.length} caras, ${raw.wedges?.length ?? 0} wedges).`
    }
  } else {
    throw new Error(
      `Mesh ${objectName}: triangles vacío y sin faces/wedges utilizables.`
    )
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
    vertices: packVertices(raw.vertices, raw.frame_verts, raw.anim_frames),
    triangles,
    sequences,
    textures,
    scale: raw.scale,
    origin: raw.origin,
    rotationOrigin: raw.rotation_origin,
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
            : `triangles=0; faces=${d.faces?.length ?? 0}`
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
