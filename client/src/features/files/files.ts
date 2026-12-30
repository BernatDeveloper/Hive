// Las mismas reglas que el servidor, para avisar antes de subir. El servidor
// sigue validando (además mira el contenido).
export const MAX_FILE_BYTES = 10 * 1024 * 1024

export const MAX_ROOM_BYTES = 200 * 1024 * 1024

const EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'xlsx', 'csv']
export const ACCEPT = EXTENSIONS.map(ext => `.${ext}`).join(',')

const MESSAGES: Record<string, string> = {
  'file-too-large': 'El fichero es demasiado grande (máximo 10 MB).',
  'room-full': 'Esta sala no tiene espacio. Borra algún fichero.',
  'too-many-files': 'Esta sala no tiene espacio. Borra algún fichero.',
  'server-full': 'No se pueden subir más ficheros ahora mismo.',
  'type-not-allowed': 'Este tipo de fichero no está permitido.',
  'too-many-requests': 'Demasiadas peticiones seguidas. Espera un minuto.',
  unauthorized: 'La sesión de esta sala ya no es válida. Vuelve a entrar.',
  'not-found': 'El fichero ya no está disponible.',
}

export function errorMessage(code: string | undefined): string {
  return MESSAGES[code ?? ''] ?? 'No se ha podido completar. Comprueba la conexión.'
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

export function checkFile(file: { name: string; size: number }): string | null {
  if (!EXTENSIONS.includes(extensionOf(file.name))) return 'type-not-allowed'
  if (file.size > MAX_FILE_BYTES) return 'file-too-large'
  return null
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`
}

// "informe.final.PDF" → ['informe.final', '.PDF']
export function splitName(name: string): [string, string] {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? [name, ''] : [name.slice(0, dot), name.slice(dot)]
}

export function storageUsage(files: { size: number }[]) {
  const used = files.reduce((total, f) => total + f.size, 0)
  const free = Math.max(0, MAX_ROOM_BYTES - used)
  return { used, free, percent: Math.min(100, (used / MAX_ROOM_BYTES) * 100) }
}

// Lo que se puede ver dentro de la app. El resto solo se descarga.
export function previewKind(name: string): 'image' | 'pdf' | 'sheet' | null {
  const ext = extensionOf(name)
  if (ext === 'pdf') return 'pdf'
  if (ext === 'xlsx' || ext === 'csv') return 'sheet'
  return ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ? 'image' : null
}
