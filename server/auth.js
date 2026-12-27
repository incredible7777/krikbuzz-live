import { scrypt, timingSafeEqual, randomBytes, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { rateLimit } from 'express-rate-limit'
import { abusive } from './facts.js'

const derive = promisify(scrypt)
const random = () => randomBytes(32).toString('hex')
const digest = (token) => createHash('sha256').update(token).digest('hex')
async function passwordHash(password, salt = random()) {
  const key = await derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  return salt + '.' + key.toString('hex')
}
const normalize = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '')
const valid = (email, password) =>
  email.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
  typeof password === 'string' &&
  password.length >= 8 &&
  password.length <= 160
export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Log in to continue.' })
  next()
}
export async function auth(app, store) {
  const { sql } = store
  const admin = normalize(process.env.ADMIN_EMAIL)
  const pass = process.env.ADMIN_PASSWORD
  if (admin || pass) {
    if (!valid(admin, pass) || pass.length < 12)
      throw Error('Configure an admin email and a password of at least 12 characters.')
    const existing = sql('SELECT role FROM users WHERE email=?').get(admin)
    if (existing?.role === 'fan')
      throw Error('Admin email belongs to a fan. Use an unused email address.')
    if (!existing)
      sql(
        "INSERT OR IGNORE INTO users(name,email,hash,role) VALUES('Match admin',?,?,'admin')",
      ).run(admin, await passwordHash(pass))
  }
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const token = req.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1]
    if (token) {
      req.digest = digest(token)
      req.user = sql(
        'SELECT u.id,u.name,u.email,u.role FROM users u JOIN sessions s ON s.user=u.id WHERE digest=? AND expires>?',
      ).get(req.digest, Date.now())
    }
    next()
  })
  function session(res, id) {
    const user = sql('SELECT id,name,email,role FROM users WHERE id=?').get(id)
    const token = random()
    sql('DELETE FROM sessions WHERE expires<=?').run(Date.now())
    sql('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), id, Date.now() + 604800000)
    res.json({ user, token })
  }
  const limit = rateLimit({
    windowMs: 60000,
    limit: 25,
    message: { error: 'Too many attempts. Please try again in a minute.' },
  })
  app.post('/api/auth/signup', limit, async (req, res) => {
    const { password, name } = req.body ?? {}
    const email = normalize(req.body?.email)
    if (
      !valid(email, password) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 32 ||
      abusive(name) ||
      /[\p{Cc}\p{Cf}]/u.test(name)
    )
      return res
        .status(400)
        .json({ error: 'Use a valid name, email and a password of 8–160 characters.' })
    const result = sql("INSERT OR IGNORE INTO users(name,email,hash,role) VALUES(?,?,?,'fan')").run(
      name.trim(),
      email,
      await passwordHash(password),
    )
    if (!result.changes)
      return res.status(409).json({ error: 'Email already registered. Try logging in.' })
    session(res, result.lastInsertRowid)
  })
  app.post('/api/auth/login', limit, async (req, res) => {
    const { password } = req.body ?? {}
    const email = normalize(req.body?.email)
    const user = sql('SELECT id,hash FROM users WHERE email=?').get(email)
    const hash = await passwordHash(
      typeof password === 'string' ? password.slice(0, 160) : '',
      user?.hash.split('.')[0],
    )
    if (
      !user ||
      !valid(email, password) ||
      !timingSafeEqual(Buffer.from(hash), Buffer.from(user.hash))
    )
      return res.status(401).json({ error: 'Incorrect email or password.' })
    session(res, user.id)
  })
  app.get('/api/auth/me', requireUser, (req, res) => res.json({ user: req.user }))
  app.post('/api/auth/logout', requireUser, (req, res) => {
    sql('DELETE FROM sessions WHERE digest=?').run(req.digest)
    res.sendStatus(204)
  })
}
