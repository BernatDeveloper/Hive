import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isAllowedPushEndpoint } from './pushEndpoint.js'

test('acepta los servicios push de los navegadores', () => {
  for (const url of [
    'https://fcm.googleapis.com/fcm/send/abc:DEF_1-2',
    'https://android.googleapis.com/gcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QOabc',
    'https://wns2-db5p.notify.windows.com/w/?token=abc%3d',
  ]) assert.equal(isAllowedPushEndpoint(url), true, url)
})

test('rechaza cualquier otro destino', () => {
  for (const url of [
    'https://127.0.0.1/internal',
    'https://localhost/x',
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com.evil.example/x',
    'https://evilpush.apple.com.example/x',
    'https://notify.windows.com.example/x',
    'https://fcm.googleapis.com:8443/x',
    'https://fcm.googleapis.com@127.0.0.1/x',
    'https://127.0.0.1\\@fcm.googleapis.com/x',
    'https://127.0.0.1/?u=https://fcm.googleapis.com/',
    'no es una url',
    undefined,
  ]) assert.equal(isAllowedPushEndpoint(url), false, String(url))
})
