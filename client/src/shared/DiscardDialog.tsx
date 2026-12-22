import { useEffect } from 'react'
import './modal.css'

interface Props {
  onKeepEditing: () => void
  onDiscard: () => void
}

export default function DiscardDialog({ onKeepEditing, onDiscard }: Props) {
  // En captura sobre window: llega antes que el Escape del panel de debajo.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onKeepEditing()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onKeepEditing])

  return (
    <div className="discard-overlay" onClick={onKeepEditing}>
      <div
        className="discard-dialog"
        role="alertdialog"
        aria-labelledby="discard-title"
        aria-describedby="discard-text"
        onClick={e => e.stopPropagation()}
      >
        <h4 id="discard-title">¿Descartar los cambios?</h4>
        <p id="discard-text">Si cierras ahora, perderás lo que no has guardado.</p>
        <button type="button" className="btn-danger" onClick={onDiscard}>Descartar</button>
        <button type="button" className="btn-ghost" onClick={onKeepEditing} autoFocus>Seguir editando</button>
      </div>
    </div>
  )
}
