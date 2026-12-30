import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { RoomFile } from '../../types'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'
import { extensionOf, previewKind } from './files'
import FileMenu from './FileMenu'
import ImageView from './ImageView'
import SheetView from './SheetView'
import { useViewerGestures } from './useViewerGestures'

// pdf.js pesa bastante: solo se descarga al abrir el primer PDF.
const PdfView = lazy(() => import('./PdfView'))

interface Props {
  file: RoomFile
  // Los que se pueden ver, en el orden de la lista: por ellos se desliza.
  files: RoomFile[]
  online: boolean
  onShow: (id: string) => void
  onLoad: (file: RoomFile) => Promise<Blob>
  onDownload: (file: RoomFile) => void
  onRename: (id: string) => void
  onDelete: (id: string) => void
  onClose: () => void
}

export default function FileViewer({ file, files, online, onShow, onLoad, onDownload, onRename, onDelete, onClose }: Props) {
  const isTop = useBackLayer(true, BACK_LEVEL.dialog, onClose)

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isTop()) onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isTop, onClose])

  const index = files.findIndex(f => f.id === file.id)

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={file.name}>
      <header className="viewer-bar">
        <button type="button" className="btn-ghost viewer-button" onClick={onClose} aria-label="Cerrar">×</button>
        <span className="viewer-name">{file.name}</span>
        <FileMenu
          name={file.name}
          online={online}
          onRename={() => onRename(file.id)}
          onDownload={() => onDownload(file)}
          onDelete={() => onDelete(file.id)}
        />
      </header>

      {/* La key reinicia carga, página y zoom al pasar a otro fichero. */}
      <Content
        key={file.id}
        file={file}
        position={`${index + 1} de ${files.length}`}
        previous={files[index - 1]?.id}
        next={files[index + 1]?.id}
        onShow={onShow}
        onLoad={onLoad}
      />
    </div>
  )
}

interface ContentProps {
  file: RoomFile
  position: string
  previous: string | undefined
  next: string | undefined
  onShow: (id: string) => void
  onLoad: (file: RoomFile) => Promise<Blob>
}

function Content({ file, position, previous, next, onShow, onLoad }: ContentProps) {
  const [blob, setBlob] = useState<Blob | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)

  // Primero las páginas del PDF; al acabarlas, el fichero de al lado.
  const hasPrevious = page > 1 || previous !== undefined
  const hasNext = page < pages || next !== undefined
  const goPrevious = () => { if (page > 1) setPage(page - 1); else if (previous) onShow(previous) }
  const goNext = () => { if (page < pages) setPage(page + 1); else if (next) onShow(next) }

  const { stage, zoom, zoomTo } = useViewerGestures(goPrevious, goNext)

  useEffect(() => {
    let cancelled = false
    onLoad(file).then(
      loaded => { if (!cancelled) setBlob(loaded) },
      (err: Error) => { if (!cancelled) setError(err.message) },
    )
    return () => { cancelled = true }
    // Se carga una vez: se monta de nuevo (key) para otro fichero.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === '+') zoomTo(zoom + 0.5)
      else if (e.key === '-') zoomTo(zoom - 0.5)
      else if (e.key === '0') zoomTo(1)
      else if (e.key === 'ArrowLeft' && zoom === 1) goPrevious()
      else if (e.key === 'ArrowRight' && zoom === 1) goNext()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  const fail = useCallback((message?: string) => {
    setError(message ?? 'No se puede mostrar este fichero. Descárgalo para abrirlo.')
  }, [])

  return (
    <>
      <div className="viewer-stage" ref={stage} onDoubleClick={e => zoomTo(zoom > 1 ? 1 : 2, e.clientX, e.clientY)}>
        {error ? (
          <div className="viewer-body"><p className="viewer-message" role="alert">{error}</p></div>
        ) : !blob ? (
          <div className="viewer-body"><p className="viewer-message" role="status">Cargando…</p></div>
        ) : previewKind(file.name) === 'pdf' ? (
          <Suspense fallback={<p className="viewer-message" role="status">Cargando…</p>}>
            <PdfView blob={blob} zoom={zoom} page={page} onPages={setPages} onError={fail} />
          </Suspense>
        ) : previewKind(file.name) === 'sheet' ? (
          <SheetView blob={blob} csv={extensionOf(file.name) === 'csv'} zoom={zoom} onError={fail} />
        ) : (
          <ImageView blob={blob} name={file.name} zoom={zoom} onError={fail} />
        )}
      </div>

      {(hasPrevious || hasNext) && (
        <nav className="viewer-nav" aria-label={pages > 1 ? 'Páginas' : 'Ficheros'}>
          <button type="button" className="btn-ghost viewer-button" onClick={goPrevious} disabled={!hasPrevious} aria-label="Anterior">‹</button>
          <span>{pages > 1 ? `${page} / ${pages}` : position}</span>
          <button type="button" className="btn-ghost viewer-button" onClick={goNext} disabled={!hasNext} aria-label="Siguiente">›</button>
        </nav>
      )}
    </>
  )
}
