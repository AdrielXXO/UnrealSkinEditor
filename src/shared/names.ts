/** Misma regla que Sanitize-Name en ToolsModding/gen-skin-package.ps1. */
export function sanitizeSkinName(base: string): string {
  let n = base.replace(/[^A-Za-z0-9_]/g, '')
  if (n === '') n = 'Skin'
  if (/^[0-9]/.test(n)) n = `S${n}`
  return n
}

/** Misma regla que Pretty-Desc en ToolsModding/gen-skin-package.ps1. */
export function prettyDesc(base: string): string {
  const t = base.trim()
  if (/\s/.test(t)) return t
  return t.replace(/(?<=[a-z])(?=[A-Z0-9])|(?<=[A-Z])(?=[A-Z][a-z])/g, ' ')
}

export function resolvePlayerMeshInfo(meshName: string): {
  isPlayer: boolean
  folder: string
  package: string
} {
  const lower = meshName.toLowerCase()
  const known = (
    [
      ['Female1', 'Female1', 'Female1Custom'],
      ['Female2', 'Female2', 'Female2Custom'],
      ['Male1', 'Male1', 'Male1Custom'],
      ['Male2', 'Male2', 'Male2Custom'],
      ['Male3', 'Male3', 'Male3Custom'],
      ['sktrooper', 'SkaarjPlayer', 'SkTrooperCustom']
    ] as const
  ).find(([m]) => m.toLowerCase() === lower)

  if (known) {
    return { isPlayer: true, folder: known[1], package: known[2] }
  }
  return { isPlayer: false, folder: meshName, package: `${meshName}Custom` }
}

export function packageStartsWithMesh(packageName: string, meshName: string): boolean {
  return packageName.toLowerCase().startsWith(meshName.toLowerCase())
}
