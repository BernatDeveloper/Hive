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

describe('Files sin conexión', () => {
  it('desactiva la subida y explica por qué', async () => {
    expect(await render(false)).toEqual({ disabled: true, hint: 'Subir ficheros necesita conexión.' })
  })

  it('la permite con conexión', async () => {
    expect((await render(true)).disabled).toBe(false)
  })
})
