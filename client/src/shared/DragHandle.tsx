import './drag.css'

const IconGrip = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="9" cy="5" r="1.8" /><circle cx="15" cy="5" r="1.8" />
    <circle cx="9" cy="12" r="1.8" /><circle cx="15" cy="12" r="1.8" />
    <circle cx="9" cy="19" r="1.8" /><circle cx="15" cy="19" r="1.8" />
  </svg>
)

export interface DragProps {
  dragging: boolean
  onStart: (event: React.PointerEvent) => void
  onStep: (step: -1 | 1) => void
}

// Asa para arrastrar una fila; con el foco, las flechas también la mueven.
export default function DragHandle({ label, drag }: { label: string; drag: DragProps }) {
  return (
    <button
      type="button"
      className="drag-handle"
      aria-label={`Mover ${label} (flechas arriba y abajo)`}
      onPointerDown={drag.onStart}
      onKeyDown={e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        drag.onStep(e.key === 'ArrowUp' ? -1 : 1)
        // Al mover el nodo el navegador puede quitarle el foco.
        const handle = e.currentTarget
        requestAnimationFrame(() => handle.focus())
      }}
    >
      <IconGrip />
    </button>
  )
}
