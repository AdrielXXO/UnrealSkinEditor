import path from 'node:path'
import { BrowserWindow } from 'electron'
import chokidar, { type FSWatcher } from 'chokidar'
import type { WatcherEvent } from '@shared/types'

let watcher: FSWatcher | null = null
let watchedPath: string | null = null

export function stopPngWatcher(): void {
  if (watcher) {
    void watcher.close()
    watcher = null
  }
  watchedPath = null
}

export function watchPngFile(filePath: string, win: BrowserWindow | null): void {
  stopPngWatcher()
  watchedPath = path.resolve(filePath)

  watcher = chokidar.watch(watchedPath, {
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 200,
      pollInterval: 50
    }
  })

  const emit = (kind: WatcherEvent['kind'], message?: string): void => {
    const payload: WatcherEvent = {
      path: watchedPath!,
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
}
