import WebSocket from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'

const url = (process.env.BASE_URL || 'http://127.0.0.1:3210').replace(/\/$/, '')
const count = Number(process.env.CLIENTS || 50)
const size = Number(process.env.BALLS || 6)
const base = url + '/api/matches/demo'

// HTTP Date is rounded down to a whole second. For a response stamped D,
// server time at response generation is in [D,D+1000), while the local
// timestamp is between request start and response arrival. Intersect all
// these intervals and apply the conservative upper bound to the 1 s test.
async function clockRange() {
  if (['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
    return { low: 0, high: 0 }
  }
  let low = -Infinity
  let high = Infinity
  for (let i = 0; i < 16; i++) {
    const sent = Date.now()
    const response = await fetch(url + '/api/health', {
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    })
    const received = Date.now()
    const time = Date.parse(response.headers.get('date'))
    assert.equal((await response.json()).status, 'ok')
    assert.ok(Number.isFinite(time), 'Missing HTTP Date header')
    low = Math.max(low, time - received)
    high = Math.min(high, time + 1000 - sent)
  }
  assert.ok(low <= high, 'Inconsistent clock samples')
  return { low, high }
}
const offset = await clockRange()
const {
  matches: [{ seq: cursor }],
} = await (await fetch(url + '/api/matches')).json()
const open = (seq) => new WebSocket(url.replace(/^http/, 'ws') + '/ws?matchId=demo&since=' + seq)
const clients = Array.from({ length: count }, () => ({
  ws: open(cursor),
  seqs: [],
  latest: cursor,
}))
const samples = []
const deadline = AbortSignal.timeout(35000)
let start = Infinity
try {
  await Promise.all(
    clients.map(async (client) => {
      client.ws.on('message', (raw) => {
        const ball = JSON.parse(raw)
        if (ball.type === 'sync') client.ws.emit('synced')
        if (ball.type !== 'ball') return
        assert.equal(ball.seq, client.latest + 1, 'Non-contiguous delivery')
        client.latest = ball.seq
        if (ball.seq > start && client.seqs.length < size) {
          samples.push(Date.now() - ball.at)
          client.seqs.push(ball.seq)
        }
      })
      await once(client.ws, 'synced', { signal: deadline })
    }),
  )
  start = Math.max(...clients.map((c) => c.latest))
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
  const p = (n) =>
    Math.round(samples[Math.ceil(n * samples.length) - 1] + (offset.low + offset.high) / 2)
  const maxUpperBoundMs = samples.at(-1) + offset.high
  console.log({
    clients: count,
    deliveries: size,
    received: samples.length,
    missed: 0,
    replayed: backlog.length,
    medianMs: p(0.5),
    p95Ms: p(0.95),
    maxMs: p(1),
    clockOffsetRangeMs: offset,
    maxUpperBoundMs,
  })
  assert.ok(
    samples[0] + offset.high >= 0 && maxUpperBoundMs < 1000,
    'Could not establish sub-second latency',
  )
} finally {
  clients.forEach((c) => c.ws.terminate())
}
