import { test, expect, createRoom, joinRoom, openModule } from './helpers'

test('lo apuntado en el menú llega a otro dispositivo, también al cambiar de semana', async ({ device, room }) => {
  const ana = await device('Ana')
  await createRoom(ana, room, 'Ana')
  const bea = await device('Bea')
  await joinRoom(bea, room, 'Bea')
  await openModule(ana, 'Menú')
  await openModule(bea, 'Menú')

  const today = (page: typeof ana) => page.locator('.menu-day.is-today')
  await today(ana).getByRole('button', { name: 'Comida Añadir' }).click()
  await ana.locator('.menu-cell-input').fill('Lentejas')
  // Cambiar de semana sin confirmar no pierde lo escrito.
  await ana.getByRole('button', { name: 'Semana siguiente' }).click()
  await expect(today(bea).getByRole('button', { name: 'Comida Lentejas' })).toBeVisible()

  await ana.getByRole('button', { name: 'Hoy' }).click()
  await today(ana).getByRole('button', { name: 'Cena Añadir' }).click()
  await ana.locator('.menu-cell-input').fill('Tortilla')
  await ana.keyboard.press('Enter')
  await expect(today(bea).getByRole('button', { name: 'Cena Tortilla' })).toBeVisible()

  await ana.getByRole('button', { name: 'Semana siguiente' }).click()
  await ana.getByRole('button', { name: 'Copiar semana anterior' }).click()
  await expect(ana.getByRole('button', { name: 'Cena Tortilla' })).toBeVisible()
  await ana.getByRole('button', { name: 'Deshacer' }).click()
  await expect(ana.getByRole('button', { name: 'Cena Tortilla' })).toHaveCount(0)

  // Sin listas se indica que hay que crear una.
  await ana.getByRole('button', { name: 'Lista de la compra' }).click()
  await expect(ana.getByText('Crea primero una lista')).toBeVisible()
})
