// Vista con formato del cuerpo de una nota (cuando el textarea no tiene el
// foco). Tocarla vuelve a editar, salvo en las casillas y los enlaces.
import type { ReactNode } from 'react'
import { parseLine, type Inline, type Line } from './markdown'

interface Props {
  body: string
  onToggle: (lineIndex: number) => void
  onEdit: () => void
}

const IconCheckSmall = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
)

function renderInline(content: Inline[]): ReactNode {
  return content.map((part, i) => {
    switch (part.type) {
      case 'text': return part.text
      case 'code': return <code key={i}>{part.text}</code>
      case 'bold': return <strong key={i}>{renderInline(part.content)}</strong>
      case 'italic': return <em key={i}>{renderInline(part.content)}</em>
      case 'link': return (
        <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>
          {renderInline(part.content)}
        </a>
      )
    }
  })
}

// La sangría escrita se conserva como margen (dos espacios = un nivel).
const indentStyle = (indent: string) => (indent ? { marginLeft: `${Math.min(indent.length, 12) * 0.6}rem` } : undefined)

function renderLine(line: Line, i: number, onToggle: Props['onToggle']) {
  switch (line.type) {
    case 'heading': {
      // El título de la nota ya es el primer nivel de la pantalla.
      const Tag = `h${line.level + 1}` as 'h2' | 'h3' | 'h4'
      return <Tag key={i} className="notes-md-heading">{renderInline(line.content)}</Tag>
    }
    case 'check':
      return (
        <div key={i} className="notes-checklist-line" style={indentStyle(line.indent)}>
          <button
            type="button"
            className={`notes-checklist-box${line.checked ? ' notes-checklist-box--on' : ''}`}
            onClick={e => { e.stopPropagation(); onToggle(i) }}
            aria-label={line.checked ? 'Desmarcar' : 'Marcar'}
          >
            {line.checked && <IconCheckSmall />}
          </button>
          <span className={line.checked ? 'notes-checklist-text--done' : ''}>{line.content.length ? renderInline(line.content) : ' '}</span>
        </div>
      )
    case 'bullet':
    case 'number':
      return (
        <div key={i} className="notes-md-item" style={indentStyle(line.indent)}>
          <span className="notes-md-marker">{line.type === 'number' ? line.marker : '•'}</span>
          <span>{renderInline(line.content)}</span>
        </div>
      )
    default:
      return <div key={i} className="notes-body-line">{line.content.length ? renderInline(line.content) : ' '}</div>
  }
}

export default function NoteView({ body, onToggle, onEdit }: Props) {
  return (
    <div
      className="notes-body notes-body-view"
      role="button"
      tabIndex={0}
      aria-label="Editar contenido"
      onClick={onEdit}
      onKeyDown={e => {
        // En una casilla o un enlace, Enter es suyo.
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onEdit() }
      }}
    >
      {body.split('\n').map((line, i) => renderLine(parseLine(line), i, onToggle))}
    </div>
  )
}
