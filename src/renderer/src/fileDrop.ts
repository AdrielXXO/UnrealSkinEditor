export interface FileDropHandlers {
  onFiles: (files: File[]) => void
  setActive: (on: boolean) => void
}

function isFileDrag(e: DragEvent): boolean {
  return !!e.dataTransfer?.types && [...e.dataTransfer.types].includes('Files')
}

export function bindFileDropZone(zone: HTMLElement, h: FileDropHandlers): void {
  let depth = 0

  const clear = (): void => {
    depth = 0
    h.setActive(false)
  }

  zone.addEventListener('dragenter', (e) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    depth++
    h.setActive(true)
  })
  zone.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    h.setActive(true)
  })
  zone.addEventListener('dragleave', (e) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    depth = Math.max(0, depth - 1)
    if (depth === 0) h.setActive(false)
  })
  zone.addEventListener('drop', (e) => {
    e.preventDefault()
    e.stopPropagation()
    clear()
    h.onFiles(Array.from(e.dataTransfer?.files ?? []))
  })

  window.addEventListener('dragend', clear)
  window.addEventListener('blur', clear)
}
