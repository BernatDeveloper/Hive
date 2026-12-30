import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { RoomFile } from '../../types'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'
import { extensionOf, previewKind } from './files'
import ImageView from './ImageView'
import SheetView from './SheetView'

// pdf.js pesa bastante: solo se descarga al abrir el primer PDF.
const PdfView = lazy(() => import('./PdfView'))

const ZOOM_STEPS = [1, 1.5, 2, 3, 4]

interface Props {
  file: RoomFile
  onLoad: (file: RoomFile) => Promise<Blob>
  onDownload: (file: RoomFile) => void
  onClose: () => void
}

export default function FileViewer({ file, onLoad, onDownload, onClose }: Props) {
  const [blob, setBlob] = useState<Blob | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [step, setStep] = useState(0)
  const zoom = ZOOM_STEPS[step]
  const isTop = useBackLayer(true, BACK_LEVEL.dialog, onClose)

  useEffect(() => {
    let cancelled = false
    onLoad(file).then(
      loaded => { if (!cancelled) setBlob(loaded) },
      (err: Error) => { if (!cancelled) setError(err.message) },
    )
    return () => { cancelled = true }
    // Se carga una vez: el visor se monta de nuevo (key) para otro fichero.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isTop()) onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isTop, onClose])

  const fail = useCallback((message?: string) => {
    setError(message ?? 'No se puede mostrar este fichero. Descárgalo para abrirlo.')
  }, [])

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={file.name}>
      <header className="viewer-bar">
        <button type="button" className="btn-ghost viewer-button" onClick={onClose} aria-label="Cerrar">×</button>
        <span className="viewer-name">{file.name}</span>
        <button type="button" className="btn-ghost viewer-button" onClick={() => setStep(step - 1)} disabled={step === 0} aria-label="Alejar">−</button>
        <button type="button" className="btn-ghost viewer-button" onClick={() => setStep(step + 1)} disabled={step === ZOOM_STEPS.length - 1} aria-label="Acercar">+</button>
        <button type="button" className="btn-ghost viewer-download" onClick={() => onDownload(file)}>Descargar</button>
      </header>

      {error ? (
        <p className="viewer-message" role="alert">{error}</p>
      ) : !blob ? (
        <p className="viewer-message" role="status">Cargando…</p>
      ) : previewKind(file.name) === 'pdf' ? (
        <Suspense fallback={<p className="viewer-message" role="status">Cargando…</p>}>
          <PdfView blob={blob} zoom={zoom} onError={fail} />
        </Suspense>
      ) : previewKind(file.name) === 'sheet' ? (
        <SheetView blob={blob} csv={extensionOf(file.name) === 'csv'} zoom={zoom} onError={fail} />
      ) : (
        <ImageView blob={blob} name={file.name} zoom={zoom} onError={fail} />
      )}
    </div>
  )
}
