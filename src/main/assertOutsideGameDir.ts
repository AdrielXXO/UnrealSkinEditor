import path from 'node:path'
import { t } from '@shared/i18n'

/**
 * Fail before any write if the resolved path is inside the configured game dir.
 * Call this before every filesystem write (and before accepting an export folder).
 */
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
