import { useEffect, useState } from 'react'
import { columnName, type Sheet } from './sheet'
import type { SheetRequest, SheetResponse } from './sheet.worker'

const TIMEOUT_MS = 15_000
const TOO_LARGE = 'Esta hoja de cálculo es demasiado grande para verla aquí. Descárgala para abrirla.'

interface Props {
  blob: Blob
  csv: boolean
  zoom: number
  onError: (message?: string) => void
}

export default function SheetView({ blob, csv, zoom, onError }: Props) {
  const [sheets, setSheets] = useState<Sheet[] | null>(null)
  const [index, setIndex] = useState(0)

  useEffect(() => {
    const worker = new Worker(new URL('./sheet.worker.ts', import.meta.url), { type: 'module' })
    const stop = () => { clearTimeout(timer); worker.terminate() }
    const timer = setTimeout(() => { stop(); onError(TOO_LARGE) }, TIMEOUT_MS)
    worker.onmessage = (event: MessageEvent<SheetResponse>) => {
      stop()
      if ('sheets' in event.data) setSheets(event.data.sheets)
      else onError(event.data.error === 'too-large' ? TOO_LARGE : undefined)
    }
    worker.onerror = () => { stop(); onError() }
    worker.postMessage({ blob, csv } satisfies SheetRequest)
    return stop
  }, [blob, csv, onError])

  if (!sheets) return <p className="viewer-message" role="status">Cargando…</p>
  const sheet = sheets[index]
  if (!sheet || sheet.rows.length === 0 && sheets.length === 1) {
    return <p className="viewer-message">El fichero está vacío.</p>
  }
  const columns = sheet.rows[0]?.length ?? 0
  const cut = [
    sheet.totalRows > sheet.rows.length && `${sheet.rows.length} de ${sheet.totalRows} filas`,
    sheet.totalCols > columns && `${columns} de ${sheet.totalCols} columnas`,
  ].filter(Boolean).join(' y ')

  return (
    <>
      <div className="viewer-body viewer-sheet" key={index}>
        {sheet.rows.length === 0 ? (
          <p className="viewer-message">La hoja está vacía.</p>
        ) : (
          <table style={{ fontSize: `${0.8 * zoom}rem` }}>
            <thead>
              <tr>
                <th />
                {Array.from({ length: columns }, (_, i) => <th key={i} scope="col">{columnName(i)}</th>)}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((row, r) => (
                <tr key={r}>
                  <th scope="row">{r + 1}</th>
                  {row.map((cell, c) => <td key={c}>{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {cut && (
        <p className="viewer-note">
          Vista recortada: {cut}. Descarga el fichero para verlo entero.
        </p>
      )}
      {sheets.length > 1 && (
        <div className="viewer-pages viewer-tabs" role="tablist" aria-label="Hojas">
          {sheets.map((s, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === index} className="btn-ghost" onClick={() => setIndex(i)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
