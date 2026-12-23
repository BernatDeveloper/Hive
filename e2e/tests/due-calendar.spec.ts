import { test, expect, createRoom, openModule, addList } from './helpers'

test('un ítem con fecha sale en el calendario, abre su lista y desaparece al completarlo', async ({ device, room }) => {
  const page = await device('Ana')
  await createRoom(page, room, 'Ana')
  await openModule(page, 'Listas')
  await addList(page, 'Compra')
  await page.locator('.lists-sidebar-item-btn').click()
  await page.getByPlaceholder('Añadir ítem…').fill('Leche')
  await page.keyboard.press('Enter')
  const today = await page.evaluate(() => new Date().toLocaleDateString('sv-SE'))
  await page.getByRole('button', { name: 'Poner fecha límite' }).click()
  await page.locator('.lists-due-panel input').fill(today)
  await expect(page.locator('.lists-item-due')).toHaveText('Hoy')

  // Recargar vuelve a la parrilla de módulos.
  await page.reload()
  await page.getByText('Calendario', { exact: true }).click()
  const entry = page.locator('.fc-due')
  await expect(entry).toHaveText('Leche')

  // En vista mes navega al día (sin abrir el formulario); allí abre la lista.
  await entry.click()
  await expect(page.locator('.fc-timeGridDay-view')).toBeVisible()
  await expect(page.locator('.modal-overlay')).toHaveCount(0)
  await entry.click()
  await expect(page.locator('.lists-detail-title-input')).toHaveValue('Compra')

  await page.getByRole('button', { name: 'Marcar como completado' }).click()
  await page.reload()
  await page.getByText('Calendario', { exact: true }).click()
  await expect(page.locator('.fc-daygrid')).toBeVisible()
  await expect(entry).toHaveCount(0)
})
