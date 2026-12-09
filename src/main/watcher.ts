import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow } from 'electron'
import chokidar, { type FSWatcher } from 'chokidar'
import type { WatcherEvent } from '@shared/types'

interface SlotWatch {
  watcher: FSWatcher
  path: string
  pollListener: (curr: fs.Stats, prev: fs.Stats) => void
  timer: ReturnType<typeof setTimeout> | null
  lastSig: string | null
}

const watchers = new Map<number, SlotWatch>()

export function stopWatcher(slot?: number): void {
  if (slot == null) {
    for (const s of [...watchers.keys()]) stopWatcher(s)
    return
  }
  const entry = watchers.get(slot)
  if (!entry) return
  if (entry.timer) clearTimeout(entry.timer)
  void entry.watcher.close()
  fs.unwatchFile(entry.path, entry.pollListener)
  watchers.delete(slot)
}

export function watchTextureFile(
  slot: number,
  filePath: string,
  win: BrowserWindow | null
): void {
  stopWatcher(slot)
  const resolved = path.resolve(filePath)

  const entry: SlotWatch = {
    watcher: null as unknown as FSWatcher,
    path: resolved,
    pollListener: () => undefined,
    timer: null,
    lastSig: null
  }

  const emitChange = (): void => {
    try {
      const st = fs.statSync(resolved)
      if (!st.isFile() || st.size <= 0) return
      const sig = `${st.mtimeMs}|${st.size}`
      if (sig === entry.lastSig) return
      entry.lastSig = sig
      const payload: WatcherEvent = {
        slot,
        path: resolved,
        kind: 'change',
        timestamp: Date.now()
      }
      win?.webContents.send('watcher:event', payload)
    } catch {
      // archivo ausente: el polling detecta cuando reaparece
    }
  }

  const schedule = (): void => {
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = setTimeout(() => {
      entry.timer = null
      emitChange()
    }, 250)
  }

  entry.pollListener = () => schedule()

  const watcher = chokidar.watch(resolved, {
    ignoreInitial: true,
    atomic: 400,
    awaitWriteFinish: {
      stabilityThreshold: 300,
      pollInterval: 100
    }
  })
  entry.watcher = watcher

  watcher.on('change', () => schedule())
  watcher.on('add', () => schedule())
  watcher.on('unlink', () => {
    // no emitir recarga; el polling detecta reaparición
  })
  watcher.on('error', (err) => {
    const payload: WatcherEvent = {
      slot,
      path: resolved,
      kind: 'error',
      message: err instanceof Error ? err.message : String(err),
      timestamp: Date.now()
    }
    win?.webContents.send('watcher:event', payload)
  })

  fs.watchFile(resolved, { interval: 700, persistent: false }, entry.pollListener)

  try {
    const st = fs.statSync(resolved)
    entry.lastSig = `${st.mtimeMs}|${st.size}`
  } catch {
    entry.lastSig = null
  }

  watchers.set(slot, entry)
}
