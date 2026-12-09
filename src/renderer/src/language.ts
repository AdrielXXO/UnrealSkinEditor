import { LANGUAGES, type Language } from '@shared/types'
import { setI18nLanguage } from '@shared/i18n'
import { applyStaticI18n } from './i18nDom'

export { applyStaticI18n } from './i18nDom'

const api = window.skinEditor

let current: Language = 'en'
const listeners = new Set<(lang: Language) => void>()

function syncMenuItems(lang: Language): void {
  for (const el of document.querySelectorAll<HTMLElement>('.menu-item[data-lang]')) {
    const active = el.dataset.lang === lang
    el.classList.toggle('checked', active)
    el.setAttribute('aria-checked', active ? 'true' : 'false')
  }
}

export function getLanguage(): Language {
  return current
}

export async function setLanguage(
  lang: Language,
  opts?: { persist?: boolean }
): Promise<void> {
  if (!(LANGUAGES as string[]).includes(lang)) return
  current = lang
  setI18nLanguage(lang)
  applyStaticI18n()
  syncMenuItems(lang)
  for (const cb of listeners) cb(lang)
  if (opts?.persist !== false) {
    await api.setConfig({ language: lang })
  }
}

export function onLanguageChange(cb: (lang: Language) => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

let menuWired = false

export function initLanguageMenu(initial: Language): void {
  const lang = (LANGUAGES as string[]).includes(initial) ? initial : 'en'
  current = lang
  setI18nLanguage(lang)
  applyStaticI18n()
  syncMenuItems(lang)
  if (menuWired) return
  menuWired = true
  for (const el of document.querySelectorAll<HTMLElement>('.menu-item[data-lang]')) {
    el.addEventListener('click', () => {
      const next = el.dataset.lang as Language | undefined
      if (!next) return
      void setLanguage(next)
    })
  }
}
