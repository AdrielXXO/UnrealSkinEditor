import type { Language } from '@shared/types'
import { tr } from '@shared/i18n'

export function slotTextureName(skinName: string, slotIndex: number): string {
  return slotIndex === 0 ? skinName : `${skinName}_${slotIndex}`
}

export function buildUcContent(opts: {
  packageName: string
  skinName: string
  folderName: string
  pngSourceDir: string
  language: Language
  slots: Array<{ slotIndex: number; hasAlpha: boolean }>
}): string {
  const lines: string[] = []
  lines.push('//=============================================================================')
  lines.push(tr(opts.language, 'leeme.ucGenerated', { package: opts.packageName }))
  lines.push(tr(opts.language, 'leeme.ucSource', { path: opts.pngSourceDir }))
  lines.push('//=============================================================================')
  lines.push(`class ${opts.packageName} expands Object;`)
  lines.push('')
  lines.push('var int NumSkins;')
  lines.push('var string Skin[32];')
  lines.push('')

  for (const slot of opts.slots) {
    const name = slotTextureName(opts.skinName, slot.slotIndex)
    const dxt = slot.hasAlpha ? 5 : 1
    lines.push(
      `#exec TEXTURE IMPORT NAME=${name} FILE=..\\Skins\\${opts.folderName}\\${name}.png GROUP=Skins LODSET=2 DXT=${dxt} MIPS=1`
    )
  }

  lines.push('')
  lines.push('defaultproperties')
  lines.push('{')
  lines.push('\tNumSkins=1')
  lines.push(`\tSkin(0)="${opts.packageName}.${opts.skinName}"`)
  lines.push('}')
  lines.push('')
  return lines.join('\n')
}

export function buildIntContent(
  packageName: string,
  skinName: string,
  description: string
): string {
  return [
    '[public]',
    `Object=(Name=${packageName}.${skinName},Class=Texture,Description="${description}")`,
    ''
  ].join('\n')
}

export function buildLeemeContent(opts: {
  skinType: 'player' | 'monster'
  packageName: string
  skinName: string
  meshName: string
  folderName: string
  isStandardPlayer: boolean
  language: Language
}): string {
  const full = `${opts.packageName}.${opts.skinName}`
  const lines: string[] = []
  const text = (key: Parameters<typeof tr>[1], params?: Record<string, string | number>): string =>
    tr(opts.language, key, params)

  lines.push(text('leeme.title', { full }))
  lines.push('')
  lines.push(text('leeme.contents'))
  lines.push(text('leeme.package', { package: opts.packageName }))
  lines.push(text('leeme.menuTexture', { full }))
  lines.push(text('leeme.pngFolder', { folder: opts.folderName }))
  lines.push('')

  if (opts.skinType === 'player' && opts.isStandardPlayer) {
    lines.push(text('leeme.quickTitle'))
    lines.push(text('leeme.quick1', { folder: opts.folderName }))
    lines.push(text('leeme.quick2'))
    lines.push(text('leeme.quick3'))
    lines.push(text('leeme.quick3Note'))
    lines.push(text('leeme.quickNote'))
    lines.push('')
  }

  lines.push(text('leeme.manualTitle'))
  lines.push(text('leeme.manual1', { package: opts.packageName }))
  lines.push(text('leeme.manual2', { package: opts.packageName }))
  lines.push(text('leeme.manual3'))
  lines.push(text('leeme.manual3Note'))
  lines.push(text('leeme.manual4'))
  lines.push(`       EditPackages=${opts.packageName}`)
  lines.push(`       ServerPackages=${opts.packageName}`)
  lines.push(text('leeme.editPackagesNote'))
  lines.push(text('leeme.manual5'))
  lines.push(text('leeme.packageImportant', { mesh: opts.meshName }))
  lines.push('')

  if (opts.skinType === 'monster') {
    lines.push(text('leeme.monsterTitle'))
    lines.push(text('leeme.monsterIntro', { full }))
    lines.push('')
    lines.push(text('leeme.monsterA'))
    lines.push(`       Skin=Texture'${full}'`)
    lines.push(text('leeme.orCode'))
    lines.push(
      `       P.Skin = Texture(DynamicLoadObject("${full}", class'Texture'));`
    )
    lines.push(text('leeme.extraSlots'))
    lines.push('')
    lines.push(text('leeme.monsterB'))
    lines.push(text('leeme.customSkins'))
    lines.push(`       Skin(n)="${full}"`)
    lines.push(`       SkinMesh(n)="${opts.meshName}"`)
    lines.push(text('leeme.limit'))
    lines.push('')
    lines.push(text('leeme.noMutator'))
    lines.push('')
  }

  lines.push(text('leeme.notice1'))
  lines.push(text('leeme.notice2'))
  lines.push('')
  return lines.join('\n')
}
