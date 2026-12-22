import { useCallback, useEffect, useRef } from 'react'
import { gestureIntent, shouldDismiss } from './sheetGesture'
import type { Intent } from './sheetGesture'

const MOBILE_QUERY = '(max-width: 640px)' // el mismo corte que modal.css
const ANIMATION_MS = 200

// ¿Puede este toque arrastrar el panel? No si hay algo desplazado por encima
// (primero se hace scroll) ni sobre un campo en edición (mover el cursor o
// seleccionar texto). El handle arrastra siempre.
function canDrag(target: Element, sheet: HTMLElement): boolean {
  if (target.closest('.modal-drag-handle')) return true
  if (target === document.activeElement && target.matches('input, textarea')) return false
  for (let el: Element | null = target; el; el = el === sheet ? null : el.parentElement) {
    if (el.scrollTop > 0) return false
  }
  return true
}

// Cierra una hoja inferior (móvil) deslizando hacia abajo desde cualquier
// punto, como en Instagram. Devuelve el ref del panel. Los listeners son
// nativos porque React registra `touchmove` como pasivo y no dejaría impedir
// el scroll mientras se arrastra.
//
// `holdBack` se consulta antes de cerrar: si devuelve true, el panel vuelve a
// su sitio (p. ej. para confirmar que se descartan cambios).
export function useSwipeToDismiss(onDismiss: () => void, holdBack?: () => boolean) {
  const dismissRef = useRef(onDismiss)
  const holdBackRef = useRef(holdBack)
  useEffect(() => {
    dismissRef.current = onDismiss
    holdBackRef.current = holdBack
  })

  return useCallback((sheet: HTMLElement | null) => {
    if (!sheet) return
    let intent: Intent = 'ignore'
    let startX = 0, startY = 0, distance = 0, lastY = 0, lastTime = 0, velocity = 0
    let closing: ReturnType<typeof setTimeout> | undefined

    // `null` devuelve el panel a su sitio.
    function move(y: number | null, animated: boolean) {
      sheet!.style.transition = animated ? `transform ${ANIMATION_MS}ms ease` : 'none'
      sheet!.style.transform = y === null ? '' : `translateY(${y}px)`
    }

    function onStart(e: TouchEvent) {
      distance = velocity = 0
      intent = 'ignore'
      if (closing || e.touches.length !== 1 || !window.matchMedia(MOBILE_QUERY).matches) return
      if (!canDrag(e.target as Element, sheet!)) return
      intent = 'pending'
      startX = e.touches[0].clientX
      startY = lastY = e.touches[0].clientY
      lastTime = e.timeStamp
    }

    function onMove(e: TouchEvent) {
      if (intent === 'ignore') return
      const { clientX, clientY } = e.touches[0]
      const dx = clientX - startX
      const dy = clientY - startY
      // Se frena ya el primer movimiento hacia abajo: si el navegador empieza
      // a hacer scroll, los siguientes dejan de ser cancelables.
      if (dy > 0 && dy >= Math.abs(dx) && e.cancelable) e.preventDefault()
      if (intent === 'pending') intent = gestureIntent(dx, dy)
      if (intent !== 'drag') return
      if (e.timeStamp > lastTime) velocity = (clientY - lastY) / (e.timeStamp - lastTime)
      lastY = clientY
      lastTime = e.timeStamp
      distance = Math.max(0, dy)
      move(distance, false)
    }

    function onEnd(e: TouchEvent) {
      if (intent !== 'drag') return
      intent = 'ignore'
      if (e.type === 'touchend' && shouldDismiss(distance, velocity) && !holdBackRef.current?.()) {
        // Sale por abajo antes de desmontarse.
        move(sheet!.offsetHeight, true)
        closing = setTimeout(() => dismissRef.current(), ANIMATION_MS)
      } else {
        move(null, true)
      }
    }

    sheet.addEventListener('touchstart', onStart, { passive: true })
    sheet.addEventListener('touchmove', onMove, { passive: false })
    sheet.addEventListener('touchend', onEnd)
    sheet.addEventListener('touchcancel', onEnd)
    return () => {
      clearTimeout(closing)
      sheet.removeEventListener('touchstart', onStart)
      sheet.removeEventListener('touchmove', onMove)
      sheet.removeEventListener('touchend', onEnd)
      sheet.removeEventListener('touchcancel', onEnd)
    }
  }, [])
}
