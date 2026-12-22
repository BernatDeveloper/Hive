import { useState } from 'react'
import HiveLogo from '../../shared/HiveLogo'
import InstallButton from '../../shared/InstallButton'

interface Props {
  onCreate: () => void
  onJoin: () => void
  rooms: string[] // salas guardadas en este dispositivo
  busy: boolean
  onEnterRoom: (name: string) => void
  onRemoveRoom: (name: string) => void
  notice?: string | null
  // 'info' = aviso orientativo (azul), no un error (rojo, por defecto).
  noticeTone?: 'error' | 'info'
}

export default function HomeScreen({ onCreate, onJoin, rooms, busy, onEnterRoom, onRemoveRoom, notice, noticeTone = 'error' }: Props) {
  const [removing, setRemoving] = useState<string | null>(null)

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-logo">
          <HiveLogo size={38} />
        </div>

        <h1 className="auth-title-hero">Hive</h1>
        <p className="auth-subtitle-hero">
          Planifica y organiza con las personas<br />que más importan
        </p>

        {notice && <p className={noticeTone === 'info' ? 'auth-info' : 'auth-error'} style={{ marginBottom: '1.5rem' }}>{notice}</p>}

        {rooms.length === 0 ? (
          <div className="auth-badges">
            <span className="auth-badge">Tiempo real</span>
            <span className="auth-badge">Privado</span>
            <span className="auth-badge">Personalizable</span>
          </div>
        ) : (
          <section className="saved-rooms" aria-labelledby="saved-rooms-title">
            <h2 id="saved-rooms-title">Tus salas</h2>
            <ul>
              {rooms.map(name => (
                <li key={name}>
                  {removing === name ? (
                    <div className="saved-room-confirm">
                      <span>¿Quitar «{name}»? Para volver necesitarás la contraseña.</span>
                      <button type="button" className="btn-danger" onClick={() => { setRemoving(null); onRemoveRoom(name) }}>Quitar</button>
                      <button type="button" className="btn-ghost" onClick={() => setRemoving(null)}>Cancelar</button>
                    </div>
                  ) : (
                    <>
                      <button type="button" className="saved-room-enter" onClick={() => onEnterRoom(name)} disabled={busy}>{name}</button>
                      <button type="button" className="saved-room-remove" onClick={() => setRemoving(name)} aria-label={`Quitar la sala ${name}`}>×</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="auth-buttons">
          <button className="btn-primary" onClick={onCreate}>
            Crear sala nueva
          </button>
          <button className="btn-secondary" onClick={onJoin}>
            Unirse a sala existente
          </button>
          <InstallButton />
        </div>

        <p className="auth-model-notice">
          Sin cuentas: compartes el nombre y la contraseña de la sala con tu
          grupo. Por eso mismo, guárdalos bien — no hay recuperación. Las
          salas sin actividad durante 2 años y los eventos de hace más de 3
          años se eliminan automáticamente.
        </p>
        <p className="auth-legal-link">
          <a href="/privacidad" target="_blank" rel="noopener noreferrer">Política de privacidad</a>
        </p>
      </div>
    </div>
  )
}
