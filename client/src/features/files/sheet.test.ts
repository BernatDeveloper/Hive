import { describe, expect, it } from 'vitest'
import { MAX_COLS, MAX_ROWS, cellText, columnName, decodeText, parseCsv, toSheet, unzippedSize } from './sheet'

describe('parseCsv', () => {
  it('detects ; and keeps decimal commas', () => {
    expect(parseCsv('Nombre;Precio\nCafé;1,50\n').rows).toEqual([['Nombre', 'Precio'], ['Café', '1,50']])
  })

  it('handles quotes, line breaks inside a cell and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, ""y""","1\n2"\r\n').rows).toEqual([['a', 'b'], ['x, "y"', '1\n2']])
  })

  it('pads short rows and reads a last line without newline', () => {
    expect(parseCsv('a\tb\tc\n1').rows).toEqual([['a', 'b', 'c'], ['1', '', '']])
  })

  it('caps rows and columns but reports the totals', () => {
    const line = Array(MAX_COLS + 5).fill('x').join(';')
    const sheet = parseCsv(Array(MAX_ROWS + 3).fill(line).join('\n'))
    expect(sheet.rows).toHaveLength(MAX_ROWS)
    expect(sheet.rows[0]).toHaveLength(MAX_COLS)
    expect([sheet.totalRows, sheet.totalCols]).toEqual([MAX_ROWS + 3, MAX_COLS + 5])
  })

  it('returns no rows for an empty file', () => {
    expect(parseCsv('').rows).toEqual([])
  })
})

describe('decodeText', () => {
  it('reads UTF-8 (with BOM) and falls back to Windows-1252', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0xc3, 0xb1]))).toBe('ñ')
    expect(decodeText(new Uint8Array([0x43, 0x61, 0x66, 0xe9]))).toBe('Café')
  })
})

describe('cells', () => {
  it('formats values without Excel formatting', () => {
    expect(cellText(null)).toBe('')
    expect(cellText(0.1 + 0.2)).toBe('0,3')
    expect(cellText(1234567)).toBe('1234567')
    expect(cellText(true)).toBe('VERDADERO')
    expect(cellText(new Date('2026-03-05T00:00:00Z'))).toBe('05/03/2026')
    expect(cellText(new Date('2026-03-05T14:30:00Z'))).toBe('05/03/2026 14:30')
  })

  it('names columns and squares off a sheet', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA'])
    expect(toSheet('h', [['a'], ['b', 2]]).rows).toEqual([['a', ''], ['b', '2']])
  })
})

describe('unzippedSize', () => {
  it('returns null for something that is not a zip', () => {
    expect(unzippedSize(new TextEncoder().encode('hola, esto no es un zip de nada'))).toBeNull()
    expect(unzippedSize(new Uint8Array(3))).toBeNull()
  })

  it('adds up the sizes declared in the central directory', () => {
    const entry = (size: number) => {
      const bytes = new Uint8Array(46)
      const view = new DataView(bytes.buffer)
      view.setUint32(0, 0x02014b50, true)
      view.setUint32(24, size, true)
      return bytes
    }
    const end = new Uint8Array(22)
    const view = new DataView(end.buffer)
    view.setUint32(0, 0x06054b50, true)
    view.setUint16(10, 2, true)
    expect(unzippedSize(new Uint8Array([...entry(1000), ...entry(5_000_000), ...end]))).toBe(5_001_000)
  })
})
