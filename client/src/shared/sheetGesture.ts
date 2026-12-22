// Decisiones del gesto "deslizar hacia abajo para cerrar" (puras, sin DOM).

const SLOP_PX = 8
const DISMISS_DISTANCE_PX = 100
const FLING_MIN_DISTANCE_PX = 30
const FLING_VELOCITY = 0.5 // px/ms

// 'pending': aún no se sabe qué quiere hacer el dedo. 'drag': mueve el panel.
// 'ignore': es scroll o un gesto horizontal y se deja al navegador.
export type Intent = 'pending' | 'drag' | 'ignore'

export function gestureIntent(dx: number, dy: number): Intent {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP_PX) return 'pending'
  return dy > 0 && dy > Math.abs(dx) ? 'drag' : 'ignore'
}

// Cierra si se ha bajado bastante o con un golpe rápido y corto.
export function shouldDismiss(distance: number, velocity: number): boolean {
  if (velocity < -FLING_VELOCITY) return false // lanzado hacia arriba: se arrepiente
  return distance > DISMISS_DISTANCE_PX || (distance > FLING_MIN_DISTANCE_PX && velocity > FLING_VELOCITY)
}
