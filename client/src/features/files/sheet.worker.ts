// Fuera del hilo principal: un fichero enorme no congela la app y SheetView
// puede matar el worker si tarda demasiado.
import readXlsx from 'read-excel-file/web-worker'
import { MAX_UNZIPPED_BYTES, decodeText, parseCsv, toSheet, unzippedSize, type Sheet } from './sheet'

export interface SheetRequest { blob: Blob; csv: boolean }
export type SheetResponse = { sheets: Sheet[] } | { error: 'too-large' | 'invalid' }

async function read({ blob, csv }: SheetRequest): Promise<SheetResponse> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (csv) return { sheets: [parseCsv(decodeText(bytes))] }
  const size = unzippedSize(bytes)
  if (size === null) return { error: 'invalid' }
  if (size > MAX_UNZIPPED_BYTES) return { error: 'too-large' }
  const book = await readXlsx(blob)
  return { sheets: book.map(({ sheet, data }) => toSheet(sheet, data)) }
}

self.onmessage = async (event: MessageEvent<SheetRequest>) => {
  let response: SheetResponse
  try {
    response = await read(event.data)
  } catch {
    response = { error: 'invalid' }
  }
  self.postMessage(response)
}
