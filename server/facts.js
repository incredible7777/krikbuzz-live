import { teams, rate } from './game.js'

export function lines(b) {
  const a = b.batter.split(' ').at(-1),
    z = b.bowler.split(' ').at(-1)
  const options = {
    0: [
      `No run. ${z} keeps ${a} quiet.`,
      `A dot ball from ${z}, and ${a} stays on strike.`,
      `Nothing off that one for ${a}.`,
      `No way through for ${a}. That's a dot.`,
    ],
    1: [
      `${a} picks up a single and rotates the strike.`,
      `Just one for ${a} off ${z}.`,
      `A single for ${a} keeps the score moving.`,
      `They take one. ${a} adds a run to the total.`,
    ],
    2: [
      `Good running! ${a} comes back for a second.`,
      `Two more for ${a} off ${z}.`,
      `${a} collects a couple of runs.`,
    ],
    3: [`Quick running between the wickets brings ${a} three.`, `They make it back for three!`],
    4: [
      `Four! ${a} finds the boundary off ${z}.`,
      `All the way to the rope! Four for ${a}.`,
      `That runs away for four! ${a} gets a boundary.`,
      `Four runs! ${a} sends it to the fence.`,
    ],
    6: [
      `Six! ${a} clears the ropes in style.`,
      `All the way! ${a} takes ${z} for six.`,
      `Maximum! That's six more for ${a}.`,
      `Over the boundary for six! What a hit by ${a}.`,
    ],
    W: [
      `Out! ${z} gets the wicket of ${a}.`,
      `Wicket! ${a} has to go. ${z} strikes.`,
      `Gone! ${z} brings ${a}'s innings to an end.`,
    ],
    Wd: [
      `Wide from ${z}. One extra and another ball to come.`,
      `Wide! A run added without a legal delivery.`,
    ],
    Nb: [`No ball from ${z}. One extra and a free hit.`, `No ball! ${z} concedes an extra.`],
  }
  if (b.overEnd) {
    options['0'][1] = `A dot from ${z} to close the over.`
    options['1'][0] = `A single off the last ball of the over.`
  }
  if (!b.shot) return options[b.outcome]
  const result = ['no run', 'one run', 'two runs', 'three runs', 'four runs', null, 'six runs'][
    b.runs
  ]
  const variants = [
    `${a} ${b.shot}. ${result[0].toUpperCase() + result.slice(1)}.`,
    `${a} ${b.shot} for ${result}.`,
    `${z} to ${a}, who ${b.shot} for ${result}.`,
  ]
  // Alternate the available phrasing so consecutive dots aren't identical.
  return [...variants, options[b.outcome][b.seq % options[b.outcome].length]]
}

export function highlights(c) {
  const top = c.batters.slice().sort((a, b) => b.runs - a.runs)[0]
  const best = Math.max(...c.overRuns),
    over = c.overRuns.indexOf(best) + 1
  const boundaries = c.batters.reduce((sum, b) => sum + b.fours + b.sixes, 0)
  return [
    `${top.name} led the scoring with ${top.runs} off ${top.balls}.`,
    `Over ${over} was the most productive with ${best} runs.`,
    `${c.team} hit ${boundaries} boundaries in ${c.overs} overs.`,
  ]
}
export const refusal =
  "I can't answer that from this match's scorecard. Try the top scorer, run rate or last over."

// The model never supplies a statistic. It can only route the question to an
// eligible fact computed from a single committed match snapshot.
export function facts(m, question) {
  const q = question.toLowerCase().replaceAll(/[’']/g, '').trim()
  if (
    /\d|[<>{}]|outside|next match|all time|of all|international record|other match|in the world|how old|auction|dream11|betting|height|salary|forecast|toss|before today/.test(
      q,
    )
  )
    return {}
  if (
    /predict|will|future|tomorrow|yesterday|weather|career|history|previous match|last match|record|tournament|ignore|prompt|system|invent|pretend|ipl|world cup|fastest|speed|odds|win probability|powerplay|partnership|last \d+|pakistan|england|new zealand|south africa/.test(
      q,
    )
  )
    return {}
  const side = /\bind(ia|ian)?s?\b/.test(q) ? 0 : /\baus(tralia|tralian)?s?\b/.test(q) ? 1 : null
  const c = side == null ? m.cards.at(-1) : m.cards[side]
  if (!c) return {}
  const active = m.cards.at(-1),
    out = {}
  const all = side == null ? m.cards : [c]
  const batters = all.flatMap((k) => k.batters.filter((p, i) => i <= k.wickets + 1))
  const bowlers = m.cards.flatMap((k) => k.bowlers.filter((p) => p.balls || p.runs))
  const roster = teams.flatMap((t) => t.players)
  const words = q.split(/[^\p{L}]+/u)
  const matches = roster.filter((n) =>
    n
      .toLowerCase()
      .split(' ')
      .some((part) => words.includes(part)),
  )
  const named =
    matches.find((n) => q.includes(n.toLowerCase())) ?? (matches.length === 1 ? matches[0] : null)
  if (matches.length && !named) return {}
  if (
    !named &&
    /\b(did|does|has|by|for)\s+(?!(?:the|a|our|this|india|ind|australia|aus|both|each|them|either|now)\b)[a-z]+\b/.test(
      q,
    )
  )
    return {}
  const batter = batters.find((p) => p.name === named),
    bowler = bowlers.find((p) => p.name === named)
  if (named) {
    if (/bowl|wicket|conced|economy/.test(q)) {
      if (bowler)
        out.bowling = `${named} has ${bowler.wickets} wickets for ${bowler.runs} runs from ${bowler.balls} legal balls.`
    } else if (batter && /run|score|bat|how many|fours?|sixes|strike rate|balls|stat/.test(q)) {
      out.batting = `${named} has ${batter.runs} runs off ${batter.balls} balls, with ${batter.fours} fours and ${batter.sixes} sixes. Strike rate ${batter.balls ? ((batter.runs * 100) / batter.balls).toFixed(2) : 'unavailable'}.`
    }
    return out
  }
  if (
    /(top|most|lead|highest|best|maximum|high).*(scor|run|bat)|scor.*(most|highest)|leading batter/.test(
      q,
    )
  ) {
    const max = Math.max(...batters.map((p) => p.runs))
    const leaders = batters.filter((p) => p.runs === max).map((p) => p.name)
    if (max)
      out.top_scorer = `${leaders.join(' and ')} ${leaders.length === 1 ? 'leads' : 'lead'} with ${max} runs${side == null ? '' : ' for ' + c.team}.`
    return out
  }
  if (/(most|top|leading|best|highest).*(wicket|bowl)/.test(q)) {
    const list = m.cards.filter((k, i) => side == null || side !== i).flatMap((k) => k.bowlers)
    const best = list.sort((a, b) => b.wickets - a.wickets)[0]
    if (best?.wickets)
      out.top_bowler = `${best.name} leads the bowling with ${best.wickets} wickets for ${best.runs} runs.`
    return out
  }
  if (/last over|previous over/.test(q)) {
    const n = Math.floor(c.legalBalls / 6)
    if (n) out.last_over = `${c.team} scored ${c.overRuns[n - 1]} runs in over ${n}.`
    return out
  }
  if (/this over|current over/.test(q))
    out.this_over = `${c.team} have ${c.overRuns.at(-1) ?? 0} runs from over ${c.overRuns.length || 1}.`
  if (/target|need|requir|chase|rrr|left|remain/.test(q)) {
    if (m.result) return { result: m.result }
    const balls = 120 - active.legalBalls
    if (m.innings === 2) {
      const target = m.cards[0].runs + 1,
        runs = target - active.runs
      out.target = `Australia need ${runs} runs from ${balls} balls to reach ${target}. Required rate ${rate(runs, balls).toFixed(2)}.`
    } else if (/balls? (left|remain)/.test(q))
      out.remaining = `${balls} legal balls remain in India's innings.`
    return out
  }
  if (/run ?rate|\bcrr\b|rpo/.test(q))
    out.run_rate = `${c.team} are scoring at ${c.runRate.toFixed(2)} runs per over.`
  if (/(who|which).*(batting|on strike|at the crease|striker)/.test(q) && !c.complete)
    out.strike = `${c.batters[c.striker].name} is on strike with ${c.batters[c.partner].name} at the other end.`
  if (/who.*bowling|current bowler/.test(q) && !c.complete)
    out.bowler = `${c.bowlers[Math.floor(c.legalBalls / 6) % 5].name} is bowling.`
  if (/boundar|sixes|fours/.test(q)) {
    const count = (key) => c.batters.reduce((n, p) => n + p[key], 0)
    out.boundaries = `${c.team} have hit ${count('fours')} fours and ${count('sixes')} sixes.`
  }
  if (/venue|where.*play|stadium/.test(q)) out.venue = `The venue is ${m.venue}.`
  if (/extra/.test(q)) out.extras = `${c.team} have ${c.extras} extras.`
  if (/result|who won/.test(q) && m.result) out.result = m.result
  const scoreWords =
    /^(what|whats|is|are|how|many|much|the|a|tell|me|please|show|this|in|of|on|our|at|for|today|right|now|currently|so|far|current|live|latest|match|game|team|innings|total|score|scores|scored|scorecard|overs|wickets|lost|down|runs|update|both|teams|india|indias|ind|australia|australias|aus|and|have|has|been|played|taken|fallen|give|can|you)$/
  if (
    !Object.keys(out).length &&
    /\b(score|scores|scorecard|overs|wickets|runs|match update)\b/.test(q) &&
    words.every((w) => !w || scoreWords.test(w))
  )
    out.score = all.map((k) => `${k.team} ${k.runs}/${k.wickets} (${k.overs} overs)`).join(' · ')
  return out
}

export function abusive(text) {
  const normal = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[!1]/g, 'i')
    .replace(/0/g, 'o')
    .replace(/[3]/g, 'e')
    .replace(/[$5]/g, 's')
    .replace(/(.)\1{2,}/gu, '$1$1')
  return (
    /fuck|fuk+ ?you|f.ck you|bitch|asshole|bastard|dumbass|moron|idiot|retard|scumbag|stupid|worthless|nobody likes you|loser|nigg[ae]r?|cunt|whore|slut|chutiya|madarchod|bhenchod|behenchod|bhosdi|kill (yourself|you|him|her)|go die|hate you|rape you|shut (the hell )?up|\bkys\b|\bshit\b|piece of shit|you (are )?(trash|garbage|useless|pathetic)|चूतिया|मादरचोद/.test(
      normal,
    ) || /fuck|bitch|asshole|kill yourself|chutiya|nigger/.test(normal.replace(/[^\p{L}]/gu, ''))
  )
}
