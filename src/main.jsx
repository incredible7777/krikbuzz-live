import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Radio,
  Trophy,
  Bot,
  Bell,
  BellRing,
  UserRound,
  LogOut,
  WifiOff,
  LoaderCircle,
} from 'lucide-react'
import { Hero, Play } from './Match'
import { Ask, Auth, Avatar, Board, Chat, Modal, Predict } from './Fans'
import { useLive, request, read, save } from './live'
import './style.css'
import './details.css'

if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(console.warn)

function App() {
  const [account, setAccount] = useState(() => read('account'))
  const [modal, open] = useState(''),
    [message, setMessage] = useState(''),
    [history, setHistory] = useState([])
  const [subscribed, subscribe] = useState(false),
    [busy, setBusy] = useState(false)
  const { data, setData, status, retry } = useLive(account)
  const id = useRef()
  function toast(text) {
    setMessage(text)
    clearTimeout(id.current)
    id.current = setTimeout(() => setMessage(''), 3300)
  }
  function login(value) {
    save('account', value)
    setAccount(value)
    open('')
    setData((d) => (d ? { ...d, picks: [] } : d))
    if (value) toast('Welcome, ' + value.user.name)
  }
  useEffect(() => {
    function expired() {
      login(null)
      toast('Your session expired. Please sign in again.')
    }
    window.addEventListener('expired', expired)
    if (read('account')) request('/api/auth/me').catch(() => {})
    if ('serviceWorker' in navigator && 'PushManager' in window)
      navigator.serviceWorker.ready
        .then((r) => r.pushManager.getSubscription())
        .then((s) => subscribe(!!s))
        .catch(() => {})
    return () => window.removeEventListener('expired', expired)
  }, [])
  useEffect(() => {
    setHistory([])
  }, [data?.match.game])
  async function alerts() {
    if (
      !import.meta.env.PROD ||
      !('PushManager' in window) ||
      !('Notification' in window) ||
      !('serviceWorker' in navigator)
    )
      return toast(
        'Wicket alerts require a supported browser and the production build on localhost or HTTPS.',
      )
    setBusy(true)
    try {
      if ((await Notification.requestPermission()) !== 'granted')
        throw Error('Allow notifications in browser settings to receive alerts.')
      const reg = await navigator.serviceWorker.ready
      const old = await reg.pushManager.getSubscription()
      if (old && subscribed) {
        await request('/api/push', { endpoint: old.endpoint }, 'DELETE')
        await old.unsubscribe()
        subscribe(false)
        toast('Wicket alerts off')
      } else {
        const { key } = await request('/api/push/key')
        const sub =
          old ||
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
        await request('/api/push', sub.toJSON())
        subscribe(true)
        toast('Wicket alerts on')
      }
      open('')
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy(false)
    }
  }
  const online = status === 'Live'
  return (
    <>
      <a className="skip" href="#match">
        Skip to match
      </a>
      <header className="mast">
        <div className="wrap">
          <a className="brand" href="/" aria-label="Krikbuzz home">
            <img src="/logo.svg" alt="" />
            Krikbuzz
          </a>
          <nav aria-label="Main">
            <button
              className="active"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              <Radio /> Match Centre
            </button>
            <button onClick={() => open('Leaderboard')} aria-label="Leaderboard">
              <Trophy />
              <span>Leaderboard</span>
            </button>
            <button
              onClick={() => open('Ask the match')}
              aria-label="Ask the match"
              className="askNav"
            >
              <Bot />
              <span>Ask the match</span>
            </button>
          </nav>
          <div className="actions">
            <button
              className="bell"
              onClick={() => open('Wicket alerts')}
              title="Wicket alerts"
              aria-label="Wicket alerts"
            >
              {subscribed ? <BellRing /> : <Bell />}
            </button>
            {account ? (
              <button
                className="profile"
                onClick={() => open('Your account')}
                aria-label="Your account"
              >
                <Avatar name={account.user.name} />
                <span>{account.user.name}</span>
              </button>
            ) : (
              <button className="primary" onClick={() => open('Sign in')}>
                <UserRound size={17} /> Sign in
              </button>
            )}
          </div>
        </div>
      </header>
      {data ? (
        <main className="wrap" id="match">
          {!online && (
            <div role="status" className="notice">
              <WifiOff size={18} /> {status} · Last saved score{' '}
              <button onClick={retry}>Retry</button>
            </div>
          )}
          <h1 className="sr">India vs Australia live cricket match</h1>
          <Hero match={data.match} status={status} toast={toast} />
          <div className="layout">
            <Play data={data} />
            <aside>
              <Predict {...{ data, setData, open, account, toast, online }} />
              <Chat messages={data.messages} {...{ open, online, account }} />
            </aside>
          </div>
          <footer>
            <span>Krikbuzz Live · Simulated T20</span>
            <span>
              {data.ai === 'rules' ? 'Scorecard mode' : 'AI commentary'} · Match {data.match.game}
            </span>
          </footer>
        </main>
      ) : (
        <main className="empty" role="status">
          {status === 'Connecting' ? (
            <>
              <LoaderCircle className="spin" />
              Loading match…
            </>
          ) : (
            <>
              <WifiOff />
              Can't reach the match. Reconnecting…
              <button className="primary" onClick={retry}>
                Retry
              </button>
            </>
          )}
        </main>
      )}
      {modal && (
        <Modal key={modal} title={modal} close={() => open('')}>
          {['Sign in', 'Create account'].includes(modal) && (
            <Auth signup={modal === 'Create account'} {...{ open, login }} />
          )}
          {modal === 'Your account' && account && (
            <>
              <p>
                {account.user.name} · {account.user.role}
              </p>
              <p>{account.user.email}</p>
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await request('/api/auth/logout', {})
                  } catch {}
                  login(null)
                }}
              >
                <LogOut size={17} /> Sign out
              </button>
            </>
          )}
          {modal === 'Ask the match' && <Ask {...{ history, setHistory }} />}
          {modal === 'Leaderboard' &&
            (data ? <Board {...{ account, data, open }} /> : <p>Waiting for the match…</p>)}
          {modal === 'Wicket alerts' && (
            <>
              <p>
                {subscribed
                  ? 'You’re getting notifications for wickets in the demo match.'
                  : 'Get a browser notification whenever a wicket falls, even if this tab is closed.'}
              </p>
              <button className="primary" disabled={busy} onClick={alerts}>
                {subscribed ? 'Turn off alerts' : 'Enable wicket alerts'}
              </button>
            </>
          )}
          {modal === 'How to play' && (
            <>
              <p>
                Choose a run range before the next over starts. Your first pick is final. Even a
                wide or no-ball locks the over.
              </p>
              <p>
                Score <strong>10 points</strong> for the exact range, <strong>3 points</strong> for
                an adjacent range and 0 otherwise. Incomplete overs are void.
              </p>
              <button className="primary" onClick={() => open('Leaderboard')}>
                View leaderboard
              </button>
            </>
          )}
        </Modal>
      )}
      {message && (
        <div
          className="toast"
          role="status"
          popover="manual"
          ref={(el) => {
            if (el && !el.matches(':popover-open')) el.showPopover?.()
          }}
        >
          {message}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
