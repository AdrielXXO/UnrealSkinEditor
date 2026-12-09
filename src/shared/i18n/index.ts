import type { Language } from '@shared/types'
import { en } from './en'
import { es } from './es'

export type I18nKey = keyof typeof en
export type TParams = Record<string, string | number>

const dictionaries: Record<Language, Partial<Record<I18nKey, string>>> = { en, es }
let currentLanguage: Language = 'en'

export function tr(lang: Language, key: I18nKey, params?: TParams): string {
  const template = dictionaries[lang]?.[key] ?? en[key] ?? key
  if (!params) return template
  return template.replace(/\{([^{}]+)\}/g, (match, name: string) => {
    const value = params[name]
    return value == null ? match : String(value)
  })
}

export function setI18nLanguage(lang: Language): void {
  currentLanguage = lang
}

export function getI18nLanguage(): Language {
  return currentLanguage
}

export function t(key: I18nKey, params?: TParams): string {
  return tr(currentLanguage, key, params)
}
