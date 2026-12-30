import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clampZoom, swipeDirection } from './gestures'

// Zoom pellizcando (o Ctrl + rueda, o doble toque) y deslizar para pasar.
// `stage` envuelve al elemento que se desplaza, `.viewer-body`.
export function useViewerGestures(onPrev: () => void, onNext: () => void) {
  const stage = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const wanted = useRef(1)
  const shown = useRef(1)
  const focus = useRef({ x: 0, y: 0 })
  const actions = useRef({ onPrev, onNext })
  useEffect(() => { actions.current = { onPrev, onNext } })

  // Tras cambiar el zoom, deja bajo los dedos el mismo punto del documento.
  useLayoutEffect(() => {
    const body = stage.current?.querySelector('.viewer-body')
    const ratio = zoom / shown.current
    shown.current = zoom
    if (!body || ratio === 1) return
    const { x, y } = focus.current
    body.scrollLeft = (body.scrollLeft + x) * ratio - x
    body.scrollTop = (body.scrollTop + y) * ratio - y
  }, [zoom])

  const [api] = useState(() => ({
    zoomTo(next: number, clientX?: number, clientY?: number) {
      const rect = stage.current?.querySelector('.viewer-body')?.getBoundingClientRect()
      if (rect) {
        focus.current = {
          x: clientX === undefined ? rect.width / 2 : clientX - rect.left,
          y: clientY === undefined ? rect.height / 2 : clientY - rect.top,
        }
      }
      wanted.current = clampZoom(next)
      setZoom(wanted.current)
    },
    current: () => wanted.current,
  }))

  useEffect(() => {
    const node = stage.current!
    let pinch: { distance: number; zoom: number } | null = null
    let swipe: { x: number; y: number; time: number; canScrollLeft: boolean; canScrollRight: boolean } | null = null
    const distance = ([a, b]: TouchList | Touch[]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)

    function onTouchStart(e: TouchEvent) {
      swipe = null
      if (e.touches.length === 2) {
        pinch = { distance: distance(e.touches), zoom: api.current() }
        return
      }
      const body = node.querySelector('.viewer-body')
      if (e.touches.length !== 1 || !body || !body.contains(e.target as Node)) return
      const [touch] = e.touches
      swipe = {
        x: touch.clientX,
        y: touch.clientY,
        time: e.timeStamp,
        canScrollLeft: body.scrollLeft > 1,
        canScrollRight: body.scrollLeft + body.clientWidth < body.scrollWidth - 1,
      }
    }

    function onTouchMove(e: TouchEvent) {
      if (swipe && e.touches.length === 1 && api.current() === 1) {
        // Si el dedo va en horizontal y no queda nada que desplazar, el gesto es
        // nuestro: sin esto, el navegador lo toma como "atrás" y cierra el visor.
        const dx = e.touches[0].clientX - swipe.x
        const dy = e.touches[0].clientY - swipe.y
        if (Math.abs(dx) > Math.abs(dy) && !(dx < 0 ? swipe.canScrollRight : swipe.canScrollLeft)) e.preventDefault()
        return
      }
      if (!pinch || e.touches.length !== 2) return
      e.preventDefault()
      const [a, b] = e.touches
      api.zoomTo(pinch.zoom * distance(e.touches) / pinch.distance, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)
    }

    function onTouchEnd(e: TouchEvent) {
      if (e.touches.length < 2) pinch = null
      if (!swipe || e.touches.length > 0) return
      const [touch] = e.changedTouches
      const direction = swipeDirection({
        dx: touch.clientX - swipe.x,
        dy: touch.clientY - swipe.y,
        ms: e.timeStamp - swipe.time,
        zoom: api.current(),
        canScrollLeft: swipe.canScrollLeft,
        canScrollRight: swipe.canScrollRight,
      })
      swipe = null
      if (direction === 'next') actions.current.onNext()
      if (direction === 'prev') actions.current.onPrev()
    }

    const onTouchCancel = () => { pinch = null; swipe = null }

    // El pellizco de un panel táctil llega como Ctrl + rueda.
    function onWheel(e: WheelEvent) {
      if (!e.ctrlKey) return
      e.preventDefault()
      api.zoomTo(api.current() * Math.exp(-e.deltaY / 200), e.clientX, e.clientY)
    }

    node.addEventListener('touchstart', onTouchStart, { passive: true })
    node.addEventListener('touchmove', onTouchMove, { passive: false })
    node.addEventListener('touchend', onTouchEnd)
    node.addEventListener('touchcancel', onTouchCancel)
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      node.removeEventListener('touchstart', onTouchStart)
      node.removeEventListener('touchmove', onTouchMove)
      node.removeEventListener('touchend', onTouchEnd)
      node.removeEventListener('touchcancel', onTouchCancel)
      node.removeEventListener('wheel', onWheel)
    }
  }, [api])

  return { stage, zoom, zoomTo: api.zoomTo }
}
