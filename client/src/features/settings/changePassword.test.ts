import { describe, expect, it } from 'vitest'
import { validatePasswordChange } from './changePassword'

describe('validatePasswordChange', () => {
  it('acepta un cambio correcto', () => {
    expect(validatePasswordChange('password-123', 'otra-clave-456', 'otra-clave-456')).toBeNull()
  })
  it('exige la contraseña actual', () => {
    expect(validatePasswordChange('', 'otra-clave-456', 'otra-clave-456')).toMatch(/actual/)
  })
  it('exige la longitud mínima', () => {
    expect(validatePasswordChange('password-123', 'corta', 'corta')).toMatch(/al menos 8/)
  })
  it('exige que sea distinta', () => {
    expect(validatePasswordChange('password-123', 'password-123', 'password-123')).toMatch(/distinta/)
  })
  it('exige que la repetición coincida', () => {
    expect(validatePasswordChange('password-123', 'otra-clave-456', 'otra-clave-457')).toMatch(/no coinciden/)
  })
})
