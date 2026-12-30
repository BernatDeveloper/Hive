import { useRef, useState } from 'react'
import './files.css'
import type { RoomFile } from '../../types'
import { formatRelativeTime } from '../../shared/relativeTime'
import { ACCEPT, MAX_ROOM_BYTES, extensionOf, formatSize, previewKind, storageUsage } from './files'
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
      <span className="files-type" aria-hidden="true">{extensionOf(file.name)}</span>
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
  const usage = storageUsage(files)
  // Si otra persona borra el fichero abierto, el visor se cierra.
  const viewing = files.find(f => f.id === viewingId)
  const sorted = [...files].sort((a, b) => b.created_at.localeCompare(a.created_at))

  return (
    <div className="files">
      <div className="files-inner">
        <button type="button" className="btn-primary files-upload" disabled={!online || progress !== null} onClick={() => inputRef.current?.click()}>
          <IconUpload /> Subir fichero
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={e => {
            onUpload(Array.from(e.target.files ?? []))
            e.target.value = '' // permite volver a elegir el mismo
          }}
        />
        <div className="files-storage">
          <div
            className={`files-storage-bar${usage.percent >= 90 ? ' is-full' : ''}`}
            role="meter"
            aria-label="Espacio usado en la sala"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(usage.percent)}
          >
            <span style={{ width: `${usage.percent}%` }} />
          </div>
          <span>{formatSize(usage.used)} de {formatSize(MAX_ROOM_BYTES)} usados · quedan {formatSize(usage.free)}</span>
        </div>
        <p className="files-hint">
          {online ? 'PDF, PNG, JPG, WebP, XLSX y CSV · máximo 10 MB' : 'Subir ficheros necesita conexión.'}
        </p>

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

        {sorted.length === 0 ? (
          <p className="files-empty">Todavía no hay ficheros en la sala.</p>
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

      {viewing && (
        <FileViewer key={viewing.id} file={viewing} onLoad={onLoad} onDownload={onDownload} onClose={() => setViewingId(null)} />
      )}
    </div>
  )
}
