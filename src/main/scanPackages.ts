import fs from 'node:fs'
import path from 'node:path'
import { UnrealPackageReader } from '@upr'
import type { PackageScanResult } from '@shared/types'
import { t } from '@shared/i18n'
import { assertOutsideGameDir } from './assertOutsideGameDir'
import { scanCachePath } from './config'

const VERTEX_MESH = new Set(['Mesh', 'LodMesh'])
const SKELETAL = new Set(['SkeletalMesh', 'SkelModel'])

type CacheFile = Record<string, PackageScanResult>

function cacheKey(packagePath: string, size: number, mtimeMs: number): string {
  return `${packagePath}|${size}|${mtimeMs}`
}

function loadCache(gameDir: string): CacheFile {
  try {
    const p = scanCachePath()
    assertOutsideGameDir(p, gameDir)
    return JSON.parse(fs.readFileSync(p, 'utf8')) as CacheFile
  } catch {
    return {}
  }
}

function saveCache(cache: CacheFile, gameDir: string): void {
  const p = scanCachePath()
  assertOutsideGameDir(p, gameDir)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(cache), 'utf8')
}

export async function scanPackageFile(
  packagePath: string
): Promise<PackageScanResult> {
  const stat = fs.statSync(packagePath)
  const packageFile = path.basename(packagePath)
  const base: PackageScanResult = {
    packagePath,
    packageFile,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    version: null,
    meshCount: 0,
    skeletalSkipped: 0,
    meshes: [],
    error: null
  }

  try {
    const buf = fs.readFileSync(packagePath)
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
    const reader = await UnrealPackageReader.load(ab)
    base.version = reader.version

    let skeletalSkipped = 0
    const meshes: PackageScanResult['meshes'] = []

    for (let i = 0; i < reader.exportTable.length; i++) {
      const e = reader.exportTable[i]
      const cls = e.className ?? ''
      if (VERTEX_MESH.has(cls)) {
        meshes.push({
          objectName: e.objectName,
          className: cls,
          packageName: e.packageName ?? '',
          exportIndex: i
        })
      } else if (SKELETAL.has(cls)) {
        skeletalSkipped++
      }
    }

    base.meshes = meshes
    base.meshCount = meshes.length
    base.skeletalSkipped = skeletalSkipped
  } catch (err) {
    base.error = err instanceof Error ? err.message : String(err)
  }

  return base
}

export async function scanSystemPackages(
  gameDir: string,
  onProgress?: (done: number, total: number, current: string) => void
): Promise<PackageScanResult[]> {
  const systemDir = path.join(gameDir, 'System')
  if (!fs.existsSync(systemDir)) {
    throw new Error(t('error.systemMissing', { path: systemDir }))
  }

  const files = fs
    .readdirSync(systemDir)
    .filter((f) => f.toLowerCase().endsWith('.u'))
    .map((f) => path.join(systemDir, f))
    .sort((a, b) => path.basename(a).localeCompare(path.basename(b)))

  const cache = loadCache(gameDir)
  const results: PackageScanResult[] = []
  let done = 0
  const total = files.length
  const concurrency = 2
  let index = 0

  async function worker(): Promise<void> {
    while (index < files.length) {
      const i = index++
      const packagePath = files[i]
      onProgress?.(done, total, path.basename(packagePath))
      const stat = fs.statSync(packagePath)
      const key = cacheKey(packagePath, stat.size, stat.mtimeMs)
      let result = cache[key]
      if (!result) {
        result = await scanPackageFile(packagePath)
        if (!result.error) {
          cache[key] = result
        }
      }
      results[i] = result
      done++
      onProgress?.(done, total, path.basename(packagePath))
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  saveCache(cache, gameDir)
  return results.filter((r) => r.meshCount > 0 || r.error)
}

export async function readPackageBuffer(packagePath: string): Promise<ArrayBuffer> {
  const buf = fs.readFileSync(packagePath)
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
}
