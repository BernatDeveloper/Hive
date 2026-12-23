import type { Event } from '../../types'

const pad = (n: number) => String(n).padStart(2, '0')

function utcStamp(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
}

// Evento con hora: guardado como instante UTC ISO ("...Z"). Día completo:
// "YYYY-MM-DD" (DTEND en iCal es exclusivo, igual que lo guarda FullCalendar).
function icsDateLines(ev: Event): string[] {
  if (ev.start.includes('T')) {
    return [`DTSTART:${utcStamp(new Date(ev.start))}`, `DTEND:${utcStamp(new Date(ev.end))}`]
  }
  return [
    `DTSTART;VALUE=DATE:${ev.start.replace(/-/g, '')}`,
    `DTEND;VALUE=DATE:${ev.end.replace(/-/g, '')}`,
  ]
}

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

// RFC 5545: líneas <= 75 octetos, continuación con un espacio inicial.
function fold(line: string): string {
  if (line.length <= 75) return line
  const chunks: string[] = [line.slice(0, 75)]
  let rest = line.slice(75)
  while (rest.length > 0) {
    chunks.push(' ' + rest.slice(0, 74))
    rest = rest.slice(74)
  }
  return chunks.join('\r\n')
}

export function eventsToICS(events: Event[], calName: string): string {
  const dtstamp = utcStamp(new Date())

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hive//ES',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeText(calName)}`,
  ]

  // Cada fecha va suelta: un RRULE se expande en UTC y sin excepciones, así que
  // movería las horas al cambiar el horario y devolvería las fechas borradas.
  for (const ev of events) {
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${ev.id}@hive`)
    lines.push(`DTSTAMP:${dtstamp}`)
    lines.push(...icsDateLines(ev))
    lines.push(`SUMMARY:${escapeText(ev.title)}`)
    if (ev.description) lines.push(`DESCRIPTION:${escapeText(ev.description)}`)
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

export function downloadICS(events: Event[], roomName: string): void {
  const ics = eventsToICS(events, `Calendario — ${roomName}`)
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${roomName.replace(/[^a-z0-9\-_]+/gi, '_') || 'calendario'}.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
