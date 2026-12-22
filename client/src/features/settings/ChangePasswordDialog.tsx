import { useEffect, useState } from 'react'
import { changeRoomPassword } from '../../socket'
import { getCurrentSubscription } from '../../push'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import { useDiscardGuard } from '../../shared/useDiscardGuard'
import DiscardDialog from '../../shared/DiscardDialog'
import PasswordStrength from '../auth/PasswordStrength'
import { MIN_PASSWORD } from '../auth/password-strength'
import { validatePasswordChange } from './changePassword'

interface Props {
  roomName: string
  onClose: () => void
}

export default function ChangePasswordDialog({ roomName, onClose }: Props) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  const dirty = !done && !!(current || next || confirm)
  const guard = useDiscardGuard(dirty, onClose)
  const sheetRef = useSwipeToDismiss(onClose, guard.holdBack)
  const { requestClose } = guard

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const invalid = validatePasswordChange(current, next, confirm)
    if (invalid) return setError(invalid)
    setError('')
    setSaving(true)
    // El cambio borra los avisos de la sala; el de este dispositivo se conserva.
    const subscription = await getCurrentSubscription().catch(() => null)
    const result = await changeRoomPassword(roomName, current, next, subscription?.endpoint)
    setSaving(false)
    if (result.ok) setDone(true)
    else setError(result.error)
  }

  return (
    <>
      <div className="modal-overlay" onClick={requestClose}>
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="change-password-title" ref={sheetRef} onClick={e => e.stopPropagation()}>
          <div className="modal-drag-handle" />
          <button type="button" className="modal-close" onClick={requestClose} aria-label="Cerrar">×</button>
          <h3 id="change-password-title">Cambiar contraseña</h3>

          {done ? (
            <>
              <p className="settings-password-text" role="status">
                Contraseña cambiada. Los demás dispositivos tendrán que entrar con la nueva.
              </p>
              <div className="modal-actions">
                <button type="button" className="btn-primary" onClick={onClose}>Listo</button>
              </div>
            </>
          ) : (
            <form className="auth-form" onSubmit={handleSubmit}>
              <p className="settings-password-text">
                Las demás personas saldrán de la sala y tendrán que entrar con la nueva y reactivar sus avisos.
                No hay forma de recuperarla: guárdala bien.
              </p>
              {/* Para que el gestor de contraseñas sepa de qué sala es. */}
              <input type="text" name="username" autoComplete="username" value={roomName} readOnly hidden />
              <label>
                Contraseña actual
                <input type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} autoFocus />
              </label>
              <label>
                Contraseña nueva
                <input type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} placeholder={`Mínimo ${MIN_PASSWORD} caracteres`} />
              </label>
              <PasswordStrength password={next} />
              <label>
                Repite la nueva
                <input type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
              </label>
              {error && <p className="auth-error" role="alert">{error}</p>}
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={requestClose}>Cancelar</button>
                <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Cambiando…' : 'Cambiar'}</button>
              </div>
            </form>
          )}
        </div>
      </div>
      {guard.confirming && <DiscardDialog onKeepEditing={guard.keepEditing} onDiscard={guard.discard} />}
    </>
  )
}
