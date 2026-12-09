import fs from 'node:fs'
import path from 'node:path'
import type { ExportSkinRequest, ExportSkinResult, Language } from '@shared/types'
import { tr } from '@shared/i18n'
import {
  buildIntContent,
  buildLeemeContent,
  buildUcContent,
  slotTextureName
} from '@shared/exportGenerators'
import { assertOutsideGameDir } from './assertOutsideGameDir'

function writeTextCrlf(filePath: string, content: string, gameDir: string): void {
  assertOutsideGameDir(filePath, gameDir)
  const normalized = content.replace(/\r?\n/g, '\r\n')
  fs.writeFileSync(filePath, normalized, { encoding: 'utf8' })
}

export async function exportSkinPackage(
  req: ExportSkinRequest,
  gameDir: string,
  language: Language
): Promise<ExportSkinResult> {
  assertOutsideGameDir(req.outputDir, gameDir)

  if (!req.packageName.toLowerCase().startsWith(req.meshName.toLowerCase())) {
    throw new Error(tr(language, 'error.packagePrefix', {
      package: req.packageName,
      mesh: req.meshName
    }))
  }
  if (req.skinName.toUpperCase().startsWith('T_')) {
    throw new Error(tr(language, 'error.skinTPrefix'))
  }

  const rootDir = path.join(req.outputDir, `${req.packageName}_skin`)
  const pkgDir = path.join(rootDir, req.packageName)
  const classesDir = path.join(pkgDir, 'Classes')
  const skinsDir = path.join(rootDir, 'Skins', req.folderName)

  assertOutsideGameDir(rootDir, gameDir)
  assertOutsideGameDir(pkgDir, gameDir)
  assertOutsideGameDir(classesDir, gameDir)
  assertOutsideGameDir(skinsDir, gameDir)

  fs.mkdirSync(classesDir, { recursive: true })
  fs.mkdirSync(skinsDir, { recursive: true })

  const files: string[] = []
  const sortedSlots = [...req.slots].sort((a, b) => a.slotIndex - b.slotIndex)

  for (const slot of sortedSlots) {
    const texName = slotTextureName(req.skinName, slot.slotIndex)
    const dest = path.join(skinsDir, `${texName}.png`)
    assertOutsideGameDir(dest, gameDir)
    fs.copyFileSync(slot.pngPath, dest)
    files.push(dest)
  }

  const uc = buildUcContent({
    packageName: req.packageName,
    skinName: req.skinName,
    folderName: req.folderName,
    pngSourceDir: req.pngSourceDir,
    language,
    slots: sortedSlots.map((s) => ({
      slotIndex: s.slotIndex,
      hasAlpha: s.hasAlpha
    }))
  })
  const ucPath = path.join(classesDir, `${req.packageName}.uc`)
  writeTextCrlf(ucPath, uc, gameDir)
  files.push(ucPath)

  const intContent = buildIntContent(req.packageName, req.skinName, req.description)
  const intPath = path.join(pkgDir, `${req.packageName}.int`)
  const estPath = path.join(pkgDir, `${req.packageName}.est`)
  writeTextCrlf(intPath, intContent, gameDir)
  writeTextCrlf(estPath, intContent, gameDir)
  files.push(intPath, estPath)

  const standard = new Set([
    'Female1',
    'Female2',
    'Male1',
    'Male2',
    'Male3',
    'sktrooper'
  ])
  const leeme = buildLeemeContent({
    skinType: req.skinType,
    packageName: req.packageName,
    skinName: req.skinName,
    meshName: req.meshName,
    folderName: req.folderName,
    isStandardPlayer: standard.has(req.meshName),
    language
  })
  const leemePath = path.join(pkgDir, 'LEEME.txt')
  writeTextCrlf(leemePath, leeme, gameDir)
  files.push(leemePath)

  return {
    rootDir,
    packageName: req.packageName,
    skinName: req.skinName,
    files
  }
}
