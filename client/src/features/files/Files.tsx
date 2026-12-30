import { useRef, useState } from 'react'
import './files.css'
import type { RoomFile } from '../../types'
import { formatRelativeTime } from '../../shared/relativeTime'
import { ACCEPT, CATEGORIES, MAX_ROOM_BYTES, categoryOf, extensionOf, formatSize, previewKind, storageUsage, type FileCategory } from './files'
import FileMenu from './FileMenu'
import RenameForm from './RenameForm'
import FileViewer from './FileViewer'
import type { UploadProgress } from './useFiles'

interface Props {
  files: RoomFile[]
  progress: UploadProgress | null
  errors: string[]
  online: boolean
  onClearErrors: () => void
  onUpload: (files: File[]) => void
  onLoad: (file: RoomFile) => Promise<Blob>
  onDownload: (file: RoomFile) => void
  onDelete: (id: string) => void
  onRename: (id: string, name: string) => void
}

const IconUpload = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
    <polyline points="17 8 12 3 7 8"/>
    <line x1="12" y1="3" x2="12" y2="15"/>
  </svg>
)

function Summary({ file }: { file: RoomFile }) {
  return (
    <>
      <span className={`files-type files-cat-${categoryOf(file.name)}`} aria-hidden="true">{extensionOf(file.name)}</span>
      <span className="files-info">
        <span className="files-name" title={file.name}>{file.name}</span>
        <span className="files-meta">
          {formatSize(file.size)} · {file.added_by_name ?? 'Invitado'} · {formatRelativeTime(file.created_at)}
        </span>
      </span>
    </>
  )
}

export default function Files({ files, progress, errors, online, onClearErrors, onUpload, onLoad, onDownload, onDelete, onRename }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [viewingId, setViewingId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [filter, setFilter] = useState<FileCategory | 'all'>('all')
  const usage = storageUsage(files)
  // Si otra persona borra el fichero abierto, el visor se cierra.
  const viewing = files.find(f => f.id === viewingId)
  const sorted = files
    .filter(f => filter === 'all' || categoryOf(f.name) === filter)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  return (
    <div className="files">
      <div className="files-scroll">
      <div className="files-inner">
        <div className={`files-storage${usage.percent >= 90 ? ' is-full' : ''}`}>
          <div className="files-storage-head">
            <strong>{formatSize(usage.used)} de {formatSize(MAX_ROOM_BYTES)}</strong>
            <span className="files-storage-free">quedan {formatSize(usage.free)}</span>
          </div>
          <div
            className="files-storage-bar"
            role="meter"
            aria-label="Espacio usado en la sala"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(usage.percent)}
          >
            {usage.byCategory.map(c => <span key={c.id} className={`files-cat-${c.id}`} style={{ width: `${c.percent}%` }} />)}
          </div>
          {usage.byCategory.length > 0 && (
            <ul className="files-legend">
              {usage.byCategory.map(c => (
                <li key={c.id} className={`files-cat-${c.id}`}>{c.label} {formatSize(c.bytes)}</li>
              ))}
            </ul>
          )}
        </div>
        <p className="files-hint">
          {online ? 'PDF, PNG, JPG, WebP, XLSX y CSV · máximo 10 MB' : 'Subir ficheros necesita conexión.'}
        </p>

        {files.length > 0 && (
          <div className="files-filters" role="group" aria-label="Filtrar por tipo">
            {[{ id: 'all' as const, label: 'Todos' }, ...CATEGORIES].map(c => (
              <button key={c.id} type="button" aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>{c.label}</button>
            ))}
          </div>
        )}

        {sorted.length === 0 ? (
          <p className="files-empty">{files.length === 0 ? 'Todavía no hay ficheros en la sala.' : 'No hay ficheros de este tipo.'}</p>
        ) : (
          <ul className="files-list">
            {sorted.map(file => (
              <li key={file.id} className="files-row">
                {renamingId === file.id ? (
                  <RenameForm
                    name={file.name}
                    onCancel={() => setRenamingId(null)}
                    onSave={name => { onRename(file.id, name); setRenamingId(null) }}
                  />
                ) : (
                  <>
                    {previewKind(file.name) ? (
                      <button type="button" className="files-open" onClick={() => setViewingId(file.id)} disabled={!online} aria-label={`Ver ${file.name}`}>
                        <Summary file={file} />
                      </button>
                    ) : (
                      <span className="files-open"><Summary file={file} /></span>
                    )}
                    <FileMenu
                      name={file.name}
                      online={online}
                      onRename={() => setRenamingId(file.id)}
                      onDownload={() => onDownload(file)}
                      onDelete={() => onDelete(file.id)}
                    />
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      </div>

      <div className="files-dock">
        {progress && (
          <div className="files-progress" role="status">
            <span className="files-progress-name">
              Subiendo {progress.name}{progress.total > 1 && ` (${progress.index} de ${progress.total})`}
            </span>
            <progress max={100} value={progress.percent} aria-label={`Subida de ${progress.name}`} />
          </div>
        )}

        {errors.length > 0 && (
          <div className="files-errors" role="alert">
            <ul>{errors.map(error => <li key={error}>{error}</li>)}</ul>
            <button type="button" className="btn-ghost" onClick={onClearErrors}>Cerrar</button>
          </div>
        )}

        <button type="button" className="btn-primary files-upload" disabled={!online || progress !== null} onClick={() => inputRef.current?.click()}>
          <IconUpload /> Subir
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={e => {
            setFilter('all') // que lo subido se vea aunque hubiera un filtro
            onUpload(Array.from(e.target.files ?? []))
            e.target.value = '' // permite volver a elegir el mismo
          }}
        />
      </div>

      {viewing && (
        <FileViewer key={viewing.id} file={viewing} onLoad={onLoad} onDownload={onDownload} onClose={() => setViewingId(null)} />
      )}
    </div>
  )
}
