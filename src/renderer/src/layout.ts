import { DEFAULT_LAYOUT, type LayoutConfig } from '@shared/types'

export type LayoutPersistFn = (layout: LayoutConfig) => void
export type LayoutResizeFn = () => void

let state: LayoutConfig = {
  ...DEFAULT_LAYOUT,
  sections: { ...DEFAULT_LAYOUT.sections }
}
let persistFn: LayoutPersistFn | null = null
let resizeFn: LayoutResizeFn | null = null
let persistTimer: ReturnType<typeof setTimeout> | null = null
let resizeRaf = 0

function root(): HTMLElement {
  return document.documentElement
}

function layoutEl(): HTMLElement {
  return document.querySelector('.layout') as HTMLElement
}

function schedulePersist(): void {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    persistTimer = null
    persistFn?.(getLayout())
  }, 300)
}

function flushPersist(): void {
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  persistFn?.(getLayout())
}

function scheduleResize(): void {
  if (resizeRaf) return
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0
    resizeFn?.()
  })
}

export function getLayout(): LayoutConfig {
  return {
    leftWidth: state.leftWidth,
    rightWidth: state.rightWidth,
    logHeight: state.logHeight,
    logOpen: state.logOpen,
    sections: { ...state.sections }
  }
}

export function applyCssVars(): void {
  const s = root().style
  s.setProperty('--left-w', `${state.leftWidth}px`)
  s.setProperty('--right-w', `${state.rightWidth}px`)
  s.setProperty('--log-h', `${state.logHeight}px`)
  layoutEl()?.classList.toggle('log-open', state.logOpen)
  updateLogToggleLabels()
}

function updateLogToggleLabels(): void {
  const label = state.logOpen ? 'Registro ▴' : 'Registro ▾'
  for (const el of document.querySelectorAll('[data-log-toggle]')) {
    el.textContent = label
  }
  const menuItem = document.querySelector('[data-action="toggle-log"]')
  if (menuItem) {
    menuItem.textContent = state.logOpen ? 'Ocultar registro' : 'Mostrar registro'
  }
}

export function setLogOpen(open: boolean, persist = true): void {
  state.logOpen = open
  applyCssVars()
  scheduleResize()
  if (persist) flushPersist()
}

export function toggleLog(): void {
  setLogOpen(!state.logOpen)
}

export function applySections(): void {
  for (const sec of document.querySelectorAll<HTMLElement>('.sec[data-sec]')) {
    const key = sec.dataset.sec!
    const open = state.sections[key] !== false
    sec.classList.toggle('collapsed', !open)
    const head = sec.querySelector('.sec-head') as HTMLButtonElement | null
    if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false')
  }
}

export function setSectionOpen(key: string, open: boolean): void {
  state.sections[key] = open
  applySections()
  flushPersist()
}

export function resetLayout(): void {
  state = {
    ...DEFAULT_LAYOUT,
    sections: { ...DEFAULT_LAYOUT.sections }
  }
  applyCssVars()
  applySections()
  scheduleResize()
  flushPersist()
}

export function applyLayout(cfg: LayoutConfig): void {
  state = {
    leftWidth: cfg.leftWidth,
    rightWidth: cfg.rightWidth,
    logHeight: cfg.logHeight,
    logOpen: cfg.logOpen,
    sections: { ...DEFAULT_LAYOUT.sections, ...cfg.sections }
  }
  applyCssVars()
  applySections()
}

function activateOnEnterSpace(el: HTMLElement, fn: () => void): void {
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      fn()
    }
  })
}

export function initMenus(): void {
  const bar = document.querySelector('.menubar')
  if (!bar) return
  let openMenu: HTMLElement | null = null

  const close = (): void => {
    if (!openMenu) return
    openMenu.classList.remove('open')
    openMenu = null
  }

  const open = (menu: HTMLElement): void => {
    if (openMenu && openMenu !== menu) openMenu.classList.remove('open')
    menu.classList.add('open')
    openMenu = menu
  }

  for (const menu of bar.querySelectorAll<HTMLElement>('.menu')) {
    const btn = menu.querySelector('.menu-btn') as HTMLButtonElement
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      if (openMenu === menu) close()
      else open(menu)
    })
    menu.addEventListener('mouseenter', () => {
      if (openMenu) open(menu)
    })
  }

  bar.addEventListener('click', (e) => {
    const item = (e.target as HTMLElement).closest('.menu-item') as HTMLElement | null
    if (!item) return
    const proxy = item.dataset.proxy
    const action = item.dataset.action
    close()
    if (proxy) document.getElementById(proxy)?.click()
    if (action === 'toggle-log') toggleLog()
    if (action === 'reset-layout') resetLayout()
  })

  document.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('.menubar')) close()
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close()
  })
}

export function initSections(): void {
  for (const sec of document.querySelectorAll<HTMLElement>('.sec[data-sec]')) {
    const key = sec.dataset.sec!
    const head = sec.querySelector('.sec-head') as HTMLButtonElement
    head.tabIndex = 0
    const toggle = (): void => {
      const open = state.sections[key] !== false
      setSectionOpen(key, !open)
    }
    head.addEventListener('click', toggle)
    activateOnEnterSpace(head, toggle)
  }
  applySections()
}

type SplitKind = 'left' | 'right' | 'log'

function bindSplitter(
  el: HTMLElement,
  kind: SplitKind
): void {
  el.tabIndex = 0
  el.setAttribute('role', 'separator')
  const defaults = {
    left: DEFAULT_LAYOUT.leftWidth,
    right: DEFAULT_LAYOUT.rightWidth,
    log: DEFAULT_LAYOUT.logHeight
  }

  const applyDrag = (clientX: number, clientY: number, start: number, origin: number): void => {
    if (kind === 'left') {
      state.leftWidth = Math.min(480, Math.max(200, start + (clientX - origin)))
    } else if (kind === 'right') {
      state.rightWidth = Math.min(640, Math.max(280, start - (clientX - origin)))
    } else {
      if (!state.logOpen) return
      state.logHeight = Math.min(400, Math.max(80, start - (clientY - origin)))
    }
    applyCssVars()
    scheduleResize()
  }

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    if (kind === 'log' && !state.logOpen) return
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    el.classList.add('dragging')
    const originX = e.clientX
    const originY = e.clientY
    const start =
      kind === 'left' ? state.leftWidth : kind === 'right' ? state.rightWidth : state.logHeight

    const onMove = (ev: PointerEvent): void => {
      applyDrag(ev.clientX, ev.clientY, start, kind === 'log' ? originY : originX)
    }
    const onUp = (): void => {
      el.classList.remove('dragging')
      el.releasePointerCapture(e.pointerId)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      flushPersist()
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
  })

  el.addEventListener('dblclick', () => {
    if (kind === 'left') state.leftWidth = defaults.left
    else if (kind === 'right') state.rightWidth = defaults.right
    else state.logHeight = defaults.log
    applyCssVars()
    scheduleResize()
    flushPersist()
  })
}

export function initSplitters(): void {
  const left = document.querySelector('.splitter-left') as HTMLElement | null
  const right = document.querySelector('.splitter-right') as HTMLElement | null
  const log = document.querySelector('.splitter-log') as HTMLElement | null
  if (left) bindSplitter(left, 'left')
  if (right) bindSplitter(right, 'right')
  if (log) bindSplitter(log, 'log')
}

export function initResizeObservers(): void {
  const ro = new ResizeObserver(() => scheduleResize())
  const vp = document.querySelector('.viewport-wrap')
  const tex = document.getElementById('texCanvasWrap')
  if (vp) ro.observe(vp)
  if (tex) ro.observe(tex)
}

export function initLayout(opts: {
  onPersist: LayoutPersistFn
  onResize: LayoutResizeFn
}): void {
  persistFn = opts.onPersist
  resizeFn = opts.onResize
  initMenus()
  initSections()
  initSplitters()
  initResizeObservers()

  for (const el of document.querySelectorAll('[data-log-toggle]')) {
    el.addEventListener('click', () => toggleLog())
  }
}
