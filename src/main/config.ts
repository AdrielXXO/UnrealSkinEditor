import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { assertOutsideGameDir } from './assertOutsideGameDir'
import {
  DEFAULT_GAME_DIR,
  DEFAULT_LAYOUT,
  DEFAULT_REMOTE_PORT,
  LANGUAGES,
  LIGHTING_MODES,
  MARKER_MODES,
  UI_THEMES,
  VIEW_MODES,
  type AppConfig,
  type Language,
  type LayoutConfig,
  type LightingMode,
  type MarkerMode,
  type RemoteConfig,
  type UiTheme,
  type ViewMode
} from '@shared/types'

const CONFIG_FILE = 'config.json'
const SECTION_KEYS = ['mesh', 'tex', 'uv', 'paint', 'marker', 'export'] as const
const DEFAULT_MESH_COLOR = '#a0ff99'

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

function parseLanguage(v: unknown): Language {
  return typeof v === 'string' && (LANGUAGES as string[]).includes(v)
    ? (v as Language)
    : 'en'
}

function parseMarkerMode(v: unknown): MarkerMode {
  return typeof v === 'string' && (MARKER_MODES as string[]).includes(v)
    ? (v as MarkerMode)
    : '2d'
}

function parseViewMode(v: unknown): ViewMode {
  return typeof v === 'string' && (VIEW_MODES as string[]).includes(v)
    ? (v as ViewMode)
    : 'single'
}

function parseHexColor(v: unknown, fallback: string): string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback
}

function parseMeshDefaultColor(v: unknown, fallback: string): string {
  if (typeof v === 'string' && v.toLowerCase() === '#a0a0a0') return fallback
  return parseHexColor(v, fallback)
}

function parseMarkerRadius(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return 3
  return Math.min(12, Math.max(0.5, n))
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function parseLayout(v: unknown): LayoutConfig {
  const src = v && typeof v === 'object' ? (v as Partial<LayoutConfig>) : {}
  const sections: Record<string, boolean> = { ...DEFAULT_LAYOUT.sections }
  if (src.sections && typeof src.sections === 'object') {
    for (const key of SECTION_KEYS) {
      if (typeof src.sections[key] === 'boolean') sections[key] = src.sections[key]
    }
  }
  return {
    leftWidth: clampNum(src.leftWidth, 200, 480, DEFAULT_LAYOUT.leftWidth),
    rightWidth: clampNum(src.rightWidth, 280, 640, DEFAULT_LAYOUT.rightWidth),
    logHeight: clampNum(src.logHeight, 80, 400, DEFAULT_LAYOUT.logHeight),
    logOpen: typeof src.logOpen === 'boolean' ? src.logOpen : DEFAULT_LAYOUT.logOpen,
    leftVisible:
      typeof src.leftVisible === 'boolean' ? src.leftVisible : DEFAULT_LAYOUT.leftVisible,
    rightVisible:
      typeof src.rightVisible === 'boolean' ? src.rightVisible : DEFAULT_LAYOUT.rightVisible,
    sections
  }
}

function parseRemote(v: unknown): RemoteConfig {
  const src = v && typeof v === 'object' ? (v as Partial<RemoteConfig>) : {}
  const portRaw = typeof src.port === 'number' ? src.port : Number(src.port)
  const port =
    Number.isInteger(portRaw) && portRaw >= 1024 && portRaw <= 65535
      ? portRaw
      : DEFAULT_REMOTE_PORT
  const token =
    typeof src.token === 'string' && /^[0-9a-f]{32}$/i.test(src.token)
      ? src.token.toLowerCase()
      : ''
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : true,
    port,
    token
  }
}

export function loadConfig(): AppConfig {
  const defaults: AppConfig = {
    gameDir: DEFAULT_GAME_DIR,
    lastExportDir: null,
    lightingMode: 'matte',
    uiTheme: 'unreal',
    language: 'en',
    markerColor: '#ff2a2a',
    meshDefaultColor: DEFAULT_MESH_COLOR,
    markerMode: '2d',
    markerRadius: 3,
    viewMode: 'single',
    recentProjects: [],
    layout: { ...DEFAULT_LAYOUT, sections: { ...DEFAULT_LAYOUT.sections } },
    remote: { enabled: true, port: DEFAULT_REMOTE_PORT, token: '' }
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
      language: parseLanguage(parsed.language),
      markerColor: parseHexColor(parsed.markerColor, defaults.markerColor),
      meshDefaultColor: parseMeshDefaultColor(parsed.meshDefaultColor, defaults.meshDefaultColor),
      markerMode: parseMarkerMode(parsed.markerMode),
      markerRadius: parseMarkerRadius(parsed.markerRadius),
      viewMode: parseViewMode(parsed.viewMode),
      recentProjects: parseRecentProjects(parsed.recentProjects),
      layout: parseLayout(parsed.layout),
      remote: parseRemote(parsed.remote)
    }
  } catch {
    return defaults
  }
}

function parseRecentProjects(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of v) {
    if (typeof item !== 'string' || !item) continue
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length >= 8) break
  }
  return out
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
