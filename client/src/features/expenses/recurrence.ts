import type { ExpenseFrequency } from '../../types'

export const FREQUENCY_LABELS: Record<ExpenseFrequency, string> = { monthly: 'Cada mes', yearly: 'Cada año' }

// Misma regla que el servidor: conserva el día de `start` y, en los meses
// cortos, cae al último.
export function nextOccurrence(start: string, date: string, frequency: ExpenseFrequency): string {
  let [year, month] = date.split('-').map(Number)
  if (frequency === 'yearly') year += 1
  else if (month === 12) { year += 1; month = 1 }
  else month += 1
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const day = Math.min(Number(start.slice(8)), lastDay)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
