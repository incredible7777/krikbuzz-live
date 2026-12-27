import { openStore } from '../server/store.js'
import { createAI } from '../server/ai.js'
import { writeFileSync } from 'node:fs'
const ai = await createAI()
if (ai.mode !== 'local') throw Error('Generate the seed archive with the local model.')
const store = openStore(':memory:')
const balls = store.since(0)
const comments = []
for (const b of balls) {
  const line = await ai.comment(b)
  if (!line) throw Error('Could not write ball ' + b.seq)
  comments.push(line)
  if (b.seq % 20 === 0) console.log('Generated', b.seq, 'of', balls.length)
}
const summary = await ai.summary(store.current().cards[0])
writeFileSync('server/seed.json', JSON.stringify({ comments, summary }, null, 2) + '\n')
console.log('Saved', comments.length, 'lines', summary)
store.close()
