// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test } from 'vitest'
import { useThemeColor } from './useThemeColor'

test('usa el color pedido, sigue sus cambios y restaura el anterior', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  document.head.innerHTML = '<meta name="theme-color" content="#F5F5F7">'
  const current = () => document.querySelector('meta[name="theme-color"]')!.getAttribute('content')
  function Probe({ color }: { color: string }) {
    useThemeColor(color)
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(<Probe color="#FFFFFF" />))
  expect(current()).toBe('#FFFFFF')
  act(() => root.render(<Probe color="#000000" />))
  expect(current()).toBe('#000000')
  act(() => root.unmount())
  expect(current()).toBe('#F5F5F7')
})
