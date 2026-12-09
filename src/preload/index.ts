import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AppConfig,
  ExportSkinRequest,
  ExportSkinResult,
  Language,
  PackageScanResult,
  RemoteStatus,
  SkinProject,
  WatcherEvent
} from '@shared/types'

export interface SkinEditorApi {
  getLanguageSync: () => Language
  getConfig: () => Promise<AppConfig>
  setConfig: (partial: Partial<AppConfig>) => Promise<AppConfig>
  chooseGameDir: () => Promise<string | null>
  chooseExportDir: () => Promise<string | null>
  chooseTexture: () => Promise<string | null>
  chooseOpenProject: () => Promise<string | null>
  chooseSaveProject: (defaultName?: string) => Promise<string | null>
  readProject: (filePath: string) => Promise<SkinProject>
  writeProject: (filePath: string, data: SkinProject) => Promise<void>
  saveUvTemplatePath: (defaultName: string) => Promise<string | null>
  savePngPath: (defaultName: string) => Promise<string | null>
  saveFilePath: (opts: {
    defaultName: string
    filters?: Array<{ name: string; extensions: string[] }>
    title?: string
  }) => Promise<string | null>
  readFile: (filePath: string) => Promise<ArrayBuffer>
  writeFile: (filePath: string, data: ArrayBuffer) => Promise<void>
  writeTempPng: (name: string, data: ArrayBuffer) => Promise<string>
  pathExists: (filePath: string) => Promise<boolean>
  readPackage: (packagePath: string) => Promise<ArrayBuffer>
  findPackage: (name: string) => Promise<string | null>
  scanSystemPackages: () => Promise<PackageScanResult[]>
  onScanProgress: (
    cb: (p: { done: number; total: number; current: string }) => void
  ) => () => void
  startWatcher: (slot: number, filePath: string) => Promise<void>
  stopWatcher: (slot?: number) => Promise<void>
  onWatcherEvent: (cb: (e: WatcherEvent) => void) => () => void
  exportSkin: (req: ExportSkinRequest) => Promise<ExportSkinResult>
  openPath: (p: string) => Promise<string>
  getDesktop: () => Promise<string>
  getUserData: () => Promise<string>
  getPathForFile: (file: File) => string
  remoteGetStatus: () => Promise<RemoteStatus>
  remoteSetEnabled: (on: boolean) => Promise<RemoteStatus>
  remoteRegenerateToken: () => Promise<RemoteStatus>
  remotePublish: (buf: ArrayBuffer) => void
  onRemoteStatus: (cb: (status: RemoteStatus) => void) => () => void
}

const api: SkinEditorApi = {
  getLanguageSync: () => ipcRenderer.sendSync('i18n:getLanguageSync') as Language,
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (partial) => ipcRenderer.invoke('config:set', partial),
  chooseGameDir: () => ipcRenderer.invoke('dialog:chooseGameDir'),
  chooseExportDir: () => ipcRenderer.invoke('dialog:chooseExportDir'),
  chooseTexture: () => ipcRenderer.invoke('dialog:chooseTexture'),
  chooseOpenProject: () => ipcRenderer.invoke('project:chooseOpen'),
  chooseSaveProject: (defaultName) => ipcRenderer.invoke('project:chooseSave', defaultName),
  readProject: (filePath) => ipcRenderer.invoke('project:read', filePath),
  writeProject: (filePath, data) => ipcRenderer.invoke('project:write', filePath, data),
  saveUvTemplatePath: (defaultName) =>
    ipcRenderer.invoke('dialog:saveUvTemplate', defaultName),
  savePngPath: (defaultName) => ipcRenderer.invoke('dialog:savePng', defaultName),
  saveFilePath: (opts) => ipcRenderer.invoke('dialog:saveFile', opts),
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (filePath, data) => ipcRenderer.invoke('fs:writeFile', filePath, data),
  writeTempPng: (name, data) => ipcRenderer.invoke('fs:writeTempPng', name, data),
  pathExists: (filePath) => ipcRenderer.invoke('fs:exists', filePath),
  readPackage: (packagePath) => ipcRenderer.invoke('fs:readPackage', packagePath),
  findPackage: (name) => ipcRenderer.invoke('fs:findPackage', name),
  scanSystemPackages: () => ipcRenderer.invoke('packages:scanSystem'),
  onScanProgress: (cb) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      p: { done: number; total: number; current: string }
    ): void => cb(p)
    ipcRenderer.on('packages:scanProgress', handler)
    return () => ipcRenderer.removeListener('packages:scanProgress', handler)
  },
  startWatcher: (slot, filePath) => ipcRenderer.invoke('watcher:start', slot, filePath),
  stopWatcher: (slot) => ipcRenderer.invoke('watcher:stop', slot),
  onWatcherEvent: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: WatcherEvent): void => cb(ev)
    ipcRenderer.on('watcher:event', handler)
    return () => ipcRenderer.removeListener('watcher:event', handler)
  },
  exportSkin: (req) => ipcRenderer.invoke('export:skin', req),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  getDesktop: () => ipcRenderer.invoke('app:getDesktop'),
  getUserData: () => ipcRenderer.invoke('app:getUserData'),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },
  remoteGetStatus: () => ipcRenderer.invoke('remote:getStatus'),
  remoteSetEnabled: (on) => ipcRenderer.invoke('remote:setEnabled', on),
  remoteRegenerateToken: () => ipcRenderer.invoke('remote:regenerateToken'),
  remotePublish: (buf) => ipcRenderer.send('remote:publish', buf),
  onRemoteStatus: (cb) => {
    const handler = (_e: Electron.IpcRendererEvent, status: RemoteStatus): void => cb(status)
    ipcRenderer.on('remote:status', handler)
    return () => ipcRenderer.removeListener('remote:status', handler)
  }
}

contextBridge.exposeInMainWorld('skinEditor', api)
