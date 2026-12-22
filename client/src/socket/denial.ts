// Segundo argumento de `access-denied`. Solo un rechazo por credenciales (sala
// inexistente o contraseña incorrecta) justifica olvidar la sala recordada; el
// límite de intentos y el "servidor ocupado" son pasajeros.
export function isCredentialsRejection(details: unknown): boolean {
  return typeof details === 'object' && details !== null &&
    (details as { reason?: unknown }).reason === 'credentials'
}
