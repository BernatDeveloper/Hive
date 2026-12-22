import type { ExpenseShare } from '../../types'

// Dinero SIEMPRE en céntimos enteros (igual que el servidor).
export const MAX_CENTS = 1_000_000_000

// "12,5", "12.5", "1.234,50" o "12 €" → céntimos. null si no es un importe
// válido y mayor que cero. "1.234" es ambiguo (¿mil o uno?) y se rechaza.
export function parseAmount(text: string): number | null {
  let value = text.replace(/[\s€]/g, '')
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(value)) value = value.replace(/\./g, '')
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value)
  if (!match) return null
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return cents > 0 && cents <= MAX_CENTS ? cents : null
}

const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' })

export const formatCents = (cents: number): string => euros.format(cents / 100)

// Para rellenar un campo editable: "12,50".
export const centsToInput = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',')

// Misma regla que `splitEqual` del servidor: los céntimos sobrantes van, de
// uno en uno, a las primeras personas por id. Aquí solo sirve de vista previa.
export function splitEqual(amount: number, personIds: string[]): ExpenseShare[] {
  const ids = [...personIds].sort()
  if (ids.length === 0) return []
  const base = Math.floor(amount / ids.length)
  const extra = amount - base * ids.length
  return ids.map((person_id, i) => ({ person_id, share_cents: base + (i < extra ? 1 : 0) }))
}
