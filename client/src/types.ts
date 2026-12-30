// No hay tipos compartidos automáticos con el servidor (JS ESM). Estas formas
// las fija `server/test/contract.test.js`: si el servidor cambia lo que emite,
// ese test falla y hay que actualizar aquí.

export type RecurrenceRule = 'none' | 'daily' | 'weekly' | 'monthly' | 'monthly-first' | 'monthly-last' | 'annual'

// Alcance de una edición/borrado sobre una instancia de serie recurrente.
export type RecurrenceScope = 'single' | 'future' | 'all'

// Respuesta (ack) de un `delete-*`: si trae `undoToken`, hay ventana de deshacer.
export interface UndoOffer {
  undoToken?: string
  label?: string
}

export interface Event {
  id: string
  room: string
  title: string
  start: string
  end: string
  description: string
  color: string | null   // hex #rrggbb; null = hereda el primary_color de la sala
  recurrence_rule: RecurrenceRule | null
  recurrence_id: string | null
  reminder_offset: number | null
  reminder_sent: 0 | 1
  updated_at: string   // testigo de versión para la concurrencia optimista (evento único)
  last_editor_name: string | null    // identidad de dispositivo (Fase 9) — informativa, spoofeable
  last_editor_color: string | null
}

// Miembro de la sala (identidad de dispositivo, no cuenta): conectado ahora
// o que entró alguna vez. Conectados primero, luego el resto por recencia.
export interface PresencePerson {
  name: string
  color: string
  online: boolean
  last_seen_at: string | null   // ISO; null si está conectado
}

export interface Room {
  name: string
  primary_color: string | null
  background_color: string | null
  text_color: string | null
  sidebar_color: string | null
  timezone: string   // zona IANA; gobierna cuándo disparan los recordatorios, no el display
  created_at?: string
}

export interface List {
  position: number   // orden manual en la sala
  id: string
  room: string
  title: string
  created_at: string
  // Última modificación de la lista o de sus ítems (crearla, renombrarla,
  // añadir/marcar/desmarcar/editar/borrar un ítem, vaciar completados):
  // identidad de dispositivo, informativa y spoofeable. null en listas de
  // antes de que existiera este registro.
  last_editor_name: string | null
  last_editor_color: string | null
  edited_at: string | null
}

export interface ListItem {
  id: string
  list_id: string
  room: string
  text: string
  checked: boolean
  position: number   // orden manual dentro de su lista
  due_date: string | null   // fecha límite YYYY-MM-DD
}

// Estado de la descarga de título/imagen del enlace (la hace el servidor en
// segundo plano al guardar): pending → done | failed.
export type PreviewStatus = 'pending' | 'done' | 'failed'

export interface Bookmark {
  position: number   // orden manual en la sala; los nuevos arriba
  id: string
  room: string
  url: string
  title: string
  description: string
  image: string | null
  site_name: string | null
  tags: string[]
  favorite: boolean
  seen: boolean   // "visto/leído"; false = pendiente
  preview_status: PreviewStatus
  added_by_name: string | null    // identidad de dispositivo (informativa, spoofeable)
  added_by_color: string | null
  created_at: string
  updated_at: string
  // Última EDICIÓN de contenido (título, descripción, etiquetas) — no cuentan
  // favorito/visto ni la vista previa. null = nunca editado.
  last_editor_name: string | null
  last_editor_color: string | null
  edited_at: string | null
}

export interface ExpensePerson {
  id: string
  room: string
  name: string
  color: string | null
  archived: boolean   // ya no participa en gastos nuevos
  created_at: string
}

// Agrupa gastos (una cena, un viaje, el piso). Los saldos son por cuenta.
export interface ExpenseAccount {
  id: string
  room: string
  name: string
  closed: boolean
  person_ids: string[]   // participantes: personas de la sala
  created_at: string
}

export interface ExpenseShare {
  person_id: string
  share_cents: number
}

// Importes siempre en céntimos enteros; la suma de `shares` es `amount_cents`.
export interface Expense {
  id: string
  room: string
  kind: 'expense' | 'payment'   // payment = una persona salda con otra
  description: string
  amount_cents: number
  paid_by: string               // id de ExpensePerson
  date: string                  // YYYY-MM-DD
  split_mode: 'equal' | 'exact'
  shares: ExpenseShare[]
  created_at: string
  updated_at: string            // testigo de versión para la concurrencia optimista
  last_editor_name: string | null
  last_editor_color: string | null
  account_id?: string           // ausente con un servidor anterior a las cuentas
  tag?: string | null           // etiqueta libre; solo en gastos
  recurrence_id?: string | null // repetición que lo creó, si la hay
}

export type ExpenseFrequency = 'monthly' | 'yearly'

// Gasto que se repite: la plantilla y cuándo toca el siguiente.
export interface ExpenseRecurrence {
  id: string
  room: string
  account_id: string
  description: string
  amount_cents: number
  paid_by: string
  split_mode: 'equal' | 'exact'
  shares: ExpenseShare[]
  tag: string | null
  frequency: ExpenseFrequency
  start_date: string            // fija el día del mes
  next_date: string             // YYYY-MM-DD
  paused: boolean
  created_at: string
  updated_at: string
}

export interface Note {
  position: number   // orden manual; las fijadas van siempre delante
  id: string
  room: string
  title: string
  body: string
  pinned: boolean
  created_at: string
  updated_at: string
  last_editor_name: string | null
  last_editor_color: string | null
}

// Comidas del día.
export type MealSlot = 'breakfast' | 'snack_am' | 'lunch' | 'snack_pm' | 'dinner'

// Menús semanales sin fecha. `days`: 0 = lunes.
export interface Menu {
  id: string
  room: string
  name: string
  slots: MealSlot[]
  days: number[]
  created_at: string
  updated_at: string
}

export interface MenuMeal {
  menu_id: string
  weekday: number
  slot: MealSlot
  text: string
  updated_at: string
  last_editor_name: string | null
  last_editor_color: string | null
}

// Metadatos de un fichero de la sala; el contenido se pide por HTTP.
export interface RoomFile {
  id: string
  room: string
  name: string
  mime: string
  size: number
  created_at: string
  added_by_name: string | null
  added_by_color: string | null
}
