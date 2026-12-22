import { describe, expect, it } from 'vitest'
import { installMode, isIOS } from './installPrompt'

describe('installMode', () => {
  it('no ofrece nada si ya está instalada', () => {
    expect(installMode({ installed: true, hasPrompt: true, ios: true })).toBeNull()
  })
  it('usa el diálogo del navegador si lo hay', () => {
    expect(installMode({ installed: false, hasPrompt: true, ios: false })).toBe('prompt')
  })
  it('en iOS explica los pasos', () => {
    expect(installMode({ installed: false, hasPrompt: false, ios: true })).toBe('ios')
  })
  it('sin forma de instalar no hay botón', () => {
    expect(installMode({ installed: false, hasPrompt: false, ios: false })).toBeNull()
  })
})

describe('isIOS', () => {
  it('reconoce iPhone y el iPad que se presenta como Mac', () => {
    expect(isIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'iPhone', 5)).toBe(true)
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(true)
  })
  it('no confunde un Mac ni un Android', () => {
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0)).toBe(false)
    expect(isIOS('Mozilla/5.0 (Linux; Android 15)', 'Linux armv8l', 5)).toBe(false)
  })
})
