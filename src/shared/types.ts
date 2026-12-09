export const DEFAULT_GAME_DIR = 'C:\\UnrealGold'

export type PlayerMeshId =
  | 'Female1'
  | 'Female2'
  | 'Male1'
  | 'Male2'
  | 'Male3'
  | 'sktrooper'

export interface PlayerMeshInfo {
  mesh: PlayerMeshId
  folder: string
  package: string
}

export const PLAYER_MESHES: PlayerMeshInfo[] = [
  { mesh: 'Female1', folder: 'Female1', package: 'Female1Custom' },
  { mesh: 'Female2', folder: 'Female2', package: 'Female2Custom' },
  { mesh: 'Male1', folder: 'Male1', package: 'Male1Custom' },
  { mesh: 'Male2', folder: 'Male2', package: 'Male2Custom' },
  { mesh: 'Male3', folder: 'Male3', package: 'Male3Custom' },
  { mesh: 'sktrooper', folder: 'SkaarjPlayer', package: 'SkTrooperCustom' }
]

export type LightingMode = 'matte' | 'shiny' | 'unlit'

export type UiTheme = 'unreal' | 'classic' | 'gold' | 'ice'

export type Language = 'en' | 'es'

export type MarkerMode = '2d' | '3d' | 'both'

export interface LayoutConfig {
  leftWidth: number
  rightWidth: number
  logHeight: number
  logOpen: boolean
  leftVisible: boolean
  rightVisible: boolean
  sections: Record<string, boolean>
}

export type ViewMode = 'single' | 'triple'

export interface SkinProjectView {
  lightingMode: LightingMode
  texFilter: 'soft' | 'pixel'
  drawScale: number
  bgColor: string
  sequence: string
  speed: number
  loop: boolean
  viewMode: ViewMode
  markerMode: MarkerMode
  markerRadius: number
  markerColor: string
  meshDefaultColor: string
}

export interface SkinProjectExport {
  skinType: 'player' | 'monster'
  skinName: string
  description: string
  packageName: string
}

export interface SkinProject {
  version: 1
  app: 'UnrealSkinEditor'
  packagePath: string
  meshName: string
  className: string
  slots: Array<{ index: number; path: string }>
  view: SkinProjectView
  export: SkinProjectExport
}

export interface RemoteConfig {
  enabled: boolean
  port: number
  token: string
}

export interface RemoteStatus {
  enabled: boolean
  running: boolean
  port: number
  urls: string[]
  qrDataUrl: string
  clients: number
  error: string | null
}

export const DEFAULT_REMOTE_PORT = 5174

export interface AppConfig {
  gameDir: string
  lastExportDir: string | null
  lightingMode: LightingMode
  uiTheme: UiTheme
  language: Language
  markerColor: string
  meshDefaultColor: string
  markerMode: MarkerMode
  markerRadius: number
  viewMode: ViewMode
  recentProjects: string[]
  layout: LayoutConfig
  remote: RemoteConfig
}

export const DEFAULT_LAYOUT: LayoutConfig = {
  leftWidth: 280,
  rightWidth: 340,
  logHeight: 120,
  logOpen: false,
  leftVisible: true,
  rightVisible: true,
  sections: {
    mesh: true,
    tex: true,
    uv: true,
    paint: true,
    marker: true,
    export: false
  }
}

export const LIGHTING_MODES: LightingMode[] = ['matte', 'shiny', 'unlit']
export const UI_THEMES: UiTheme[] = ['unreal', 'classic', 'gold', 'ice']
export const LANGUAGES: Language[] = ['en', 'es']
export const MARKER_MODES: MarkerMode[] = ['2d', '3d', 'both']
export const VIEW_MODES: ViewMode[] = ['single', 'triple']

export interface PackageMeshSummary {
  objectName: string
  className: string
  packageName: string
  exportIndex: number
}

export interface PackageScanResult {
  packagePath: string
  packageFile: string
  size: number
  mtimeMs: number
  version: number | null
  meshCount: number
  skeletalSkipped: number
  meshes: PackageMeshSummary[]
  error: string | null
}

export interface MeshTriangleData {
  vertexIndex1: number
  vertexIndex2: number
  vertexIndex3: number
  u1: number
  v1: number
  u2: number
  v2: number
  u3: number
  v3: number
  flags: number
  textureIndex: number
}

export interface MeshAnimSequenceData {
  name: string
  group: string
  startFrame: number
  frameCount: number
  rate: number
}

export interface MeshTextureRef {
  index: number
  name: string | null
  className: string | null
  packageName: string | null
}

export interface MeshGeometrySource {
  kind: 'triangles' | 'lod-faces'
  note: string | null
}

export interface MeshData {
  objectName: string
  className: string
  packagePath: string
  packageVersion: number
  frameVerts: number
  animFrames: number
  /** frames * frameVerts * 3, unidades de Unreal ya transformadas (Origin, Scale, RotOrigin), ejes Unreal (X adelante, Y derecha, Z arriba) */
  vertices: Float32Array
  triangles: MeshTriangleData[]
  sequences: MeshAnimSequenceData[]
  textures: MeshTextureRef[]
  scale: { x: number; y: number; z: number }
  origin: { x: number; y: number; z: number }
  rotationOrigin: { pitch: number; yaw: number; roll: number }
  specialVerts: number
  geometrySource: MeshGeometrySource
  polyFlagNames: string[][]
}

export interface ExportSkinRequest {
  skinType: 'player' | 'monster'
  skinName: string
  description: string
  packageName: string
  meshName: string
  folderName: string
  outputDir: string
  pngSourceDir: string
  slots: Array<{
    slotIndex: number
    pngPath: string
    hasAlpha: boolean
  }>
}

export interface ExportSkinResult {
  rootDir: string
  packageName: string
  skinName: string
  files: string[]
}

export interface WatcherEvent {
  slot: number
  path: string
  kind: 'change' | 'add' | 'unlink' | 'error'
  message?: string
  timestamp: number
}
