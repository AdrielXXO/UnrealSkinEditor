export function slotTextureName(skinName: string, slotIndex: number): string {
  return slotIndex === 0 ? skinName : `${skinName}_${slotIndex}`
}

export function buildUcContent(opts: {
  packageName: string
  skinName: string
  folderName: string
  pngSourceDir: string
  slots: Array<{ slotIndex: number; hasAlpha: boolean }>
}): string {
  const lines: string[] = []
  lines.push('//=============================================================================')
  lines.push(`// ${opts.packageName} - AUTOGENERADO por UnrealSkinEditor`)
  lines.push(`// Fuente: ${opts.pngSourceDir}`)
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
}): string {
  const full = `${opts.packageName}.${opts.skinName}`
  const lines: string[] = []

  lines.push(`Unreal Gold 227 — skin ${full}`)
  lines.push('')
  lines.push('Contenido de esta carpeta:')
  lines.push(`  - Paquete UnrealScript: ${opts.packageName}`)
  lines.push(`  - Textura de menú / skin: ${full}`)
  lines.push(`  - PNG en Skins\\${opts.folderName}\\`)
  lines.push('')

  if (opts.skinType === 'player' && opts.isStandardPlayer) {
    lines.push('Instalación rápida (jugador, 6 modelos estándar):')
    lines.push(`  1. Copiá el PNG a C:\\UnrealGold\\MY_MOD\\Skins\\${opts.folderName}\\`)
    lines.push('  2. Cerrá Unreal.')
    lines.push('  3. Ejecutá C:\\UnrealGold\\ToolsModding\\build-skins.bat')
    lines.push('     (regenera el .uc, el .int y el .u).')
    lines.push('  En este caso no hace falta usar el .uc / .int exportados aquí.')
    lines.push('')
  }

  lines.push('Instalación manual (jugador u otro mesh):')
  lines.push(`  1. Copiá ${opts.packageName}_skin\\${opts.packageName} a C:\\UnrealGold\\MY_MOD\\`)
  lines.push(`  2. Copiá ${opts.packageName}_skin\\Skins a C:\\UnrealGold\\MY_MOD\\Skins\\`)
  lines.push('  3. Copiá el .int (y .est) a C:\\UnrealGold\\System\\')
  lines.push('     y a SystemLocalized\\int / SystemLocalized\\est')
  lines.push('  4. En C:\\UnrealGold\\System\\Unreal.ini agregá:')
  lines.push(`       EditPackages=${opts.packageName}`)
  lines.push(`       ServerPackages=${opts.packageName}`)
  lines.push('     (EditPackages va ANTES de EditPackages=UBS).')
  lines.push('  5. Cerrá Unreal y compilá con UCC.exe make desde C:\\UnrealGold\\System')
  lines.push(`  Importante: el paquete debe empezar con el nombre del mesh (${opts.meshName}).`)
  lines.push('')

  if (opts.skinType === 'monster') {
    lines.push('Monstruo (no aparece en el menú de jugador):')
    lines.push(`  La textura queda como ${full} y se aplica de dos formas:`)
    lines.push('')
    lines.push('  A) Desde una clase o mutator propio, por ejemplo:')
    lines.push(`       Skin=Texture'${full}'`)
    lines.push('     o por código:')
    lines.push(
      `       P.Skin = Texture(DynamicLoadObject("${full}", class'Texture'));`
    )
    lines.push('     (slots extra: P.MultiSkins[n]).')
    lines.push('')
    lines.push('  B) Con el mod UBS de Adriel: agregá la ruta al índice de skins')
    lines.push('     en CustomSkins.uc:')
    lines.push(`       Skin(n)="${full}"`)
    lines.push(`       SkinMesh(n)="${opts.meshName}"`)
    lines.push('     (límite actual: 64) y compilá.')
    lines.push('')
    lines.push('  Esta app NO genera el mutator ni la clase.')
    lines.push('')
  }

  lines.push('Aviso: los PNG propios son de su autor. No se redistribuyen texturas')
  lines.push('ni meshes originales del juego.')
  lines.push('')
  return lines.join('\n')
}
