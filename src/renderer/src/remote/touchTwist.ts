import type { MeshViewer } from '../viewer/MeshViewer'

const DEADZONE = (0.5 * Math.PI) / 180

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

// Giro con dos dedos: horario en pantalla equivale a la tecla E
export function bindTouchTwist(
  canvas: HTMLCanvasElement,
  viewer: Pick<MeshViewer, 'rollBy'>
): () => void {
  const points = new Map<number, { x: number; y: number }>()
  let lastAngle: number | null = null

  const currentAngle = (): number | null => {
    if (points.size !== 2) return null
    const [a, b] = [...points.entries()].sort((p, q) => p[0] - q[0]).map((e) => e[1])
    return Math.atan2(b.y - a.y, b.x - a.x)
  }

  const onDown = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    lastAngle = currentAngle()
  }

  const onMove = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return
    const p = points.get(e.pointerId)
    if (!p) return
    p.x = e.clientX
    p.y = e.clientY
    const angle = currentAngle()
    if (angle === null) return
    if (lastAngle === null) {
      lastAngle = angle
      return
    }
    const delta = normalizeAngle(angle - lastAngle)
    if (Math.abs(delta) < DEADZONE) return
    lastAngle = angle
    viewer.rollBy(-delta)
  }

  const onUp = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return
    if (!points.delete(e.pointerId)) return
    lastAngle = null
  }

  const opts: AddEventListenerOptions = { passive: true }
  canvas.addEventListener('pointerdown', onDown, opts)
  canvas.addEventListener('pointermove', onMove, opts)
  canvas.addEventListener('pointerup', onUp, opts)
  canvas.addEventListener('pointercancel', onUp, opts)

  return () => {
    canvas.removeEventListener('pointerdown', onDown)
    canvas.removeEventListener('pointermove', onMove)
    canvas.removeEventListener('pointerup', onUp)
    canvas.removeEventListener('pointercancel', onUp)
    points.clear()
    lastAngle = null
  }
}
