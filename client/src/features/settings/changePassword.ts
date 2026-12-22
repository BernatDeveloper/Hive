import { MIN_PASSWORD } from '../auth/password-strength'

// Mismas reglas que comprueba el servidor, para avisar antes de enviar.
export function validatePasswordChange(current: string, next: string, confirm: string): string | null {
  if (!current) return 'Escribe la contraseña actual'
  if (next.length < MIN_PASSWORD) return `La contraseña nueva debe tener al menos ${MIN_PASSWORD} caracteres`
  if (next === current) return 'La contraseña nueva debe ser distinta de la actual'
  if (next !== confirm) return 'Las contraseñas no coinciden'
  return null
}
