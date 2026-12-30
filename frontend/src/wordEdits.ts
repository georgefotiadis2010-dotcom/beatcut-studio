// Every change the word timeline can make, kept free of React so it can be tested.
import type { Word } from './api'

/** A word with a lasting id, so a selection survives words moving around it. */
export type TimedWord = Word & { id: number }
export type DragEdge = 'start' | 'end' | 'move'

export const MIN_WORD = 0.05
const NEW_WORD = 0.4
/** Words closer than this read as joined, so they share an edge when dragged. */
const TOUCHING = 0.011

const round = (n: number) => Math.round(n * 1000) / 1000
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

let nextId = 1
export const withIds = (words: Word[]): TimedWord[] => words.map((word) => ({ ...word, id: nextId++ }))
export const withoutIds = (words: TimedWord[]): Word[] => words.map(({ id: _, ...word }) => word)

/** Keep words in the order given, inside the song and never overlapping. Untouched words keep their identity. */
export function settle(words: TimedWord[], length: number): TimedWord[] {
  const out: TimedWord[] = []
  words.forEach((word, i) => {
    const prev = out.at(-1)
    const latest = length - MIN_WORD * (words.length - i)
    const start = round(Math.max(0, Math.min(latest, Math.max(word.start, prev ? prev.start + MIN_WORD : 0))))
    const end = round(clamp(word.end, start + MIN_WORD, Math.max(length, start + MIN_WORD)))
    if (prev && prev.end > start) out[out.length - 1] = { ...prev, end: start }
    out.push(start === word.start && end === word.end ? word : { ...word, start, end })
  })
  return out
}

/**
 * Move a word, or one of its edges, by some seconds. Joined words share the edge
 * between them; otherwise a neighbour only gives way once it is reached.
 */
export function dragWord(words: TimedWord[], index: number, edge: DragEdge, by: number, length: number): TimedWord[] {
  const word = words[index]
  if (!word) return words
  const prev = words[index - 1]
  const next = words[index + 1]
  const floor = prev ? prev.start + MIN_WORD : 0
  const ceiling = next ? next.end - MIN_WORD : length
  let { start, end } = word
  if (edge === 'move') {
    const span = end - start
    if (ceiling - span < floor) return words
    start = clamp(start + by, floor, ceiling - span)
    end = start + span
  } else if (edge === 'start') {
    start = clamp(start + by, floor, end - MIN_WORD)
  } else {
    end = clamp(end + by, start + MIN_WORD, ceiling)
  }
  start = round(start)
  end = round(end)
  const pullsPrev = prev && (prev.end > start || (edge === 'start' && word.start - prev.end < TOUCHING))
  const pullsNext = next && (next.start < end || (edge === 'end' && next.start - word.end < TOUCHING))
  return words.map((item, i) => {
    if (i === index) return { ...item, start, end }
    if (i === index - 1 && pullsPrev) return { ...item, end: start }
    if (i === index + 1 && pullsNext) return { ...item, start: end }
    return item
  })
}

/** Cut text in two near a share of its length, at a space or hyphen when it has one. */
function splitText(text: string, share: number): [string, string] {
  const breaks = [...text.matchAll(/\s+|(?<=\S-)(?=\S)/g)]
  if (breaks.length) {
    const target = text.length * share
    const at = breaks.reduce((best, b) => (Math.abs(b.index - target) < Math.abs(best.index - target) ? b : best))
    return [text.slice(0, at.index).trim(), text.slice(at.index).trim()]
  }
  const letters = [...text]
  if (letters.length < 2) return [text, text]
  const at = clamp(Math.round(letters.length * share), 1, letters.length - 1)
  return [letters.slice(0, at).join(''), letters.slice(at).join('')]
}

/** Keep `break_before` only when true so saved JSON stays clean. */
const withBreak = <T extends Word>(word: T, hasBreak: boolean | undefined): T => {
  if (hasBreak) return { ...word, break_before: true }
  const { break_before: _, ...rest } = word
  return rest as T
}

/** Toggle a forced caption line break before `words[index]`. No-op for index <= 0 or out of bounds. */
export function toggleBreak<T extends Word>(words: T[], index: number): T[] {
  if (index <= 0 || index >= words.length) return words
  const word = words[index]
  return words.with(index, withBreak(word, !word.break_before))
}

/** Delete a word, carrying its `break_before` onto the next word so a forced line break isn't lost. */
export function deleteWord<T extends Word>(words: T[], index: number): T[] {
  const removed = words[index]
  if (!removed) return words
  const next = words.toSpliced(index, 1)
  if (!next.length) return next
  if (index === 0) {
    return next[0].break_before ? next.with(0, withBreak(next[0], false)) : next
  }
  if (removed.break_before && index < next.length && !next[index].break_before) {
    return next.with(index, { ...next[index], break_before: true })
  }
  return next
}

/** Split at the playhead when it is inside the word, otherwise down the middle. */
export function splitWord(words: TimedWord[], index: number, playhead: number): TimedWord[] {
  const word = words[index]
  if (!word || word.end - word.start < MIN_WORD * 2) return words
  const inside = playhead >= word.start + MIN_WORD && playhead <= word.end - MIN_WORD
  const at = round(inside ? playhead : (word.start + word.end) / 2)
  const [left, right] = splitText(word.word, (at - word.start) / (word.end - word.start))
  return words.toSpliced(
    index,
    1,
    { id: word.id, word: left, start: word.start, end: at, ...(word.break_before ? { break_before: true } : {}) },
    { id: nextId++, word: right, start: at, end: word.end },
  )
}

/**
 * Put a new word at a time, or straight after the word being sung then.
 * With no gap there, the next word (or the current one) gives up part of its time.
 */
export function addWord(
  words: TimedWord[],
  at: number,
  length: number,
  text = 'word',
  span = NEW_WORD,
): { words: TimedWord[]; id: number } | null {
  const host = words.findIndex((word) => at >= word.start - 0.001 && at < word.end - 0.001)
  let start = clamp(host >= 0 ? words[host].end : at, 0, length)
  let place = words.findIndex((word) => word.start >= start - 0.001)
  if (place < 0) place = words.length
  const next = words[place]
  let end = Math.min(start + span, next ? next.start : length)
  let source = words

  if (end - start < Math.min(0.12, span)) {
    const before = words[place - 1]
    if (next && next.end - start >= MIN_WORD * 2) {
      end = start + Math.min(span, (next.end - start) / 2)
      source = words.with(place, { ...next, start: round(end) })
    } else if (before && before.end - before.start >= MIN_WORD * 2) {
      end = Math.max(end, before.end)
      start = end - Math.min(span, (before.end - before.start) / 2)
      source = words.with(place - 1, { ...before, end: round(start) })
    } else return null
  }
  const added = { id: nextId++, word: text, start: round(start), end: round(end) }
  return { words: source.toSpliced(place, 0, added), id: added.id }
}

/** Copied words, with times counted from the first one. */
export function copyWords(words: TimedWord[], ids: Set<number>): Word[] {
  const picked = words.filter((word) => ids.has(word.id))
  if (!picked.length) return []
  const from = picked[0].start
  return picked.map(({ word, start, end, break_before }) => ({
    word,
    start: round(start - from),
    end: round(end - from),
    ...(break_before ? { break_before: true } : {}),
  }))
}

/**
 * Paste at a time. One word slots in like a new one; a phrase replaces the words it
 * lands on, which is how a finished chorus is reused over the next one.
 */
export function pasteWords(
  words: TimedWord[],
  copied: Word[],
  at: number,
  length: number,
): { words: TimedWord[]; ids: number[] } | null {
  if (!copied.length) return null
  if (copied.length === 1) {
    const added = addWord(words, at, length, copied[0].word, copied[0].end)
    return added && { words: added.words, ids: [added.id] }
  }
  const pasted = withIds(
    copied
      .map((word) => ({
        word: word.word,
        start: round(at + word.start),
        end: round(Math.min(length, at + word.end)),
        ...(word.break_before ? { break_before: true } : {}),
      }))
      .filter((word) => word.end - word.start >= MIN_WORD - 0.001),
  )
  if (!pasted.length) return null
  const until = pasted.at(-1)!.end
  const before = words.filter((word) => (word.start + word.end) / 2 < at)
  const after = words.filter((word) => (word.start + word.end) / 2 >= until)
  return { words: settle([...before, ...pasted, ...after], length), ids: pasted.map((word) => word.id) }
}

/** Change a word's text. Several words typed in one box share its time (newlines force breaks); none removes it. */
export function retext(words: TimedWord[], index: number, text: string): TimedWord[] {
  const old = words[index]
  if (!old) return words
  const tokens: { word: string; lineStart: boolean }[] = []
  text.split(/\r?\n/).forEach((line, lineIdx) => {
    const lineParts = line.trim().split(/\s+/).filter(Boolean)
    lineParts.forEach((word, wordIdx) => {
      tokens.push({ word, lineStart: lineIdx > 0 && wordIdx === 0 })
    })
  })
  if (!tokens.length) return deleteWord(words, index)
  if (tokens.length === 1) {
    if (tokens[0].word === old.word) return words
    // Someone has checked this word now, so it no longer counts as a guess.
    const { confidence: _, ...rest } = old
    return words.with(index, { ...rest, word: tokens[0].word })
  }
  const letters = tokens.reduce((sum, part) => sum + part.word.length + 1, 0)
  let at = old.start
  const shared = tokens.map((part, i) => {
    const start = at
    at = i === tokens.length - 1 ? old.end : at + ((old.end - old.start) * (part.word.length + 1)) / letters
    const hasBreak = (i === 0 ? old.break_before : part.lineStart) || undefined
    return {
      id: i ? nextId++ : old.id,
      word: part.word,
      start: round(start),
      end: round(at),
      ...(hasBreak ? { break_before: true } : {}),
    }
  })
  return words.toSpliced(index, 1, ...shared)
}

/**
 * Set where a word starts from a tap. `before` is how the words were when tapping
 * began: words still to come keep those times unless this tap runs into them.
 */
export function tapWord(
  words: TimedWord[],
  before: TimedWord[],
  index: number,
  at: number,
  length: number,
): TimedWord[] {
  if (!words[index]) return words
  const done = words.slice(0, index)
  const prev = done.at(-1)
  const start = round(clamp(at, prev ? prev.start + MIN_WORD : 0, length - MIN_WORD))
  if (prev) {
    // Run a word up to the next tap in a quick phrase, but let it end before a pause.
    const usual = before[index - 1].end - before[index - 1].start
    const end = start - prev.start <= 0.6 ? start : Math.min(start, prev.start + Math.max(usual, 0.3))
    done[done.length - 1] = { ...prev, end: round(end) }
  }
  const tapped = { ...before[index], start, end: round(start + before[index].end - before[index].start) }
  let until = tapped.end
  const rest = before.slice(index + 1).map((word) => {
    const shift = Math.max(0, until - word.start)
    until = word.end + shift
    return shift ? { ...word, start: round(word.start + shift), end: round(until) } : word
  })
  return settle([...done, tapped, ...rest], length)
}

export type LetterCase = 'lower' | 'title' | 'upper'

/** Change words by a rule, all of them or only the given ones. Emptied words are dropped, carrying breaks forward. */
export function mapText(words: TimedWord[], change: (text: string) => string, only?: Set<number>): TimedWord[] {
  const out: TimedWord[] = []
  let carryBreak = false
  for (const word of words) {
    const nextWord = only && !only.has(word.id)
      ? word
      : (() => {
          const text = change(word.word)
          return text === word.word ? word : { ...word, word: text }
        })()
    if (!nextWord.word) {
      if (out.length > 0 && nextWord.break_before) carryBreak = true
      continue
    }
    if (carryBreak && !nextWord.break_before) {
      out.push({ ...nextWord, break_before: true })
    } else if (out.length === 0 && nextWord.break_before) {
      out.push(withBreak(nextWord, false))
    } else {
      out.push(nextWord)
    }
    carryBreak = false
  }
  return out
}

export const recase = (mode: LetterCase) => (text: string) =>
  mode === 'lower'
    ? text.toLowerCase()
    : mode === 'upper'
      ? text.toUpperCase()
      : text.toLowerCase().replace(/\p{L}/u, (letter) => letter.toUpperCase())

/** Drops punctuation but keeps don't, uh-huh and censored s***. */
export const stripPunctuation = (text: string) =>
  text
    .replace(/[^\p{L}\p{N}\p{M}'’*\-$&%@#+]+/gu, '')
    .replace(/^[-’']+(?=$|[-’'])|[-]+$|^-+/gu, '')

const SWEARS =
  /^(?:(?:mother|muh?tha?)?fuc?k\p{L}*|(?:bull|horse|dip)?shit\p{L}*|bitch\p{L}*|(?:dumb|bad|jack|fat|punk)?ass(?:es|hole|holes)?|nigg\p{L}*|(?:god)?damn\p{L}*|dick(?:s|head|heads)?|cock(?:s|sucker|suckers)?|puss(?:y|ies)|cunts?|hoes?|whores?|sluts?|bastards?|piss(?:ed|ing|y)?|tit(?:s|ties)|fag\p{L}*)$/iu

/** Keep the first letter and star the rest, leaving punctuation and endings like 's alone. */
export const censor = (text: string) =>
  text.replace(/\p{L}+/gu, (word) => (SWEARS.test(word) ? word[0] + '*'.repeat(word.length - 1) : word))
