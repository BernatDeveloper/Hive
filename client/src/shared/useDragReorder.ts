import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { moveId } from './order'

const EDGE = 48 // px desde el borde del scroll en los que arrastrar lo desplaza
const DROP_MS = 180

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// Arrastre desde un asa, con ratón o dedo, de las filas `[data-item-id]` del
// contenedor. La fila sigue al puntero y las demás le hacen hueco (useFlip las
// anima). `onDrop` solo se llama si al soltar ha cambiado el orden.
export function useDragReorder(ids: string[], onDrop: (ids: string[]) => void) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ id: string; ids: string[] } | null>(null)
  const stopRef = useRef<() => void>(() => {})
  const followRef = useRef<() => void>(() => {})

  useEffect(() => () => stopRef.current(), [])
  // Al cambiar de hueco la fila cambia de sitio bajo el dedo: se recoloca antes
  // de pintar.
  useLayoutEffect(() => followRef.current(), [drag])

  function start(id: string, event: React.PointerEvent) {
    if (event.button !== 0) return
    event.preventDefault()
    stopRef.current()
    const initial = ids
    let order = initial
    let pointerY = event.clientY
    const row = () => containerRef.current?.querySelector<HTMLElement>(`[data-item-id="${id}"]`)
    // Sitio de una fila según el diseño, sin contar las animaciones en curso.
    const layoutTop = (el: HTMLElement, container: HTMLElement) =>
      container.getBoundingClientRect().top + el.offsetTop - container.offsetTop
    const grab = containerRef.current && row() ? event.clientY - layoutTop(row()!, containerRef.current) : 0
    let offset = 0
    followRef.current = () => {
      const el = row()
      const container = containerRef.current
      if (!el || !container) return
      const top = layoutTop(el, container)
      const box = container.getBoundingClientRect()
      offset = Math.max(box.top, Math.min(pointerY - grab, box.bottom - el.offsetHeight)) - top
      el.style.transform = `translateY(${offset}px)`
    }
    setDrag({ id, ids: order })

    // En window y no con pointer capture: al reordenar, React mueve el nodo y
    // la captura se perdería.
    function onMove(e: PointerEvent) {
      const container = containerRef.current
      if (e.pointerId !== event.pointerId || !container) return
      pointerY = e.clientY
      const scroller = container.closest<HTMLElement>('[data-drag-scroll]')
      if (scroller) {
        const box = scroller.getBoundingClientRect()
        if (e.clientY < box.top + EDGE) scroller.scrollBy(0, -12)
        else if (e.clientY > box.bottom - EDGE) scroller.scrollBy(0, 12)
      }
      followRef.current()
      const above = [...container.querySelectorAll<HTMLElement>('[data-item-id]')]
        .filter(other => other.dataset.itemId !== id)
        .filter(other => layoutTop(other, container) + other.offsetHeight / 2 < e.clientY)
        .length
      order = moveId(order, id, above)
      setDrag({ id, ids: order })
    }
    function onEnd(e: PointerEvent) {
      if (e.pointerId !== event.pointerId) return
      stop()
      if (e.type === 'pointerup' && order.join() !== initial.join()) onDrop(order)
    }
    function stop() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      followRef.current = () => {}
      const el = row()
      if (el) {
        // Desde donde se ha soltado hasta su hueco.
        el.style.transform = ''
        if (offset && !reducedMotion()) {
          el.animate?.([{ transform: `translateY(${offset}px)` }, { transform: 'none' }], { duration: DROP_MS, easing: 'ease-out' })
        }
      }
      setDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    stopRef.current = stop
  }

  return { containerRef, draggingId: drag?.id ?? null, order: drag?.ids ?? ids, start }
}

// Ordena `items` según el orden provisional del arrastre; lo que llegue
// mientras tanto, al final.
export function inDragOrder<T extends { id: string }>(items: T[], order: string[]): T[] {
  const rank = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i }
  return [...items].sort((a, b) => rank(a.id) - rank(b.id))
}
