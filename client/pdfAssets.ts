import { cpSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Lo que pdf.js pide en tiempo de ejecución (tipografías no incrustadas, mapas
// de caracteres y decodificadores de imagen). Se copia de node_modules a
// public/ al arrancar Vite, para servirlo desde el propio origen.
export function copyPdfAssets() {
  const source = new URL('./node_modules/pdfjs-dist/', import.meta.url)
  const target = new URL('./public/pdfjs/', import.meta.url)
  rmSync(fileURLToPath(target), { recursive: true, force: true })
  for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
    cpSync(fileURLToPath(new URL(dir, source)), fileURLToPath(new URL(dir, target)), { recursive: true })
  }
}
