import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { moveId } from './order'

const EDGE = 48 // px desde el borde del scroll en los que arrastrar lo desplaza
const DROP_MS = 180

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// El antecesor que de verdad hace scroll (en móvil y escritorio no es el mismo).
function scrollerOf(el: HTMLElement) {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node
  }
  return null
}

// Arrastre desde un asa, con ratón o dedo, de las filas `[data-item-id]` del
// contenedor, en lista o en rejilla. La fila sigue al puntero y las demás le hacen hueco (useFlip las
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
    const pointer = { x: event.clientX, y: event.clientY }
    const row = () => containerRef.current?.querySelector<HTMLElement>(`[data-item-id="${id}"]`)
    // Sitio de una fila según el diseño, sin contar las animaciones en curso.
    const layout = (el: HTMLElement, container: HTMLElement) => {
      const box = container.getBoundingClientRect()
      return {
        box,
        left: box.left + el.offsetLeft - container.offsetLeft,
        top: box.top + el.offsetTop - container.offsetTop,
        width: el.offsetWidth,
        height: el.offsetHeight,
      }
    }
    const first = containerRef.current && row() ? layout(row()!, containerRef.current) : null
    const grab = { x: first ? pointer.x - first.left : 0, y: first ? pointer.y - first.top : 0 }
    let offset = { x: 0, y: 0 }
    const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))
    followRef.current = () => {
      const el = row()
      const container = containerRef.current
      if (!el || !container) return
      const at = layout(el, container)
      offset = {
        x: clamp(pointer.x - grab.x, at.box.left, at.box.right - at.width) - at.left,
        y: clamp(pointer.y - grab.y, at.box.top, at.box.bottom - at.height) - at.top,
      }
      el.style.transform = `translate(${offset.x}px, ${offset.y}px)`
    }
    setDrag({ id, ids: order })

    // En window y no con pointer capture: al reordenar, React mueve el nodo y
    // la captura se perdería.
    function onMove(e: PointerEvent) {
      const container = containerRef.current
      if (e.pointerId !== event.pointerId || !container) return
      pointer.x = e.clientX
      pointer.y = e.clientY
      const scroller = scrollerOf(container)
      if (scroller) {
        const box = scroller.getBoundingClientRect()
        if (e.clientY < box.top + EDGE) scroller.scrollBy(0, -12)
        else if (e.clientY > box.bottom - EDGE) scroller.scrollBy(0, 12)
      }
      followRef.current()
      // Cuántas quedan antes del puntero, en orden de lectura.
      const before = [...container.querySelectorAll<HTMLElement>('[data-item-id]')]
        .filter(other => other.dataset.itemId !== id)
        .filter(other => {
          const at = layout(other, container)
          if (at.width > at.box.width * 0.75) return e.clientY > at.top + at.height / 2
          return e.clientY > at.top + at.height || (e.clientY >= at.top && e.clientX > at.left + at.width / 2)
        })
        .length
      order = moveId(order, id, before)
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
        if ((offset.x || offset.y) && !reducedMotion()) {
          el.animate?.([{ transform: `translate(${offset.x}px, ${offset.y}px)` }, { transform: 'none' }], { duration: DROP_MS, easing: 'ease-out' })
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
