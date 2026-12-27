import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import WebSocket from 'ws'
import { createApp } from '../server/app.js'

test('HTTP contract, roles, live chat, predictions, moderation, replay and scoring', async (t) => {
  process.env.ADMIN_EMAIL = 'admin@demo.test'
  process.env.ADMIN_PASSWORD = 'test-only-secret'
  const app = await createApp({
    database: ':memory:',
    seed: false,
    simulate: false,
    disableAI: true,
    redisUrl: '',
  })
  t.after(() => app.close())
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const base = 'http://127.0.0.1:' + app.server.address().port
  const route = '/api/matches/demo'
  async function call(path, expected = 200, body, token) {
    const res = await fetch(base + (path.startsWith('/api') ? path : route + path), {
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        ...(token && { authorization: 'Bearer ' + token }),
      },
    })
    const text = await res.text()
    assert.equal(res.status, expected, path + ' ' + text.slice(0, 140))
    return text ? JSON.parse(text) : null
  }
  assert.deepEqual(await call('/api/health'), { status: 'ok' })
  const info = {
    name: 'Local Fan',
    email: 'fan@demo.test',
    password: 'correct-horse',
    role: 'admin',
  }
  const { user, token } = await call('/api/auth/signup', 200, info)
  assert.equal(user.role, 'fan')
  assert.ok(!user.hash)
  await call('/api/auth/signup', 409, info)
  await call('/api/auth/login', 401, { ...info, password: 'different-pw' })
  const logged = await call('/api/auth/login', 200, info)
  assert.equal(logged.user.id, user.id)
  const admin = await call('/api/auth/login', 200, {
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  })
  await call('/simulate', 401, {})
  await call('/simulate', 403, {}, token)
  await call('/api/matches/missing/balls', 404)
  await call('/balls?since=-1', 400)
  assert.equal((await call('/api/matches')).matches[0].id, 'demo')
  const guess = { innings: 1, over: 1, bucket: '6-10' }
  await call('/predictions', 401, guess)
  await call('/predictions', 400, { ...guess, bucket: '*' }, token)
  await call('/predictions', 201, guess, token)
  await call('/predictions', 409, guess, token)
  const send = (outcome) => call('/simulate', 200, { outcome }, admin.token)
  await send('Wd')
  await call('/predictions', 409, guess, admin.token)
  for (const n of [4, 0, 0, 0, 0, 1]) await send(n)
  assert.equal((await call('/leaderboard')).leaderboard[0].points, 10)
  assert.equal((await call('/predictions', 200, undefined, token)).predictions[0].runs, 6)
  const reply = await call('/ask', 200, { question: 'Who is the top scorer?' })
  assert.match(reply.answer, /Rohit Sharma.*5 runs/)
  assert.match((await call('/ask', 200, { question: 'Who will win?' })).answer, /can't answer/)
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?matchId=demo&since=4')
  t.after(() => ws.terminate())
  const events = []
  ws.on('message', (raw) => {
    const event = JSON.parse(raw)
    events.push(event)
    ws.emit('type:' + event.type)
  })
  const wait = (type) => once(ws, 'type:' + type, { signal: AbortSignal.timeout(3000) })
  await wait('sync')
  assert.deepEqual(
    events.slice(0, 3).map((e) => e.seq),
    [5, 6, 7],
  )
  const live = wait('ball')
  await send(6)
  await live
  assert.equal(events.at(-1).seq, 8)
  assert.deepEqual(
    (await call('/balls?since=4')).balls.map((e) => e.seq),
    [5, 6, 7, 8],
  )
  await call('/chat', 422, { text: 'You idiot' }, token)
  const chat = wait('chat')
  for (let i = 0; i < 5; i++) await call('/chat', 201, { text: 'Hello ' + i }, token)
  await chat
  await call('/chat', 429, { text: 'sixth' }, token)
  assert.equal((await call('/chat')).messages.length, 5)
  assert.equal(events.filter((e) => e.type === 'chat').length, 5)
  await call('/api/auth/logout', 204, {}, token)
  await call('/chat', 401, { text: 'Logged out' }, token)
})
