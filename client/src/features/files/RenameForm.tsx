import { useState } from 'react'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'
import { splitName } from './files'

interface Props {
  name: string
  onSave: (name: string) => void
  onCancel: () => void
}

// La extensión queda fija: es la que dice qué tipo de fichero es.
export default function RenameForm({ name, onSave, onCancel }: Props) {
  const [base, ext] = splitName(name)
  const [value, setValue] = useState(base)
  const isTop = useBackLayer(true, BACK_LEVEL.popover, onCancel)

  return (
    <form
      className="files-rename"
      onSubmit={e => {
        e.preventDefault()
        const next = value.trim()
        if (next && next !== base) onSave(next + ext)
        else onCancel()
      }}
      onKeyDown={e => { if (e.key === 'Escape' && isTop()) onCancel() }}
    >
      <label className="files-rename-field">
        <input autoFocus aria-label="Nombre del fichero" value={value} maxLength={200 - ext.length} onChange={e => setValue(e.target.value)} onFocus={e => e.target.select()} />
        <span>{ext}</span>
      </label>
      <div className="files-rename-actions">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="btn-primary" disabled={!value.trim()}>Guardar</button>
      </div>
    </form>
  )
}
