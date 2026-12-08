import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { assertOutsideGameDir } from './assertOutsideGameDir'
import { DEFAULT_GAME_DIR, type AppConfig } from '@shared/types'

const CONFIG_FILE = 'config.json'

function configPath(): string {
  return path.join(app.getPath('userData'), CONFIG_FILE)
}

export function loadConfig(): AppConfig {
  const defaults: AppConfig = {
    gameDir: DEFAULT_GAME_DIR,
    lastExportDir: null
  }
  try {
    const raw = fs.readFileSync(configPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<AppConfig>
    return {
      gameDir: typeof parsed.gameDir === 'string' && parsed.gameDir ? parsed.gameDir : defaults.gameDir,
      lastExportDir:
        typeof parsed.lastExportDir === 'string' && parsed.lastExportDir
          ? parsed.lastExportDir
          : null
    }
  } catch {
    return defaults
  }
}

export function saveConfig(config: AppConfig): void {
  const dir = app.getPath('userData')
  assertOutsideGameDir(dir, config.gameDir)
  assertOutsideGameDir(configPath(), config.gameDir)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2), 'utf8')
}

export function scanCachePath(): string {
  return path.join(app.getPath('userData'), 'package-scan-cache.json')
}
