import './date-field.css'

const IconCalendar = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="18" rx="2"/>
    <line x1="16" y1="2" x2="16" y2="6"/>
    <line x1="8" y1="2" x2="8" y2="6"/>
    <line x1="3" y1="10" x2="21" y2="10"/>
  </svg>
)

// El texto de <input type="date"/"month"> nativo lo formatea el navegador
// según SU locale (a menudo inglés, mm/dd/aaaa) — ni `lang="es"` en el HTML
// ni nada en CSS lo fuerza de forma fiable (mismo motivo por el que el
// selector de hora es propio, no un <input type="time">). Se deja el valor
// (ISO, YYYY-MM-DD/YYYY-MM) invisible pero intacto, y se superpone el texto
// ya formateado en dd/mm/aaaa — el click sigue cayendo en el campo nativo
// (abre su selector/calendario), solo cambia lo que se lee.
function formatDateDisplay(type: 'date' | 'month', value: string): string {
  const [y, m, d] = value.split('-')
  if (!y || !m) return ''
  return type === 'month' ? `${m}/${y}` : (d ? `${d}/${m}/${y}` : '')
}

// <input type="date"/"month"> nativo: el icono del calendario es un SVG fijo
// del navegador que no se puede recolorear a un hex arbitrario. Se oculta
// (opacidad 0, pero sigue ahí y es clicable) y se superpone un icono propio
// coloreado con var(--text), alineado al mismo hueco (ver .date-field en
// date-field.css, que fija tamaño/margen del indicador nativo para que
// coincida exactamente con la posición del icono superpuesto).
export default function DateField({ type, value, onChange }: { type: 'date' | 'month'; value: string; onChange: (v: string) => void }) {
  return (
    <div className="date-field">
      <input type={type} value={value} onChange={e => onChange(e.target.value)} />
      <span className="date-field-value" aria-hidden="true">{formatDateDisplay(type, value)}</span>
      <span className="date-field-icon"><IconCalendar /></span>
    </div>
  )
}
