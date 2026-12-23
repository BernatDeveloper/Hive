import { useEffect, useState } from 'react'
import '../../shared/modal.css'
import './room-settings.css'
import { emitWrite } from '../../socket'
import { subscribeToPush, getCurrentSubscription } from '../../push'
import { currentPushSupport, registerRoomPush, registerSavedRooms, sendTestPush, syncRoomPush } from '../push/roomPush'
import { setPushOff } from '../push/pushState'
import type { Event, Room } from '../../types'
import {
  getIdentity, getRoomOverride, setGlobalIdentity, setRoomOverride, clearRoomOverride,
  IDENTITY_COLORS, IDENTITY_COLOR_NAMES,
} from '../identity/identity'
import { downloadICS } from '../calendar/ics'
import ColorPickerPopover from '../../shared/ColorPickerPopover'
import type { ColorOption } from '../../shared/ColorPickerPopover'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import SelectPopover from '../../shared/SelectPopover'
import DiscardDialog from '../../shared/DiscardDialog'
import { useDiscardGuard } from '../../shared/useDiscardGuard'
import { hasChanges } from '../../shared/hasChanges'
import ChangePasswordDialog from './ChangePasswordDialog'
import ImportCalendarDialog from '../calendar/ImportCalendarDialog'

const IDENTITY_COLOR_OPTIONS: ColorOption[] = IDENTITY_COLORS.map(c => ({ value: c, name: IDENTITY_COLOR_NAMES[c] ?? c }))

interface Props {
  room: Room
  events: Event[]
  onClose: () => void
  onLeave: () => void
  onSwitch: () => void
}

const IconRefresh = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="1 4 1 10 7 10"/>
    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
  </svg>
)

const IconLogOut = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
    <polyline points="16 17 21 12 16 7"/>
    <line x1="21" y1="12" x2="9" y2="12"/>
  </svg>
)

const IconUpload = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
    <polyline points="17 8 12 3 7 8"/>
    <line x1="12" y1="3" x2="12" y2="15"/>
  </svg>
)

const IconKey = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="7.5" cy="15.5" r="5.5"/>
    <path d="M11.4 11.6 21 2"/>
    <path d="m16 7 3 3"/>
  </svg>
)

const IconSwitch = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m17 3 4 4-4 4"/>
    <path d="M3 7h18"/>
    <path d="m7 21-4-4 4-4"/>
    <path d="M21 17H3"/>
  </svg>
)

const IconExternal = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
    <polyline points="15 3 21 3 21 9"/>
    <line x1="10" y1="14" x2="21" y2="3"/>
  </svg>
)

const IconDownload = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
    <polyline points="7 10 12 15 17 10"/>
    <line x1="12" y1="15" x2="12" y2="3"/>
  </svg>
)

const PRESETS = {
  light: {
    primary_color: '#3B82F6',
    background_color: '#F5F5F7',
    text_color: '#1D1D1F',
    sidebar_color: '#FFFFFF',
  },
  dark: {
    primary_color: '#0A84FF',
    background_color: '#000000',
    text_color: '#F5F5F7',
    sidebar_color: '#1C1C1E',
  },
}

// `Intl.supportedValuesOf` no existe en navegadores muy antiguos (Safari
// < 15.4): si falta, al menos se ofrece la zona actual del dispositivo.
const TIMEZONES: string[] = (() => {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return [Intl.DateTimeFormat().resolvedOptions().timeZone]
  }
})()
const TIMEZONE_OPTIONS = TIMEZONES.map(tz => ({ value: tz, label: tz }))

export default function RoomSettings({ room, events, onClose, onLeave, onSwitch }: Props) {
  const [colors, setColors] = useState({
    primary_color: room.primary_color ?? PRESETS.light.primary_color,
    background_color: room.background_color ?? PRESETS.light.background_color,
    text_color: room.text_color ?? PRESETS.light.text_color,
    sidebar_color: room.sidebar_color ?? PRESETS.light.sidebar_color,
  })

  const [timezone, setTimezone] = useState(room.timezone)

  const currentIdentity = getIdentity(room.name)
  const [identityName, setIdentityName] = useState(currentIdentity.name)
  const [identityColor, setIdentityColor] = useState(currentIdentity.color)
  const [onlyThisRoom, setOnlyThisRoom] = useState(getRoomOverride(room.name) !== null)

  // Los avisos no cuentan: se aplican al momento, sin Guardar.
  const form = { ...colors, timezone, identityName, identityColor, onlyThisRoom }
  const [initialForm] = useState(form)
  const guard = useDiscardGuard(hasChanges(initialForm, form), onClose)
  const sheetRef = useSwipeToDismiss(onClose, guard.holdBack)

  function change(key: keyof typeof colors, value: string) {
    setColors(prev => ({ ...prev, [key]: value }))
  }

  function applyPreset(preset: 'light' | 'dark') {
    setColors({ ...PRESETS[preset] })
  }

  function save() {
    emitWrite('update-room-style', { name: room.name, styles: colors })
    // Evento propio (no se mezcla con update-room-style): solo se emite si
    // realmente cambió, para no generar tráfico/broadcast de más.
    if (timezone !== room.timezone) {
      emitWrite('update-room-timezone', { name: room.name, timezone })
    }
    const identity = { name: identityName.trim() || 'Invitado', color: identityColor }
    if (onlyThisRoom) {
      setRoomOverride(room.name, identity)
    } else {
      setGlobalIdentity(identity)
      clearRoomOverride(room.name)
    }
    // Refresca la presencia en vivo (esta sala): sin esto, el nuevo nombre no
    // se ve en el header hasta el próximo join-room (p. ej. al recargar).
    emitWrite('update-identity', { name: room.name, identity })
    onClose()
  }

  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushDenied, setPushDenied] = useState(() => 'Notification' in window && Notification.permission === 'denied')
  const [pushLoading, setPushLoading] = useState(false)

  const [pushSupport] = useState(currentPushSupport)
  const [pushMessage, setPushMessage] = useState<{ error: boolean; text: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    // La suscripción del navegador no basta: manda lo que tenga el servidor.
    syncRoomPush(room.name).then(enabled => { if (!cancelled) setPushEnabled(enabled) }, () => {})
    return () => { cancelled = true }
  }, [room.name])

  const [changingPassword, setChangingPassword] = useState(false)
  const [importing, setImporting] = useState(false)

  async function togglePush() {
    setPushLoading(true)
    setPushMessage(null)
    try {
      if (pushEnabled) {
        setPushOff(room.name, true)
        const sub = await getCurrentSubscription()
        // La suscripción del navegador se conserva: la comparten las demás salas.
        if (sub) emitWrite('unsubscribe-push', { room: room.name, endpoint: sub.endpoint })
        setPushEnabled(false)
      } else {
        const sub = await subscribeToPush()
        const registered = sub !== null && await registerRoomPush(room.name, sub)
        if (registered) {
          setPushOff(room.name, false)
          registerSavedRooms(sub)
        }
        setPushEnabled(registered)
        setPushDenied(Notification.permission === 'denied')
        if (!registered && Notification.permission === 'granted') {
          setPushMessage({ error: true, text: 'No se han podido activar los avisos. Comprueba la conexión e inténtalo de nuevo.' })
        }
      }
    } catch (err) {
      console.error('[push] toggle', err)
      setPushMessage({ error: true, text: 'Este navegador no ha permitido activar los avisos.' })
    } finally {
      setPushLoading(false)
    }
  }

  async function testPush() {
    setPushLoading(true)
    setPushMessage(null)
    const res = await sendTestPush(room.name)
    setPushMessage(res.ok
      ? { error: false, text: 'Aviso enviado. Debe aparecer en unos segundos.' }
      : { error: true, text: res.error ?? 'No se pudo enviar.' })
    setPushLoading(false)
  }

  return (
    <>
      <div className="modal-overlay" onClick={guard.requestClose}>
        <div className="modal settings-modal" ref={sheetRef} role="dialog" aria-label="Ajustes de sala" onClick={e => e.stopPropagation()}>
          <div className="modal-drag-handle" />
          <button type="button" className="modal-close" onClick={guard.requestClose} aria-label="Cerrar">×</button>
          <h3>Ajustes de sala — {room.name}</h3>

          <div className="settings-section">
            <span className="settings-presets-label">Colores de la sala</span>
            <div className="settings-presets-btns" style={{ marginTop: '0.55rem' }}>
              <button className="settings-preset-btn" onClick={() => applyPreset('light')}>
                <span className="preset-swatch preset-swatch--light" />
                Claro
              </button>
              <button className="settings-preset-btn" onClick={() => applyPreset('dark')}>
                <span className="preset-swatch preset-swatch--dark" />
                Oscuro
              </button>
            </div>
            <div className="room-colors-list">
              {([
                ['primary_color', 'Color primario'],
                ['background_color', 'Fondo'],
                ['text_color', 'Texto'],
                ['sidebar_color', 'Superficie'],
              ] as const).map(([key, label]) => (
                <label key={key} className="room-color-row">
                  <span className="room-color-donut" style={{ borderColor: colors[key] }} aria-hidden="true" />
                  <input
                    type="color"
                    className="room-color-input"
                    value={colors[key]}
                    onChange={e => change(key, e.target.value)}
                    aria-label={label}
                  />
                  <span className="room-color-text">
                    <span className="room-color-name">{label}</span>
                    <span className="room-color-hex">{colors[key].toUpperCase()}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="settings-section">
            <span className="settings-presets-label">Zona horaria de la sala</span>
            <div style={{ marginTop: '0.45rem' }}>
              <SelectPopover
                options={TIMEZONE_OPTIONS}
                value={timezone}
                onChange={setTimezone}
                triggerLabel="Zona horaria de la sala"
                searchable
                searchPlaceholder="Buscar zona horaria…"
              />
            </div>
            <p className="settings-notify-text" style={{ fontSize: '0.76rem', color: 'var(--muted)', marginTop: '0.4rem' }}>
              Solo afecta a los avisos de eventos de día completo, que se calculan sobre las 09:00 de esta zona. No cambia cómo se ven las horas en el calendario.
            </p>
          </div>

          <div className="settings-section">
            <span className="settings-presets-label">Tu identidad</span>
            <p className="settings-notify-text" style={{ fontSize: '0.76rem', color: 'var(--muted)', margin: '0.35rem 0 0.65rem' }}>
              Nombre y color con los que te ven las demás personas de la sala — no es una cuenta, solo para identificarte.
            </p>
            <input
              type="text"
              value={identityName}
              onChange={e => setIdentityName(e.target.value)}
              placeholder="Tu nombre"
              maxLength={40}
            />
            <div style={{ marginTop: '0.6rem' }}>
              <ColorPickerPopover
                options={IDENTITY_COLOR_OPTIONS}
                value={identityColor}
                onChange={c => setIdentityColor(c ?? IDENTITY_COLORS[0])}
                triggerLabel="Elegir tu color"
              />
            </div>
            <div className="settings-notify-row" style={{ marginTop: '0.7rem' }}>
              <div className="settings-notify-text">
                <strong>Solo en esta sala</strong>
                <p>Si lo desactivas, este nombre y color se usan en todas tus salas.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={onlyThisRoom}
                className={`toggle-switch${onlyThisRoom ? ' toggle-switch--on' : ''}`}
                onClick={() => setOnlyThisRoom(v => !v)}
                aria-label="Usar esta identidad solo en esta sala"
              >
                <span className="toggle-switch-thumb" />
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-notify-row">
              <div className="settings-notify-text">
                <strong>Avisos en este dispositivo</strong>
                <p>Recibe un aviso cuando un evento esté a punto de empezar, aunque la app esté cerrada.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={pushEnabled}
                className={`toggle-switch${pushEnabled ? ' toggle-switch--on' : ''}`}
                onClick={togglePush}
                disabled={pushLoading || pushDenied || pushSupport !== 'ok'}
                aria-label="Activar avisos en este dispositivo"
              >
                <span className="toggle-switch-thumb" />
              </button>
            </div>
            {pushDenied && (
              <p className="settings-notify-denied">
                Bloqueaste las notificaciones para este sitio. Actívalas desde los ajustes del navegador para recibir avisos.
              </p>
            )}
            {pushSupport === 'ios-needs-install' && (
              <p className="settings-notify-denied">
                En iPhone y iPad los avisos solo funcionan con la app instalada (iOS 16.4 o posterior): en Safari pulsa
                Compartir → «Añadir a pantalla de inicio», abre Hive desde el icono, entra en la sala y actívalos ahí.
              </p>
            )}
            {pushSupport === 'unsupported' && (
              <p className="settings-notify-denied">Este navegador no admite avisos.</p>
            )}
            {pushEnabled && (
              <button type="button" className="btn-ghost" style={{ marginTop: '0.6rem' }} onClick={testPush} disabled={pushLoading}>
                Enviar aviso de prueba
              </button>
            )}
            {pushMessage && (
              <p className="settings-notify-denied" role="status" style={pushMessage.error ? undefined : { color: 'var(--muted)', background: 'var(--surface-2)' }}>
                {pushMessage.text}
              </p>
            )}
          </div>

          <div className="settings-list">
            <button
              type="button"
              className="settings-row"
              onClick={() => downloadICS(events, room.name)}
              disabled={events.length === 0}
            >
              <span>Exportar calendario (.ics)</span>
              <IconDownload />
            </button>
            <button type="button" className="settings-row" onClick={() => setImporting(true)}>
              <span>Importar calendario (.ics)</span>
              <IconUpload />
            </button>
            <button type="button" className="settings-row" onClick={() => setChangingPassword(true)}>
              <span>Cambiar contraseña</span>
              <IconKey />
            </button>
            <button type="button" className="settings-row" onClick={() => applyPreset('light')}>
              <span>Restablecer colores</span>
              <IconRefresh />
            </button>
            <a className="settings-row" href="/privacidad" target="_blank" rel="noopener noreferrer">
              <span>Política de privacidad</span>
              <IconExternal />
            </a>
            <button type="button" className="settings-row" onClick={onSwitch}>
              <span>Cambiar de sala</span>
              <IconSwitch />
            </button>
            <button type="button" className="settings-row settings-row--danger" onClick={onLeave}>
              <span>Salir de la sala</span>
              <IconLogOut />
            </button>
          </div>

          <div className="modal-actions">
            <button className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button className="btn-primary" onClick={save}>Guardar</button>
          </div>
        </div>
      </div>
      {importing && <ImportCalendarDialog roomName={room.name} onClose={() => setImporting(false)} />}
      {changingPassword && <ChangePasswordDialog roomName={room.name} onClose={() => setChangingPassword(false)} />}
      {guard.confirming && <DiscardDialog onKeepEditing={guard.keepEditing} onDiscard={guard.discard} />}
    </>
  )
}
