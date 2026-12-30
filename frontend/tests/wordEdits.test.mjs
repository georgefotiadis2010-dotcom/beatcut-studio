// Run with: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addWord, censor, copyWords, deleteWord, dragWord, mapText, MIN_WORD, pasteWords, recase, retext, settle, splitWord,
  stripPunctuation, tapWord, toggleBreak, withIds, withoutIds,
} from '../src/wordEdits.ts'

const LENGTH = 10
const make = (...rows) => withIds(rows.map(([word, start, end]) => ({ word, start, end })))
const plain = (words) => withoutIds(words).map((w) => [w.word, w.start, w.end])
const tidy = (words) => {
  words.forEach((w, i) => {
    assert.ok(w.end > w.start, `${w.word} has no length`)
    assert.ok(w.start >= 0 && w.end <= LENGTH + 0.001, `${w.word} is outside the song`)
    if (i) assert.ok(words[i - 1].end <= w.start + 0.0005, `${words[i - 1].word} overlaps ${w.word}`)
  })
}
const song = () => make(['no', 1, 1.3], ['car', 1.3, 1.6], ['I', 3, 3.1], ["ain't", 3.1, 3.4])

test('settle removes overlaps, keeps order, and leaves good words untouched', () => {
  const words = make(['a', 1, 2], ['b', 1.5, 1.6], ['c', 1.5, 12])
  const out = settle(words, LENGTH)
  tidy(out)
  assert.deepEqual(out.map((w) => w.word), ['a', 'b', 'c'])
  const good = song()
  assert.ok(settle(good, LENGTH).every((w, i) => w === good[i]))
})

test('dragging a shared edge moves both words', () => {
  assert.deepEqual(plain(dragWord(song(), 0, 'end', 0.1, LENGTH)).slice(0, 2), [['no', 1, 1.4], ['car', 1.4, 1.6]])
  assert.deepEqual(plain(dragWord(song(), 1, 'start', -0.1, LENGTH)).slice(0, 2), [['no', 1, 1.2], ['car', 1.2, 1.6]])
})

test('dragging an edge across a gap leaves the neighbour until it is reached', () => {
  assert.deepEqual(plain(dragWord(song(), 1, 'end', 0.5, LENGTH)).slice(1, 3), [['car', 1.3, 2.1], ['I', 3, 3.1]])
  assert.deepEqual(plain(dragWord(song(), 1, 'end', 1.42, LENGTH)).slice(1, 3), [['car', 1.3, 3.02], ['I', 3.02, 3.1]])
})

test('no drag can break the timeline', () => {
  for (const edge of ['start', 'end', 'move'])
    for (const by of [-20, -1, -0.03, 0.03, 1, 20])
      for (let i = 0; i < 4; i++) tidy(dragWord(song(), i, edge, by, LENGTH))
})

test('split uses the playhead inside a word and the middle otherwise', () => {
  assert.deepEqual(plain(splitWord(song(), 1, 1.4))[1], ['car', 1.3, 1.4].with(0, 'c'))
  assert.deepEqual(plain(splitWord(song(), 0, 8)).slice(0, 2), [['n', 1, 1.15], ['o', 1.15, 1.3]])
  assert.deepEqual(plain(splitWord(make(['uh-huh', 1, 2]), 0, 0)).map((w) => w[0]), ['uh-', 'huh'])
  const tiny = make(['a', 1, 1.06])
  assert.equal(splitWord(tiny, 0, 0), tiny)
})

test('add works in a gap, inside a word, between joined words and at the very end', () => {
  assert.deepEqual(plain(addWord(song(), 2, LENGTH).words)[2], ['word', 2, 2.4])
  for (const at of [0, 1.1, 1.3, 2.95, 3.05, 3.2, 9.99, 10]) {
    const added = addWord(song(), at, LENGTH)
    assert.ok(added, `nothing added at ${at}`)
    assert.equal(added.words.length, 5)
    assert.ok(added.words.some((w) => w.id === added.id))
    tidy(added.words)
  }
})

test('add after a word lands right behind it even with no gap', () => {
  const words = addWord(song(), 1.1, LENGTH).words
  assert.deepEqual(words.map((w) => w.word), ['no', 'word', 'car', 'I', "ain't"])
})

test('a pasted phrase replaces what it lands on and keeps its rhythm', () => {
  const words = song()
  const copied = copyWords(words, new Set([words[0].id, words[1].id]))
  const out = pasteWords(words, copied, 3, LENGTH)
  assert.deepEqual(plain(out.words), [['no', 1, 1.3], ['car', 1.3, 1.6], ['no', 3, 3.3], ['car', 3.3, 3.6]])
  assert.equal(out.ids.length, 2)
  const late = pasteWords(words, copied, 9.8, LENGTH)
  tidy(late.words)
})

test('typing several words shares the time; clearing removes the word', () => {
  const out = retext(song(), 1, 'big old car')
  tidy(out)
  assert.deepEqual(out.map((w) => w.word), ['no', 'big', 'old', 'car', 'I', "ain't"])
  assert.equal(out[3].end, 1.6)
  assert.equal(retext(song(), 1, '  ').length, 3)
})

test('fixing a word clears its uncertainty', () => {
  const words = withIds([{ word: 'year', start: 1, end: 2, confidence: 0.2 }])
  assert.equal(retext(words, 0, 'yeah')[0].confidence, undefined)
  assert.equal(retext(words, 0, 'year')[0].confidence, 0.2)
})

test('tapping places words and never squashes the ones still to come', () => {
  const before = song()
  let words = before
  ;[2, 2.3, 4, 4.5].forEach((at, i) => { words = tapWord(words, before, i, at, LENGTH); tidy(words) })
  assert.deepEqual(words.map((w) => w.start), [2, 2.3, 4, 4.5])
  assert.equal(words[0].end, 2.3)
  assert.ok(words[1].end < 3, 'a word should end before a long pause')
  const early = tapWord(before, before, 1, 3.05, LENGTH)
  assert.ok(early.every((w) => w.end - w.start >= 0.09), 'later words kept their lengths')
})

test('text tools', () => {
  assert.equal(censor('Bitch,'), 'B****,')
  assert.equal(censor("shit's"), "s***'s")
  assert.equal(censor('motherfuckers'), 'm************')
  for (const fine of ['class', 'pass', 'assist', 'cocktail', 'shoes', 'Dickens', 'title']) assert.equal(censor(fine), fine)
  assert.equal(stripPunctuation('"Yeah,'), 'Yeah')
  assert.equal(stripPunctuation("don't!"), "don't")
  assert.equal(stripPunctuation("'cause"), "'cause")
  assert.equal(stripPunctuation('s***.'), 's***')
  assert.equal(stripPunctuation('uh-huh…'), 'uh-huh')
  assert.equal(stripPunctuation('café?'), 'café')
  assert.equal(stripPunctuation('—'), '')
  assert.equal(recase('title')("DON'T"), "Don't")
  assert.equal(recase('title')('élan'), 'Élan')
  const words = make(['One', 1, 2], ['Two', 2, 3])
  assert.deepEqual(mapText(words, recase('lower'), new Set([words[1].id])).map((w) => w.word), ['One', 'two'])
  assert.equal(mapText(make(['—', 1, 2], ['a', 2, 3]), stripPunctuation).length, 1)
})

test('nothing gets shorter than the smallest word', () => {
  for (const w of dragWord(song(), 1, 'start', 20, LENGTH)) assert.ok(w.end - w.start >= MIN_WORD - 0.001)
})

test('toggleBreak is generic, no-op at index 0/out-of-bounds, and omits break_before when cleared', () => {
  const words = song()
  assert.equal(toggleBreak(words, 0), words)
  assert.equal(toggleBreak(words, -1), words)
  assert.equal(toggleBreak(words, 99), words)
  const withB = toggleBreak(words, 2)
  assert.equal(withB[2].break_before, true)
  assert.equal(withB[2].id, words[2].id)
  const cleared = toggleBreak(withB, 2)
  assert.equal('break_before' in cleared[2], false)
  // Also works directly on plain Word[]
  const plainWords = [{ word: 'hello', start: 0, end: 1 }, { word: 'world', start: 1, end: 2 }]
  assert.equal(toggleBreak(plainWords, 1)[1].break_before, true)
  assert.equal('break_before' in toggleBreak(toggleBreak(plainWords, 1), 1)[1], false)
})

test('break_before survives split, drag, retext, copy/paste, mapText, and delete carry', () => {
  let words = toggleBreak(song(), 2) // before 'I'
  // split preserves break on left half only
  const split = splitWord(make(['no', 1, 1.3], ['hello world', 1.3, 2.3]).map((w, i) => (i === 1 ? { ...w, break_before: true } : w)), 1, 1.8)
  assert.equal(split[1].break_before, true)
  assert.equal('break_before' in split[2], false)
  // drag preserves break
  const dragged = dragWord(words, 2, 'move', 0.2, LENGTH)
  assert.equal(dragged[2].break_before, true)
  // retext single preserves break
  const ret = retext(words, 2, 'we')
  assert.equal(ret[2].break_before, true)
  // retext multi-word with newline preserves old break on first word and adds break on new lines
  const multi = retext(words, 2, 'we are\nback home')
  assert.deepEqual(
    multi.slice(2).map((w) => [w.word, Boolean(w.break_before)]),
    [['we', true], ['are', false], ['back', true], ['home', false], ["ain't", false]],
  )
  // deleteWord carries break onto following word
  const afterDel = deleteWord(words, 2)
  assert.equal(afterDel[2].word, "ain't")
  assert.equal(afterDel[2].break_before, true)
  // clearing via retext carries break onto following word
  const afterClear = retext(words, 2, '   ')
  assert.equal(afterClear[2].word, "ain't")
  assert.equal(afterClear[2].break_before, true)
  // deleting word 0 clears stray break_before on new word 0
  const afterDelZero = deleteWord(toggleBreak(song(), 1), 0)
  assert.equal('break_before' in afterDelZero[0], false)
  // mapText carries break forward when stripping empties a word with break_before
  const punct = mapText(
    withIds([{ word: 'a', start: 0, end: 1 }, { word: '—', start: 1, end: 1.5, break_before: true }, { word: 'b', start: 1.5, end: 2 }]),
    stripPunctuation,
  )
  assert.deepEqual(punct.map((w) => [w.word, Boolean(w.break_before)]), [['a', false], ['b', true]])
  // copy/paste preserves break_before
  const copied = copyWords(words, new Set([words[0].id, words[2].id]))
  assert.equal(copied[1].break_before, true)
  const pasted = pasteWords(song(), copied, 5, LENGTH)
  assert.equal(pasted.words.at(-1).break_before, true)
})
