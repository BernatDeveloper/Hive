import { useEffect, useRef, useState } from 'react'
import { useBackLayer, BACK_LEVEL } from './useBackLayer'
import { markUnsaved } from './unsaved'

// Protege lo escrito en un panel: si hay cambios sin guardar, un cierre pide
// confirmación (ver DiscardDialog) en vez de perderlos.
export function useDiscardGuard(dirty: boolean, onClose: () => void) {
  const [confirming, setConfirming] = useState(false)

  useEffect(() => (dirty ? markUnsaved() : undefined), [dirty])

  // "Atrás": con la pregunta abierta la retira; con cambios, pregunta.
  const isTop = useBackLayer(true, BACK_LEVEL.dialog, () => {
    if (confirming) setConfirming(false)
    else if (dirty) setConfirming(true)
    else onClose()
    return !confirming && !dirty
  })

  // Escape equivale a la ×, solo en el panel de encima. En captura: se mira
  // antes de que un desplegable se cierre con la misma pulsación.
  const escapeRef = useRef(() => {})
  useEffect(() => {
    escapeRef.current = () => {
      if (confirming || !isTop()) return // con la pregunta abierta, Escape es suyo
      if (dirty) setConfirming(true)
      else onClose()
    }
  })
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) { if (e.key === 'Escape') escapeRef.current() }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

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
