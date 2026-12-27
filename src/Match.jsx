import { useState, useEffect } from 'react'
import { request } from './live'
import {
  MapPin,
  Share2,
  Activity,
  ChartNoAxesColumn,
  ListOrdered,
  ChevronDown,
  Radio,
  Flag,
} from 'lucide-react'
import india from 'flag-icons/flags/4x3/in.svg'
import australia from 'flag-icons/flags/4x3/au.svg'
const flags = [india, australia]
const surname = (name) => name.split(' ').at(-1)
const decimal = (n) => n.toFixed(2)
const overs = (n) => Math.floor(n / 6) + '.' + (n % 6)
export function time(at) {
  return new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}
function Bat() {
  return (
    <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24" aria-label="Batting">
      <path d="m18.6 1.5 3.9 3.9-1.2 1.3-1-1-4.5 4.5.6.6-.6 2.7-8.9 8.9a1.5 1.5 0 0 1-2.1 0l-3.2-3.2a1.5 1.5 0 0 1 0-2.1l8.9-8.9 2.7-.6.6.6 4.5-4.5-1-1z" />
      <circle cx="19" cy="19" r="3" />
    </svg>
  )
}
function Dot({ value }) {
  const kind = { 4: 'four', 6: 'six', W: 'wicket', Wd: 'extra', Nb: 'extra' }[value] || ''
  return (
    <span
      className={'dot ' + kind + (value == null ? ' pending' : '')}
      aria-label={
        value == null
          ? 'Yet to bowl'
          : value === 'W'
            ? 'Wicket'
            : value === '0'
              ? 'Dot ball'
              : value
      }
    >
      {value === '0' ? '•' : value}
    </span>
  )
}

export function Hero({ match: m, status, toast }) {
  const c = m.cards.at(-1),
    chase = m.innings === 2,
    target = m.cards[0].runs + 1
  const left = 120 - c.legalBalls,
    need = target - c.runs
  const missing = 6 - c.recent.filter((b) => b.legal).length
  const message =
    m.result ||
    (chase
      ? `Australia need ${need} ${need === 1 ? 'run' : 'runs'} from ${left} ${left === 1 ? 'ball' : 'balls'}`
      : c.complete
        ? `Australia need ${target} runs to win`
        : 'India won the toss and elected to bat')
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: document.title, url: location.href })
      else {
        await navigator.clipboard.writeText(location.href)
        toast('Match link copied')
      }
    } catch (err) {
      if (err.name !== 'AbortError') toast('Could not share. Copy the address from your browser.')
    }
  }
  return (
    <section className="hero" aria-label="Match scoreboard">
      <div className="stadium">
        <div className="meta">
          <span className={'live ' + (status === 'Live' ? '' : 'paused')} role="status">
            <i />
            {status}
          </span>
          <span>T20 International</span>
          <b>·</b>
          <span className="venue">
            <MapPin size={15} />
            {m.venue}
          </span>
          <button className="share" onClick={share} title="Share match" aria-label="Share match">
            <Share2 size={17} />
          </button>
        </div>
        <div className="versus">
          {m.teams.map(({ code, name }, i) => {
            const card = m.cards[i],
              active = m.innings === i + 1 && !m.result
            return (
              <div className={'team t' + i + (active ? ' batting' : '')} key={code}>
                <img alt="" src={flags[i]} />
                <div>
                  <h2>
                    {name}
                    {active && <Bat />}
                  </h2>
                  {card ? (
                    <div className="total">
                      <strong key={card.runs + '-' + card.wickets}>
                        {card.runs}
                        <span>/</span>
                        {card.wickets}
                      </strong>{' '}
                      <small>({card.overs})</small>
                    </div>
                  ) : (
                    <div className="waiting">Yet to bat</div>
                  )}
                </div>
              </div>
            )
          })}
          <div className="vs">
            <span>vs</span>
          </div>
        </div>
        <div className="equation" aria-live="polite" aria-atomic="true">
          <span className="sr">
            {c.team} {c.runs} for {c.wickets}, {c.overs} overs.{' '}
          </span>
          {message}
        </div>
      </div>
      <div className="scorestrip">
        <div className="recent">
          <span>This over</span>
          <div className={c.recent.length + missing > 6 ? 'hasExtras' : ''}>
            {c.recent.map((b) => (
              <Dot key={b.seq} value={b.outcome} />
            ))}
            {Array.from({ length: missing }, (_, i) => (
              <Dot key={'empty' + i} />
            ))}
          </div>
          <b>
            {c.overRuns.at(-1) ?? 0} {c.overRuns.at(-1) === 1 ? 'run' : 'runs'}
          </b>
        </div>
        <div className="rates">
          <span title="Current run rate">
            CRR <b>{decimal(c.runRate)}</b>
          </span>
          {chase ? (
            <>
              <span title="Required run rate">
                RRR <b>{m.result ? '–' : decimal((need * 6) / left)}</b>
              </span>
              <span>
                Target <b>{target}</b>
              </span>
            </>
          ) : (
            <span>
              Projected <b>{Math.round(c.runRate * 20)}</b>
            </span>
          )}
        </div>
      </div>
    </section>
  )
}
const tabs = [
  ['Commentary', Activity],
  ['Scorecard', ListOrdered],
  ['Stats', ChartNoAxesColumn],
]
export function Play({ data }) {
  const [tab, setTab] = useState('Commentary')
  const [filter, setFilter] = useState('All balls')
  const [count, setCount] = useState(14)
  const { balls, match } = data
  const feed = balls
    .filter(
      (b) =>
        filter === 'All balls' ||
        (filter === 'Boundaries' && b.runs >= 4) ||
        (filter === 'Wickets' && b.wicket),
    )
    .reverse()
  return (
    <section className="panel play">
      <div className="tabrow">
        {tabs.map(([name, Icon]) => (
          <button
            key={name}
            onClick={() => setTab(name)}
            className={tab === name ? 'active' : ''}
            aria-pressed={tab === name}
          >
            <Icon size={18} />
            {name}
          </button>
        ))}
        {tab === 'Commentary' && (
          <label className="filter">
            <select
              aria-label="Filter commentary"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value)
                setCount(14)
              }}
            >
              <option>All balls</option>
              <option>Boundaries</option>
              <option>Wickets</option>
            </select>
            <ChevronDown size={14} />
          </label>
        )}
      </div>
      {tab === 'Commentary' ? (
        <div className="feed">
          {!feed.length && (
            <div className="empty">
              <Radio />
              Waiting for {filter === 'All balls' ? 'the first delivery' : filter.toLowerCase()}…
            </div>
          )}
          {feed.slice(0, count).map((b) => (
            <article key={b.seq} className="delivery">
              <div className="ballno">
                {b.over - 1}.{b.ball}
              </div>
              <Dot value={b.outcome} />
              <div className="call">
                <h3>
                  {surname(b.bowler)} <span>to</span> {surname(b.batter)}
                  {b.wicket ? (
                    <b className="wicket">WICKET</b>
                  ) : b.runs >= 4 ? (
                    <b className={b.runs === 6 ? 'six' : 'four'}>{b.runs === 6 ? 'SIX' : 'FOUR'}</b>
                  ) : null}
                </h3>
                <p key={b.source}>{b.commentary}</p>
              </div>
              <time>{time(b.at)}</time>
            </article>
          ))}
          {feed.length > count && (
            <button className="more" onClick={() => setCount((n) => n + 20)}>
              Show earlier balls <ChevronDown size={16} />
            </button>
          )}
        </div>
      ) : (
        <Innings key={tab + match.innings + match.game} match={match} tab={tab} />
      )}
    </section>
  )
}
function Innings({ match, tab }) {
  const [side, setSide] = useState(match.innings - 1)
  const c = match.cards[side]
  const bowlers = c.bowlers.filter((b) => b.balls || b.runs)
  return (
    <div className="innings">
      <div className="sideSelect">
        {match.cards.map((k, i) => (
          <button key={k.team} aria-pressed={side === i} onClick={() => setSide(i)}>
            <img src={flags[i]} alt="" />
            {k.team} {k.runs}/{k.wickets}
          </button>
        ))}
      </div>
      {c.highlights && (
        <div className="summary">
          <h3>
            <Flag size={16} />{' '}
            {c.summarySource === 'ai' ? 'AI innings highlights' : 'Innings highlights'}
          </h3>
          {c.highlights.map((h) => (
            <p key={h}>{h}</p>
          ))}
        </div>
      )}
      {tab === 'Scorecard' ? (
        <>
          <table>
            <thead>
              <tr>
                <th>Batter</th>
                <th>R</th>
                <th>B</th>
                <th>4s</th>
                <th>6s</th>
                <th>SR</th>
              </tr>
            </thead>
            <tbody>
              {c.batters.slice(0, c.wickets + 2).map((b, i) => (
                <tr key={b.name}>
                  <td>
                    {b.name}
                    {i === c.striker && !c.complete && <Bat />}
                    <small>{b.out ? 'b ' + surname(b.out) : 'not out'}</small>
                  </td>
                  <td>{b.runs}</td>
                  <td>{b.balls}</td>
                  <td>{b.fours}</td>
                  <td>{b.sixes}</td>
                  <td>{b.balls ? decimal((b.runs * 100) / b.balls) : '–'}</td>
                </tr>
              ))}
              <tr>
                <td>Extras</td>
                <td colSpan="5">{c.extras}</td>
              </tr>
              <tr>
                <td>Total</td>
                <td colSpan="5">
                  {c.runs}/{c.wickets} ({c.overs})
                </td>
              </tr>
            </tbody>
          </table>
          <table>
            <thead>
              <tr>
                <th>Bowler</th>
                <th>O</th>
                <th>R</th>
                <th>W</th>
                <th>Econ</th>
              </tr>
            </thead>
            <tbody>
              {bowlers.map((b) => (
                <tr key={b.name}>
                  <td>{b.name}</td>
                  <td>{overs(b.balls)}</td>
                  <td>{b.runs}</td>
                  <td>{b.wickets}</td>
                  <td>{b.balls ? decimal((b.runs * 6) / b.balls) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <>
          <h3>Runs per over</h3>
          <div className="chart">
            {Array.from({ length: 20 }, (_, i) => (
              <div key={i}>
                <b
                  style={{
                    height: ((c.overRuns[i] ?? 0) * 80) / Math.max(...c.overRuns, 10) + '%',
                  }}
                >
                  <span>{c.overRuns[i]}</span>
                </b>
                <small>{i + 1}</small>
              </div>
            ))}
          </div>
          <h3>Top scorers</h3>
          {c.batters
            .slice()
            .sort((a, b) => b.runs - a.runs)
            .filter((b) => b.balls)
            .slice(0, 5)
            .map((b) => (
              <div className="stat" key={b.name}>
                {b.name}
                <strong>
                  {b.runs} <small>({b.balls})</small>
                </strong>
              </div>
            ))}
          <h3>Bowling figures</h3>
          {bowlers
            .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
            .map((b) => (
              <div className="stat" key={b.name}>
                {b.name}
                <strong>
                  {b.wickets}/{b.runs}
                </strong>
              </div>
            ))}
          <Archive game={match.game} />
        </>
      )}
    </div>
  )
}
function Archive({ game }) {
  const [history, setHistory] = useState([])
  useEffect(() => {
    request('/summaries')
      .then((r) => setHistory(r.summaries.filter((s) => s.game < game).slice(0, 2)))
      .catch(() => {})
  }, [game])
  if (!history.length) return null
  return (
    <details className="summary">
      <summary>{history[0].result || 'Previous match highlights'}</summary>
      {history.map((s) => (
        <section key={s.innings}>
          <h3>{s.score}</h3>
          {s.highlights.map((h) => (
            <p key={h}>{h}</p>
          ))}
        </section>
      ))}
    </details>
  )
}
