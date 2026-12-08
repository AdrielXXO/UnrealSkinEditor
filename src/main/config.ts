import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { assertOutsideGameDir } from './assertOutsideGameDir'
import {
  DEFAULT_GAME_DIR,
  LIGHTING_MODES,
  type AppConfig,
  type LightingMode
} from '@shared/types'

const CONFIG_FILE = 'config.json'

function configPath(): string {
  return path.join(app.getPath('userData'), CONFIG_FILE)
}

function parseLightingMode(v: unknown): LightingMode {
  return typeof v === 'string' && (LIGHTING_MODES as string[]).includes(v)
    ? (v as LightingMode)
    : 'matte'
}

export function loadConfig(): AppConfig {
  const defaults: AppConfig = {
    gameDir: DEFAULT_GAME_DIR,
    lastExportDir: null,
    lightingMode: 'matte'
  }
  try {
    const raw = fs.readFileSync(configPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<AppConfig>
    return {
      gameDir: typeof parsed.gameDir === 'string' && parsed.gameDir ? parsed.gameDir : defaults.gameDir,
      lastExportDir:
        typeof parsed.lastExportDir === 'string' && parsed.lastExportDir
          ? parsed.lastExportDir
          : null,
      lightingMode: parseLightingMode(parsed.lightingMode)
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
