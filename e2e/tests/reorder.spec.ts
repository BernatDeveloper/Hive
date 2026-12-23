import { test, expect, createRoom, joinRoom, openModule, addList, dragAbove } from './helpers'

test('reordenar listas arrastrando: se ve en el otro dispositivo y sobrevive a recargar', async ({ device, room }) => {
  const ana = await device('Ana')
  await createRoom(ana, room, 'Ana')
  const beto = await device('Beto')
  await joinRoom(beto, room, 'Beto')
  await openModule(ana, 'Listas')
  await openModule(beto, 'Listas')
  for (const title of ['Compra', 'Viaje', 'Casa']) await addList(ana, title)

  const titles = ana.locator('.lists-sidebar-item-title')
  await dragAbove(ana, ana.getByRole('button', { name: 'Mover Casa ' }), titles.first())

  await expect(titles).toHaveText(['Casa', 'Compra', 'Viaje'])
  await expect(beto.locator('.lists-sidebar-item-title')).toHaveText(['Casa', 'Compra', 'Viaje'])
  await ana.reload()
  await openModule(ana, 'Listas')
  await expect(titles).toHaveText(['Casa', 'Compra', 'Viaje'])
})

test('reordenar marcadores en la vista de lista', async ({ device, room }) => {
  const page = await device('Ana')
  await createRoom(page, room, 'Ana')
  await openModule(page, 'Marcadores')
  const links = page.locator('.bookmark-row-main')
  const hrefs = () => links.evaluateAll(els => els.map(el => el.getAttribute('href')!.slice(-1)).join(''))
  // IP privada: el servidor no intenta descargar la vista previa.
  for (const [i, path] of ['a', 'b', 'c'].entries()) {
    await page.getByPlaceholder('Pega un enlace').fill(`http://10.0.0.1/${path}`)
    await page.keyboard.press('Enter')
    await expect(page.getByText(`${i + 1} marcador`)).toBeVisible()
  }
  // El interruptor de vista solo aparece cuando hay marcadores.
  await page.locator('.bookmarks-view-toggle button').nth(1).click()
  await expect.poll(hrefs).toBe('cba')

  await dragAbove(page, page.locator('.bookmark-row .drag-handle').nth(2), page.locator('.bookmark-row').first())

  await expect.poll(hrefs).toBe('acb')
  await page.reload()
  await openModule(page, 'Marcadores')
  await expect.poll(hrefs).toBe('acb')
})
