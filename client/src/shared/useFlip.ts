import { useLayoutEffect, useRef } from 'react'
import { reducedMotion } from './useDragReorder'

const MOVE_MS = 260

// Cuando una fila `[data-item-id]` de `root` cambia de sitio (reordenar, fijar,
// completar, borrar la de encima…) se desliza hasta él en vez de saltar. La que
// se está arrastrando no: esa sigue al puntero.
export function useFlip(external?: React.RefObject<HTMLDivElement | null>) {
  const own = useRef<HTMLDivElement>(null)
  const rootRef = external ?? own
  const last = useRef<{ root: HTMLElement | null; spots: Map<string, [number, number]> }>({ root: null, spots: new Map() })

  useLayoutEffect(() => {
    const root = rootRef.current
    const prev = last.current.root === root ? last.current.spots : new Map<string, [number, number]>()
    const spots = new Map<string, [number, number]>()
    for (const el of root?.querySelectorAll<HTMLElement>('[data-item-id]') ?? []) {
      const id = el.dataset.itemId!
      const spot: [number, number] = [el.offsetLeft - root!.offsetLeft, el.offsetTop - root!.offsetTop]
      spots.set(id, spot)
      const before = prev.get(id)
      if (!before || el.dataset.dragging || reducedMotion()) continue
      const dx = before[0] - spot[0]
      const dy = before[1] - spot[1]
      if (!dx && !dy) continue
      el.animate?.(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
        { duration: MOVE_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      )
    }
    last.current = { root, spots }
  })

  return rootRef
}
