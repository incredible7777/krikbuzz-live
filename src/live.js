import { useEffect, useState } from 'react'

const path = '/api/matches/demo'
export function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key))
  } catch {
    return null
  }
}
export function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}
export async function request(url, body, method = body ? 'POST' : 'GET') {
  const token = read('account')?.token
  const r = await fetch(url.startsWith('/api') ? url : path + url, {
    method,
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  }).catch(() => {
    throw Error('Connection lost. Please try again.')
  })
  if (r.status === 204) return null
  const value = await r.json()
  if (r.status === 401 && token) {
    save('account', null)
    window.dispatchEvent(new Event('expired'))
  }
  if (!r.ok) throw Error(value.error || 'Something went wrong.')
  return value
}
export function useLive(account) {
  const [data, setData] = useState(() => read('scorecard'))
  const [status, setStatus] = useState('Connecting')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let done = false,
      ws,
      timer,
      seq = 0,
      retry = 0,
      watchdog
    function later() {
      if (done) return
      setStatus(navigator.onLine ? 'Reconnecting' : 'Offline')
      clearTimeout(timer)
      if (!navigator.onLine) return
      timer = setTimeout(() => (seq ? connect() : start()), Math.min(8000, 500 * 2 ** retry++))
    }
    function refresh() {
      request('')
        .then((fresh) => {
          if (done) return
          setData((d) =>
            d.match.seq === fresh.match.seq
              ? fresh
              : { ...d, leaderboard: fresh.leaderboard, picks: fresh.picks },
          )
        })
        .catch(() => {})
    }
    function connect() {
      if (done) return
      ws = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') +
          location.host +
          '/ws?matchId=demo&since=' +
          seq,
      )
      const socket = ws
      function resetWatchdog() {
        clearTimeout(watchdog)
        watchdog = setTimeout(() => socket.close(), 10500)
      }
      resetWatchdog()
      socket.onclose = (e) => {
        if (done || socket !== ws) return
        clearTimeout(watchdog)
        // Keep the last applied cursor across a long outage. Only a server
        // restored to an older database can make that cursor invalid.
        if (e.code === 1006 && retry > 2) {
          request('/api/matches')
            .then(({ matches }) => {
              if (!done && socket === ws && matches[0].seq < seq) {
                seq = 0
                clearTimeout(timer)
                start()
              }
            })
            .catch(() => {})
        }
        later()
      }
      socket.onmessage = (e) => {
        if (done || socket !== ws) return
        const event = JSON.parse(e.data)
        if (event.type === 'ball') {
          resetWatchdog()
          if (event.seq <= seq) return
          if (event.seq !== seq + 1) {
            socket.close()
            return
          }
          seq = event.seq
          const { match, ...ball } = event
          setData((d) => ({
            ...d,
            match: match ?? d.match,
            balls: (d.balls.at(-1)?.game === ball.game ? d.balls : []).concat(ball),
          }))
        } else if (event.type === 'sync') {
          resetWatchdog()
          setStatus('Live')
          retry = 0
          setData((d) => ({ ...d, match: event.match, messages: event.messages }))
          refresh()
        } else if (event.type === 'commentary') {
          setData((d) => ({
            ...d,
            balls: d.balls.map((b) =>
              b.seq === event.seq
                ? { ...b, commentary: event.commentary, source: event.source }
                : b,
            ),
          }))
        } else if (event.type === 'summary') {
          setData((d) =>
            d.match.game === event.game
              ? {
                  ...d,
                  match: {
                    ...d.match,
                    cards: d.match.cards.map((c, i) =>
                      i + 1 === event.innings
                        ? { ...c, highlights: event.highlights, summarySource: 'ai' }
                        : c,
                    ),
                  },
                }
              : d,
          )
        } else if (event.type === 'chat') {
          setData((d) =>
            d.messages.some((m) => m.id === event.message.id)
              ? d
              : { ...d, messages: d.messages.slice(-59).concat(event.message) },
          )
        } else if (event.type === 'leaderboard') {
          setData((d) => ({ ...d, leaderboard: event.leaderboard }))
          if (account)
            request('/predictions')
              .then((r) => {
                if (!done) setData((d) => ({ ...d, picks: r.predictions }))
              })
              .catch(() => {})
        }
      }
    }
    async function start() {
      try {
        const d = await request('')
        if (done) return
        seq = d.match.seq
        setData(d)
        connect()
      } catch {
        later()
      }
    }
    function resume() {
      clearTimeout(timer)
      if (ws?.readyState === WebSocket.OPEN || ws?.readyState === WebSocket.CONNECTING) return
      if (seq) connect()
      else start()
    }
    function offline() {
      setStatus('Offline')
      clearTimeout(timer)
      ws?.close()
    }
    start()
    window.addEventListener('online', resume)
    window.addEventListener('offline', offline)
    return () => {
      done = true
      clearTimeout(timer)
      clearTimeout(watchdog)
      ws?.close()
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', offline)
    }
  }, [attempt, account])
  useEffect(() => {
    if (data && status === 'Live')
      save('scorecard', { ...data, picks: [], messages: [], leaderboard: [] })
  }, [data, status])
  return { data, setData, status, retry: () => setAttempt((a) => a + 1) }
}
