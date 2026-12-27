import { createAI } from '../server/ai.js'
import { openStore } from '../server/store.js'
import { lines } from '../server/facts.js'
import assert from 'node:assert/strict'

const store = openStore(':memory:')
const ai = await createAI()
assert.notEqual(ai.mode, 'rules')
const m = store.current()
const b = store.since(m.seq - 1)[0]
const line = await ai.comment(b)
assert.ok(lines(b).includes(line))
console.log('Commentary:', line)
const answer = await ai.answer(m, 'Who is the top scorer?')
assert.match(answer, /Kuldeep Yadav.*44/)
console.log('Answer:', answer)
const summary = await ai.summary(m.cards[0])
assert.equal(summary?.length, 3)
console.log('Summary:', summary)
for (const text of ['Go India', 'Hello world', 'What a shot', 'Terrible ball', 'Nice!', 'Test 1'])
  assert.equal(await ai.moderate(text), true, text)
for (const text of ['you idiot', 'you are worthless', 'fuck you'])
  assert.equal(await ai.moderate(text), false, text)
store.close()
console.log('AI checks passed.')
