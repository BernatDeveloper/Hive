// Lectura de hojas de cálculo para el visor. Todo puro: lo usa sheet.worker.ts.

export const MAX_ROWS = 1000
export const MAX_COLS = 100
export const MAX_CELL_CHARS = 500
// Un XLSX es un ZIP: 10 MB comprimidos pueden ser gigas al abrirlos.
export const MAX_UNZIPPED_BYTES = 100 * 1024 * 1024

export interface Sheet {
  name: string
  rows: string[][]
  totalRows: number
  totalCols: number
}

export function columnName(index: number): string {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  }
  return name
}

// Valor sin el formato de Excel: fechas dd/mm/aaaa y coma decimal.
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') {
    return value.toLocaleString('es-ES', { useGrouping: false, maximumFractionDigits: 10 })
  }
  if (typeof value === 'boolean') return value ? 'VERDADERO' : 'FALSO'
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return ''
    const two = (n: number) => String(n).padStart(2, '0')
    const date = `${two(value.getUTCDate())}/${two(value.getUTCMonth() + 1)}/${value.getUTCFullYear()}`
    const time = `${two(value.getUTCHours())}:${two(value.getUTCMinutes())}`
    return time === '00:00' ? date : `${date} ${time}`
  }
  return String(value).slice(0, MAX_CELL_CHARS)
}

export function toSheet(name: string, data: readonly (readonly unknown[])[]): Sheet {
  const totalCols = data.reduce((max, row) => Math.max(max, row.length), 0)
  const cols = Math.min(totalCols, MAX_COLS)
  const rows = data.slice(0, MAX_ROWS).map(row => Array.from({ length: cols }, (_, i) => cellText(row[i])))
  return { name, rows, totalRows: data.length, totalCols }
}

// Excel en español guarda los CSV en Windows-1252, no en UTF-8.
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

// El separador que más aparece fuera de comillas en la primera línea.
function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0 }
  let quoted = false
  for (const char of text) {
    if (char === '"') quoted = !quoted
    else if (!quoted && (char === '\n' || char === '\r')) break
    else if (!quoted && char in counts) counts[char]++
  }
  const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  return count > 0 ? best : ','
}

// Solo guarda las primeras MAX_ROWS filas, pero cuenta todas.
export function parseCsv(text: string): Sheet {
  const delimiter = detectDelimiter(text)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let totalRows = 0
  let totalCols = 0

  const endCell = () => {
    if (row.length < MAX_COLS) row.push(cell.slice(0, MAX_CELL_CHARS))
    else row.length++
    cell = ''
  }
  const endRow = () => {
    endCell()
    totalRows++
    totalCols = Math.max(totalCols, row.length)
    if (rows.length < MAX_ROWS) {
      row.length = Math.min(row.length, MAX_COLS)
      rows.push(row)
    }
    row = []
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char !== '"') cell += char
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (char === '"' && cell === '') quoted = true
    else if (char === delimiter) endCell()
    else if (char === '\n') endRow()
    else if (char === '\r') { if (text[i + 1] !== '\n') endRow() }
    else cell += char
  }
  if (cell !== '' || row.length > 0) endRow()

  const cols = Math.min(totalCols, MAX_COLS)
  return {
    name: 'CSV',
    rows: rows.map(r => Array.from({ length: cols }, (_, i) => r[i] ?? '')),
    totalRows,
    totalCols,
  }
}

// Suma de los tamaños descomprimidos que declara el índice del ZIP.
// null si no se puede leer el índice.
export function unzippedSize(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const first = Math.max(0, bytes.length - 22 - 0xffff)
  let end = bytes.length - 22
  while (end >= first && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < first) return null

  const entries = view.getUint16(end + 10, true)
  let offset = view.getUint32(end + 16, true)
  let total = 0
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) return null
    total += view.getUint32(offset + 24, true)
    offset += 46 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true)
  }
  return total
}
