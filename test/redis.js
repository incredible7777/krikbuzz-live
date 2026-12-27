import { once } from 'node:events'
import WebSocket from 'ws'
import { createApp } from '../server/app.js'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const database = join(mkdtempSync(join(tmpdir(), 'krikbuzz-redis-')), 'shared.db')
const redisUrl = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:16382'
const config = { database, redisUrl, disableAI: true, simulate: false, seed: false }
const a = await createApp(config)
const b = await createApp(config)
try {
  for (const app of [a, b]) {
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
  }
  const sockets = []
  for (const app of [a, b]) {
    const ws = new WebSocket(
      'ws://127.0.0.1:' + app.server.address().port + '/ws?matchId=demo&since=0',
    )
    ws.events = []
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw)
      ws.events.push(msg)
      ws.emit(msg.type)
    })
    await once(ws, 'sync', { signal: AbortSignal.timeout(2000) })
    sockets.push(ws)
  }
  for (const app of [a, b, a, b]) {
    const deliveries = sockets.map((s) => once(s, 'ball', { signal: AbortSignal.timeout(2000) }))
    app.tick(2)
    await Promise.all(deliveries)
  }
  for (const s of sockets)
    assert.deepEqual(
      s.events.filter((e) => e.type === 'ball').map((e) => e.seq),
      [1, 2, 3, 4],
    )
  assert.equal(a.store.advance(0, 2500), undefined)
  assert.equal(b.store.advance(0, 2500), undefined)
  const heard = once(sockets[1], 'chat', { signal: AbortSignal.timeout(2000) })
  a.hub.publish({ type: 'chat', message: { id: 1, text: 'Test' } })
  await heard
  assert.equal(sockets[1].events.at(-1).message.text, 'Test')
  console.log(
    'PASS: both hubs got all four balls exactly once, duplicate ticks were suppressed, and Redis relayed chat.',
  )
} finally {
  a.close()
  b.close()
}
