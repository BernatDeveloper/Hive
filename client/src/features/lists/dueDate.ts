import { addDaysToDateStr } from '../calendar/dateUtils'

export interface DueLabel {
  text: string
  overdue: boolean
}

// Texto de la fecha límite de un ítem. `due` y `today` son 'YYYY-MM-DD' (día
// local del dispositivo), así que se comparan como texto.
export function dueLabel(due: string, today: string, checked: boolean): DueLabel {
  const overdue = !checked && due < today
  if (due === today) return { text: 'Hoy', overdue }
  if (due === addDaysToDateStr(today, 1)) return { text: 'Mañana', overdue }
  const [y, m, d] = due.split('-').map(Number)
  const month = new Date(y, m - 1, d).toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')
  const year = due.slice(0, 4) === today.slice(0, 4) ? '' : ` ${y}`
  return { text: `${d} ${month}${year}`, overdue }
}

// Al teclear en un <input type="date"> llegan valores intermedios ('' o años
// como 0002) que no se deben guardar.
export function isCommittableDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '2000-01-01'
}
