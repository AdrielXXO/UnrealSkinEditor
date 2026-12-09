export function bindCompareDivider(opts: {
  divider: HTMLElement
  area: HTMLElement
  isActive: () => boolean
  onSplit: (split: number) => void
}): void {
  const { divider, area } = opts
  let dragging = false
  divider.addEventListener('pointerdown', (e) => {
    if (!opts.isActive()) return
    dragging = true
    divider.setPointerCapture(e.pointerId)
    e.preventDefault()
  })
  divider.addEventListener('pointermove', (e) => {
    if (!dragging) return
    const rect = area.getBoundingClientRect()
    if (rect.width <= 0) return
    opts.onSplit(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)))
  })
  const stop = (): void => {
    dragging = false
  }
  divider.addEventListener('pointerup', stop)
  divider.addEventListener('pointercancel', stop)
  divider.addEventListener('lostpointercapture', stop)
}
