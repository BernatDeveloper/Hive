// Qué se recuerda de una sala para volver a entrar. Lo normal es el token de
// sesión; la contraseña solo queda si el dato es de una versión anterior (hasta
// la primera entrada) o si el servidor aún no sabe dar tokens (cliente y
// servidor se despliegan por separado).
export type RememberedRoom =
  | { name: string; token: string }
  | { name: string; password: string }

export function parseRememberedRoom(raw: string | null): RememberedRoom | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed?.name !== 'string') return null
    if (typeof parsed.token === 'string') return { name: parsed.name, token: parsed.token }
    if (typeof parsed.password === 'string') return { name: parsed.name, password: parsed.password }
  } catch { /* JSON corrupto */ }
  return null
}

// Tras un `access-granted`: `sent` es con lo que se entró.
export function toRemembered(sent: RememberedRoom, sessionToken: string | undefined): RememberedRoom {
  return sessionToken ? { name: sent.name, token: sessionToken } : sent
}
