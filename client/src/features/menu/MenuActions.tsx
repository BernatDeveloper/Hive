import { createPortal } from 'react-dom'
import '../../shared/popover.css'
import { usePopover } from '../../shared/usePopover'

interface Props {
  online: boolean
  onEdit: () => void
  onDuplicate: () => void
  onDelete: () => void
}

function Icon({ d, stroke = 2 }: { d: string; stroke?: number }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

const DOTS = 'M5 12h.01M12 12h.01M19 12h.01'
const EDIT = 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4'
const COPY = 'M9 9h11v11H9zM5 15V4h11'
const TRASH = 'M4 7h16M10 11v6M14 11v6M9 7V4h6v3M6 7l1 13h10l1-13'

// Menú "⋯" junto al título del menú abierto.
export default function MenuActions({ online, onEdit, onDuplicate, onDelete }: Props) {
  const { open, pos, wrapRef, listRef, toggle, closePopover } = usePopover(undefined, 200)
  const run = (action: () => void) => () => { closePopover(); action() }

  return (
    <div ref={wrapRef}>
      <button type="button" className="menu-more" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label="Acciones del menú">
        <Icon d={DOTS} stroke={3.5} />
      </button>

      {open && pos && createPortal(
        <div
          ref={listRef}
          className="popover-list"
          role="menu"
          style={{
            position: 'fixed',
            left: pos.left,
            width: pos.width,
            maxHeight: pos.maxHeight,
            ...(pos.top !== undefined ? { top: pos.top } : { bottom: pos.bottom }),
            ...pos.vars,
          } as React.CSSProperties}
        >
          <button type="button" role="menuitem" className="popover-item menu-action" onClick={run(onEdit)}>
            <Icon d={EDIT} /> Editar
          </button>
          <button type="button" role="menuitem" className="popover-item menu-action" onClick={run(onDuplicate)} disabled={!online}>
            <Icon d={COPY} /> Duplicar
          </button>
          <button type="button" role="menuitem" className="popover-item menu-action menu-action--danger" onClick={run(onDelete)}>
            <Icon d={TRASH} /> Eliminar
          </button>
        </div>,
        document.body
      )}
    </div>
  )
}
