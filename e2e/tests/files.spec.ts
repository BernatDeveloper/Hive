import { readFile } from 'node:fs/promises'
import { test, expect, createRoom, joinRoom, openModule } from './helpers'

const PDF = Buffer.from('%PDF-1.4\ncontenido de prueba')

test('subir, verlo en otro dispositivo, descargar, borrar y deshacer', async ({ device, room }) => {
  const ana = await device('Ana')
  await createRoom(ana, room, 'Ana')
  const beto = await device('Beto')
  await joinRoom(beto, room, 'Beto')
  await openModule(ana, 'Ficheros')
  await openModule(beto, 'Ficheros')

  await ana.locator('input[type=file]').setInputFiles([
    { name: 'Menú del año.pdf', mimeType: 'application/pdf', buffer: PDF },
    { name: 'foto.heic', mimeType: 'image/heic', buffer: PDF },
    { name: 'falso.png', mimeType: 'image/png', buffer: PDF },
  ])

  // Uno sube; los otros dos fallan (en el cliente y en el servidor) sin pararlo.
  await expect(ana.getByRole('alert')).toContainText('foto.heic: Este tipo de fichero no está permitido.')
  await expect(ana.getByRole('alert')).toContainText('falso.png: Este tipo de fichero no está permitido.')
  await expect(ana.locator('.files-name')).toHaveText(['Menú del año.pdf'])
  await expect(beto.locator('.files-name')).toHaveText(['Menú del año.pdf'])
  await expect(beto.locator('.files-meta')).toContainText('Ana')

  const downloading = beto.waitForEvent('download')
  await beto.getByRole('button', { name: 'Acciones de Menú del año.pdf' }).click()
  await beto.getByRole('menuitem', { name: 'Descargar' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('Menú del año.pdf')
  expect(await readFile(await download.path())).toEqual(PDF)

  await beto.getByRole('button', { name: 'Acciones de Menú del año.pdf' }).click()
  await beto.getByRole('menuitem', { name: 'Cambiar nombre' }).click()
  await beto.getByRole('textbox', { name: 'Nombre del fichero' }).fill('Menú de Navidad')
  await beto.getByRole('button', { name: 'Guardar' }).click()
  await expect(ana.locator('.files-name')).toHaveText(['Menú de Navidad.pdf'])
  await expect(ana.getByRole('meter', { name: 'Espacio usado en la sala' })).toBeVisible()

  await beto.getByRole('button', { name: 'Acciones de Menú de Navidad.pdf' }).click()
  await beto.getByRole('menuitem', { name: 'Eliminar' }).click()
  await expect(ana.locator('.files-row')).toHaveCount(0)
  await beto.getByRole('button', { name: 'Deshacer' }).click()
  await expect(ana.locator('.files-name')).toHaveText(['Menú de Navidad.pdf'])
})
