import type { Lyrics, Word } from './api'
import type { Trim } from './trim'

const round = (n: number) => Math.round(n * 1000) / 1000
const MIN_SPREAD_GAP = 0.005

/** Estimate relative spoken duration of a word using syllables blended with alpha length. */
function estimateWeight(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!clean) return 0.5
  const groups = clean.match(/[aeiouy]+/g)
  let syllables = groups ? groups.length : 1
  if (clean.length > 3 && /[^aeiouy]e$/.test(clean) && syllables > 1) syllables -= 1
  if (clean.endsWith('le') && clean.length > 2 && !/[aeiouy]le$/.test(clean)) syllables += 1
  const lenHint = Math.max(1, clean.length) / 3.5
  return Math.max(0.75, syllables * 0.65 + lenHint * 0.35)
}

/** Split text into words, sharing the time out smoothly by estimated syllable weight. */
export function spreadWords(text: string, start: number, end: number): Word[] {
  const parts = text.split(/\s+/).filter(Boolean)
  if (!parts.length || !Number.isFinite(start) || !Number.isFinite(end)) return []
  const safeStart = Math.max(0, start)
  const safeEnd = Math.max(safeStart + MIN_SPREAD_GAP, end)
  const span = safeEnd - safeStart
  const weights = parts.map(estimateWeight)
  const total = weights.reduce((sum, w) => sum + w, 0) || parts.length
  let at = safeStart
  return parts.map((word, i) => {
    const from = i === 0 ? safeStart : at
    at = i === parts.length - 1 ? safeEnd : at + (span * weights[i]) / total
    const rs = round(from)
    const re = round(Math.max(from + 0.001, at))
    return { word, start: rs, end: re > rs ? re : round(rs + 0.001) }
  })
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
}

function cleanCaption(raw: string): string {
  return decodeEntities(raw)
    .replace(/<[^>]*>|\{[^}]*\}/g, '')
    .replace(/[♪♫]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const NON_LYRIC_CUE = /^(?:\[[^\]]*\]|\([^)]*\)|music|instrumental|applause|laughter)$/i

function parseSrtOrVtt(text: string): Word[] {
  const body = text.replace(/^WEBVTT[^\n]*\n+/i, '')
  const time = String.raw`(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})`
  const range = new RegExp(`^\\s*${time}\\s*-->\\s*${time}`)
  const seconds = (p: string[]) =>
    Number(p[0] ?? 0) * 3600 + Number(p[1]) * 60 + Number(p[2]) + Number(`0.${p[3].padEnd(3, '0')}`)

  return body.split(/\n\s*\n/).flatMap((block) => {
    const lines = block.split('\n')
    const at = lines.findIndex((line) => range.test(line))
    if (at < 0) return []
    const parts = lines[at].match(range)!.slice(1)
    const caption = cleanCaption(lines.slice(at + 1).join(' '))
    if (!caption || NON_LYRIC_CUE.test(caption)) return []
    const from = seconds(parts.slice(0, 4))
    const to = seconds(parts.slice(4))
    if (to <= from) return []
    return spreadWords(caption, from, to)
  })
}

function parseLrc(text: string): Word[] {
  const seconds = (minutes: string, secs: string) =>
    Number(minutes) * 60 + Number(secs.replace(':', '.'))
  // A positive offset means the lyrics should show earlier.
  const rawOffset = Number(text.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] ?? 0) / 1000
  const offset = Number.isFinite(rawOffset) ? rawOffset : 0

  const lines = text
    .split('\n')
    .flatMap((line) => {
      const stamps = [...line.matchAll(/\[(\d+):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)]
      const words = cleanCaption(line.replace(/\[[^\]]*\]/g, ''))
      if (!words || NON_LYRIC_CUE.test(words)) return []
      return stamps.map((m) => ({ start: Math.max(0, seconds(m[1], m[2]) - offset), words }))
    })
    .sort((a, b) => a.start - b.start)

  return lines.flatMap(({ start, words }, i) => {
    const next = lines[i + 1]?.start ?? Infinity
    // Lines have no end time, so don't stretch a short one over a long gap.
    const lineEnd = (from: number, line: string) =>
      Math.max(from + 0.1, Math.min(next, from + Math.max(1, line.split(/\s+/).length * 0.6)))

    // Enhanced LRC marks each word: "<00:12.30> hello <00:12.80> world"
    const pieces = words.split(/<(\d+):(\d{1,2}(?:[.:]\d{1,3})?)>/)
    if (pieces.length === 1) return spreadWords(words, start, lineEnd(start, words))
    const timed = [{ start, text: pieces[0] }]
    for (let p = 1; p < pieces.length; p += 3) {
      const stamp = Math.max(timed.at(-1)!.start, seconds(pieces[p], pieces[p + 1]) - offset)
      timed.push({ start: stamp, text: pieces[p + 2] })
    }
    return timed.flatMap((piece, p) => {
      const pieceText = piece.text.trim()
      if (!pieceText) return []
      const pieceEnd = Math.max(piece.start + 0.05, timed[p + 1]?.start ?? lineEnd(piece.start, pieceText))
      return spreadWords(pieceText, piece.start, pieceEnd)
    })
  })
}

/** Normalize imported/aligned words so they stay strictly monotonic, non-overlapping, and in bounds. */
function sanitizeImported(words: Word[], length: number): Word[] {
  const sorted = words
    .filter((w) => w.word.trim() && Number.isFinite(w.start) && Number.isFinite(w.end))
    .map((w) => ({
      word: w.word.trim(),
      start: Math.max(0, w.start),
      end: Math.min(length, w.end),
    }))
    .filter((w) => w.start < length && w.end - w.start >= 0.02)
    .sort((a, b) => a.start - b.start)

  const cleaned: Word[] = []
  for (const item of sorted) {
    const prev = cleaned.at(-1)
    let start = round(item.start)
    let end = round(Math.min(length, item.end))
    if (prev && start < prev.start + 0.02) start = round(prev.start + 0.02)
    if (start >= length) continue
    if (end <= start + 0.02) end = round(Math.min(length, start + 0.02))
    if (end <= start) continue
    if (prev) prev.end = Math.max(round(prev.start + 0.001), Math.min(prev.end, start))
    cleaned.push({ word: item.word, start, end })
  }
  return cleaned
}

/**
 * Read an .lrc, .srt, or .vtt file. One timed to the full song is kept whole, so it
 * works for any section; a shorter one is taken as timed to the current section.
 */
export function importLyrics(fileName: string, content: string, trim: Trim, songLength: number): Lyrics {
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const words = /\.(srt|vtt)$/i.test(fileName) ? parseSrtOrVtt(text) : parseLrc(text)
  if (!words.length) throw new Error('No timed lyrics were found in that file.')

  const section = trim.end - trim.start
  let maxStart = 0
  for (const w of words) if (w.start > maxStart) maxStart = w.start
  // Files that run past the clip must be timed to the full song.
  const wholeSong = maxStart > section
  const covers = wholeSong ? { start: 0, end: songLength } : trim
  const length = covers.end - covers.start
  const inside = sanitizeImported(words, length)
  if (!inside.length) throw new Error('That file has no lyrics in this song.')
  return { words: inside, trim_start: covers.start, trim_end: covers.end, edited: true }
}

/**
 * Spread pasted plain-text lyrics across [0, end - start] with natural line/stanza
 * pauses and syllable weighting, stripping section labels like [Chorus] or [Verse 1].
 */
export function alignPlainLyrics(text: string, start: number, end: number): Word[] {
  const duration = end - start
  if (!Number.isFinite(duration) || duration <= 0.1) return []
  const rawLines = text.replace(/\r\n?/g, '\n').split('\n')

  type LineItem = { words: string[]; weight: number; pauseAfter: number }
  const lines: LineItem[] = []
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()
    if (!line) {
      const prev = lines.at(-1)
      if (prev) prev.pauseAfter = Math.max(prev.pauseAfter, 1.8)
      continue
    }
    if (/^\[[^\]]*\]$/.test(line) || /^\((?:verse|chorus|bridge|intro|outro|hook|pre-chorus|x\d+)[^)]*\)$/i.test(line)) {
      const prev = lines.at(-1)
      if (prev) prev.pauseAfter = Math.max(prev.pauseAfter, 1.8)
      continue
    }
    const tokens = line.split(/\s+/).filter(Boolean)
    if (!tokens.length) continue
    const weight = tokens.reduce((sum, w) => sum + estimateWeight(w), 0)
    lines.push({ words: tokens, weight, pauseAfter: 0.45 })
  }
  if (!lines.length) return []
  lines.at(-1)!.pauseAfter = 0

  const totalUnits = lines.reduce((sum, l) => sum + l.weight + l.pauseAfter, 0) || 1
  const out: Word[] = []
  let cursor = 0
  for (const line of lines) {
    const lineSpan = (duration * line.weight) / totalUnits
    out.push(...spreadWords(line.words.join(' '), cursor, cursor + lineSpan))
    cursor += lineSpan + (duration * line.pauseAfter) / totalUnits
  }
  return sanitizeImported(out, duration)
}

const SWEAR =
  /\b(?:fuck(?:ing|er|ed)?|shit(?:ty)?|bitch(?:es)?|asshole|bastard|dick|cunt|piss(?:ed)?|slut|whore|damn)\b/gi

function lyricNorm(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9']+/g, '')
}

function similarLyric(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true
  if (Math.abs(a.length - b.length) > 2) return false
  let misses = 0
  const shorter = a.length < b.length ? a : b
  const longer = a.length < b.length ? b : a
  let i = 0
  for (const ch of longer) {
    if (ch === shorter[i]) i++
    else misses++
    if (misses > 1) return false
  }
  return misses + (shorter.length - i) <= 1
}

/** Words from pasted lyrics, skipping [Chorus]-style labels. */
export function tokenizePlainLyrics(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim())
    .filter((line) => line && !/^\[[^\]]*\]$/.test(line) && !/^\((?:verse|chorus|bridge|intro|outro|hook|pre-chorus|x\d+)[^)]*\)$/i.test(line))
    .flatMap((line) => line.split(/\s+/).filter(Boolean))
}

/**
 * Keep the pasted spellings and lock them to words the finder already heard.
 * Unmatched pasted words share the gap between neighbouring heard words.
 */
export function alignKnownLyrics(heard: Word[], text: string, length: number): Word[] {
  const known = tokenizePlainLyrics(text)
  if (!known.length) return []
  if (!heard.length) return alignPlainLyrics(text, 0, length)

  const a = known.map(lyricNorm)
  const b = heard.map((w) => lyricNorm(w.word))
  const rows = a.length + 1
  const cols = b.length + 1
  const score = Array.from({ length: rows }, () => new Float64Array(cols))
  const move = Array.from({ length: rows }, () => new Uint8Array(cols))
  for (let i = 1; i < rows; i++) {
    score[i][0] = -i
    move[i][0] = 1
  }
  for (let j = 1; j < cols; j++) {
    score[0][j] = -j
    move[0][j] = 2
  }
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const match = score[i - 1][j - 1] + (similarLyric(a[i - 1], b[j - 1]) ? 2 : -1)
      const del = score[i - 1][j] - 1
      const ins = score[i][j - 1] - 1
      if (match >= del && match >= ins) {
        score[i][j] = match
        move[i][j] = 0
      } else if (del >= ins) {
        score[i][j] = del
        move[i][j] = 1
      } else {
        score[i][j] = ins
        move[i][j] = 2
      }
    }
  }

  const paired: Array<Word | null> = Array.from({ length: known.length }, () => null)
  let i = known.length
  let j = heard.length
  while (i > 0 || j > 0) {
    const step = i === 0 ? 2 : j === 0 ? 1 : move[i][j]
    if (step === 0) {
      if (similarLyric(a[i - 1], b[j - 1])) {
        paired[i - 1] = { word: known[i - 1], start: heard[j - 1].start, end: heard[j - 1].end }
      }
      i--
      j--
    } else if (step === 1) i--
    else j--
  }

  const out: Word[] = known.map((word, index) => paired[index] ?? { word, start: -1, end: -1 })
  let cursor = 0
  while (cursor < out.length) {
    if (out[cursor].start >= 0) {
      cursor++
      continue
    }
    let end = cursor
    while (end < out.length && out[end].start < 0) end++
    const from = cursor === 0 ? 0 : out[cursor - 1].end
    const to = end < out.length ? out[end].start : Math.max(from + 0.2, length)
    const filled = spreadWords(
      out.slice(cursor, end).map((w) => w.word).join(' '),
      from,
      Math.max(from + 0.05, to),
    )
    for (let k = 0; k < filled.length; k++) out[cursor + k] = filled[k]
    cursor = end
  }
  return sanitizeImported(out, length)
}

export function applyLyricCase(words: Word[], mode: 'lower' | 'title' | 'upper', indexes?: number[]): Word[] {
  const pick = indexes ? new Set(indexes) : null
  return words.map((word, index) => {
    if (pick && !pick.has(index)) return word
    const text =
      mode === 'lower'
        ? word.word.toLowerCase()
        : mode === 'upper'
          ? word.word.toUpperCase()
          : word.word.replace(/\S+/g, (part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    return { ...word, word: text }
  })
}

export function stripLyricPunctuation(words: Word[]): Word[] {
  return words
    .map((word) => ({ ...word, word: word.word.replace(/^[^\w'*]+|[^\w'*]+$/g, '').replace(/[.,!?;:…"“”]+/g, '') }))
    .filter((word) => word.word.trim())
}

export function censorLyricWords(words: Word[]): Word[] {
  return words.map((word) => ({
    ...word,
    word: word.word.replace(SWEAR, (hit) => `${hit[0]}${'*'.repeat(Math.max(1, hit.length - 1))}`),
  }))
}

export function groupLyricPhrases(words: Word[]): Word[][] {
  return groupLines(words)
}

function groupLines(words: Word[]): Word[][] {
  const lines: Word[][] = []
  let current: Word[] = []
  let chars = 0
  for (const word of words) {
    const prev = current.at(-1)
    const gap = prev ? word.start - prev.end : 0
    const endsSentence = prev ? /[.!?…]$/.test(prev.word) : false
    const tooLong = current.length >= 7 || chars + word.word.length > 42
    if (current.length > 0 && (gap > 0.45 || endsSentence || tooLong)) {
      lines.push(current)
      current = []
      chars = 0
    }
    current.push(word)
    chars += word.word.length + 1
  }
  if (current.length) lines.push(current)
  return lines
}

function formatSrtTime(sec: number): string {
  const clamped = Math.max(0, sec)
  const h = Math.floor(clamped / 3600)
  const m = Math.floor((clamped % 3600) / 60)
  const s = Math.floor(clamped % 60)
  const ms = Math.round((clamped % 1) * 1000)
  const norm = ms === 1000 ? [h, m, s + 1, 0] : [h, m, s, ms]
  return `${String(norm[0]).padStart(2, '0')}:${String(norm[1]).padStart(2, '0')}:${String(norm[2]).padStart(2, '0')},${String(norm[3]).padStart(3, '0')}`
}

function formatLrcTime(sec: number): string {
  const clamped = Math.max(0, sec)
  const m = Math.floor(clamped / 60)
  const s = Math.floor(clamped % 60)
  const cs = Math.round((clamped % 1) * 100)
  const norm = cs === 100 ? [m, s + 1, 0] : [m, s, cs]
  return `${String(norm[0]).padStart(2, '0')}:${String(norm[1]).padStart(2, '0')}.${String(norm[2]).padStart(2, '0')}`
}

/** Export lyrics to SubRip (.srt) caption format. */
export function exportSrt(lyrics: Lyrics, offset = 0): string {
  const lines = groupLines(lyrics.words)
  return lines
    .map((line, i) => {
      const start = formatSrtTime(line[0].start + offset)
      const end = formatSrtTime(line.at(-1)!.end + offset)
      const text = line.map((w) => w.word).join(' ')
      return `${i + 1}\n${start} --> ${end}\n${text}`
    })
    .join('\n\n')
    .concat(lines.length ? '\n' : '')
}

/** Export lyrics to LRC format (optional title metadata header). */
export function exportLrc(lyrics: Lyrics, title?: string, offset = 0): string {
  const header = title ? `[ti:${title.replace(/[\r\n\]]/g, '').trim()}]\n` : ''
  const lines = groupLines(lyrics.words)
  const body = lines
    .map((line) => `[${formatLrcTime(line[0].start + offset)}]${line.map((w) => w.word).join(' ')}`)
    .join('\n')
  return `${header}${body}${body ? '\n' : ''}`
}
