import { useEffect, useRef } from 'react'
import { createBackStack } from './backStack'
import type { BackHandler } from './backStack'

export { BACK_LEVEL } from './backStack'

const stack = createBackStack({
  depth: () => (window.history.state as { hiveDepth?: number } | null)?.hiveDepth ?? 0,
  push: depth => window.history.pushState({ hiveDepth: depth }, ''),
  go: delta => window.history.go(delta),
}, task => { setTimeout(task, 0) })

window.addEventListener('popstate', e => {
  stack.handlePop((e.state as { hiveDepth?: number } | null)?.hiveDepth ?? 0)
})

// Mientras `active`, "atrás" llama a `onBack` en vez de salir de la app.
export function useBackLayer(active: boolean, level: number, onBack: BackHandler) {
  const onBackRef = useRef(onBack)
  useEffect(() => { onBackRef.current = onBack })

  useEffect(() => {
    if (!active) return
    return stack.add(level, () => onBackRef.current())
  }, [active, level])
}
