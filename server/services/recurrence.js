import { randomUUID } from 'node:crypto'
import { instantToWallTime, zonedWallTimeToInstant } from '../lib/time.js'

// Generación de instancias de eventos recurrentes. Módulo puro: no toca la DB.

// Las fechas son "YYYY-MM-DD" y se calculan en UTC: solo calendario, sin horas.
const parts = dateStr => dateStr.split('-').map(Number)
const fmt = ms => new Date(ms).toISOString().slice(0, 10)
const addDays = (dateStr, n) => {
  const [y, m, d] = parts(dateStr)
  return fmt(Date.UTC(y, m - 1, d + n))
}
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

// El día `day` del mes que cae `n` meses después; en un mes más corto, el último.
function inMonth(dateStr, n, day) {
  const [y, m] = parts(dateStr)
  const lastDay = new Date(Date.UTC(y, m + n, 0)).getUTCDate()
  return fmt(Date.UTC(y, m - 1 + n, Math.min(day, lastDay)))
}

// Regla → [número de instancias, fecha de la instancia `i`].
const RULES = {
  daily: [365, (s, i) => addDays(s, i)],
  weekly: [104, (s, i) => addDays(s, i * 7)],
  monthly: [36, (s, i) => inMonth(s, i, parts(s)[2])],
  'monthly-first': [36, (s, i) => inMonth(s, i, 1)],
  'monthly-last': [36, (s, i) => inMonth(s, i, 31)],
  annual: [10, (s, i) => inMonth(s, i * 12, parts(s)[2])],
}

// Un evento con hora llega como instante UTC: las fechas se calculan sobre su
// hora local en `timeZone` y cada instancia conserva esa hora (y su duración)
// aunque cambie el horario. Día completo: fechas flotantes, sin zona.
// Nueva hora ("HH:MM") para una instancia: conserva su día en `timeZone` y
// acaba ese mismo día.
export function retimeInstance(start, time, timeZone) {
  const date = instantToWallTime(Date.parse(start), timeZone).slice(0, 10)
  const at = hhmm => new Date(zonedWallTimeToInstant(`${date}T${hhmm}`, timeZone)).toISOString()
  return { start: at(time.start), end: at(time.end) }
}

export function generateRecurrenceInstances(baseEvent, rule, timeZone = 'Europe/Madrid') {
  const recurrenceId = randomUUID()
  const hasTime = baseEvent.start.includes('T')
  const startMs = hasTime ? Date.parse(baseEvent.start) : 0
  const durationMs = hasTime ? Date.parse(baseEvent.end) - startMs : 0
  const wall = hasTime ? instantToWallTime(startMs, timeZone) : baseEvent.start
  const startDate = wall.slice(0, 10)
  const diffDays = hasTime ? 0 : daysBetween(startDate, baseEvent.end.slice(0, 10))

  function timesFor(date) {
    if (!hasTime) return { start: date, end: addDays(date, diffDays) }
    const ms = zonedWallTimeToInstant(date + wall.slice(10), timeZone)
    return { start: new Date(ms).toISOString(), end: new Date(ms + durationMs).toISOString() }
  }

  const [count, dateAt] = Object.hasOwn(RULES, rule) ? RULES[rule] : [0]

  return {
    recurrenceId,
    instances: Array.from({ length: count }, (_, i) => ({
      id: randomUUID(),
      title: baseEvent.title,
      ...timesFor(dateAt(startDate, i)),
      description: baseEvent.description ?? '',
      color: baseEvent.color ?? null,
      recurrence_rule: rule,
      recurrence_id: recurrenceId,
      reminder_offset: baseEvent.reminder_offset ?? null,
      editor_name: baseEvent.editor_name ?? null,
      editor_color: baseEvent.editor_color ?? null,
    }))
  }
}
