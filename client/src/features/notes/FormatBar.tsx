import type { ReactNode } from 'react'
import type { Format } from './format'

const Icon = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

const BUTTONS: { format: Format; label: string; icon: ReactNode }[] = [
  { format: 'heading', label: 'Título', icon: <path d="M6 4v16M18 4v16M6 12h12" /> },
  { format: 'bold', label: 'Negrita', icon: <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" /> },
  { format: 'list', label: 'Lista', icon: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /> },
  { format: 'check', label: 'Casilla', icon: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="m8 12 3 3 5-6" /></> },
]

export default function FormatBar({ onFormat }: { onFormat: (format: Format) => void }) {
  return (
    <div className="notes-format-bar" role="toolbar" aria-label="Formato">
      {BUTTONS.map(({ format, label, icon }) => (
        <button
          key={format}
          type="button"
          className="notes-format-btn"
          aria-label={label}
          title={label}
          // Que pulsar no quite el foco al editor ni cierre el teclado del móvil.
          onMouseDown={e => e.preventDefault()}
          onClick={() => onFormat(format)}
        >
          <Icon>{icon}</Icon>
        </button>
      ))}
    </div>
  )
}
