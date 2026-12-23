// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ErrorBoundary from './ErrorBoundary'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Broken(): ReactNode {
  throw new Error('boom')
}

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = '' })

function mount(node: ReactNode) {
  const div = document.body.appendChild(document.createElement('div'))
  const root = createRoot(div)
  act(() => root.render(node))
  const button = (text: string) => [...div.querySelectorAll('button')].find(b => b.textContent === text)
  return { div, root, button }
}

describe('ErrorBoundary', () => {
  it('renders its children when nothing fails', () => {
    const { div } = mount(<ErrorBoundary><p>contenido</p></ErrorBoundary>)
    expect(div.textContent).toBe('contenido')
  })

  it('replaces a crash with a message and a reload button', () => {
    const onReload = vi.fn()
    const { div, button } = mount(<ErrorBoundary onReload={onReload}><Broken /></ErrorBoundary>)
    expect(div.querySelector('[role="alert"]')?.textContent).toContain('Algo ha fallado')
    expect(button('Volver')).toBeUndefined()
    act(() => button('Recargar')!.click())
    expect(onReload).toHaveBeenCalledOnce()
  })

  it('offers going back when it can', () => {
    const onBack = vi.fn()
    const { button } = mount(<ErrorBoundary onBack={onBack}><Broken /></ErrorBoundary>)
    act(() => button('Volver')!.click())
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('recovers when its key changes', () => {
    const { div, root } = mount(<ErrorBoundary key="a"><Broken /></ErrorBoundary>)
    act(() => root.render(<ErrorBoundary key="b"><p>otro módulo</p></ErrorBoundary>))
    expect(div.textContent).toBe('otro módulo')
  })
})
