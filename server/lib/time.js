// Helpers de fecha/hora puros, sin dependencias. Compartidos por la zona
// horaria de sala (recordatorios) y por la concurrencia optimista (eventos,
// notas): ambas necesitan un testigo de versión monótono.

// Offset (ms) de una zona IANA en un instante UTC dado.
function tzOffsetMs(timeZone, utcMs) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
  const p = Object.fromEntries(dtf.formatToParts(utcMs).map(x => [x.type, x.value]))
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
  return asUTC - utcMs
}

// Hora de pared ("YYYY-MM-DDTHH:mm[:ss]") interpretada EN `timeZone` → ms UTC.
// Una hora repetida (atraso del reloj) es la primera; una que no existe
// (adelanto) se corre hacia delante lo que dura el salto.
export function zonedWallTimeToInstant(wall, timeZone) {
  const [d, t = '00:00'] = wall.split('T')
  const [Y, Mo, D] = d.split('-').map(Number)
  const [H, Mi, S = 0] = t.split(':').map(Number)
  const asUtc = Date.UTC(Y, Mo - 1, D, H, Mi, S)
  // Los offsets de un día antes y uno después cubren ambos lados de un cambio.
  const before = tzOffsetMs(timeZone, asUtc - 86_400_000)
  const after = tzOffsetMs(timeZone, asUtc + 86_400_000)
  const valid = [asUtc - before, asUtc - after].filter(ms => ms + tzOffsetMs(timeZone, ms) === asUtc)
  return valid.length > 0 ? Math.min(...valid) : asUtc - before
}

// Instante (ms UTC) → hora de pared en `timeZone` ("YYYY-MM-DDTHH:mm:ss").
export function instantToWallTime(ms, timeZone) {
  return new Date(ms + tzOffsetMs(timeZone, ms)).toISOString().slice(0, 19)
}

// Comprueba que `tz` es una zona IANA que Intl reconoce (rechaza vacíos,
// basura y valores absurdamente largos antes de tocar Intl).
export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || tz.length === 0 || tz.length > 60) return false
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: tz })
    return true
  } catch {
    return false
  }
}

// Testigo de versión estrictamente creciente para concurrencia optimista
// (notas y eventos únicos): dos guardados en el mismo milisegundo no pueden
// compartir sello, o el segundo pasaría por "vigente" cuando en realidad
// llegó después.
export function nextTimestamp(prev) {
  const now = new Date().toISOString()
  return now > prev ? now : new Date(new Date(prev).getTime() + 1).toISOString()
}

// Hoy ("YYYY-MM-DD") en una zona IANA.
export function todayIn(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
