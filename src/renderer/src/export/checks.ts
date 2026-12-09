import { packageStartsWithMesh, sanitizeSkinName } from '@shared/names'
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
      message: 'El nombre de la skin está vacío o no es válido.'
    })
  } else {
    checks.push({
      id: 'skin-name',
      level: 'ok',
      message: `Nombre de skin: ${skinName}`
    })
  }

  const pkgOk = packageStartsWithMesh(ctx.packageName, ctx.meshName)
  if (!pkgOk) {
    checks.push({
      id: 'package-prefix',
      level: ctx.skinType === 'player' ? 'error' : 'warn',
      message: `El paquete debe empezar con el nombre del mesh (${ctx.meshName}).`
    })
  } else {
    checks.push({
      id: 'package-prefix',
      level: 'ok',
      message: `Paquete válido respecto al mesh ${ctx.meshName}`
    })
  }

  if (!ctx.outputDir) {
    checks.push({
      id: 'output-dir',
      level: 'error',
      message: 'Falta la carpeta de salida.'
    })
  } else if (pathInsideGameDir(ctx.outputDir, ctx.gameDir)) {
    checks.push({
      id: 'output-dir',
      level: 'error',
      message: 'La carpeta de salida está dentro de la carpeta del juego.'
    })
  } else {
    checks.push({
      id: 'output-dir',
      level: 'ok',
      message: 'Carpeta de salida fuera del juego'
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
        message: `Slot ${slot.index}: falta textura.`
      })
      continue
    }
    if (!slot.fileExists) {
      checks.push({
        id: `${sid}-file`,
        level: 'error',
        message: `Slot ${slot.index}: el archivo ya no existe (${slot.pngPath}).`
      })
    }
    if (
      slot.width > 0 &&
      (slot.width !== slot.height || !isPowerOfTwo(slot.width) || !isPowerOfTwo(slot.height))
    ) {
      checks.push({
        id: `${sid}-pot`,
        level: 'warn',
        message: `Slot ${slot.index}: conviene potencia de 2 y cuadrada (${slot.width}×${slot.height}).`
      })
    }
    if (slot.original && (slot.width !== slot.original.width || slot.height !== slot.original.height)) {
      checks.push({
        id: `${sid}-size`,
        level: 'warn',
        message: `Slot ${slot.index}: tamaño ${slot.width}×${slot.height} distinto al original ${slot.original.width}×${slot.original.height}.`
      })
    }
    if (slot.width > 1024 || slot.height > 1024) {
      checks.push({
        id: `${sid}-large`,
        level: 'warn',
        message: `Slot ${slot.index}: lado > 1024 (${slot.width}×${slot.height}); el paquete puede pesar mucho.`
      })
    }
    if (slot.hasAlpha) {
      checks.push({
        id: `${sid}-alpha-dxt`,
        level: 'ok',
        message: `Slot ${slot.index}: tiene alfa → se exportará con DXT=5.`
      })
      if (!hasMasked && !hasTranslucent) {
        checks.push({
          id: `${sid}-alpha-unused`,
          level: 'warn',
          message: `Slot ${slot.index}: tiene alfa pero el mesh no usa Masked ni translúcidos; el alfa no se usará.`
        })
      }
    }
    if (hasMasked && slot.hasAlpha === false) {
      checks.push({
        id: `${sid}-masked`,
        level: 'warn',
        message: `El mesh tiene triángulos Masked y la textura del slot ${slot.index} no tiene alfa.`
      })
    }
  }

  if (ctx.paintIncluded && ctx.paintSlots.length > 0) {
    checks.push({
      id: 'paint-export',
      level: 'ok',
      message: `Se incluirá la pintura al exportar (slots ${ctx.paintSlots.join(', ')}).`
    })
  }

  return checks
}
