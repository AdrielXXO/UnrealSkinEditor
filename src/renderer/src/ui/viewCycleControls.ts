import {
  LIGHTING_MODES,
  MARKER_MODES,
  type LightingMode,
  type MarkerMode
} from '@shared/types'
import type { I18nKey } from '@shared/i18n'
import { createCycleControl, refreshCycleControl } from './cycleControl'

export type TexFilter = 'soft' | 'pixel'

export const CYCLE_IDS = ['lightMode', 'texFilter', 'markerMode'] as const

const TEX_FILTERS: readonly TexFilter[] = ['soft', 'pixel']

function createControl(id: string): HTMLButtonElement | null {
  if (id === 'lightMode') {
    return createCycleControl<LightingMode>({
      id,
      values: LIGHTING_MODES,
      icons: { matte: 'light-matte', shiny: 'light-shiny', unlit: 'light-unlit' },
      labelKey: 'viewer.lighting',
      valueKey: (v) => `lighting.${v}` as I18nKey,
      initial: 'matte'
    })
  }
  if (id === 'texFilter') {
    return createCycleControl<TexFilter>({
      id,
      values: TEX_FILTERS,
      icons: { soft: 'filter-soft', pixel: 'filter-pixel' },
      labelKey: 'viewer.filter',
      valueKey: (v) => `filter.${v}` as I18nKey,
      initial: 'soft'
    })
  }
  if (id === 'markerMode') {
    return createCycleControl<MarkerMode>({
      id,
      values: MARKER_MODES,
      icons: { '2d': 'marker-2d', '3d': 'marker-3d', both: 'marker-both' },
      labelKey: 'marker.modeLabel',
      valueKey: (v) => `marker.${v}` as I18nKey,
      initial: '2d'
    })
  }
  return null
}

/** Reemplaza los `<span data-cycle="id">` del HTML por los botones cíclicos. */
export function mountViewCycleControls(root: ParentNode = document): void {
  for (const ph of root.querySelectorAll<HTMLElement>('[data-cycle]')) {
    const btn = createControl(ph.dataset.cycle ?? '')
    if (btn) ph.replaceWith(btn)
  }
}

export function refreshViewCycleControls(): void {
  for (const id of CYCLE_IDS) {
    const btn = document.getElementById(id)
    if (btn) refreshCycleControl(btn)
  }
}
