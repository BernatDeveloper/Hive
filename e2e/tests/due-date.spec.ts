import { test, expect, createRoom, joinRoom, openModule, addList } from './helpers'

test('fecha límite en un ítem: se ve en el otro dispositivo, sobrevive a recargar y se puede quitar', async ({ device, room }) => {
  const ana = await device('Ana')
  await createRoom(ana, room, 'Ana')
  const beto = await device('Beto')
  await joinRoom(beto, room, 'Beto')
  await openModule(ana, 'Listas')
  await openModule(beto, 'Listas')
  await addList(ana, 'Compra')
  await ana.locator('.lists-sidebar-item-btn').click()
  await beto.locator('.lists-sidebar-item-btn').click()
  await ana.getByPlaceholder('Añadir ítem…').fill('Leche')
  await ana.keyboard.press('Enter')

  await ana.getByRole('button', { name: 'Poner fecha límite' }).click()
  await ana.locator('.lists-due-panel input').fill('2020-01-12')

  await expect(ana.locator('.lists-item-due--overdue')).toContainText('12 ene 2020')
  await expect(beto.locator('.lists-item-due')).toContainText('12 ene 2020')
  await ana.reload()
  await openModule(ana, 'Listas')
  await ana.locator('.lists-sidebar-item-btn').click()
  await expect(ana.locator('.lists-item-due')).toContainText('12 ene 2020')

  await ana.getByRole('button', { name: 'Cambiar fecha límite' }).click()
  await ana.getByRole('button', { name: 'Quitar' }).click()
  await expect(ana.locator('.lists-item-due')).toHaveCount(0)
  await expect(beto.locator('.lists-item-due')).toHaveCount(0)
})
