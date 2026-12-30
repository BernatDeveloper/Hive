import { describe, it, expect } from 'vitest'
import { clampZoom, swipeDirection } from './gestures'

const swipe = { dx: -100, dy: 10, ms: 200, zoom: 1, canScrollLeft: false, canScrollRight: false }

describe('swipeDirection', () => {
  it('deslizar a la izquierda avanza y a la derecha retrocede', () => {
    expect(swipeDirection(swipe)).toBe('next')
    expect(swipeDirection({ ...swipe, dx: 100 })).toBe('prev')
  })

  it('ignora gestos cortos, lentos, verticales o con zoom', () => {
    expect(swipeDirection({ ...swipe, dx: -40 })).toBeNull()
    expect(swipeDirection({ ...swipe, ms: 900 })).toBeNull()
    expect(swipeDirection({ ...swipe, dy: 90 })).toBeNull()
    expect(swipeDirection({ ...swipe, zoom: 1.2 })).toBeNull()
  })

  it('no cambia mientras el contenido pueda desplazarse hacia ese lado', () => {
    expect(swipeDirection({ ...swipe, canScrollRight: true })).toBeNull()
    expect(swipeDirection({ ...swipe, dx: 100, canScrollRight: true })).toBe('prev')
  })
})

describe('clampZoom', () => {
  it('se queda entre 1 y 4', () => {
    expect([0.3, 2.5, 9].map(clampZoom)).toEqual([1, 2.5, 4])
  })
})
