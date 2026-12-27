import { useEffect, useRef, useState } from 'react'
import {
  Target,
  Trophy,
  Check,
  MessageCircle,
  Info,
  SendHorizontal,
  Mic,
  MicOff,
  Bot,
  LockKeyhole,
  X,
  LoaderCircle,
} from 'lucide-react'
import { request } from './live'
import { time } from './Match'

export function Avatar({ name }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join('')
    .toUpperCase()
  return (
    <span aria-hidden="true" className={'avatar color' + ((name.charCodeAt(0) + name.length) % 5)}>
      {initials}
    </span>
  )
}
export function Predict({ data, setData, open, account, toast, online }) {
  const { match, picks } = data
  const { next } = match
  const chosen =
    account &&
    picks.find((p) => p.game === next.game && p.innings === next.innings && p.over === next.over)
  const settled = account && picks.find((p) => p.points !== null)
  const [saving, setSaving] = useState(false)
  async function pick(bucket) {
    if (!account) return open('Sign in')
    setSaving(true)
    try {
      const r = await request('/predictions', { ...next, bucket })
      setData((d) => ({ ...d, picks: r.predictions }))
      toast('Prediction locked for over ' + next.over)
    } catch (e) {
      toast(e.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className="predict panel">
      <header>
        <h2>
          <Target /> Predict the over
        </h2>
        <button className="points" onClick={() => open('How to play')} title="Scoring rules">
          <Trophy size={14} /> +10 pts <Info size={14} />
        </button>
      </header>
      <p>
        {chosen ? (
          <>
            <LockKeyhole size={14} /> Locked for {next.innings === 1 ? 'India' : 'Australia'}, over{' '}
            {next.over}
          </>
        ) : (
          <>
            How many runs in <strong>over {next.over}</strong>
            {next.over === 1 ? ' for ' + (next.innings === 1 ? 'India' : 'Australia') : ''}?
          </>
        )}
      </p>
      <div className="choices">
        {['0-5', '6-10', '11+'].map((b) => (
          <button
            aria-label={'Predict ' + b + ' runs'}
            disabled={!online || saving || !!chosen}
            className={chosen?.bucket === b ? 'picked' : ''}
            onClick={() => pick(b)}
            key={b}
          >
            {chosen?.bucket === b && <Check size={16} />}
            {b.replace('-', '–')}
          </button>
        ))}
      </div>
      {settled && (
        <small>
          Over {settled.over} · {settled.runs} runs <strong>+{settled.points} pts</strong>
        </small>
      )}
    </section>
  )
}
const sample = [
  { name: 'Arjun K', text: 'That atmosphere at Wankhede 🔥' },
  { name: 'Priya Shah', text: 'Come on India! 💙' },
  { name: 'Rohan M', text: 'Backing Australia to chase this down 👀' },
]
export function Chat({ messages, account, open, online }) {
  const [draft, setDraft] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const view = useRef(),
    follow = useRef(true)
  useEffect(() => {
    if (follow.current) view.current.scrollTop = view.current.scrollHeight
  }, [messages])
  async function send(e) {
    e.preventDefault()
    if (!account) return open('Sign in')
    if (!draft.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      follow.current = true
      await request('/chat', { text: draft.trim() })
      setDraft('')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel chat">
      <header>
        <h2>
          <MessageCircle /> Fan chat
        </h2>
        <span className="online">
          <i />
          {online ? 'Live' : 'Paused'}
        </span>
      </header>
      <div
        className="messages"
        ref={view}
        onScroll={(e) => {
          const el = e.target
          follow.current = el.scrollTop + el.clientHeight > el.scrollHeight - 45
        }}
        role="log"
        aria-label="Fan chat messages"
      >
        {(messages.length ? messages : sample).map((m) => (
          <div className="message" key={m.id || m.name}>
            <Avatar name={m.name} />
            <div>
              <b>{m.name}</b> <time>{m.at ? time(m.at) : 'Demo'}</time>
              <p>{m.text}</p>
            </div>
          </div>
        ))}
      </div>
      <form onSubmit={send}>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="composer">
          <input
            placeholder="Say something…"
            aria-label="Chat message"
            maxLength={280}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={busy || !online}
          />
          <button
            aria-label="Send message"
            disabled={busy || !online || (!draft.trim() && !!account)}
          >
            {busy ? <LoaderCircle className="spin" /> : <SendHorizontal size={18} />}
          </button>
        </div>
      </form>
    </section>
  )
}
export function Ask({ history, setHistory }) {
  const [q, setQ] = useState(''),
    [busy, setBusy] = useState(false),
    [listening, setListening] = useState(false),
    [error, setError] = useState('')
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition
  const recognizer = useRef(),
    view = useRef()
  useEffect(() => () => recognizer.current?.abort(), [])
  useEffect(() => {
    view.current.scrollTop = view.current.scrollHeight
  }, [history, busy])
  async function ask(question) {
    question = question.trim()
    if (!question || busy) return
    setBusy(true)
    setQ('')
    setError('')
    try {
      const { answer, seq } = await request('/ask', { question })
      setHistory((h) => h.concat({ question, answer, seq }))
    } catch (e) {
      setError(e.message)
      setQ(question)
    } finally {
      setBusy(false)
    }
  }
  function listen() {
    if (listening) return recognizer.current.stop()
    const r = (recognizer.current = new Speech())
    setError('')
    r.lang = 'en-IN'
    r.onstart = () => setListening(true)
    r.onend = () => setListening(false)
    r.onerror = () => setError('Could not hear you. Check microphone access or type a question.')
    r.onresult = (e) => ask(e.results[0][0].transcript)
    r.start()
  }
  return (
    <>
      <p>Ask about this match using the live scorecard.</p>
      <div className="answers" ref={view} aria-live="polite">
        {history.map(({ question, answer, seq }, i) => (
          <div key={i}>
            <p>{question}</p>
            <section>
              <Bot size={20} />
              <div>
                {answer}
                <small>Through delivery #{seq}</small>
              </div>
            </section>
          </div>
        ))}
        {busy && <p>Checking the scorecard…</p>}
      </div>
      <div className="prompts">
        {['Who is the top scorer?', 'What is the run rate?', 'How many runs in the last over?'].map(
          (p) => (
            <button key={p} disabled={busy} onClick={() => ask(p)}>
              {p}
            </button>
          ),
        )}
      </div>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          ask(q)
        }}
      >
        <input
          aria-label="Ask a question"
          placeholder={listening ? 'Listening…' : 'Ask a question…'}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={300}
        />
        {Speech && (
          <button
            className="mic"
            type="button"
            aria-label={listening ? 'Stop listening' : 'Ask by voice'}
            onClick={listen}
          >
            {listening ? <MicOff /> : <Mic />}
          </button>
        )}
        <button aria-label="Ask" disabled={busy || !q.trim()}>
          <SendHorizontal size={18} />
        </button>
      </form>
    </>
  )
}
export function Auth({ signup, open, login }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const body = Object.fromEntries(new FormData(e.target))
    try {
      login(await request('/api/auth/' + (signup ? 'signup' : 'login'), body))
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className="auth">
      <p>Join the chat, predict overs and climb the leaderboard.</p>
      {signup && (
        <label>
          Display name
          <input name="name" required maxLength={32} autoComplete="name" placeholder="Your name" />
        </label>
      )}
      <label>
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
        />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete={signup ? 'new-password' : 'current-password'}
          minLength={8}
          maxLength={160}
          placeholder="At least 8 characters"
          required
        />
      </label>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <button disabled={busy} className="primary">
        {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
      </button>
      <button
        className="switch"
        type="button"
        onClick={() => open(signup ? 'Sign in' : 'Create account')}
      >
        {signup ? 'Already have an account? Sign in' : 'New here? Create account'}
      </button>
    </form>
  )
}
export function Board({ data, account, open }) {
  return (
    <div className="board">
      <p>
        Points across all demo matches.{' '}
        <button onClick={() => open('How to play')}>How to play</button>
      </p>
      {!data.leaderboard.length ? (
        <div className="empty">
          <Trophy />
          No scores yet. Predict an over to take the lead.
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Fan</th>
              <th>Overs</th>
              <th>Points</th>
            </tr>
          </thead>
          <tbody>
            {data.leaderboard.map((u, i) => (
              <tr key={u.id} className={u.id === account?.user.id ? 'me' : ''}>
                <td>#{i + 1}</td>
                <td>{u.name}</td>
                <td>{u.played}</td>
                <td>{u.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button className="primary" onClick={() => open('')}>
        Back to match
      </button>
    </div>
  )
}
export function Modal({ title, close, children }) {
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section>
        <header>
          <h2 id="dialog-title">{title}</h2>
          <button onClick={close} aria-label="Close dialog">
            <X />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  )
}
