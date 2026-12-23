import { useEffect, useMemo, useState } from 'react'
import '../../shared/modal.css'
import './invite.css'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import { copyText } from '../bookmarks/copyText'
import { buildInviteLink } from './inviteLink'
import { qrPath } from './qrPath'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'

interface Props {
  room: string
  onClose: () => void
}

export default function InviteDialog({ room, onClose }: Props) {
  const sheetRef = useSwipeToDismiss(onClose)
  useBackLayer(true, BACK_LEVEL.dialog, onClose)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const link = buildInviteLink(window.location.origin, room)
  const qr = useMemo(() => qrPath(link), [link])
  // Menú "Compartir" del sistema: solo en contexto seguro y si el navegador lo tiene.
  const canShare = typeof navigator.share === 'function'

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  async function copy() {
    setCopyState(await copyText(link) ? 'copied' : 'failed')
  }

  async function share() {
    try {
      await navigator.share({ title: 'Hive', text: `Únete a mi sala «${room}» en Hive`, url: link })
    } catch {
      // Cancelar el menú también rechaza la promesa: no hay nada que avisar.
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        ref={sheetRef}
        role="dialog"
        aria-label="Invitar a la sala"
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-drag-handle" />
        <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        <h3>Invitar a la sala</h3>

        {/* Negro sobre blanco fijo, sin colores de sala: así lo lee cualquier cámara. */}
        <svg
          className="invite-qr"
          viewBox={`0 0 ${qr.size} ${qr.size}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label="Código QR del enlace de invitación"
        >
          <rect width={qr.size} height={qr.size} fill="#fff" />
          <path d={qr.d} fill="#000" />
        </svg>

        <input
          type="text"
          className="invite-link"
          value={link}
          readOnly
          onFocus={e => e.target.select()}
          aria-label="Enlace de invitación"
        />
        <p className="invite-note">
          Escanea el código o abre el enlace para llegar al formulario con el nombre de la sala puesto. La contraseña no va incluida: pásala aparte.
        </p>
        {copyState === 'failed' && (
          <p className="field-error">No se ha podido copiar. Selecciona el enlace y cópialo a mano.</p>
        )}

        <div className="modal-actions">
          <button type="button" className={canShare ? 'btn-secondary' : 'btn-primary'} onClick={copy}>
            {copyState === 'copied' ? 'Enlace copiado' : 'Copiar enlace'}
          </button>
          {canShare && (
            <button type="button" className="btn-primary" onClick={share}>Compartir</button>
          )}
        </div>
      </div>
    </div>
  )
}
