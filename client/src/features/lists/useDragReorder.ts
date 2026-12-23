import { useEffect, useRef, useState } from 'react'
import { moveId } from './order'

const EDGE = 48 // px desde el borde del scroll en los que arrastrar lo desplaza

// Arrastre desde un asa, con ratón o dedo. Mientras dura devuelve el orden
// provisional; `onDrop` solo se llama si al soltar ha cambiado.
export function useDragReorder(ids: string[], onDrop: (ids: string[]) => void) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ id: string; ids: string[] } | null>(null)
  const stopRef = useRef<() => void>(() => {})

  useEffect(() => () => stopRef.current(), [])

  function start(id: string, event: React.PointerEvent) {
    if (event.button !== 0) return
    event.preventDefault()
    stopRef.current()
    const initial = ids
    let order = initial
    setDrag({ id, ids: order })

    // En window y no con pointer capture: al reordenar, React mueve el nodo y
    // la captura se perdería.
    function onMove(e: PointerEvent) {
      const container = containerRef.current
      if (e.pointerId !== event.pointerId || !container) return
      const scroller = container.parentElement
      if (scroller) {
        const box = scroller.getBoundingClientRect()
        if (e.clientY < box.top + EDGE) scroller.scrollBy(0, -12)
        else if (e.clientY > box.bottom - EDGE) scroller.scrollBy(0, 12)
      }
      const above = [...container.querySelectorAll<HTMLElement>('[data-item-id]')]
        .filter(row => row.dataset.itemId !== id)
        .filter(row => {
          const r = row.getBoundingClientRect()
          return r.top + r.height / 2 < e.clientY
        }).length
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
      setDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    stopRef.current = stop
  }

  return { containerRef, draggingId: drag?.id ?? null, order: drag?.ids ?? ids, start }
}
