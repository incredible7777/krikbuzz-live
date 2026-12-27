import * as webpush from 'web-push'

export function notifications(app, store, limit) {
  const { sql } = store
  const keys = store.tx(() => {
    let pair = store.get('vapid')
    if (!pair) {
      pair = webpush.generateVAPIDKeys()
      store.put('vapid', pair)
    }
    return pair
  })
  const details = { subject: process.env.VAPID_SUBJECT || 'mailto:admin@example.com', ...keys }
  app.get('/api/push/key', (_, res) => res.json({ key: keys.publicKey }))
  app.post('/api/push', limit, (req, res) => {
    const { endpoint, keys } = req.body ?? {}
    let url
    try {
      url = new URL(endpoint)
    } catch {}
    const host =
      /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/
    if (
      !url ||
      url.protocol !== 'https:' ||
      url.port ||
      url.username ||
      url.password ||
      !host.test(url.hostname) ||
      !keys ||
      !/^[\w-]{87}$/.test(keys.p256dh) ||
      !/^[\w-]{22}$/.test(keys.auth)
    )
      return res.status(400).json({ error: 'Unsupported push subscription.' })
    sql('INSERT OR REPLACE INTO push VALUES(?,?)').run(endpoint, JSON.stringify({ endpoint, keys }))
    res.sendStatus(204)
  })
  app.delete('/api/push', limit, (req, res) => {
    if (typeof req.body?.endpoint === 'string')
      sql('DELETE FROM push WHERE endpoint=?').run(req.body.endpoint)
    res.sendStatus(204)
  })
  return async (ball) => {
    const text = JSON.stringify({
      title: 'Wicket! ' + ball.score.team + ' ' + ball.score.runs + '/' + ball.score.wickets,
      body: ball.commentary,
    })
    const subs = sql('SELECT * FROM push').all()
    for (let i = 0; i < subs.length; i += 10)
      await Promise.all(
        subs.slice(i, i + 10).map(async (s) => {
          try {
            await webpush.sendNotification(JSON.parse(s.subscription), text, {
              vapidDetails: details,
              TTL: 60,
              timeout: 5000,
            })
          } catch (e) {
            if ([404, 410].includes(e.statusCode))
              sql('DELETE FROM push WHERE endpoint=?').run(s.endpoint)
          }
        }),
      )
  }
}
