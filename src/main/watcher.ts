import path from 'node:path'
import { BrowserWindow } from 'electron'
import chokidar, { type FSWatcher } from 'chokidar'
import type { WatcherEvent } from '@shared/types'

const watchers = new Map<number, { watcher: FSWatcher; path: string }>()

export function stopWatcher(slot?: number): void {
  if (slot == null) {
    for (const s of [...watchers.keys()]) stopWatcher(s)
    return
  }
  const entry = watchers.get(slot)
  if (!entry) return
  void entry.watcher.close()
  watchers.delete(slot)
}

export function watchTextureFile(
  slot: number,
  filePath: string,
  win: BrowserWindow | null
): void {
  stopWatcher(slot)
  const resolved = path.resolve(filePath)

  const watcher = chokidar.watch(resolved, {
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 200,
      pollInterval: 50
    }
  })

  const emit = (kind: WatcherEvent['kind'], message?: string): void => {
    const payload: WatcherEvent = {
      slot,
      path: resolved,
      kind,
      message,
      timestamp: Date.now()
    }
    win?.webContents.send('watcher:event', payload)
  }

  watcher.on('change', () => emit('change'))
  watcher.on('add', () => emit('add'))
  watcher.on('unlink', () => emit('unlink', 'El archivo desapareció temporalmente'))
  watcher.on('error', (err) =>
    emit('error', err instanceof Error ? err.message : String(err))
  )

  watchers.set(slot, { watcher, path: resolved })
}
