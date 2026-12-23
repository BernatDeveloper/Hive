import { useEffect, useState } from 'react'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import { sendImportBatch, undoImport } from './importApi'
import { localDateKey } from './dateUtils'
import type { ImportedEvent } from './icsImport'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'

const MAX_EVENTS = 8000
const MAX_FILE_BYTES = 10 * 1024 * 1024

interface Props {
  roomName: string
  onClose: () => void
}

type Step =
  | { name: 'pick' }
  | { name: 'confirm'; events: ImportedEvent[]; tooOld: number }
  | { name: 'done'; added: number; skipped: number; error?: string }
  | { name: 'undone'; removed: number }

const count = (n: number) => `${n.toLocaleString('es-ES')} ${n === 1 ? 'evento' : 'eventos'}`
const shortDate = (start: string) => localDateKey(start).split('-').reverse().join('/')
// Sin crypto.randomUUID: no existe fuera de un contexto seguro (pruebas por IP local).
const newImportId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')

export default function ImportCalendarDialog({ roomName, onClose }: Props) {
  const [step, setStep] = useState<Step>({ name: 'pick' })
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [importId] = useState(newImportId)

  // A mitad de un envío no se cierra: se perdería el resultado y el deshacer.
  const requestClose = () => { if (!busy) onClose() }
  const sheetRef = useSwipeToDismiss(onClose, () => !!busy)
  useBackLayer(true, BACK_LEVEL.dialog, () => { requestClose(); return !busy })

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  async function pick(file: File | undefined) {
    if (!file) return
    setError('')
    if (file.size > MAX_FILE_BYTES) return setError('El archivo es demasiado grande (máximo 10 MB).')
    setBusy('Leyendo el archivo…')
    try {
      // La librería solo se descarga al importar.
      const { parseIcs } = await import('./icsImport')
      const { events, tooOld } = parseIcs(await file.text())
      if (events.length > MAX_EVENTS) {
        setError(`El archivo tiene ${count(events.length)} y el máximo por importación son ${count(MAX_EVENTS)}.`)
      } else if (events.length === 0) {
        setError('No hay eventos que importar en este archivo.')
      } else {
        setStep({ name: 'confirm', events, tooOld })
      }
    } catch (err) {
      console.error('[import]', err)
      setError('No se ha podido leer. Elige un archivo .ics (si es un .zip, descomprímelo antes).')
    }
    setBusy('')
  }

  async function runImport(events: ImportedEvent[]) {
    setError('')
    setBusy('Importando…')
    const { chunkImport } = await import('./icsImport')
    let added = 0
    let skipped = 0
    let done = 0
    let failure: string | undefined
    for (const chunk of chunkImport(events)) {
      const res = await sendImportBatch(roomName, importId, chunk)
      if (!res.ok) { failure = res.error; break }
      added += res.added
      skipped += res.skipped
      done += chunk.length
      setBusy(`Importando… ${done} de ${events.length}`)
    }
    setBusy('')
    setStep({ name: 'done', added, skipped, error: failure })
  }

  async function undo() {
    setError('')
    setBusy('Deshaciendo…')
    const res = await undoImport(roomName, importId)
    setBusy('')
    if (res.ok) setStep({ name: 'undone', removed: res.removed })
    else setError(res.error)
  }

  return (
    <div className="modal-overlay" onClick={requestClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="import-title" ref={sheetRef} onClick={e => e.stopPropagation()}>
        <div className="modal-drag-handle" />
        <button type="button" className="modal-close" onClick={requestClose} aria-label="Cerrar">×</button>
        <h3 id="import-title">Importar calendario</h3>

        {step.name === 'pick' && (
          <>
            <p className="settings-password-text">
              Elige un archivo .ics. En Google Calendar se saca desde el ordenador: Configuración → Importar y exportar →
              Exportar (descarga un .zip; descomprímelo).
            </p>
            <input type="file" accept=".ics,text/calendar" aria-label="Archivo .ics" disabled={!!busy}
              onChange={e => { pick(e.target.files?.[0]); e.target.value = '' }} />
          </>
        )}

        {step.name === 'confirm' && (
          <>
            <p className="settings-password-text">
              <strong>{count(step.events.length)}</strong>, del {shortDate(step.events[0].start)} al {shortDate(step.events[step.events.length - 1].start)}.
              {step.tooOld > 0 && ` Se omiten ${step.tooOld} de hace más de 3 años.`}
            </p>
            <p className="settings-password-text">
              Los verá todo el mundo en la sala y van sin recordatorio. De los eventos repetidos se traen las fechas desde
              hace un año hasta dos por delante (diez si son anuales). Los ya importados no se duplican.
            </p>
          </>
        )}

        {step.name === 'done' && (
          <p className="settings-password-text" role="status">
            {count(step.added)} {step.added === 1 ? 'importado' : 'importados'}.{step.skipped > 0 && ` ${step.skipped} ya estaban.`}
          </p>
        )}
        {step.name === 'undone' && (
          <p className="settings-password-text" role="status">Importación deshecha: {count(step.removed)} {step.removed === 1 ? 'quitado' : 'quitados'}.</p>
        )}

        {busy && <p className="settings-password-text" role="status">{busy}</p>}
        {(error || (step.name === 'done' && step.error)) && (
          <p className="auth-error" role="alert">{error || (step.name === 'done' && step.error)}</p>
        )}

        <div className="modal-actions">
          {step.name === 'confirm' && (
            <>
              <button type="button" className="btn-secondary" onClick={requestClose} disabled={!!busy}>Cancelar</button>
              <button type="button" className="btn-primary" onClick={() => runImport(step.events)} disabled={!!busy}>Importar</button>
            </>
          )}
          {step.name === 'done' && step.added > 0 && (
            <button type="button" className="btn-secondary" onClick={undo} disabled={!!busy}>Deshacer importación</button>
          )}
          {(step.name === 'done' || step.name === 'undone') && (
            <button type="button" className="btn-primary" onClick={requestClose} disabled={!!busy}>Listo</button>
          )}
        </div>
      </div>
    </div>
  )
}
