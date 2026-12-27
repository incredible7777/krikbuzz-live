import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, existsSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { deliver, newGame, points, predictionWindow, randomOutcome } from './game.js'
import { lines, highlights } from './facts.js'
const archiveURL = new URL('./seed.json', import.meta.url)
const archive = existsSync(archiveURL) ? JSON.parse(readFileSync(archiveURL, 'utf8')) : null

export function openStore(file = 'data/live.db', seed = true) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
  PRAGMA busy_timeout=3000;
  PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('fan','admin')));
  CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY,user INTEGER REFERENCES users(id),expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS state(id TEXT PRIMARY KEY,data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY,game INTEGER,delivery TEXT NOT NULL,commentary TEXT NOT NULL,source TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS game_history ON balls(game,seq);
  CREATE TABLE IF NOT EXISTS predictions(user INTEGER REFERENCES users(id),game INTEGER,innings INTEGER,over INTEGER,bucket TEXT NOT NULL,points INTEGER,runs INTEGER, PRIMARY KEY(game,innings,over,user));
  CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY,user INTEGER REFERENCES users(id),text TEXT,at INTEGER);
  CREATE INDEX IF NOT EXISTS chat_rate ON chat(user,at);
  CREATE TABLE IF NOT EXISTS push(endpoint TEXT PRIMARY KEY,subscription TEXT);
  CREATE TABLE IF NOT EXISTS summaries(game INTEGER,innings INTEGER,score TEXT,highlights TEXT,source TEXT,result TEXT,PRIMARY KEY(game,innings));
 `)
  const sql = (query) => db.prepare(query)
  function tx(work) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const get = (key) => JSON.parse(sql('SELECT data FROM state WHERE id=?').get(key)?.data ?? 'null')
  const put = (key, data) =>
    sql('INSERT OR REPLACE INTO state VALUES(?,?)').run(key, JSON.stringify(data))
  const current = () => get('demo')
  const board = () =>
    sql(`SELECT u.id,u.name,sum(p.points) points,count(*) played,sum(p.points=10) correct
 FROM predictions p JOIN users u ON u.id=p.user WHERE p.points IS NOT NULL GROUP BY u.id
 ORDER BY points DESC,correct DESC,u.id LIMIT 100`).all()
  function predict(user, { game, innings, over, bucket }) {
    return tx(() => {
      const next = predictionWindow(current())
      if ((game != null && game !== next.game) || next.innings !== innings || next.over !== over)
        return 'That over is locked. Pick the next open over.'
      const inserted = sql(
        'INSERT OR IGNORE INTO predictions(user,game,innings,over,bucket) VALUES(?,?,?,?,?)',
      ).run(user, next.game, innings, over, bucket)
      return inserted.changes ? null : 'You already predicted this over.'
    })
  }
  const picks = (user) =>
    user
      ? sql(
          'SELECT game,innings,over,bucket,points,runs FROM predictions WHERE user=? ORDER BY game DESC,innings DESC,over DESC LIMIT 45',
        ).all(user)
      : []
  function saveSummary(match, card) {
    sql('INSERT OR REPLACE INTO summaries VALUES(?,?,?,?,?,?)').run(
      match.game,
      match.innings,
      card.team + ' ' + card.runs + '/' + card.wickets,
      JSON.stringify(card.highlights),
      card.summarySource ?? 'rules',
      match.result,
    )
  }
  function add(match, outcome, at, precomputed = false) {
    const b = deliver(match, outcome, at)
    const options = lines(b)
    const cached = precomputed && archive?.comments[b.seq - 1]
    const source = options.includes(cached) ? 'ai' : 'rules'
    const commentary = source === 'ai' ? cached : options[b.seq % options.length]
    sql('INSERT INTO balls VALUES(?,?,?,?,?)').run(
      b.seq,
      b.game,
      JSON.stringify(b),
      commentary,
      source,
    )
    if (b.overEnd) {
      const params = [b.game, b.innings, b.over]
      const guesses = sql(
        'SELECT user,bucket FROM predictions WHERE game=? AND innings=? AND over=? AND points IS NULL',
      ).all(...params)
      const update = sql(
        'UPDATE predictions SET points=?,runs=? WHERE game=? AND innings=? AND over=? AND user=?',
      )
      for (const guess of guesses)
        update.run(points(guess.bucket, b.overRuns), b.overRuns, ...params, guess.user)
    }
    if (b.inningsEnd) {
      const card = match.cards.at(-1)
      card.highlights = highlights(card)
      if (
        precomputed &&
        archive?.summary?.length === 3 &&
        card.highlights.every((h) => archive.summary.includes(h))
      ) {
        card.highlights = archive.summary
        card.summarySource = 'ai'
      }
      saveSummary(match, card)
      // A chase can finish before an upcoming over. Unplayed and partial overs are void.
      sql('DELETE FROM predictions WHERE game=? AND innings=? AND points IS NULL').run(
        b.game,
        b.innings,
      )
    }
    return { ...b, commentary, source }
  }
  tx(() => {
    if (current()) return
    const m = newGame()
    if (seed) {
      // Open a fresh install with a reproducible chase rather than an empty scorecard.
      let x = 31
      const outcomes = []
      const preview = newGame()
      while (preview.innings === 1 || preview.cards.at(-1).legalBalls < 45) {
        x = (x * 16807) % 2147483647
        const outcome = randomOutcome(x / 2147483647)
        outcomes.push(outcome)
        deliver(preview, outcome)
        if (preview.result) break
      }
      const now = Date.now()
      outcomes.forEach((outcome, i) =>
        add(m, outcome, now - (outcomes.length - 1 - i) * 2600, true),
      )
    }
    put('demo', m)
  })
  function advance(outcome, interval = 0) {
    return tx(() => {
      const match = current(),
        now = Date.now()
      if (interval && now - (get('lastTick') ?? 0) < interval) return
      const ball = add(match, outcome, now)
      put('demo', match)
      put('lastTick', now)
      return { ball, match }
    })
  }
  function since(seq, limit = -1, game = 0) {
    const query =
      'SELECT delivery,commentary,source FROM balls WHERE seq>? ' +
      (game ? 'AND game=? ' : '') +
      'ORDER BY seq LIMIT ?'
    return sql(query)
      .all(seq, ...(game ? [game] : []), limit)
      .map(({ delivery, commentary, source }) => ({ ...JSON.parse(delivery), commentary, source }))
  }
  const messages = () =>
    sql(
      `SELECT chat.id,users.name,chat.user,chat.at,chat.text FROM chat JOIN users ON users.id=chat.user ORDER BY chat.id DESC LIMIT 60`,
    )
      .all()
      .reverse()
  const limited = (user, now) =>
    sql('SELECT COUNT(*) n FROM chat WHERE user=? AND at>?').get(user, now - 10000).n >= 5
  function post(user, text) {
    return tx(() => {
      const at = Date.now()
      if (limited(user.id, at)) return null
      const { lastInsertRowid: id } = sql('INSERT INTO chat(user,text,at) VALUES(?,?,?)').run(
        user.id,
        text,
        at,
      )
      return { id, user: user.id, name: user.name, text, at }
    })
  }
  return {
    sql,
    tx,
    get,
    put,
    current,
    board,
    predict,
    picks,
    advance,
    since,
    messages,
    limited,
    post,
    saveSummary,
    close: () => db.close(),
  }
}
