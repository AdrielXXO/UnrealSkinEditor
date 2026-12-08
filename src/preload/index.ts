import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppConfig,
  ExportSkinRequest,
  ExportSkinResult,
  PackageScanResult,
  WatcherEvent
} from '@shared/types'

export interface SkinEditorApi {
  getConfig: () => Promise<AppConfig>
  setConfig: (partial: Partial<AppConfig>) => Promise<AppConfig>
  chooseGameDir: () => Promise<string | null>
  chooseExportDir: () => Promise<string | null>
  choosePng: () => Promise<string | null>
  saveUvTemplatePath: (defaultName: string) => Promise<string | null>
  readFile: (filePath: string) => Promise<ArrayBuffer>
  writeFile: (filePath: string, data: ArrayBuffer) => Promise<void>
  readPackage: (packagePath: string) => Promise<ArrayBuffer>
  scanSystemPackages: () => Promise<PackageScanResult[]>
  onScanProgress: (
    cb: (p: { done: number; total: number; current: string }) => void
  ) => () => void
  startWatcher: (filePath: string) => Promise<void>
  stopWatcher: () => Promise<void>
  onWatcherEvent: (cb: (e: WatcherEvent) => void) => () => void
  exportSkin: (req: ExportSkinRequest) => Promise<ExportSkinResult>
  openPath: (p: string) => Promise<string>
  getDesktop: () => Promise<string>
  getUserData: () => Promise<string>
}

const api: SkinEditorApi = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (partial) => ipcRenderer.invoke('config:set', partial),
  chooseGameDir: () => ipcRenderer.invoke('dialog:chooseGameDir'),
  chooseExportDir: () => ipcRenderer.invoke('dialog:chooseExportDir'),
  choosePng: () => ipcRenderer.invoke('dialog:choosePng'),
  saveUvTemplatePath: (defaultName) =>
    ipcRenderer.invoke('dialog:saveUvTemplate', defaultName),
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (filePath, data) => ipcRenderer.invoke('fs:writeFile', filePath, data),
  readPackage: (packagePath) => ipcRenderer.invoke('fs:readPackage', packagePath),
  scanSystemPackages: () => ipcRenderer.invoke('packages:scanSystem'),
  onScanProgress: (cb) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      p: { done: number; total: number; current: string }
    ): void => cb(p)
    ipcRenderer.on('packages:scanProgress', handler)
    return () => ipcRenderer.removeListener('packages:scanProgress', handler)
  },
  startWatcher: (filePath) => ipcRenderer.invoke('watcher:start', filePath),
  stopWatcher: () => ipcRenderer.invoke('watcher:stop'),
  onWatcherEvent: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: WatcherEvent): void => cb(ev)
    ipcRenderer.on('watcher:event', handler)
    return () => ipcRenderer.removeListener('watcher:event', handler)
  },
  exportSkin: (req) => ipcRenderer.invoke('export:skin', req),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  getDesktop: () => ipcRenderer.invoke('app:getDesktop'),
  getUserData: () => ipcRenderer.invoke('app:getUserData')
}

contextBridge.exposeInMainWorld('skinEditor', api)
