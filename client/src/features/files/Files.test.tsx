// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, it, expect } from 'vitest'
import Files from './Files'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const noop = () => {}

async function render(online: boolean) {
  const el = document.createElement('div')
  const root = createRoot(el)
  await act(async () => {
    root.render(<Files files={[]} progress={null} errors={[]} online={online} onClearErrors={noop} onUpload={noop} onLoad={async () => new Blob()} onDownload={noop} onDelete={noop} onRename={noop} />)
  })
  const button = el.querySelector<HTMLButtonElement>('.files-upload')!
  const hint = el.querySelector('.files-hint')!.textContent
  await act(async () => root.unmount())
  return { disabled: button.disabled, hint }
}

const file = (id: string, name: string) => ({
  id, name, room: 'r', mime: '', size: 1000, created_at: '2026-12-30T08:00:00.000Z', added_by_name: 'Ana', added_by_color: null,
})

describe('Files filtros', () => {
  it('muestra solo el tipo elegido', async () => {
    const el = document.createElement('div')
    const root = createRoot(el)
    await act(async () => {
      root.render(<Files files={[file('1', 'a.pdf'), file('2', 'b.png')]} progress={null} errors={[]} online onClearErrors={noop} onUpload={noop} onLoad={async () => new Blob()} onDownload={noop} onDelete={noop} onRename={noop} />)
    })
    const names = () => [...el.querySelectorAll('.files-name')].map(n => n.textContent)
    const press = (label: string) => act(async () => {
      [...el.querySelectorAll('button')].find(b => b.textContent!.startsWith(label))!.click()
    })
    await press('Imágenes')
    expect(names()).toEqual(['b.png'])
    expect(el.textContent).toContain('1 imagen')
    await press('Ver todos')
    expect(names()).toHaveLength(2)
    await press('Docs')
    await press('Docs') // tocar la categoría activa quita el filtro
    expect(names()).toHaveLength(2)
    await act(async () => root.unmount())
  })
})

describe('Files sin conexión', () => {
  it('desactiva la subida y explica por qué', async () => {
    expect(await render(false)).toEqual({ disabled: true, hint: 'Subir ficheros necesita conexión.' })
  })

  it('la permite con conexión', async () => {
    expect((await render(true)).disabled).toBe(false)
  })
})
