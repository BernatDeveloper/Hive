import { test, expect, createRoom, openModule } from './helpers'
import { makePdf, makeXlsx, PNG } from './samples'

test('ver un PDF y una imagen: páginas, zoom y atrás', async ({ device, room }) => {
  const page = await device('Ana')
  await createRoom(page, room, 'Ana')
  await openModule(page, 'Ficheros')
  await page.locator('input[type=file]').setInputFiles([
    { name: 'dos.pdf', mimeType: 'application/pdf', buffer: makePdf(['Uno', 'Dos']) },
    { name: 'punto.png', mimeType: 'image/png', buffer: PNG },
    { name: 'roto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nbasura') },
  ])
  await expect(page.locator('.files-row')).toHaveCount(3)

  await page.getByRole('button', { name: 'Ver dos.pdf' }).click()
  const canvas = page.locator('.viewer canvas')
  await expect(canvas).toBeVisible()
  await expect(page.locator('.viewer-nav')).toContainText('1 / 2')
  const width = (await canvas.boundingBox())!.width
  await page.keyboard.press('+')
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(width * 1.4)
  await page.keyboard.press('0')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.locator('.viewer-nav')).toContainText('2 / 2')

  // "Atrás" cierra el visor y deja el módulo.
  await page.goBack()
  await expect(page.locator('.viewer')).toHaveCount(0)
  await expect(page.locator('.files-row')).toHaveCount(3)

  await page.getByRole('button', { name: 'Ver punto.png' }).click()
  await expect.poll(() => page.locator('.viewer img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('.viewer')).toHaveCount(0)

  await page.getByRole('button', { name: 'Ver roto.pdf' }).click()
  await expect(page.getByRole('alert')).toContainText('No se puede mostrar este fichero')
})

test('ver un XLSX y un CSV como tabla', async ({ device, room }) => {
  const page = await device('Ana')
  await createRoom(page, room, 'Ana')
  await openModule(page, 'Ficheros')
  await page.locator('input[type=file]').setInputFiles([
    { name: 'libro.xlsx', mimeType: 'application/octet-stream', buffer: makeXlsx({ Compras: [['Producto', 'Precio'], ['Pan', 1.5]], Notas: [['Segunda hoja']] }) },
    { name: 'excel.csv', mimeType: 'text/csv', buffer: Buffer.from('Nombre;Año\r\nCafé;2026\r\n', 'latin1') },
    { name: 'roto.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\x03\x04 [Content_Types].xml xl/workbook.xml') },
  ])
  await expect(page.locator('.files-row')).toHaveCount(3)

  await page.getByRole('button', { name: 'Ver libro.xlsx' }).click()
  await expect(page.locator('.viewer-sheet tbody tr')).toHaveText(['1ProductoPrecio', '2Pan1,5'])
  await page.getByRole('tab', { name: 'Notas' }).click()
  await expect(page.locator('.viewer-sheet tbody tr')).toHaveText(['1Segunda hoja'])
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Ver excel.csv' }).click()
  await expect(page.locator('.viewer-sheet tbody tr')).toHaveText(['1NombreAño', '2Café2026'])
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Ver roto.xlsx' }).click()
  await expect(page.getByRole('alert')).toContainText('No se puede mostrar este fichero')
})

test('pellizcar para ampliar y deslizar para pasar de página y de fichero', async ({ device, room }) => {
  const page = await device('Ana')
  await createRoom(page, room, 'Ana')
  await openModule(page, 'Ficheros')
  const input = page.locator('input[type=file]')
  await input.setInputFiles({ name: 'punto.png', mimeType: 'image/png', buffer: PNG })
  await expect(page.locator('.files-row')).toHaveCount(1)
  await input.setInputFiles({ name: 'dos.pdf', mimeType: 'application/pdf', buffer: makePdf(['Uno', 'Dos']) })
  await page.getByRole('button', { name: 'Ver dos.pdf' }).click()
  const canvas = page.locator('.viewer canvas')
  await expect(canvas).toBeVisible()
  const nav = page.locator('.viewer-nav')

  // Playwright no tiene gestos de dos dedos: se mandan por el protocolo de Chrome.
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: [number, number][]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  const box = (await page.locator('.viewer-body').boundingBox())!
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]
  async function swipe(dx: number) {
    await touch('touchStart', [[cx - dx / 2, cy]])
    await touch('touchMove', [[cx + dx / 2, cy]])
    await touch('touchEnd', [])
  }

  await swipe(-200)
  await expect(nav).toContainText('2 / 2')
  await swipe(-200) // se acabó el PDF: la imagen
  await expect(page.locator('.viewer img')).toBeVisible()
  await expect(nav).toContainText('2 de 2')
  await swipe(200)
  await expect(nav).toContainText('1 / 2')

  await expect(canvas).toBeVisible()
  const width = (await canvas.boundingBox())!.width
  await touch('touchStart', [[cx - 40, cy], [cx + 40, cy]])
  await touch('touchMove', [[cx - 80, cy], [cx + 80, cy]])
  await touch('touchEnd', [])
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(width * 1.8)
  await swipe(-200) // ampliado, el dedo desplaza y no pasa de página
  await expect(nav).toContainText('1 / 2')

  await page.getByRole('button', { name: 'Acciones de dos.pdf' }).last().click()
  await page.getByRole('menuitem', { name: 'Cambiar nombre' }).click()
  await expect(page.locator('.viewer')).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Nombre del fichero' }).fill('tres')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.locator('.files-name')).toHaveText(['tres.pdf', 'punto.png'])
})
