import { packageStartsWithMesh, sanitizeSkinName } from '@shared/names'
import { t } from '@shared/i18n'
import { isPowerOfTwo, type SlotState } from '../texture-panel/TexturePanel'

export type ExportCheckLevel = 'ok' | 'warn' | 'error'

export interface ExportCheck {
  id: string
  level: ExportCheckLevel
  message: string
}

export interface ExportCheckSlot extends SlotState {
  fileExists: boolean
}

export interface ExportCheckContext {
  slots: ExportCheckSlot[]
  meshName: string
  polyFlagNames: string[][]
  skinType: 'player' | 'monster'
  skinNameRaw: string
  packageName: string
  outputDir: string
  gameDir: string
  paintIncluded: boolean
  paintSlots: number[]
}

function pathInsideGameDir(target: string, gameDir: string): boolean {
  const norm = (p: string): string =>
    p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
  const t = norm(target)
  const g = norm(gameDir)
  if (!t || !g) return false
  return t === g || t.startsWith(g + '\\')
}

function hasFlag(names: string[], flag: string): boolean {
  const f = flag.toLowerCase()
  return names.some((n) => n.toLowerCase() === f || n.toLowerCase() === `pf_${f}`)
}

export function runExportChecks(ctx: ExportCheckContext): ExportCheck[] {
  const checks: ExportCheck[] = []
  const cleanedName = ctx.skinNameRaw.replace(/[^A-Za-z0-9_]/g, '')
  const skinName = cleanedName ? sanitizeSkinName(ctx.skinNameRaw) : ''

  if (!skinName) {
    checks.push({
      id: 'skin-name',
      level: 'error',
      message: t('check.skinNameInvalid')
    })
  } else {
    checks.push({
      id: 'skin-name',
      level: 'ok',
      message: t('check.skinName', { name: skinName })
    })
  }

  const pkgOk = packageStartsWithMesh(ctx.packageName, ctx.meshName)
  if (!pkgOk) {
    checks.push({
      id: 'package-prefix',
      level: ctx.skinType === 'player' ? 'error' : 'warn',
      message: t('check.packagePrefix', { mesh: ctx.meshName })
    })
  } else {
    checks.push({
      id: 'package-prefix',
      level: 'ok',
      message: t('check.packageValid', { mesh: ctx.meshName })
    })
  }

  if (!ctx.outputDir) {
    checks.push({
      id: 'output-dir',
      level: 'error',
      message: t('check.outputMissing')
    })
  } else if (pathInsideGameDir(ctx.outputDir, ctx.gameDir)) {
    checks.push({
      id: 'output-dir',
      level: 'error',
      message: t('check.outputInsideGame')
    })
  } else {
    checks.push({
      id: 'output-dir',
      level: 'ok',
      message: t('check.outputOutsideGame')
    })
  }

  const hasMasked = ctx.polyFlagNames.some((names) => hasFlag(names, 'Masked'))
  const hasTranslucent = ctx.polyFlagNames.some(
    (names) =>
      hasFlag(names, 'Translucent') ||
      hasFlag(names, 'Modulated') ||
      hasFlag(names, 'AlphaBlend')
  )

  for (const slot of ctx.slots) {
    const sid = `slot-${slot.index}`
    if (!slot.pngPath || !slot.image) {
      checks.push({
        id: `${sid}-missing`,
        level: 'error',
        message: t('check.slotMissing', { slot: slot.index })
      })
      continue
    }
    if (!slot.fileExists) {
      checks.push({
        id: `${sid}-file`,
        level: 'error',
        message: t('check.slotFileMissing', {
          slot: slot.index,
          path: slot.pngPath
        })
      })
    }
    if (
      slot.width > 0 &&
      (slot.width !== slot.height || !isPowerOfTwo(slot.width) || !isPowerOfTwo(slot.height))
    ) {
      checks.push({
        id: `${sid}-pot`,
        level: 'warn',
        message: t('check.slotPot', {
          slot: slot.index,
          width: slot.width,
          height: slot.height
        })
      })
    }
    if (slot.original && (slot.width !== slot.original.width || slot.height !== slot.original.height)) {
      checks.push({
        id: `${sid}-size`,
        level: 'warn',
        message: t('check.slotSize', {
          slot: slot.index,
          width: slot.width,
          height: slot.height,
          originalWidth: slot.original.width,
          originalHeight: slot.original.height
        })
      })
    }
    if (slot.width > 1024 || slot.height > 1024) {
      checks.push({
        id: `${sid}-large`,
        level: 'warn',
        message: t('check.slotLarge', {
          slot: slot.index,
          width: slot.width,
          height: slot.height
        })
      })
    }
    if (slot.hasAlpha) {
      checks.push({
        id: `${sid}-alpha-dxt`,
        level: 'ok',
        message: t('check.slotAlphaDxt', { slot: slot.index })
      })
      if (!hasMasked && !hasTranslucent) {
        checks.push({
          id: `${sid}-alpha-unused`,
          level: 'warn',
          message: t('check.slotAlphaUnused', { slot: slot.index })
        })
      }
    }
    if (hasMasked && slot.hasAlpha === false) {
      checks.push({
        id: `${sid}-masked`,
        level: 'warn',
        message: t('check.slotMasked', { slot: slot.index })
      })
    }
  }

  if (ctx.paintIncluded && ctx.paintSlots.length > 0) {
    checks.push({
      id: 'paint-export',
      level: 'ok',
      message: t('check.paintIncluded', { slots: ctx.paintSlots.join(', ') })
    })
  }

  return checks
}
