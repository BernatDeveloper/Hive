import { useState } from 'react'
import { promptInstall, useInstallMode } from './installPrompt'
import { useSwipeToDismiss } from './useSwipeToDismiss'
import './modal.css'
import './install.css'
import { useBackLayer, BACK_LEVEL } from './useBackLayer'

const IconDownload = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
    <polyline points="7 10 12 15 17 10"/>
    <line x1="12" y1="15" x2="12" y2="3"/>
  </svg>
)

function IosSteps({ onClose }: { onClose: () => void }) {
  const sheetRef = useSwipeToDismiss(onClose)
  useBackLayer(true, BACK_LEVEL.dialog, onClose)
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" ref={sheetRef} role="dialog" aria-label="Instalar Hive" onClick={e => e.stopPropagation()}>
        <div className="modal-drag-handle" />
        <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        <h3>Instalar Hive</h3>
        <ol className="install-steps">
          <li>Toca el botón <strong>Compartir</strong> del navegador.</li>
          <li>Elige <strong>Añadir a pantalla de inicio</strong>.</li>
        </ol>
        <p className="install-note">
          La app instalada guarda sus datos aparte: la primera vez tendrás que volver a entrar en tu sala.
        </p>
        <button type="button" className="btn-primary" onClick={onClose}>Entendido</button>
      </div>
    </div>
  )
}

// Solo aparece si se puede instalar y aún no se está dentro de la app instalada.
export default function InstallButton({ className = '' }: { className?: string }) {
  const mode = useInstallMode()
  const [showSteps, setShowSteps] = useState(false)
  if (!mode) return null

  return (
    <>
      <button
        type="button"
        className={`btn-secondary install-button ${className}`}
        onClick={() => mode === 'prompt' ? promptInstall() : setShowSteps(true)}
      >
        <IconDownload />
        Instalar app
      </button>
      {showSteps && <IosSteps onClose={() => setShowSteps(false)} />}
    </>
  )
}
