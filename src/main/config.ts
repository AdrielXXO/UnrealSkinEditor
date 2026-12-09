import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { assertOutsideGameDir } from './assertOutsideGameDir'
import {
  DEFAULT_GAME_DIR,
  LIGHTING_MODES,
  MARKER_MODES,
  UI_THEMES,
  type AppConfig,
  type LightingMode,
  type MarkerMode,
  type UiTheme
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

function parseUiTheme(v: unknown): UiTheme {
  return typeof v === 'string' && (UI_THEMES as string[]).includes(v)
    ? (v as UiTheme)
    : 'unreal'
}

function parseMarkerMode(v: unknown): MarkerMode {
  return typeof v === 'string' && (MARKER_MODES as string[]).includes(v)
    ? (v as MarkerMode)
    : '2d'
}

function parseHexColor(v: unknown, fallback: string): string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback
}

function parseMarkerRadius(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return 3
  return Math.min(12, Math.max(0.5, n))
}

export function loadConfig(): AppConfig {
  const defaults: AppConfig = {
    gameDir: DEFAULT_GAME_DIR,
    lastExportDir: null,
    lightingMode: 'matte',
    uiTheme: 'unreal',
    markerColor: '#ff2a2a',
    meshDefaultColor: '#a0a0a0',
    markerMode: '2d',
    markerRadius: 3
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
      lightingMode: parseLightingMode(parsed.lightingMode),
      uiTheme: parseUiTheme(parsed.uiTheme),
      markerColor: parseHexColor(parsed.markerColor, defaults.markerColor),
      meshDefaultColor: parseHexColor(parsed.meshDefaultColor, defaults.meshDefaultColor),
      markerMode: parseMarkerMode(parsed.markerMode),
      markerRadius: parseMarkerRadius(parsed.markerRadius)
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
