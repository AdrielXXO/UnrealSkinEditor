import { UnrealPackageReader } from '@upr'
import type { MeshData } from '@shared/types'
import { t } from '@shared/i18n'
import {
  decodeMip,
  formatName,
  paletteToRgbaBytes,
  resolveFormatId,
  rgbaToCanvas,
  type MipLike
} from './decodeTexture'

export interface OriginalTexture {
  slot: number
  name: string
  packageName: string
  format: string
  width: number
  height: number
  rgba: Uint8ClampedArray
  canvas: HTMLCanvasElement
  sourcePath: string
}

export interface ResolveTextureDeps {
  loadReader: (packagePath: string) => Promise<UnrealPackageReader>
  findPackage: (name: string) => Promise<string | null>
  log?: (msg: string, cls?: string) => void
}

type TableObj = {
  objectName: string
  className: string | null
  packageName: string | null
  getProp: (name: string) => { type?: string; value?: unknown } | undefined
  readData: () => { mip_maps?: MipLike[]; colours?: Array<{ r: number; g: number; b: number; a: number }> } | null
  isExportTableObject?: () => boolean
  isImportTableObject?: () => boolean
  uppermostPackageObjectName?: string
}

function slotIndices(mesh: MeshData): number[] {
  const used = new Set<number>()
  for (const t of mesh.triangles) used.add(t.textureIndex)
  return [...used].sort((a, b) => a - b)
}

function slotMasked(mesh: MeshData, slot: number): boolean {
  for (let ti = 0; ti < mesh.triangles.length; ti++) {
    if (mesh.triangles[ti].textureIndex !== slot) continue
    const names = mesh.polyFlagNames[ti] ?? []
    if (names.some((n) => n === 'PF_Masked' || n === 'Masked')) return true
  }
  return false
}

function isTextureClass(className: string | null): boolean {
  if (!className) return false
  const c = className.toLowerCase()
  return c === 'texture' || c === 'scriptedtexture' || c.endsWith('texture')
}

async function resolvePackagePath(
  preferred: string | null | undefined,
  meshPackagePath: string,
  findPackage: ResolveTextureDeps['findPackage']
): Promise<string> {
  if (!preferred) return meshPackagePath
  const meshStem = meshPackagePath.replace(/^.*[/\\]/, '').replace(/\.(u|utx)$/i, '')
  if (preferred.toLowerCase() === meshStem.toLowerCase()) return meshPackagePath
  const found = await findPackage(preferred)
  return found ?? meshPackagePath
}

function findTextureExport(reader: UnrealPackageReader, name: string): TableObj | null {
  const wanted = name.toLowerCase()
  const textures = reader.getTextureObjects() as unknown as TableObj[]
  const hit = textures.find((e) => e.objectName.toLowerCase() === wanted)
  if (hit) return hit
  for (const e of reader.exportTable as unknown as TableObj[]) {
    if (e.objectName.toLowerCase() === wanted && isTextureClass(e.className)) return e
  }
  return null
}

function paletteFromObject(obj: TableObj): Uint8Array | null {
  const data = obj.readData()
  if (!data?.colours) return null
  return paletteToRgbaBytes(data.colours)
}

export async function resolveSlotTextures(
  mesh: MeshData,
  packagePath: string,
  deps: ResolveTextureDeps
): Promise<Map<number, OriginalTexture>> {
  const out = new Map<number, OriginalTexture>()
  const readerCache = new Map<string, UnrealPackageReader>()
  const log = deps.log ?? (() => undefined)

  const getReader = async (path: string): Promise<UnrealPackageReader> => {
    let r = readerCache.get(path)
    if (!r) {
      r = await deps.loadReader(path)
      readerCache.set(path, r)
    }
    return r
  }

  const loadPaletteFromRef = (ref: unknown, reader: UnrealPackageReader): Uint8Array | null => {
    if (!ref || typeof ref !== 'object') return null
    const obj = ref as TableObj
    if (typeof obj.readData === 'function') {
      try {
        const fromObj = paletteFromObject(obj)
        if (fromObj) return fromObj
      } catch {
        // sin paleta usable en el objeto: probar por objectName
      }
    }
    if (typeof obj.objectName === 'string') {
      const palExport = (reader.exportTable as unknown as TableObj[]).find(
        (e) => e.objectName === obj.objectName && e.className === 'Palette'
      )
      if (palExport) return paletteFromObject(palExport)
    }
    return null
  }

  for (const slot of slotIndices(mesh)) {
    const ref = mesh.textures[slot]
    if (!ref?.name) {
      log(t('log.originalMissing', { slot }), 'warn')
      continue
    }
    try {
      const pkgName = ref.packageName
      const texPath = await resolvePackagePath(pkgName, packagePath, deps.findPackage)
      const reader = await getReader(texPath)
      const texObj = findTextureExport(reader, ref.name)
      if (!texObj) {
        throw new Error(t('error.textureNotFound', { name: ref.name, path: texPath }))
      }

      const data = texObj.readData()
      const mips = data?.mip_maps ?? []
      if (mips.length === 0) {
        throw new Error(t('error.textureDataMissing'))
      }
      const mip = mips[0]
      if (!mip || mip.size === 0) {
        throw new Error(t('error.textureDataMissing'))
      }

      const formatProp = texObj.getProp('Format') ?? texObj.getProp('format')
      const formatId = resolveFormatId(
        formatProp && 'value' in formatProp ? (formatProp.value as number | string) : 0
      )

      const bMaskedProp = texObj.getProp('bMasked')
      const texMasked =
        bMaskedProp && 'value' in bMaskedProp ? Boolean(bMaskedProp.value) : false
      const masked = texMasked || slotMasked(mesh, slot)

      let palette: Uint8Array | null = null
      const palProp = texObj.getProp('Palette') ?? texObj.getProp('palette')
      if (palProp && 'value' in palProp && palProp.value) {
        palette = loadPaletteFromRef(palProp.value, reader)
      }

      const decoded = decodeMip(formatId, mip, palette, { masked })
      const canvas = rgbaToCanvas(decoded.width, decoded.height, decoded.rgba)
      const fmt = formatName(formatId)
      const packageLabel =
        pkgName ||
        texPath.replace(/^.*[/\\]/, '').replace(/\.(u|utx)$/i, '')
      out.set(slot, {
        slot,
        name: ref.name,
        packageName: packageLabel,
        format: fmt,
        width: decoded.width,
        height: decoded.height,
        rgba: decoded.rgba,
        canvas,
        sourcePath: texPath
      })
      log(
        t('log.originalLoaded', {
          slot,
          package: packageLabel,
          name: ref.name,
          format: fmt,
          width: decoded.width,
          height: decoded.height
        }),
        'ok'
      )
    } catch (err) {
      log(
        t('log.originalDecodeFailed', {
          slot,
          message: err instanceof Error ? err.message : String(err)
        }),
        'warn'
      )
    }
  }

  return out
}
