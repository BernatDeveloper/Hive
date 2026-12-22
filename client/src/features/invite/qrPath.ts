import { encode } from 'uqr'

/** Margen blanco, en módulos: el estándar QR pide 4 para que los lectores lo detecten. */
const QUIET_ZONE = 4

/** QR como un único path SVG: un cuadrado de 1×1 por cada módulo oscuro. */
export function qrPath(text: string): { size: number; d: string } {
  const { size, data } = encode(text, { ecc: 'M', border: QUIET_ZONE })
  let d = ''
  data.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) d += `M${x} ${y}h1v1h-1z`
  }))
  return { size, d }
}
