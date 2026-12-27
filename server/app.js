import { createServer } from 'node:http'
import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { auth, requireUser } from './auth.js'
import { createAI } from './ai.js'
import { openStore } from './store.js'
import { cursor, createHub } from './hub.js'
import { notifications } from './push.js'
import { snapshot, buckets } from './game.js'

export async function createApp({
  database = process.env.DB_PATH,
  seed = true,
  simulate = true,
  disableAI = false,
  redisUrl = process.env.REDIS_URL,
  dev = false,
} = {}) {
  const store = openStore(database, seed)
  const ai = await createAI({ disabled: disableAI })
  const app = express(),
    server = createServer(app)
  const hub = await createHub(server, store, redisUrl)
  if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS))
  app.use(
    helmet({
      contentSecurityPolicy: dev
        ? false
        : {
            directives: {
              'connect-src': ["'self'", 'ws:', 'wss:'],
              'upgrade-insecure-requests': null,
            },
          },
      strictTransportSecurity: false,
    }),
  )
  app.use(express.json({ limit: '8kb' }))
  app.get('/api/health', (req, res) => res.json({ status: 'ok' }))
  await auth(app, store)
  const limit = rateLimit({
    limit: 45,
    windowMs: 60000,
    message: { error: 'Please try again in a minute.' },
  })
  const notify = notifications(app, store, limit)
  const { publish } = hub
  let closed = false
  async function comment(ball) {
    const commentary = await ai.comment(ball)
    if (!commentary || closed) return
    store.sql("UPDATE balls SET commentary=?,source='ai' WHERE seq=?").run(commentary, ball.seq)
    publish({ type: 'commentary', seq: ball.seq, commentary, source: 'ai' })
  }
  async function summarize(match) {
    const highlights = await ai.summary(match.cards.at(-1))
    if (!highlights || closed) return
    store.tx(() => {
      store.saveSummary(match, { ...match.cards.at(-1), highlights, summarySource: 'ai' })
      const current = store.current()
      if (current.game !== match.game) return
      const card = current.cards[match.innings - 1]
      card.highlights = highlights
      card.summarySource = 'ai'
      store.put('demo', current)
      publish({ type: 'summary', game: match.game, innings: match.innings, highlights })
    })
  }
  function tick(outcome, interval) {
    const change = store.advance(outcome, interval)
    if (!change) return
    const { ball, match } = change
    publish({ ...ball, match: snapshot(match) })
    if (ball.overEnd || ball.inningsEnd)
      publish({ type: 'leaderboard', leaderboard: store.board() })
    // No model or network task is on the scoring path.
    setImmediate(() => {
      if (closed) return
      comment(ball).catch(console.error)
      if (ball.inningsEnd) summarize(match).catch(console.error)
      if (ball.wicket) notify(ball).catch(console.error)
    })
    return ball
  }
  const timer =
    simulate &&
    setInterval(() => {
      try {
        if (Date.now() - (store.get('lastTick') ?? 0) >= 2500) tick(undefined, 2500)
      } catch (e) {
        console.error('Simulator:', e.message)
      }
    }, 150)
  app.get('/api/matches', (_, res) => res.json({ matches: [snapshot(store.current())] }))
  const match = express.Router()
  app.use('/api/matches/demo', match)
  match.get('/', (req, res) => {
    const current = store.current()
    res.json({
      match: snapshot(current),
      balls: store.since(0, -1, current.game).filter((b) => b.seq <= current.seq),
      messages: store.messages(),
      leaderboard: store.board(),
      picks: store.picks(req.user?.id),
      ai: ai.mode,
    })
  })
  match.get('/balls', (req, res) => {
    const seq = cursor(req.query.since ?? '0')
    if (seq === null)
      return res.status(400).json({ error: 'since must be a non-negative integer.' })
    // Hold a fixed high-water mark and stream bounded pages to slow readers.
    const end = store.current().seq
    let last = seq
    res.type('json').write('{"balls":[')
    function page() {
      if (res.destroyed) return
      const entries = store.since(last, 256).filter((b) => b.seq <= end)
      if (entries.length) {
        const ready = res.write((last === seq ? '' : ',') + JSON.stringify(entries).slice(1, -1))
        last = entries.at(-1).seq
        if (last < end) {
          if (ready) setImmediate(page)
          else res.once('drain', page)
          return
        }
      }
      res.end(']}')
    }
    page()
  })
  match.post('/simulate', requireUser, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' })
    const outcome = req.body?.outcome
    if (outcome !== undefined && ![0, 1, 2, 3, 4, 6, 'W', 'Wd', 'Nb'].includes(outcome))
      return res.status(400).json({ error: 'Invalid delivery.' })
    res.json({ ball: tick(outcome) })
  })
  match.get('/predictions', requireUser, (req, res) =>
    res.json({ predictions: store.picks(req.user.id) }),
  )
  match.post('/predictions', requireUser, (req, res) => {
    const { innings, over, bucket } = req.body ?? {}
    if (
      ![1, 2].includes(innings) ||
      !Number.isInteger(over) ||
      over < 1 ||
      over > 20 ||
      !buckets.includes(bucket)
    )
      return res.status(400).json({ error: 'Invalid innings, over or bucket.' })
    const error = store.predict(req.user.id, req.body)
    if (error) return res.status(409).json({ error })
    res.status(201).json({ predictions: store.picks(req.user.id) })
  })
  match.get('/leaderboard', (_, res) => res.json({ leaderboard: store.board() }))
  match.get('/summaries', (_, res) => {
    const rows = store.sql('SELECT * FROM summaries ORDER BY game DESC,innings DESC LIMIT 10').all()
    res.json({ summaries: rows.map((row) => ({ ...row, highlights: JSON.parse(row.highlights) })) })
  })
  match.get('/chat', (_, res) => res.json({ messages: store.messages() }))
  match.post('/chat', requireUser, async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : ''
    if (!text || text.length > 280) return res.status(400).json({ error: 'Use 1–280 characters.' })
    const throttle = () => res.status(429).json({ error: 'Only 5 messages every 10 seconds.' })
    if (store.limited(req.user.id, Date.now())) return throttle()
    if (!(await ai.moderate(text)))
      return res.status(422).json({ error: 'Please keep chat respectful. Message blocked.' })
    const message = store.post(req.user, text)
    if (!message) return throttle()
    publish({ type: 'chat', message })
    res.status(201).json({ message })
  })
  match.post('/ask', limit, async (req, res) => {
    const q = typeof req.body?.question === 'string' ? req.body.question.trim() : ''
    if (!q || q.length > 300)
      return res.status(400).json({ error: 'Ask a question in 300 characters or less.' })
    const m = store.current()
    res.json({ answer: await ai.answer(m, q), seq: m.seq })
  })
  app.use('/api', (_, res) => res.status(404).json({ error: 'Match or endpoint not found.' }))
  if (dev) {
    const { createServer: viteServer } = await import('vite')
    const vite = await viteServer({
      server: { middlewareMode: true, hmr: { server, path: '/vite-hmr' } },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else app.use(express.static('dist'))
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (!err.status) console.error(err)
    res
      .status(err.status || 500)
      .json({ error: err.status ? 'Invalid request.' : 'Please try again shortly.' })
  })
  return {
    server,
    store,
    tick,
    hub,
    close: () => {
      closed = true
      clearInterval(timer)
      hub.close()
      server.close()
      store.close()
    },
  }
}
