import { test, expect, createRoom, openModule } from './helpers'
import { makePdf, PNG } from './samples'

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
  await expect(page.locator('.viewer-pages')).toContainText('1 / 2')
  const width = (await canvas.boundingBox())!.width
  await page.getByRole('button', { name: 'Acercar' }).click()
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(width * 1.4)
  await page.getByRole('button', { name: 'Página siguiente' }).click()
  await expect(page.locator('.viewer-pages')).toContainText('2 / 2')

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
