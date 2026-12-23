import { test, expect, createRoom, openModule } from './helpers'

test('lo escrito en una nota no se pierde al salir enseguida y recargar', async ({ device, room }) => {
  const page = await device('Ana')
  await createRoom(page, room, 'Ana')
  await openModule(page, 'Notas')
  await page.getByRole('button', { name: 'Nueva nota' }).click()
  await page.getByPlaceholder('Sin título').fill('Recados')
  await page.locator('textarea').fill('llamar al fontanero')
  // Salir antes de que venza el guardado automático (600 ms).
  await page.getByRole('button', { name: 'Dashboard' }).click()
  // Salir del módulo retrocede en el historial de forma asíncrona; si la recarga
  // coincide con ese retroceso, el navegador la aborta (net::ERR_ABORTED).
  await page.waitForFunction(() => !history.state?.hiveDepth)

  await page.reload()
  await openModule(page, 'Notas')
  await page.locator('.notes-sidebar-item-btn').first().click()
  await expect(page.getByPlaceholder('Sin título')).toHaveValue('Recados')
  await expect(page.locator('textarea')).toHaveValue('llamar al fontanero')
  await expect(page.getByText('19 caracteres')).toBeVisible()
})
