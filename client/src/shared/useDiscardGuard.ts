import { useState } from 'react'

// Protege lo escrito en un panel: si hay cambios sin guardar, un cierre pide
// confirmación (ver DiscardDialog) en vez de perderlos.
export function useDiscardGuard(dirty: boolean, onClose: () => void) {
  const [confirming, setConfirming] = useState(false)

  return {
    confirming,
    // Para el gesto: retiene el panel y pregunta si hay cambios.
    holdBack() {
      if (dirty) setConfirming(true)
      return dirty
    },
    // Para tocar fuera, la × y Escape.
    requestClose() {
      if (dirty) setConfirming(true)
      else onClose()
    },
    keepEditing: () => setConfirming(false),
    discard: onClose,
  }
}
