import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AppConfig, ExportSkinRequest, SkinProject } from '@shared/types'
import { setI18nLanguage, t } from '@shared/i18n'
import { assertOutsideGameDir } from './assertOutsideGameDir'
import { loadConfig, saveConfig } from './config'
import { exportSkinPackage } from './exportSkin'
import { readPackageBuffer, scanSystemPackages } from './scanPackages'
import { stopWatcher, watchTextureFile } from './watcher'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

let mainWindow: BrowserWindow | null = null
let config = loadConfig()
setI18nLanguage(config.language)

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'UnrealSkinEditor',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.setMenu(null)
  mainWindow.setMenuBarVisibility(false)

  mainWindow.webContents.on('will-navigate', (e) => {
    e.preventDefault()
  })

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const key = input.key.toLowerCase()
    const devtools = key === 'f12' || (input.control && input.shift && key === 'i')
    if (devtools) {
      event.preventDefault()
      mainWindow?.webContents.toggleDevTools()
      return
    }
    const reload =
      !app.isPackaged && (key === 'f5' || (input.control && !input.shift && key === 'r'))
    if (reload) {
      event.preventDefault()
      mainWindow?.webContents.reload()
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function registerIpc(): void {
  ipcMain.on('i18n:getLanguageSync', (event) => {
    event.returnValue = config.language
  })

  ipcMain.handle('config:get', () => config)

  ipcMain.handle('config:set', (_e, partial: Partial<AppConfig>) => {
    config = { ...config, ...partial }
    if (partial.language) setI18nLanguage(config.language)
    saveConfig(config)
    return config
  })

  ipcMain.handle('dialog:chooseGameDir', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: t('dialog.gameDir'),
      properties: ['openDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return null
    config = { ...config, gameDir: res.filePaths[0] }
    saveConfig(config)
    return config.gameDir
  })

  ipcMain.handle('dialog:chooseExportDir', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: t('dialog.exportDir'),
      defaultPath: config.lastExportDir ?? app.getPath('desktop'),
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return null
    const dir = res.filePaths[0]
    assertOutsideGameDir(dir, config.gameDir)
    config = { ...config, lastExportDir: dir }
    saveConfig(config)
    return dir
  })

  ipcMain.handle('dialog:chooseTexture', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: t('dialog.loadTexture'),
      filters: [
        { name: t('dialog.images'), extensions: ['png', 'bmp', 'jpg', 'jpeg', 'tga'] },
        { name: t('dialog.allFiles'), extensions: ['*'] }
      ],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths[0]) return null
    return res.filePaths[0]
  })

  ipcMain.handle('dialog:saveUvTemplate', async (_e, defaultName: string) => {
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: t('dialog.exportUv'),
      defaultPath: path.join(config.lastExportDir ?? app.getPath('desktop'), defaultName),
      filters: [{ name: 'PNG', extensions: ['png'] }]
    })
    if (res.canceled || !res.filePath) return null
    assertOutsideGameDir(res.filePath, config.gameDir)
    return res.filePath
  })

  ipcMain.handle('dialog:savePng', async (_e, defaultName: string) => {
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: t('dialog.exportPng'),
      defaultPath: path.join(app.getPath('desktop'), defaultName),
      filters: [{ name: 'PNG', extensions: ['png'] }]
    })
    if (res.canceled || !res.filePath) return null
    assertOutsideGameDir(res.filePath, config.gameDir)
    return res.filePath
  })

  ipcMain.handle(
    'dialog:saveFile',
    async (
      _e,
      opts: {
        defaultName: string
        filters?: Array<{ name: string; extensions: string[] }>
        title?: string
      }
    ) => {
      const defaultName =
        typeof opts?.defaultName === 'string' && opts.defaultName
          ? opts.defaultName
          : 'export.bin'
      const res = await dialog.showSaveDialog(mainWindow!, {
        title: opts?.title ?? t('dialog.saveFile'),
        defaultPath: path.join(app.getPath('desktop'), defaultName),
        filters: opts?.filters?.length
          ? opts.filters
          : [{ name: t('dialog.allFiles'), extensions: ['*'] }]
      })
      if (res.canceled || !res.filePath) return null
      assertOutsideGameDir(res.filePath, config.gameDir)
      return res.filePath
    }
  )

  ipcMain.handle('project:chooseOpen', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: t('dialog.openProject'),
      defaultPath: app.getPath('documents'),
      filters: [{ name: t('dialog.projectFilter'), extensions: ['usproj'] }],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths[0]) return null
    return res.filePaths[0]
  })

  ipcMain.handle('project:chooseSave', async (_e, defaultName?: string) => {
    const base =
      typeof defaultName === 'string' && defaultName.trim()
        ? defaultName.trim()
        : 'skin.usproj'
    const withExt = /\.usproj$/i.test(base) ? base : `${base}.usproj`
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: t('dialog.saveProject'),
      defaultPath: path.join(app.getPath('documents'), withExt),
      filters: [{ name: t('dialog.projectFilter'), extensions: ['usproj'] }]
    })
    if (res.canceled || !res.filePath) return null
    return /\.usproj$/i.test(res.filePath) ? res.filePath : `${res.filePath}.usproj`
  })

  ipcMain.handle('project:read', async (_e, filePath: string) => {
    const raw = fs.readFileSync(filePath, 'utf8')
    const data = JSON.parse(raw) as SkinProject
    if (!data || data.version !== 1 || data.app !== 'UnrealSkinEditor') {
      throw new Error(t('project.invalid'))
    }
    return data
  })

  ipcMain.handle('project:write', async (_e, filePath: string, data: SkinProject) => {
    assertOutsideGameDir(filePath, config.gameDir)
    if (!data || data.version !== 1 || data.app !== 'UnrealSkinEditor') {
      throw new Error(t('project.invalidData'))
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8')
  })

  ipcMain.handle('fs:exists', async (_e, filePath: string) => fs.existsSync(filePath))

  ipcMain.handle('fs:findPackage', (_e, name: string) => {
    const base = String(name || '')
      .replace(/\\/g, '/')
      .split('/')
      .pop()!
      .replace(/\.(u|utx)$/i, '')
    if (!base) return null
    const dirs = [path.join(config.gameDir, 'System'), path.join(config.gameDir, 'Textures')]
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue
      for (const file of fs.readdirSync(dir)) {
        if (!/\.(u|utx)$/i.test(file)) continue
        const stem = file.replace(/\.(u|utx)$/i, '')
        if (stem.toLowerCase() === base.toLowerCase()) return path.join(dir, file)
      }
    }
    return null
  })

  ipcMain.handle('fs:readFile', async (_e, filePath: string) => {
    const buf = fs.readFileSync(filePath)
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  })

  ipcMain.handle('fs:writeFile', async (_e, filePath: string, data: ArrayBuffer) => {
    assertOutsideGameDir(filePath, config.gameDir)
    fs.writeFileSync(filePath, Buffer.from(data))
  })

  ipcMain.handle('fs:writeTempPng', async (_e, name: string, data: ArrayBuffer) => {
    const dir = path.join(app.getPath('temp'), 'UnrealSkinEditor')
    assertOutsideGameDir(dir, config.gameDir)
    fs.mkdirSync(dir, { recursive: true })
    const safe = path.basename(name).replace(/[^A-Za-z0-9._-]/g, '_')
    const filePath = path.join(dir, safe || `slot_${Date.now()}.png`)
    assertOutsideGameDir(filePath, config.gameDir)
    fs.writeFileSync(filePath, Buffer.from(data))
    return filePath
  })

  ipcMain.handle('fs:readPackage', async (_e, packagePath: string) => {
    return readPackageBuffer(packagePath)
  })

  ipcMain.handle('packages:scanSystem', async (event) => {
    return scanSystemPackages(config.gameDir, (done, total, current) => {
      event.sender.send('packages:scanProgress', { done, total, current })
    })
  })

  ipcMain.handle('watcher:start', (_e, slot: number, filePath: string) => {
    watchTextureFile(slot, filePath, mainWindow)
  })

  ipcMain.handle('watcher:stop', (_e, slot?: number) => {
    stopWatcher(slot)
  })

  ipcMain.handle('export:skin', async (_e, req: ExportSkinRequest) => {
    assertOutsideGameDir(req.outputDir, config.gameDir)
    const result = await exportSkinPackage(req, config.gameDir, config.language)
    config = { ...config, lastExportDir: req.outputDir }
    saveConfig(config)
    return result
  })

  ipcMain.handle('shell:openPath', async (_e, p: string) => {
    return shell.openPath(p)
  })

  ipcMain.handle('app:getDesktop', () => app.getPath('desktop'))
  ipcMain.handle('app:getUserData', () => app.getPath('userData'))
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  stopWatcher()
  if (process.platform !== 'darwin') app.quit()
})
