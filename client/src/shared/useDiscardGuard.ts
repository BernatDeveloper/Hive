import { useEffect, useState } from 'react'
import { useBackLayer, BACK_LEVEL } from './useBackLayer'
import { markUnsaved } from './unsaved'

// Protege lo escrito en un panel: si hay cambios sin guardar, un cierre pide
// confirmación (ver DiscardDialog) en vez de perderlos.
export function useDiscardGuard(dirty: boolean, onClose: () => void) {
  const [confirming, setConfirming] = useState(false)

  useEffect(() => (dirty ? markUnsaved() : undefined), [dirty])

  // "Atrás": con la pregunta abierta la retira; con cambios, pregunta.
  useBackLayer(true, BACK_LEVEL.dialog, () => {
    if (confirming) setConfirming(false)
    else if (dirty) setConfirming(true)
    else onClose()
    return !confirming && !dirty
  })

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
