import type { Lyrics, Word } from './api'
import type { Trim } from './trim'

/** Split text into words, sharing the time out by word length. */
export function spreadWords(text: string, start: number, end: number): Word[] {
  const parts = text.split(/\s+/).filter(Boolean)
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  let at = start
  return parts.map((word) => {
    const from = at
    at += ((end - start) * word.length) / total
    return { word, start: round(from), end: round(at) }
  })
}

const round = (n: number) => Math.round(n * 1000) / 1000

function parseSrt(text: string): Word[] {
  const time = String.raw`(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})`
  const range = new RegExp(`^\\s*${time}\\s*-->\\s*${time}`)
  const seconds = (p: string[]) =>
    Number(p[0] ?? 0) * 3600 + Number(p[1]) * 60 + Number(p[2]) + Number(`0.${p[3]}`)

  return text.split(/\n\s*\n/).flatMap((block) => {
    const lines = block.split('\n')
    const at = lines.findIndex((line) => range.test(line))
    if (at < 0) return []
    const parts = lines[at].match(range)!.slice(1)
    const caption = lines.slice(at + 1).join(' ').replace(/<[^>]*>|\{[^}]*\}/g, '')
    return spreadWords(caption, seconds(parts.slice(0, 4)), seconds(parts.slice(4)))
  })
}

function parseLrc(text: string): Word[] {
  const seconds = (minutes: string, secs: string) =>
    Number(minutes) * 60 + Number(secs.replace(':', '.'))
  // A positive offset means the lyrics should show earlier.
  const offset = Number(text.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] ?? 0) / 1000

  const lines = text
    .split('\n')
    .flatMap((line) => {
      const stamps = [...line.matchAll(/\[(\d+):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)]
      const words = line.replace(/\[[^\]]*\]/g, '').trim()
      return stamps.map((m) => ({ start: seconds(m[1], m[2]) - offset, words }))
    })
    .sort((a, b) => a.start - b.start)

  return lines.flatMap(({ start, words }, i) => {
    const next = lines[i + 1]?.start ?? Infinity
    // Lines have no end time, so don't stretch a short one over a long gap.
    const lineEnd = (from: number, line: string) =>
      Math.min(next, from + Math.max(1, line.split(/\s+/).length * 0.6))

    // Enhanced LRC marks each word: "<00:12.30> hello <00:12.80> world"
    const pieces = words.split(/<(\d+):(\d{1,2}(?:[.:]\d{1,3})?)>/)
    if (pieces.length === 1) return spreadWords(words, start, lineEnd(start, words))
    const timed = [{ start, text: pieces[0] }]
    for (let p = 1; p < pieces.length; p += 3) {
      timed.push({ start: seconds(pieces[p], pieces[p + 1]) - offset, text: pieces[p + 2] })
    }
    return timed.flatMap((piece, p) =>
      spreadWords(piece.text, piece.start, timed[p + 1]?.start ?? lineEnd(piece.start, piece.text.trim())),
    )
  })
}

/**
 * Read an .lrc or .srt file. One timed to the full song is kept whole, so it
 * works for any section; a shorter one is taken as timed to the current section.
 */
export function importLyrics(fileName: string, content: string, trim: Trim, songLength: number): Lyrics {
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const words = /\.srt$/i.test(fileName) ? parseSrt(text) : parseLrc(text)
  if (!words.length) throw new Error('No timed lyrics were found in that file.')

  const section = trim.end - trim.start
  // Files that run past the clip must be timed to the full song.
  const wholeSong = Math.max(...words.map((w) => w.start)) > section
  const covers = wholeSong ? { start: 0, end: songLength } : trim
  const length = covers.end - covers.start
  const inside = words
    .map((w) => ({
      word: w.word,
      start: round(Math.max(0, w.start)),
      end: round(Math.min(length, w.end)),
    }))
    .filter((w) => w.end - w.start >= 0.02)
    .sort((a, b) => a.start - b.start)
    .filter((w, i, all) => i === 0 || w.start > all[i - 1].start)
  if (!inside.length) throw new Error('That file has no lyrics in this song.')
  return { words: inside, trim_start: covers.start, trim_end: covers.end, edited: true }
}
