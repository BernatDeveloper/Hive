export const MAX_FILE_NAME = 200

// Sin ruta ni caracteres de control, conservando la extensión si hay que recortar.
export function cleanName(raw) {
  const name = String(raw).split(/[/\\]/).pop().replace(/\p{Cc}/gu, '').trim()
  if (name.length <= MAX_FILE_NAME) return name
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot).slice(0, 10) : ''
  return name.slice(0, MAX_FILE_NAME - ext.length) + ext
}
