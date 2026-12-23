import { test, expect, createRoom, joinRoom, openModule, addList } from './helpers'

test('crear una sala, unirse desde otro dispositivo y ver los cambios al momento', async ({ device, room }) => {
  const ana = await device('Ana')
  await createRoom(ana, room, 'Ana')
  const beto = await device('Beto')
  await joinRoom(beto, room, 'Beto')
  await openModule(beto, 'Listas')

  await openModule(ana, 'Listas')
  await addList(ana, 'Compra')

  await expect(beto.locator('.lists-sidebar-item-title')).toHaveText(['Compra'])
})

test('con la contraseña equivocada no se entra', async ({ device, room }) => {
  await createRoom(await device('Ana'), room, 'Ana')
  const intruso = await device('Intruso')
  await joinRoom(intruso, room, 'Intruso', 'otra-contraseña')

  await expect(intruso.getByText('Sala o contraseña incorrectas')).toBeVisible()
  await expect(intruso.locator('.dashboard')).toHaveCount(0)
})
