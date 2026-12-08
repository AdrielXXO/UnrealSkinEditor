import type { SkinEditorApi } from './index'

declare global {
  interface Window {
    skinEditor: SkinEditorApi
  }
}

export {}
