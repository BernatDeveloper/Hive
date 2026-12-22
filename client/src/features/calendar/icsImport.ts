import ICAL from 'ical.js'
import { addDaysToDateStr } from './dateUtils'

// Lectura de un .ics (Google, Apple, Outlook…) en el navegador. Las series se
// expanden aquí a eventos sueltos con sus fechas reales: Hive no entiende
// reglas como «cada dos semanas, lunes y miércoles».

export interface ImportedEvent {
  uid: string
  key: string        // ocurrencia original dentro de una serie; '' si es suelto
  series?: boolean
  title: string
  description: string
  start: string
  end: string
}

export interface ParsedCalendar {
  events: ImportedEvent[]
  tooOld: number     // eventos sueltos descartados por antiguos
}

const MAX_TITLE = 200
const MAX_DESCRIPTION = 4000
const MAX_UID = 300
const MAX_STEPS = 30_000 // tope por serie (frecuencias por minuto, etc.)
const BATCH_EVENTS = 200
const BATCH_BYTES = 250_000

const pad = (n: number) => String(n).padStart(2, '0')
const dayOf = (t: ICAL.Time) => `${t.year}-${pad(t.month)}-${pad(t.day)}`

// Desfase de una zona IANA en un instante dado.
function offsetAt(ms: number, format: Intl.DateTimeFormat): number {
  const p = Object.fromEntries(format.formatToParts(ms).map(x => [x.type, x.value]))
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms
}

const formats = new Map<string, Intl.DateTimeFormat | null>()

function formatFor(tzid: string): Intl.DateTimeFormat | null {
  if (!formats.has(tzid)) {
    try {
      formats.set(tzid, new Intl.DateTimeFormat('en-US', {
        timeZone: tzid, hourCycle: 'h23',
        year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
      }))
    } catch {
      formats.set(tzid, null) // nombre no IANA (p. ej. Outlook): manda el VTIMEZONE
    }
  }
  return formats.get(tzid)!
}

// Instante real de una hora de pared. Sin zona ni "Z" es la del dispositivo.
function instant(t: ICAL.Time, tzid: string | undefined): number {
  const format = tzid ? formatFor(tzid) : null
  if (!format) return t.toJSDate().getTime()
  const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second)
  const guess = wall - offsetAt(wall, format)
  return wall - offsetAt(guess, format)
}

function property(component: ICAL.Component, name: string) {
  const prop = component.getFirstProperty(name)
  if (!prop) return null
  const tzid = prop.getParameter('tzid')
  return { time: prop.getFirstValue() as ICAL.Time, tzid: typeof tzid === 'string' ? tzid : undefined }
}

const stamp = (t: ICAL.Time, tzid: string | undefined) =>
  t.isDate ? dayOf(t) : new Date(instant(t, tzid)).toISOString()

function plainText(value: string): string {
  if (!/<\/?[a-z][^>]*>/i.test(value)) return value.trim()
  return value
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .trim()
}

function textOf(component: ICAL.Component) {
  return {
    title: String(component.getFirstPropertyValue('summary') ?? '').trim().slice(0, MAX_TITLE) || '(Sin título)',
    description: plainText(String(component.getFirstPropertyValue('description') ?? '')).slice(0, MAX_DESCRIPTION),
  }
}

const isCancelled = (c: ICAL.Component) => String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED'

// Duración: días para día completo, milisegundos para eventos con hora.
function durationOf(component: ICAL.Component): number {
  const start = property(component, 'dtstart')!
  const end = property(component, 'dtend')
  const duration = component.getFirstPropertyValue('duration') as ICAL.Duration | null
  if (start.time.isDate) {
    const days = end
      ? Math.round((Date.parse(dayOf(end.time)) - Date.parse(dayOf(start.time))) / 86_400_000)
      : duration ? Math.round(duration.toSeconds() / 86_400) : 1
    return Math.max(days, 1)
  }
  if (end) return Math.max(instant(end.time, end.tzid) - instant(start.time, start.tzid), 0)
  return duration ? duration.toSeconds() * 1000 : 60 * 60 * 1000
}

function datesFrom(component: ICAL.Component, time: ICAL.Time, tzid: string | undefined, duration: number) {
  const start = stamp(time, tzid)
  const end = time.isDate
    ? addDaysToDateStr(start, duration)
    : new Date(Date.parse(start) + duration).toISOString()
  return { start, end, ...textOf(component) }
}

function yearsFrom(now: Date, years: number): number {
  const d = new Date(now)
  d.setFullYear(d.getFullYear() + years)
  return d.getTime()
}

export function parseIcs(text: string, now = new Date()): ParsedCalendar {
  const root = new ICAL.Component(ICAL.parse(text))
  if (root.name !== 'vcalendar') throw new Error('not a calendar')
  for (const zone of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(zone)

  const byUid = new Map<string, ICAL.Component[]>()
  for (const component of root.getAllSubcomponents('vevent')) {
    if (!component.getFirstProperty('dtstart')) continue
    const uid = String(component.getFirstPropertyValue('uid')
      ?? `${component.getFirstPropertyValue('summary')}-${component.getFirstPropertyValue('dtstart')}`).slice(-MAX_UID)
    const group = byUid.get(uid)
    if (group) group.push(component)
    else byUid.set(uid, [component])
  }

  const events: ImportedEvent[] = []
  let tooOld = 0

  for (const [uid, group] of byUid) {
    const master = group.find(c => !c.getFirstProperty('recurrence-id'))
    const overrides = new Map<string, ICAL.Component>()
    for (const c of group) {
      const id = property(c, 'recurrence-id')
      if (id) overrides.set(stamp(id.time, id.tzid), c)
    }
    const recurring = !!master && (master.hasProperty('rrule') || master.hasProperty('rdate'))

    const add = (component: ICAL.Component, time: ICAL.Time, tzid: string | undefined, key: string, duration: number) => {
      if (isCancelled(component)) return
      events.push({ uid, key, ...(key ? { series: true } : {}), ...datesFrom(component, time, tzid, duration) })
    }
    const addOwnDates = (component: ICAL.Component, key: string) => {
      const start = property(component, 'dtstart')!
      add(component, start.time, start.tzid, key, durationOf(component))
    }

    if (recurring) {
      const start = property(master, 'dtstart')!
      const rule = master.getFirstPropertyValue('rrule') as ICAL.Recur | null
      const from = yearsFrom(now, -1)
      const to = yearsFrom(now, rule?.freq === 'YEARLY' ? 10 : 2)
      const duration = durationOf(master)
      const expansion = new ICAL.RecurExpansion({ component: master, dtstart: start.time })
      for (let step = 0; step < MAX_STEPS; step++) {
        const time = expansion.next()
        if (!time) break
        const at = instant(time, start.tzid)
        if (at > to) break
        const key = stamp(time, start.tzid)
        const override = overrides.get(key)
        overrides.delete(key)
        if (at < from) continue
        if (override) addOwnDates(override, key)
        else add(master, time, start.tzid, key, duration)
      }
      // Lo que queda son cambios de ocurrencias fuera de la ventana: se ignoran.
      continue
    }

    // Evento suelto (o cambios de una serie cuyo original no está en el archivo).
    for (const component of master ? [master] : overrides.values()) {
      const before = events.length
      addOwnDates(component, master ? '' : stamp(property(component, 'recurrence-id')!.time, property(component, 'recurrence-id')!.tzid))
      if (events.length > before && Date.parse(events[before].end) < yearsFrom(now, -3)) {
        events.pop()
        tooOld++
      }
    }
  }

  events.sort((a, b) => a.start.localeCompare(b.start))
  return { events, tooOld }
}

// Bloques que caben holgados en un mensaje de socket (límite del servidor).
export function chunkImport(events: ImportedEvent[]): ImportedEvent[][] {
  const encoder = new TextEncoder()
  const chunks: ImportedEvent[][] = []
  let chunk: ImportedEvent[] = []
  let bytes = 0
  for (const ev of events) {
    const size = encoder.encode(JSON.stringify(ev)).length + 1
    if (chunk.length > 0 && (chunk.length >= BATCH_EVENTS || bytes + size > BATCH_BYTES)) {
      chunks.push(chunk)
      chunk = []
      bytes = 0
    }
    chunk.push(ev)
    bytes += size
  }
  if (chunk.length > 0) chunks.push(chunk)
  return chunks
}
