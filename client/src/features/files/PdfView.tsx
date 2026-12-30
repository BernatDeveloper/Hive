import { useEffect, useRef, useState } from 'react'
// Build "legacy": la normal exige navegadores muy recientes.
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { useElementWidth } from './useElementWidth'

GlobalWorkerOptions.workerSrc = workerUrl

// Safari en iOS no pinta lienzos de más de unos 16 millones de píxeles.
const MAX_CANVAS_PIXELS = 16_000_000

interface Props {
  blob: Blob
  zoom: number
  onError: () => void
}

export default function PdfView({ blob, zoom, onError }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [page, setPage] = useState(1)
  const [ref, width] = useElementWidth()
  const holder = useRef<HTMLDivElement>(null)
  const onErrorRef = useRef(onError)
  useEffect(() => { onErrorRef.current = onError })

  useEffect(() => {
    let cancelled = false
    let task: ReturnType<typeof getDocument> | undefined
    blob.arrayBuffer().then(async data => {
      if (cancelled) return
      task = getDocument({
        data,
        // El CSP no permite WebAssembly: pdf.js usa sus versiones en JavaScript.
        useWasm: false,
        wasmUrl: '/pdfjs/wasm/',
        cMapUrl: '/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/pdfjs/standard_fonts/',
      })
      const loaded = await task.promise
      if (!cancelled) setDoc(loaded)
    }).catch(() => { if (!cancelled) onErrorRef.current() })
    return () => {
      cancelled = true
      task?.destroy()
    }
  }, [blob])

  useEffect(() => {
    if (!doc || !width) return
    let cancelled = false
    let render: RenderTask | undefined
    doc.getPage(page).then(async current => {
      if (cancelled) return
      const scale = (width * zoom) / current.getViewport({ scale: 1 }).width
      const viewport = current.getViewport({ scale })
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)))
      // Un lienzo nuevo por pintado: se sustituye cuando está entero.
      const canvas = document.createElement('canvas')
      canvas.className = 'viewer-page'
      canvas.width = Math.floor(viewport.width * ratio)
      canvas.height = Math.floor(viewport.height * ratio)
      canvas.style.width = `${Math.floor(viewport.width)}px`
      render = current.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] })
      await render.promise
      if (!cancelled) holder.current?.replaceChildren(canvas)
    }).catch(() => { if (!cancelled) onErrorRef.current() })
    return () => {
      cancelled = true
      render?.cancel()
    }
  }, [doc, page, width, zoom])

  function turn(next: number) {
    setPage(next)
    holder.current?.parentElement?.scrollTo(0, 0)
  }

  return (
    <>
      <div className="viewer-body" ref={ref}>
        <div ref={holder} />
      </div>
      {doc && doc.numPages > 1 && (
        <nav className="viewer-pages" aria-label="Páginas">
          <button type="button" className="btn-ghost viewer-button" onClick={() => turn(page - 1)} disabled={page === 1} aria-label="Página anterior">‹</button>
          <span>{page} / {doc.numPages}</span>
          <button type="button" className="btn-ghost viewer-button" onClick={() => turn(page + 1)} disabled={page === doc.numPages} aria-label="Página siguiente">›</button>
        </nav>
      )}
    </>
  )
}
