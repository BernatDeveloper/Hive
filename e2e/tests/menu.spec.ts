import { test, expect, createRoom, joinRoom, openModule } from './helpers'

test('crear un menú, usarlo y verlo en otro dispositivo', async ({ device, room }) => {
  const ana = await device('Ana')
  await createRoom(ana, room, 'Ana')
  const bea = await device('Bea')
  await joinRoom(bea, room, 'Bea')
  await openModule(ana, 'Menú')
  await openModule(bea, 'Menú')

  await ana.getByRole('button', { name: '+ Nuevo menú' }).click()
  await ana.getByLabel('Nombre').fill('Normal')
  await ana.getByRole('button', { name: 'Crear menú' }).click()
  await expect(ana.getByRole('heading', { name: 'Normal' })).toBeVisible()

  // El primero queda activo.
  await bea.getByRole('button', { name: /^Normal/ }).click()
  await ana.getByRole('button', { name: 'Comida Añadir' }).click()
  await ana.locator('.menu-cell-input').fill('Lentejas')
  // Cambiar de día sin confirmar no pierde lo escrito.
  const today = (new Date().getDay() + 6) % 7
  const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
  await ana.getByRole('button', { name: days[(today + 1) % 7] }).click()
  await expect(bea.getByRole('button', { name: 'Comida Lentejas' })).toBeVisible()

  await bea.getByRole('button', { name: '← Menús' }).click()
  await expect(bea.getByRole('region', { name: 'Qué toca hoy' })).toContainText('Lentejas')

  await ana.getByRole('button', { name: 'Acciones del menú' }).click()
  await ana.getByRole('menuitem', { name: 'Duplicar' }).click()
  await expect(ana.getByRole('heading', { name: 'Normal (copia)' })).toBeVisible()
  await ana.getByRole('button', { name: 'Usar este menú' }).click()
  await expect(bea.getByRole('button', { name: /^Normal \(copia\).*Activo/ })).toBeVisible()

  await ana.getByRole('button', { name: 'Acciones del menú' }).click()
  await ana.getByRole('menuitem', { name: 'Eliminar' }).click()
  await expect(bea.getByRole('button', { name: /^Normal \(copia\)/ })).toHaveCount(0)
  await ana.getByRole('button', { name: 'Deshacer' }).click()
  await expect(bea.getByRole('button', { name: /^Normal \(copia\).*Activo/ })).toBeVisible()

  // Sin listas se indica que hay que crear una.
  await ana.getByRole('button', { name: 'Normal', exact: true }).click()
  await ana.getByRole('button', { name: 'Lista de la compra' }).click()
  await expect(ana.getByText('Crea primero una lista')).toBeVisible()
})
