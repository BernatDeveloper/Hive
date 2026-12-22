// ¿Difiere un formulario de como se abrió? Compara campo a campo; los arrays
// (etiquetas), elemento a elemento.
export function hasChanges<T extends Record<string, unknown>>(initial: T, current: T): boolean {
  return Object.keys(initial).some(key => !same(initial[key], current[key]))
}

function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => item === b[i])
  }
  return a === b
}
