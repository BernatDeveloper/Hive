// Arranca el servidor real con una base de datos desechable y claves VAPID
// generadas al momento. Las variables puestas aquí mandan sobre server/.env.
import { mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const serverDir = new URL('../server/', import.meta.url)
const tmp = fileURLToPath(new URL('./.tmp/', import.meta.url))
rmSync(tmp, { recursive: true, force: true })
mkdirSync(tmp, { recursive: true })

const webpush = createRequire(new URL('package.json', serverDir))('web-push')
const vapid = webpush.generateVAPIDKeys()

Object.assign(process.env, {
  NODE_ENV: 'development',
  DB_PATH: `${tmp}e2e.db`,
  BACKUP_DIR: `${tmp}backups`,
  VAPID_SUBJECT: 'mailto:e2e@example.com',
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  // Cada navegador de prueba manda su propia X-Forwarded-For para no compartir
  // los límites por IP (crear salas: 5 por hora).
  TRUST_PROXY: 'true',
  TRUST_PROXY_HOPS: '1',
  LOG_LEVEL: 'warn',
})

process.chdir(fileURLToPath(serverDir))
await import(new URL('index.js', serverDir).href)
