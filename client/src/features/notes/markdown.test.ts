import { describe, expect, it } from 'vitest'
import { parseLine, hasFormatting, previewText } from './markdown'

const inline = (line: string) => parseLine(line).content
const plain = (line: string) => [{ type: 'text', text: line }]

describe('parseLine: blocks', () => {
  it('reads headings of levels 1 to 3', () => {
    expect(parseLine('# Uno')).toEqual({ type: 'heading', level: 1, content: plain('Uno') })
    expect(parseLine('### Tres')).toMatchObject({ type: 'heading', level: 3 })
    expect(parseLine('#etiqueta')).toMatchObject({ type: 'text' })
    expect(parseLine('#### Cuatro')).toMatchObject({ type: 'text' })
  })

  it('reads checklist, bullet and numbered lines', () => {
    expect(parseLine('- [x] pan')).toEqual({ type: 'check', indent: '', checked: true, content: plain('pan') })
    expect(parseLine('  * leche')).toEqual({ type: 'bullet', indent: '  ', content: plain('leche') })
    expect(parseLine('3. huevos')).toEqual({ type: 'number', indent: '', marker: '3.', content: plain('huevos') })
    expect(parseLine('2026. Fue un año')).toMatchObject({ type: 'text' })
    expect(parseLine('-5 grados')).toMatchObject({ type: 'text' })
  })
})

describe('parseLine: inline', () => {
  it('reads bold, italic and code', () => {
    expect(inline('a **b** c')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'bold', content: plain('b') },
      { type: 'text', text: ' c' },
    ])
    expect(inline('*hola mundo*')).toEqual([{ type: 'italic', content: plain('hola mundo') }])
    expect(inline('**muy *fuerte***')).toEqual([
      { type: 'bold', content: [{ type: 'text', text: 'muy ' }, { type: 'italic', content: plain('fuerte') }] },
    ])
    expect(inline('`**x**`')).toEqual([{ type: 'code', text: '**x**' }])
  })

  it('reads links and bare addresses', () => {
    expect(inline('[web](https://a.es/x_(y))')).toEqual([{ type: 'link', href: 'https://a.es/x_(y)', content: plain('web') }])
    expect(inline('ver https://a.es/p?q=1.')).toEqual([
      { type: 'text', text: 'ver ' },
      { type: 'link', href: 'https://a.es/p?q=1', content: plain('https://a.es/p?q=1') },
      { type: 'text', text: '.' },
    ])
    expect(inline('(https://es.wikipedia.org/wiki/Foo_(bar))')[1]).toMatchObject({ href: 'https://es.wikipedia.org/wiki/Foo_(bar)' })
  })

  it.each([
    '2 * 3 * 4', '2*3*4', 'archivo_de_prueba', 'un * suelto', '** nada **',
    '<script>alert(1)</script>', '[x](javascript:alert(1))', '[x](data:text/html,a)',
  ])('leaves %s as it is', line => {
    expect(inline(line)).toEqual(plain(line))
  })

  it('stays fast with a huge line of unmatched symbols', () => {
    const start = performance.now()
    parseLine('**a '.repeat(12_500) + '[b'.repeat(12_500) + ' *c'.repeat(8_000))
    expect(performance.now() - start).toBeLessThan(2000)
  })
})

describe('hasFormatting', () => {
  it('is false for ordinary text', () => {
    expect(hasFormatting('Hola\n\n2 * 3 = 6\n#etiqueta')).toBe(false)
  })

  it.each(['# t', '- a', '1. a', '- [ ] a', 'una **b**', 'en https://a.es'])('is true with %s', body => {
    expect(hasFormatting(`texto\n${body}`)).toBe(true)
  })
})

describe('previewText', () => {
  it('quita los símbolos de formato', () => {
    expect(previewText('## Compra')).toBe('Compra')
    expect(previewText('**Salida** el *viernes* a las `8:00`')).toBe('Salida el viernes a las 8:00')
    expect(previewText('- [ ] pan\n- [x] leche\n- huevos')).toBe('pan leche huevos')
    expect(previewText('ver [el mapa](https://example.com/a) hoy')).toBe('ver el mapa hoy')
  })

  it('deja el texto normal como está, incluidos números de lista y URL sueltas', () => {
    expect(previewText('2 * 3 * 4 y archivo_de_prueba #etiqueta')).toBe('2 * 3 * 4 y archivo_de_prueba #etiqueta')
    expect(previewText('1. uno\n2. dos')).toBe('1. uno 2. dos')
    expect(previewText('https://example.com/a')).toBe('https://example.com/a')
  })

  it('salta las líneas vacías y recorta', () => {
    expect(previewText('# Viaje\n\n\nPasaporte')).toBe('Viaje Pasaporte')
    expect(previewText('a'.repeat(200))).toBe('a'.repeat(60))
    expect(previewText('- [ ] ')).toBe('')
  })
})
