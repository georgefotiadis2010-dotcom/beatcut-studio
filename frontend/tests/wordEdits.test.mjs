// Run with: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addWord, censor, copyWords, dragWord, mapText, MIN_WORD, pasteWords, recase, retext, settle, splitWord,
  stripPunctuation, tapWord, withIds, withoutIds,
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
