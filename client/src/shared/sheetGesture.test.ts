import { describe, expect, it } from 'vitest'
import { gestureIntent, shouldDismiss } from './sheetGesture'

describe('gestureIntent', () => {
  it('waits until the finger has moved enough', () => {
    expect(gestureIntent(2, 5)).toBe('pending')
  })

  it('drags only when moving mostly downwards', () => {
    expect(gestureIntent(3, 20)).toBe('drag')
    expect(gestureIntent(0, -20)).toBe('ignore')
    expect(gestureIntent(30, 10)).toBe('ignore')
  })
})

describe('shouldDismiss', () => {
  it('dismisses after a long drag or a quick flick', () => {
    expect(shouldDismiss(150, 0)).toBe(true)
    expect(shouldDismiss(50, 1)).toBe(true)
  })

  it('snaps back after a short slow drag, a tiny flick or an upward flick', () => {
    expect(shouldDismiss(50, 0.1)).toBe(false)
    expect(shouldDismiss(10, 2)).toBe(false)
    expect(shouldDismiss(150, -1)).toBe(false)
  })
})
