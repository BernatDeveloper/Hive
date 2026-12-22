import { describe, expect, test } from 'vitest'
import { chunkImport, parseIcs } from './icsImport'

const NOW = new Date('2026-12-22T12:00:00Z')

const MADRID = `BEGIN:VTIMEZONE
TZID:Europe/Madrid
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`

const cal = (...events: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', MADRID, ...events.map(e => `BEGIN:VEVENT\n${e}\nEND:VEVENT`), 'END:VCALENDAR']
    .join('\n').replace(/\n/g, '\r\n')

const parse = (...events: string[]) => parseIcs(cal(...events), NOW).events

describe('parseIcs', () => {
  test('evento con hora en UTC', () => {
    expect(parse('UID:a\nSUMMARY:Cita\nDTSTART:20270110T090000Z\nDTEND:20270110T100000Z')).toEqual([
      { uid: 'a', key: '', title: 'Cita', description: '', start: '2027-01-10T09:00:00.000Z', end: '2027-01-10T10:00:00.000Z' },
    ])
  })

  test('hora con zona: invierno y verano', () => {
    const [w] = parse('UID:a\nDTSTART;TZID=Europe/Madrid:20270110T200000\nDTEND;TZID=Europe/Madrid:20270110T210000')
    const [s] = parse('UID:b\nDTSTART;TZID=Europe/Madrid:20270710T200000\nDTEND;TZID=Europe/Madrid:20270710T210000')
    expect(w.start).toBe('2027-01-10T19:00:00.000Z')
    expect(s.start).toBe('2027-07-10T18:00:00.000Z')
    expect(w.title).toBe('(Sin título)')
  })

  test('zona IANA sin VTIMEZONE en el archivo', () => {
    const [e] = parse('UID:a\nDTSTART;TZID=America/New_York:20270110T090000\nDURATION:PT30M')
    expect([e.start, e.end]).toEqual(['2027-01-10T14:00:00.000Z', '2027-01-10T14:30:00.000Z'])
  })

  test('día completo conserva el fin exclusivo; sin DTEND dura un día', () => {
    const [a, b] = parse(
      'UID:a\nDTSTART;VALUE=DATE:20270110\nDTEND;VALUE=DATE:20270113',
      'UID:b\nDTSTART;VALUE=DATE:20270131',
    )
    expect([a.start, a.end]).toEqual(['2027-01-10', '2027-01-13'])
    expect([b.start, b.end]).toEqual(['2027-01-31', '2027-02-01'])
  })

  test('una repetición semanal mantiene la hora local al cambiar de horario', () => {
    const events = parse('UID:r\nSUMMARY:Clase\nDTSTART;TZID=Europe/Madrid:20270322T180000\nDTEND;TZID=Europe/Madrid:20270322T190000\nRRULE:FREQ=WEEKLY;COUNT=2')
    expect(events.map(e => e.start)).toEqual(['2027-03-22T17:00:00.000Z', '2027-03-29T16:00:00.000Z'])
    expect(events.every(e => e.series)).toBe(true)
    expect(new Set(events.map(e => e.key)).size).toBe(2)
  })

  test('cada dos semanas, en dos días, con una fecha excluida', () => {
    const events = parse('UID:r\nDTSTART;VALUE=DATE:20270104\nRRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4\nEXDATE;VALUE=DATE:20270106')
    expect(events.map(e => e.start)).toEqual(['2027-01-04', '2027-01-18', '2027-01-20'])
  })

  test('una ocurrencia movida o cancelada sustituye a la original', () => {
    const events = parse(
      'UID:r\nSUMMARY:Clase\nDTSTART;TZID=Europe/Madrid:20270104T180000\nDTEND;TZID=Europe/Madrid:20270104T190000\nRRULE:FREQ=WEEKLY;COUNT=3',
      'UID:r\nSUMMARY:Clase movida\nRECURRENCE-ID;TZID=Europe/Madrid:20270111T180000\nDTSTART;TZID=Europe/Madrid:20270112T100000\nDTEND;TZID=Europe/Madrid:20270112T110000',
      'UID:r\nSTATUS:CANCELLED\nRECURRENCE-ID;TZID=Europe/Madrid:20270118T180000\nDTSTART;TZID=Europe/Madrid:20270118T180000',
    )
    expect(events.map(e => [e.title, e.start, e.key])).toEqual([
      ['Clase', '2027-01-04T17:00:00.000Z', '2027-01-04T17:00:00.000Z'],
      ['Clase movida', '2027-01-12T09:00:00.000Z', '2027-01-11T17:00:00.000Z'],
    ])
  })

  test('una serie sin fin se limita: un año atrás y dos por delante', () => {
    const events = parse('UID:r\nDTSTART;VALUE=DATE:20200101\nRRULE:FREQ=MONTHLY')
    expect(events[0].start).toBe('2026-01-01')
    expect(events.at(-1)!.start).toBe('2028-12-01')
  })

  test('los cumpleaños (anuales) llegan a diez años', () => {
    const events = parse('UID:r\nDTSTART;VALUE=DATE:19900315\nRRULE:FREQ=YEARLY')
    expect(events[0].start).toBe('2026-03-15')
    expect(events.at(-1)!.start).toBe('2036-03-15')
  })

  test('omite y cuenta lo anterior a tres años, y lo cancelado', () => {
    const result = parseIcs(cal(
      'UID:a\nDTSTART;VALUE=DATE:20200101',
      'UID:b\nSTATUS:CANCELLED\nDTSTART;VALUE=DATE:20270101',
    ), NOW)
    expect(result).toEqual({ events: [], tooOld: 1 })
  })

  test('limpia HTML y recorta a los máximos del servidor', () => {
    const [e] = parse(`UID:a\nSUMMARY:${'x'.repeat(250)}\nDESCRIPTION:<p>Hola<br>a &amp; b</p>\nDTSTART;VALUE=DATE:20270101`)
    expect(e.title).toHaveLength(200)
    expect(e.description).toBe('Hola\na & b')
  })

  test('un archivo que no es un calendario falla', () => {
    expect(() => parseIcs('hola', NOW)).toThrow()
    expect(() => parseIcs('BEGIN:VCARD\r\nEND:VCARD\r\n', NOW)).toThrow()
  })
})

test('chunkImport: como mucho 200 eventos y 250 KB por bloque', () => {
  const ev = (description: string) => ({ uid: 'u', key: '', title: 't', description, start: '2027-01-01', end: '2027-01-02' })
  expect(chunkImport(Array.from({ length: 450 }, () => ev(''))).map(c => c.length)).toEqual([200, 200, 50])
  const big = chunkImport(Array.from({ length: 200 }, () => ev('ñ'.repeat(4000))))
  expect(big.length).toBeGreaterThan(1)
  expect(big.every(c => new TextEncoder().encode(JSON.stringify(c)).length <= 260_000)).toBe(true)
})
