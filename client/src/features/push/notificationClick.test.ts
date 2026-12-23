import { describe, expect, it, vi } from 'vitest'
import source from '../../../public/sw.js?raw'

const URL_EVENT = '/#room=familia&event=e1'

// Ejecuta el service worker con un `self` y unos `clients` de mentira.
async function click(windows: object[], url: string) {
  const handlers: Record<string, (e: unknown) => void> = {}
  const self = { addEventListener: (type: string, fn: (e: unknown) => void) => { handlers[type] = fn }, location: { origin: 'https://hive.test' } }
  const clients = { matchAll: async () => windows, openWindow: vi.fn() }
  new Function('self', 'clients', source)(self, clients)
  let done: Promise<unknown> = Promise.resolve()
  handlers.notificationclick({ notification: { close() {}, data: { url } }, waitUntil: (p: Promise<unknown>) => { done = p } })
  await done
  return clients
}

const fakeWindow = (path: string) => {
  const w = { url: `https://hive.test${path}`, focus: vi.fn(async () => w), postMessage: vi.fn() }
  return w
}

describe('tocar un aviso', () => {
  it('sin la app abierta, abre una ventana con el enlace', async () => {
    const clients = await click([], URL_EVENT)
    expect(clients.openWindow).toHaveBeenCalledWith(URL_EVENT)
  })

  it('con la app abierta, la enfoca y le pasa el enlace sin recargar', async () => {
    const app = fakeWindow('/')
    const clients = await click([app], URL_EVENT)
    expect(app.focus).toHaveBeenCalled()
    expect(app.postMessage).toHaveBeenCalledWith({ type: 'open-url', url: URL_EVENT })
    expect(clients.openWindow).not.toHaveBeenCalled()
  })

  it('no cuenta como app abierta la página de privacidad', async () => {
    const privacy = fakeWindow('/privacidad')
    const clients = await click([privacy], URL_EVENT)
    expect(privacy.postMessage).not.toHaveBeenCalled()
    expect(clients.openWindow).toHaveBeenCalledWith(URL_EVENT)
  })
})
