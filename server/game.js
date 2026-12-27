export const teams = [
  {
    name: 'India',
    code: 'IND',
    players: [
      'Rohit Sharma',
      'Shubman Gill',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Mohammed Siraj',
    ],
  },
  {
    name: 'Australia',
    code: 'AUS',
    players: [
      'Travis Head',
      'Mitchell Marsh',
      'Steve Smith',
      'Glenn Maxwell',
      'Josh Inglis',
      'Tim David',
      'Marcus Stoinis',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
  },
]
export const buckets = ['0-5', '6-10', '11+']
export function points(bucket, runs) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2
  return [10, 3, 0][Math.abs(buckets.indexOf(bucket) - actual)]
}
export function overs(n) {
  return Math.floor(n / 6) + '.' + (n % 6)
}
export function rate(runs, balls) {
  return balls ? Number(((runs * 6) / balls).toFixed(2)) : 0
}
export function newGame(game = 1, seq = 0) {
  return {
    id: 'demo',
    game,
    seq,
    innings: 1,
    teams: teams.map(({ name, code }) => ({ name, code })),
    venue: 'Wankhede Stadium, Mumbai',
    format: 'T20',
    cards: [newCard(0)],
    result: null,
  }
}
function newCard(side) {
  return {
    team: teams[side].code,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    runRate: 0,
    overs: '0.0',
    striker: 0,
    partner: 1,
    freeHit: false,
    complete: false,
    batters: teams[side].players.map((name) => ({
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: null,
    })),
    bowlers: teams[1 - side].players
      .slice(6)
      .reverse()
      .map((name) => ({ name, balls: 0, runs: 0, wickets: 0 })),
    overRuns: [],
    recent: [],
  }
}
export function predictionWindow(match) {
  const c = match.cards.at(-1)
  const over = c.complete
    ? 21
    : Math.floor(c.legalBalls / 6) +
      1 +
      Number(c.legalBalls % 6 !== 0 || c.recent.some((b) => b.over === c.legalBalls / 6 + 1))
  if (over <= 20) return { game: match.game, innings: match.innings, over }
  return match.innings === 1
    ? { game: match.game, innings: 2, over: 1 }
    : { game: match.game + 1, innings: 1, over: 1 }
}
export function snapshot(m) {
  const { runs, wickets, legalBalls, runRate, overs, team } = m.cards.at(-1)
  return {
    ...m,
    score: { runs, wickets, legalBalls, runRate, overs, team },
    next: predictionWindow(m),
  }
}
export function randomOutcome(r = Math.random()) {
  return r < 0.027
    ? 'Wd'
    : r < 0.04
      ? 'Nb'
      : r < 0.09
        ? 'W'
        : r < 0.39
          ? 0
          : r < 0.73
            ? 1
            : r < 0.82
              ? 2
              : r < 0.83
                ? 3
                : r < 0.94
                  ? 4
                  : 6
}
// Simulated placement is part of the delivery record, so the language model
// never has to infer a shot or direction from a run count.
function shot(outcome, seq) {
  const plays = {
    0: [
      'defends back to the bowler',
      'cuts straight to point',
      'blocks from the crease',
      'pushes firmly to cover',
      'taps it to mid-on',
    ],
    1: [
      'turns it to square leg',
      'pushes into the covers',
      'nudges it to fine leg',
      'drives to long-on',
      'tucks it off the hip',
    ],
    2: [
      'works it into the gap',
      'cuts behind point',
      'clips it to deep midwicket',
      'drives through cover',
    ],
    3: ['drives into the gap'],
    4: [
      'sweeps to the rope',
      'drives through the covers',
      'cuts past point',
      'pulls through midwicket',
      'glances down to fine leg',
    ],
    6: [
      'launches it over long-on',
      'pulls over square leg',
      'lofts it straight back',
      'clears the ropes at midwicket',
    ],
  }
  const possible = plays[outcome]
  return possible?.[seq % possible.length] ?? null
}
export function deliver(m, outcome = randomOutcome(), at = Date.now()) {
  if (m.result) Object.assign(m, newGame(m.game + 1, m.seq))
  if (m.cards.at(-1).complete) {
    m.innings = 2
    m.cards.push(newCard(1))
  }
  const c = m.cards.at(-1)
  const over = 1 + Math.floor(c.legalBalls / 6),
    ball = (c.legalBalls % 6) + 1
  if (c.freeHit && outcome === 'W') outcome = 0
  const legal = outcome !== 'Wd' && outcome !== 'Nb'
  const wicket = outcome === 'W',
    runs = legal ? (wicket ? 0 : outcome) : 1
  const batter = c.batters[c.striker],
    bowler = c.bowlers[(over - 1) % 5]
  const swap = () => {
    ;[c.striker, c.partner] = [c.partner, c.striker]
  }
  c.runs += runs
  c.overRuns[over - 1] = (c.overRuns[over - 1] ?? 0) + runs
  bowler.runs += runs
  if (legal) {
    c.legalBalls++
    bowler.balls++
    batter.balls++
    batter.runs += runs
    c.freeHit = false
    if (runs === 4) batter.fours++
    if (runs === 6) batter.sixes++
    if (wicket) {
      batter.out = bowler.name
      c.wickets++
      bowler.wickets++
      if (c.wickets < 10) c.striker = c.wickets + 1
    }
    if (runs % 2) swap()
    if (ball === 6) swap()
  } else {
    c.extras++
    if (outcome === 'Nb') c.freeHit = true
  }
  c.overs = overs(c.legalBalls)
  c.runRate = rate(c.runs, c.legalBalls)
  c.complete =
    c.wickets === 10 || c.legalBalls === 120 || (m.innings === 2 && c.runs > m.cards[0].runs)
  if (c.complete && m.innings === 2) {
    const diff = m.cards[0].runs - c.runs
    m.result =
      diff === 0
        ? 'Match tied'
        : diff > 0
          ? 'India won by ' + diff + ' run' + (diff === 1 ? '' : 's')
          : 'Australia won by ' + (10 - c.wickets) + ' wicket' + (c.wickets === 9 ? '' : 's')
  }
  const seq = ++m.seq
  const event = {
    type: 'ball',
    matchId: m.id,
    seq,
    game: m.game,
    innings: m.innings,
    over,
    ball,
    at,
    batter: batter.name,
    bowler: bowler.name,
    legal,
    runs,
    wicket,
    outcome: String(outcome),
    shot: shot(outcome, seq),
    overRuns: c.overRuns[over - 1],
    overEnd: legal && ball === 6,
    inningsEnd: c.complete,
    result: m.result,
    score: {
      team: c.team,
      runs: c.runs,
      wickets: c.wickets,
      legalBalls: c.legalBalls,
      overs: c.overs,
      runRate: c.runRate,
    },
  }
  c.recent = c.recent
    .filter((b) => b.over === over)
    .concat({ over, outcome: event.outcome, seq, legal })
  return event
}
