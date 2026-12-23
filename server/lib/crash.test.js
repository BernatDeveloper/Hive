import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCrashHandler } from './crash.js'

function run(close) {
  const calls = []
  createCrashHandler({
    close: () => { calls.push('close'); close?.() },
    exit: code => calls.push(`exit ${code}`),
    log: (tag, err) => calls.push(`log ${tag} ${err.message}`),
  })(new Error('boom'))
  return calls
}

test('registra el error, cierra la base de datos y sale con error para que se reinicie', () => {
  assert.deepEqual(run(), ['log uncaughtException boom', 'close', 'exit 1'])
})

test('sale aunque el cierre falle', () => {
  const calls = run(() => { throw new Error('db rota') })
  assert.deepEqual(calls, ['log uncaughtException boom', 'close', 'log closeDb db rota', 'exit 1'])
})
