/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copyPdfAssets } from './pdfAssets.ts'

copyPdfAssets()

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node', // los tests actuales son lógica pura, sin DOM
  },
})
