import { describe, it, expect } from 'vitest'
import { categoryOf, checkFile, errorMessage, formatSize, extensionOf, previewKind, splitName, storageUsage, MAX_FILE_BYTES, MAX_ROOM_BYTES } from './files'

describe('checkFile', () => {
  it('admite los formatos de la lista sin distinguir mayúsculas', () => {
    for (const name of ['a.pdf', 'a.PNG', 'a.jpg', 'a.jpeg', 'a.webp', 'a.xlsx', 'a.csv']) {
      expect(checkFile({ name, size: 10 })).toBeNull()
    }
  })

  it('rechaza el resto, también sin extensión', () => {
    for (const name of ['foto.heic', 'a.docx', 'a.exe', 'pdf']) {
      expect(checkFile({ name, size: 10 })).toBe('type-not-allowed')
    }
  })

  it('rechaza lo que pasa de 10 MB', () => {
    expect(checkFile({ name: 'a.pdf', size: MAX_FILE_BYTES })).toBeNull()
    expect(checkFile({ name: 'a.pdf', size: MAX_FILE_BYTES + 1 })).toBe('file-too-large')
  })
})

describe('textos', () => {
  it('da un mensaje genérico ante un código desconocido', () => {
    expect(errorMessage('server-full')).toBe('No se pueden subir más ficheros ahora mismo.')
    expect(errorMessage('internal')).toBe(errorMessage(undefined))
  })

  it('formatea tamaños y extensiones', () => {
    expect(formatSize(500)).toBe('500 B')
    expect(formatSize(2048)).toBe('2 KB')
    expect(formatSize(1.5 * 1024 * 1024)).toBe('1,5 MB')
    expect(extensionOf('informe.final.PDF')).toBe('pdf')
    expect(extensionOf('sin-extension')).toBe('')
  })
})

describe('previewKind', () => {
  it('previsualiza imágenes, PDF y hojas de cálculo', () => {
    expect(previewKind('a.PDF')).toBe('pdf')
    expect(previewKind('a.webp')).toBe('image')
    expect(previewKind('a.XLSX')).toBe('sheet')
    expect(previewKind('a.csv')).toBe('sheet')
    expect(previewKind('a.docx')).toBeNull()
  })
})

describe('splitName y storageUsage', () => {
  it('separa la extensión por el último punto', () => {
    expect(splitName('informe.final.PDF')).toEqual(['informe.final', '.PDF'])
    expect(splitName('sin')).toEqual(['sin', ''])
  })

  it('suma lo usado y no deja el espacio libre en negativo', () => {
    expect(storageUsage([{ name: 'a.pdf', size: 10 }, { name: 'b.pdf', size: 20 }]).used).toBe(30)
    expect(storageUsage([{ name: 'a.pdf', size: MAX_ROOM_BYTES + 1 }])).toMatchObject({ free: 0, percent: 100 })
  })
})

describe('categorías', () => {
  it('reparte por tipo', () => {
    expect(['a.pdf', 'b.JPG', 'c.webp', 'd.xlsx', 'e.csv'].map(categoryOf)).toEqual(['doc', 'image', 'image', 'sheet', 'sheet'])
  })

  it('desglosa el espacio y omite los tipos sin ficheros', () => {
    const { byCategory } = storageUsage([{ name: 'a.png', size: 3 }, { name: 'b.pdf', size: 1 }, { name: 'c.png', size: 2 }])
    expect(byCategory.map(c => [c.id, c.bytes])).toEqual([['doc', 1], ['image', 5]])
  })
})
