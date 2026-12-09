import type { MeshData } from '@shared/types'
import { t } from '@shared/i18n'

export function pickDefaultSequenceIndex(sequences: MeshData['sequences']): number {
  const i = sequences.findIndex((s) => s.name.toLowerCase() !== 'all')
  return i >= 0 ? i : 0
}

/** Llena el select de secuencias y devuelve el índice elegido por defecto. */
export function fillSequenceSelect(sel: HTMLSelectElement, mesh: MeshData): number {
  sel.innerHTML = ''
  const seqs = mesh.sequences.length
    ? mesh.sequences
    : [{ name: t('mesh.allFrames'), group: '', startFrame: 0, frameCount: mesh.animFrames, rate: 30 }]
  seqs.forEach((s, i) => {
    const opt = document.createElement('option')
    opt.value = String(i)
    opt.textContent = `${s.name}  [${s.startFrame}+${s.frameCount} @ ${s.rate}]`
    sel.appendChild(opt)
  })
  const index = pickDefaultSequenceIndex(mesh.sequences)
  sel.value = String(index)
  return index
}
