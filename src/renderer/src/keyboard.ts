export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable || el.closest('[contenteditable="true"]')) return true
  if (el instanceof HTMLTextAreaElement) return true
  if (el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase()
    return (
      t === 'text' ||
      t === 'number' ||
      t === 'search' ||
      t === 'url' ||
      t === 'email' ||
      t === 'password' ||
      t === ''
    )
  }
  return false
}

/** Botón cíclico con foco: Espacio lo activa a él y no al atajo global. */
export function isCycleControl(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && el.classList.contains('cycle-btn')
}

export function hasModifier(e: KeyboardEvent): boolean {
  return e.ctrlKey || e.altKey || e.metaKey
}
