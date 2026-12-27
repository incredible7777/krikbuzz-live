import WebSocket from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'

const url = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '')
const count = Number(process.env.CLIENTS || 50)
const size = Number(process.env.BALLS || 6)
const base = url + '/api/matches/demo'
const {
  matches: [{ seq: start }],
} = await (await fetch(url + '/api/matches')).json()
const open = (seq) => new WebSocket(url.replace(/^http/, 'ws') + '/ws?matchId=demo&since=' + seq)
const clients = Array.from({ length: count }, () => ({ ws: open(start), seqs: [] }))
const samples = []
const deadline = AbortSignal.timeout(35000)
try {
  await Promise.all(
    clients.map(async (client) => {
      client.ws.on('message', (raw) => {
        const ball = JSON.parse(raw)
        if (ball.type === 'ball' && client.seqs.length < size) {
          samples.push(Date.now() - ball.at)
          client.seqs.push(ball.seq)
        }
      })
      await once(client.ws, 'open', { signal: deadline })
    }),
  )
  while (!clients.every((c) => c.seqs.length === size))
    await wait(20, undefined, { signal: deadline })
  const expected = Array.from({ length: size }, (_, i) => start + i + 1)
  for (const client of clients) assert.deepEqual(client.seqs, expected)
  const replay = open(start + 1),
    backlog = []
  try {
    replay.on('message', (raw) => {
      const event = JSON.parse(raw)
      if (event.type === 'sync') replay.emit('synced')
      if (event.type === 'ball') backlog.push(event.seq)
    })
    await once(replay, 'synced', { signal: deadline })
    assert.deepEqual(backlog.slice(0, size - 1), expected.slice(1))
    const { balls } = await (await fetch(base + '/balls?since=' + (start + 1))).json()
    assert.deepEqual(
      balls.slice(0, backlog.length).map((b) => b.seq),
      backlog,
    )
  } finally {
    replay.close()
  }
  samples.sort((a, b) => a - b)
  const p = (n) => samples[Math.ceil(n * samples.length) - 1]
  console.log({
    clients: count,
    deliveries: size,
    received: samples.length,
    missed: 0,
    replayed: backlog.length,
    medianMs: p(0.5),
    p95Ms: p(0.95),
    maxMs: p(1),
  })
  assert.ok(samples[0] >= 0 && p(1) < 1000, 'Check client/server clock sync and fan-out latency')
} finally {
  clients.forEach((c) => c.ws.terminate())
}
