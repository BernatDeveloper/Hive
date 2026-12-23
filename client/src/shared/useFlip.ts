import { useLayoutEffect, useRef } from 'react'
import { reducedMotion } from './useDragReorder'

const MOVE_MS = 260

// Cuando una fila `[data-item-id]` de `root` cambia de sitio (reordenar, fijar,
// completar, borrar la de encima…) se desliza hasta él en vez de saltar. La que
// se está arrastrando no: esa sigue al puntero.
export function useFlip() {
  const rootRef = useRef<HTMLDivElement>(null)
  const last = useRef<{ root: HTMLElement | null; tops: Map<string, number> }>({ root: null, tops: new Map() })

  useLayoutEffect(() => {
    const root = rootRef.current
    const prev = last.current.root === root ? last.current.tops : new Map<string, number>()
    const tops = new Map<string, number>()
    for (const el of root?.querySelectorAll<HTMLElement>('[data-item-id]') ?? []) {
      const id = el.dataset.itemId!
      const top = el.offsetTop - root!.offsetTop
      tops.set(id, top)
      const before = prev.get(id)
      if (before === undefined || before === top || el.dataset.dragging || reducedMotion()) continue
      el.animate?.(
        [{ transform: `translateY(${before - top}px)` }, { transform: 'none' }],
        { duration: MOVE_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      )
    }
    last.current = { root, tops }
  })

  return rootRef
}
