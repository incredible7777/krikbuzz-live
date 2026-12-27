import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import WebSocket from 'ws'
import { createApp } from '../server/app.js'

test('a multi-page replay stays ordered through a new delivery and a game reset', async (t) => {
  const app = await createApp({
    database: ':memory:',
    seed: true,
    simulate: false,
    disableAI: true,
    redisUrl: '',
  })
  t.after(() => app.close())
  for (let i = 0; i < 130; i++) app.store.advance(1)
  const latest = app.store.current().seq
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const address = 'ws://127.0.0.1:' + app.server.address().port + '/ws?matchId=demo&since=0'
  const ws = new WebSocket(address)
  t.after(() => ws.terminate())
  const values = []
  ws.on('message', (raw) => {
    const event = JSON.parse(raw)
    if (event.type === 'ball') {
      values.push(event.seq)
      if (event.seq === 1) app.tick(4)
      if (event.seq === latest + 1) ws.emit('caught-up')
    }
  })
  await once(ws, 'caught-up', { signal: AbortSignal.timeout(5000) })
  assert.deepEqual(
    values,
    Array.from({ length: latest + 1 }, (_, i) => i + 1),
  )
  assert.ok(app.store.current().game > 1)
})
