// Cuántos formularios abiertos tienen cambios sin guardar, para no desmontarlos
// por sorpresa (p. ej. al tocar un aviso que lleva a otra pantalla).
let count = 0

export function markUnsaved(): () => void {
  count++
  return () => { count-- }
}

export const hasUnsavedChanges = () => count > 0
