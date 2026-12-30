// Reglas de los gestos del visor (puro, sin DOM).

export const MAX_ZOOM = 4

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(1, zoom))
}

interface Swipe {
  dx: number
  dy: number
  ms: number
  zoom: number
  // Si el contenido aún puede desplazarse en horizontal (una hoja ancha), el
  // dedo lo desplaza y no cambia de página.
  canScrollLeft: boolean
  canScrollRight: boolean
}

export function swipeDirection({ dx, dy, ms, zoom, canScrollLeft, canScrollRight }: Swipe): 'prev' | 'next' | null {
  if (zoom > 1 || ms > 600 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return null
  if (dx < 0) return canScrollRight ? null : 'next'
  return canScrollLeft ? null : 'prev'
}
