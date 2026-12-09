import { t, type I18nKey } from '@shared/i18n'

export type CycleControlOpts<T extends string> = {
  id: string
  values: readonly T[]
  icons: Record<T, string>
  labelKey: I18nKey
  valueKey: (v: T) => I18nKey
  initial: T
  className?: string
}

type CycleState = {
  opts: CycleControlOpts<string>
  value: string
}

const states = new WeakMap<HTMLElement, CycleState>()

function stateOf(btn: HTMLElement): CycleState {
  const state = states.get(btn)
  if (!state) throw new Error(`#${btn.id} is not a cycle control`)
  return state
}

function step(btn: HTMLButtonElement, delta: number): void {
  const { opts, value } = stateOf(btn)
  const n = opts.values.length
  const i = opts.values.indexOf(value)
  const next = opts.values[(((i < 0 ? 0 : i) + delta) % n + n) % n]
  setCycleValue(btn, next, { emit: true })
}

export function createCycleControl<T extends string>(opts: CycleControlOpts<T>): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.id = opts.id
  btn.className = opts.className ? `ib cycle-btn ${opts.className}` : 'ib cycle-btn'
  btn.innerHTML = '<svg class="i" aria-hidden="true"><use/></svg>'
  const initial = opts.values.includes(opts.initial) ? opts.initial : opts.values[0]
  states.set(btn, { opts: opts as unknown as CycleControlOpts<string>, value: initial })
  refreshCycleControl(btn)

  btn.addEventListener('click', (e) => step(btn, e.shiftKey ? -1 : 1))
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    step(btn, -1)
  })
  btn.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    let delta = 0
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') delta = 1
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') delta = -1
    if (!delta) return
    e.preventDefault()
    e.stopPropagation()
    step(btn, delta)
  })
  return btn
}

export function getCycleValue<T extends string>(btn: HTMLElement): T {
  return stateOf(btn).value as T
}

export function setCycleValue<T extends string>(
  btn: HTMLElement,
  v: T,
  opts?: { emit?: boolean }
): void {
  const state = stateOf(btn)
  if (!state.opts.values.includes(v)) return
  const changed = state.value !== v
  state.value = v
  refreshCycleControl(btn)
  if (changed && opts?.emit) btn.dispatchEvent(new Event('change', { bubbles: true }))
}

export function refreshCycleControl(btn: HTMLElement): void {
  const { opts, value } = stateOf(btn)
  const label = `${t(opts.labelKey)}: ${t(opts.valueKey(value))}`
  btn.title = `${label}\n${t('cycle.hint')}`
  btn.setAttribute('aria-label', label)
  btn.dataset.value = value
  if (btn instanceof HTMLButtonElement) btn.value = value
  btn.querySelector('use')?.setAttribute('href', `#i-${opts.icons[value]}`)
}
