import { WebSocketServer, WebSocket } from 'ws'
import { randomUUID } from 'node:crypto'
import { snapshot } from './game.js'

export function cursor(str) {
  if (typeof str !== 'string' || !/^\d+$/.test(str) || !Number.isSafeInteger(Number(str)))
    return null
  return Number(str)
}
export async function createHub(server, store, redisUrl) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })
  const origin = randomUUID(),
    channel = 'krikbuzz:demo'
  const sockets = wss.clients
  let pub, sub
  function pump(ws) {
    if (ws.readyState !== WebSocket.OPEN) return
    if (ws.bufferedAmount > 512 * 1024) {
      setTimeout(() => pump(ws), 20).unref()
      return
    }
    const chunk = store.since(ws.seq, 128)
    for (const b of chunk) {
      ws.send(JSON.stringify(b))
      ws.seq = b.seq
    }
    if (chunk.length === 128) {
      setImmediate(() => pump(ws))
      return
    }
    const match = store.current()
    if (ws.seq < match.seq) {
      setImmediate(() => pump(ws))
      return
    }
    ws.send(JSON.stringify({ type: 'sync', match: snapshot(match), messages: store.messages() }))
    ws.replaying = false
  }
  function broadcast(event) {
    const payload = JSON.stringify(event)
    for (const ws of sockets) {
      if (ws.readyState !== WebSocket.OPEN || ws.replaying) continue
      if (ws.bufferedAmount > 1024 * 1024) {
        ws.close(1013, 'Reconnect to replay')
        continue
      }
      if (event.type === 'ball') {
        if (event.seq <= ws.seq) continue
        if (ws.seq + 1 !== event.seq) {
          ws.replaying = true
          pump(ws)
          continue
        }
        ws.seq = event.seq
      }
      ws.send(payload)
    }
  }
  if (redisUrl) {
    const { createClient } = await import('redis')
    pub = createClient({ url: redisUrl, disableOfflineQueue: true })
    sub = pub.duplicate()
    for (const client of [pub, sub]) client.on('error', (e) => console.warn('Redis:', e.message))
    await Promise.all([pub.connect(), sub.connect()])
    await sub.subscribe(channel, (raw) => {
      const packet = JSON.parse(raw)
      if (packet.origin !== origin) broadcast(packet.event)
    })
  }
  function publish(event) {
    broadcast(event)
    if (pub?.isReady)
      pub.publish(channel, JSON.stringify({ origin, event })).catch((e) => console.warn(e.message))
  }
  server.on('upgrade', (req, socket, head) => {
    let url
    try {
      url = new URL(req.url, 'http://local')
    } catch {
      socket.destroy()
      return
    }
    if (url.pathname !== '/ws') {
      if (!process.argv.includes('--dev')) socket.destroy()
      return
    }
    const latest = store.current().seq
    const since = cursor(url.searchParams.get('since') ?? String(latest))
    if (url.searchParams.get('matchId') !== 'demo' || since === null || since > latest) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.seq = since
      ws.replaying = true
      ws.alive = true
      ws.on('error', () => ws.terminate())
      ws.on('pong', () => {
        ws.alive = true
      })
      pump(ws)
    })
  })
  const timer = setInterval(() => {
    for (const ws of sockets) {
      if (!ws.alive) ws.terminate()
      else {
        ws.alive = false
        ws.ping()
      }
    }
  }, 15000)
  // If a pub/sub message is lost, recover from the shared log.
  const repair =
    redisUrl &&
    setInterval(() => {
      const high = store.current().seq
      for (const ws of sockets)
        if (!ws.replaying && ws.seq < high) {
          ws.replaying = true
          pump(ws)
        }
    }, 400)
  return {
    publish,
    close() {
      clearInterval(timer)
      clearInterval(repair)
      for (const ws of sockets) ws.terminate()
      wss.close()
      pub?.destroy()
      sub?.destroy()
    },
  }
}
