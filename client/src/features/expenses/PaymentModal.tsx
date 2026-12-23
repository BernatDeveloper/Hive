import { useEffect } from 'react'
import '../../shared/modal.css'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'

interface Props {
  title: string
  onDelete: () => void
  onClose: () => void
}

export default function PaymentModal({ title, onDelete, onClose }: Props) {
  const sheetRef = useSwipeToDismiss(onClose)
  useBackLayer(true, BACK_LEVEL.dialog, onClose)

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" ref={sheetRef} role="dialog" aria-label="Pago" onClick={e => e.stopPropagation()}>
        <div className="modal-drag-handle" />
        <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        <h3>{title}</h3>
        <div className="modal-actions">
          <button type="button" className="btn-danger" onClick={onDelete}>Eliminar pago</button>
          <button type="button" className="btn-ghost" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  )
}
