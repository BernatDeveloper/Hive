import { createPortal } from 'react-dom'
import '../../shared/popover.css'
import { usePopover } from '../../shared/usePopover'

interface Props {
  name: string
  online: boolean
  onRename: () => void
  onDownload: () => void
  onDelete: () => void
}

const Icon = ({ d }: { d: string }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)

export default function FileMenu({ name, online, onRename, onDownload, onDelete }: Props) {
  const { open, pos, wrapRef, listRef, toggle, closePopover } = usePopover(undefined, 200)
  const run = (action: () => void) => () => { closePopover(); action() }

  return (
    <div ref={wrapRef}>
      <button type="button" className="btn-ghost files-action" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label={`Acciones de ${name}`}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>

      {open && pos && createPortal(
        <div
          ref={listRef}
          className="popover-list files-menu"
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
          <button type="button" role="menuitem" onClick={run(onRename)}>
            <Icon d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /> Cambiar nombre
          </button>
          <button type="button" role="menuitem" onClick={run(onDownload)} disabled={!online}>
            <Icon d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /> Descargar
          </button>
          <button type="button" role="menuitem" className="files-menu-danger" onClick={run(onDelete)}>
            <Icon d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /> Eliminar
          </button>
        </div>,
        document.body,
      )}
    </div>
  )
}
