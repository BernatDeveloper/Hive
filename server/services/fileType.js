import { extname } from 'node:path'

const starts = (buf, bytes, at = 0) => bytes.every((b, i) => buf[at + i] === b)
const ascii = text => [...Buffer.from(text, 'latin1')]

// Lista cerrada. La extensión y el contenido tienen que coincidir.
const TYPES = [
  { ext: ['.pdf'], mime: 'application/pdf', match: b => starts(b, ascii('%PDF-')) },
  { ext: ['.png'], mime: 'image/png', match: b => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { ext: ['.jpg', '.jpeg'], mime: 'image/jpeg', match: b => starts(b, [0xff, 0xd8, 0xff]) },
  { ext: ['.webp'], mime: 'image/webp', match: b => starts(b, ascii('RIFF')) && starts(b, ascii('WEBP'), 8) },
  {
    // Un XLSX es un ZIP: los nombres de sus entradas van sin comprimir.
    ext: ['.xlsx'], mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    match: b => starts(b, ascii('PK\x03\x04')) && b.includes('[Content_Types].xml') && b.includes('xl/workbook.xml'),
  },
  // Texto en cualquier codificación de 8 bits (Excel exporta en Windows-1252).
  { ext: ['.csv'], mime: 'text/csv', match: b => b.length > 0 && !b.includes(0) },
]

// El tipo MIME, o null si no se admite.
export function detectType(name, content) {
  const ext = extname(name).toLowerCase()
  const type = TYPES.find(t => t.ext.includes(ext))
  return type && type.match(content) ? type.mime : null
}
