import path from 'node:path'
import { t } from '@shared/i18n'

/** Aborta si la ruta cae dentro de la carpeta del juego. Llamar antes de cualquier escritura. */
export function assertOutsideGameDir(targetPath: string, gameDir: string): void {
  const resolvedTarget = path.resolve(targetPath)
  const resolvedGame = path.resolve(gameDir)
  const rel = path.relative(resolvedGame, resolvedTarget)
  const inside =
    rel === '' ||
    (!rel.startsWith('..') && !path.isAbsolute(rel))

  if (inside) {
    throw new Error(t('error.writeInsideGame', {
      path: resolvedTarget,
      gameDir: resolvedGame
    }))
  }
}
