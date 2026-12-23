// Botón "atrás" (Android y navegador): cada cosa abierta es una capa con su
// entrada en el historial, y atrás cierra solo la de arriba. Lógica sin DOM ni
// React; el enganche está en useBackLayer.

// Quien tiene más nivel está encima, aunque se haya registrado antes (React
// ejecuta los efectos de los hijos primero). A igual nivel, la última.
export const BACK_LEVEL = { module: 1, panel: 2, dialog: 3, popover: 4 } as const

// Devolver `false` = "no me cierro" (p. ej. hay cambios sin guardar).
export type BackHandler = () => boolean | void

export interface BackHistory {
  depth: () => number // profundidad guardada en la entrada actual
  push: (depth: number) => void
  go: (delta: number) => void
}

export function createBackStack(history: BackHistory, defer: (task: () => void) => void) {
  const layers: { level: number; onBack: BackHandler }[] = []
  let current: number | null = null // entrada en la que estamos
  let moving = false // hay un `go` propio sin confirmar
  let scheduled = false

  const position = () => (current ??= history.depth())

  function move(delta: number) {
    moving = true
    history.go(delta)
  }

  // Deja en el historial tantas entradas como capas. Va aplazado para que
  // cerrar una y abrir otra a la vez no se traduzca en ir y volver.
  function sync() {
    scheduled = false
    if (moving) return
    const from = position()
    if (layers.length < from) {
      move(layers.length - from)
      return
    }
    for (let depth = from + 1; depth <= layers.length; depth++) history.push(depth)
    current = layers.length
  }

  function schedule() {
    if (scheduled) return
    scheduled = true
    defer(sync)
  }

  return {
    add(level: number, onBack: BackHandler) {
      position()
      const layer = { level, onBack }
      const above = layers.findIndex(l => l.level > level)
      layers.splice(above === -1 ? layers.length : above, 0, layer)
      schedule()
      return () => {
        const i = layers.indexOf(layer)
        if (i === -1) return
        layers.splice(i, 1)
        schedule()
      }
    },

    // ¿Es la capa de encima? Lo usa Escape para cerrar solo esa.
    isTop(onBack: BackHandler) {
      return layers[layers.length - 1]?.onBack === onBack
    },

    handlePop(depth: number) {
      const from = position()
      current = depth
      if (moving) {
        moving = false
        sync()
      } else if (depth > from) {
        move(from - depth) // "adelante": lo cerrado no se reabre
      } else if (depth < from) {
        const top = layers[layers.length - 1]
        if (top && top.onBack() === false) move(from - depth)
      }
    },
  }
}
