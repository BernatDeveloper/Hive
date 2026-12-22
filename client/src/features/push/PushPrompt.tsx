import { useEffect, useState } from 'react'
import './push-prompt.css'
import { enableRoomPush, roomPushDefault } from './roomPush'
import { dismissPushPrompt } from './pushState'

const IconBell = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/>
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>
  </svg>
)

type State = 'ask' | 'busy' | 'on' | 'failed' | 'hidden'

export default function PushPrompt({ room }: { room: string }) {
  const [state, setState] = useState<State>(() => roomPushDefault(room) === 'ask' ? 'ask' : 'hidden')

  useEffect(() => {
    if (state !== 'on') return
    const timer = setTimeout(() => setState('hidden'), 4000)
    return () => clearTimeout(timer)
  }, [state])

  if (state === 'hidden') return null

  function dismiss() {
    dismissPushPrompt()
    setState('hidden')
  }

  async function accept() {
    setState('busy')
    const result = await enableRoomPush(room)
    // Si cierra o deniega el diálogo del sistema, se respeta y no se insiste.
    if (result === 'refused') dismiss()
    else setState(result)
  }

  return (
    <section className="push-prompt" aria-labelledby="push-prompt-title">
      <span className="push-prompt-icon"><IconBell /></span>
      {state === 'on' ? (
        <p className="push-prompt-text push-prompt-done" role="status">¡Listo! Te avisaré cuando toque.</p>
      ) : state === 'failed' ? (
        <div className="push-prompt-text">
          <p role="alert">No he podido activar los avisos. Puedes probar otra vez desde Ajustes.</p>
          <div className="push-prompt-actions">
            <button type="button" className="btn-ghost" onClick={() => setState('hidden')}>Vale</button>
          </div>
        </div>
      ) : (
        <div className="push-prompt-text">
          <h3 id="push-prompt-title">Que no se te olvide ningún evento</h3>
          <p>Te avisamos antes de que empiece, aunque tengas la app cerrada.</p>
          <div className="push-prompt-actions">
            <button type="button" className="btn-primary" onClick={accept} disabled={state === 'busy'}>
              {state === 'busy' ? 'Activando…' : 'Activar'}
            </button>
            <button type="button" className="btn-ghost" onClick={dismiss} disabled={state === 'busy'}>Ahora no</button>
          </div>
        </div>
      )}
    </section>
  )
}
