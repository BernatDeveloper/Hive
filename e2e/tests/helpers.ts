import { randomInt, randomUUID } from 'node:crypto'
import { test as base, expect, type Locator, type Page } from '@playwright/test'

export { expect }

const PASSWORD = 'password-e2e'

// Cada navegador dice venir de una IP distinta. Al azar y no con un contador:
// Playwright reinicia el proceso tras un fallo, el contador volvía a empezar y
// las IP repetidas chocaban con el límite de intentos del servidor.
const randomIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`

interface Fixtures {
  room: string
  // Abre un navegador aparte (otro dispositivo) en la pantalla de inicio.
  device: (who: string) => Promise<Page>
}

export const test = base.extend<Fixtures>({
  room: async ({}, use) => { await use(`e2e-${randomUUID().slice(0, 8)}`) },
  device: async ({ browser }, use) => {
    const opened: (() => Promise<void>)[] = []
    const errors: string[] = []
    await use(async who => {
      const context = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': randomIp() } })
      opened.push(() => context.close())
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(`${who}: ${error.message}`))
      await page.goto('/')
      return page
    })
    for (const close of opened) await close()
    expect(errors, 'errores de JavaScript en la página').toEqual([])
  },
})

// La pantalla de identidad solo sale la primera vez en cada dispositivo.
async function openForm(page: Page, button: 'Crear sala' | 'Unirse a sala', who: string) {
  await page.getByRole('button', { name: button }).click()
  await page.getByPlaceholder('Invitado').fill(who)
  await page.getByRole('button', { name: 'Continuar' }).click()
}

async function submit(page: Page, values: string[]) {
  for (const [i, value] of values.entries()) await page.locator('form input').nth(i).fill(value)
  await page.locator('form button[type=submit]').click()
}

export async function createRoom(page: Page, room: string, who: string) {
  await openForm(page, 'Crear sala', who)
  await submit(page, [room, PASSWORD, PASSWORD])
  await expect(page.locator('.dashboard')).toBeVisible()
}

export async function joinRoom(page: Page, room: string, who: string, password = PASSWORD) {
  await openForm(page, 'Unirse a sala', who)
  await submit(page, [room, password])
}

export async function openModule(page: Page, name: 'Listas' | 'Notas' | 'Marcadores' | 'Menú' | 'Ficheros') {
  await page.getByText(name, { exact: true }).click()
}

export async function addList(page: Page, title: string) {
  await page.getByPlaceholder('Nueva lista…').fill(title)
  await page.keyboard.press('Enter')
  await expect(page.locator('.lists-sidebar-item-title', { hasText: title })).toBeVisible()
}

// Arrastra el asa `handle` hasta un poco más arriba del centro de `target`.
export async function dragAbove(page: Page, handle: Locator, target: Locator) {
  const from = (await handle.boundingBox())!
  const to = (await target.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2 - 8, { steps: 10 })
  await page.mouse.up()
}
