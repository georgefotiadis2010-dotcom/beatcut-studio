// Tidying up recognized words. The browser's version of backend/lyrics.py.
import type { Lyrics, WhisperModel, Word } from '../api'
import { percentile } from './analysis'

const MIN_WORD_SEC = 0.05
const PAUSE_SEC = 0.2
const RATE = 16000
const round = (n: number) => Math.round(n * 1000) / 1000

/** Sort words, keep them inside the clip and stop them overlapping. */
export function cleanWords(words: Word[], length: number): Word[] {
  const cleaned: Word[] = []
  for (const item of words.toSorted((a, b) => a.start - b.start)) {
    const word = item.word.trim(), last = cleaned.at(-1)
    const start = Math.max(0, item.start, last ? last.start + MIN_WORD_SEC : 0)
    const end = Math.min(Math.max(item.end, start + MIN_WORD_SEC), length)
    if (!word || end - start < MIN_WORD_SEC / 2) continue
    if (last) last.end = Math.min(last.end, round(start))
    cleaned.push({ word, start: round(start), end: round(end) })
  }
  return cleaned
}

/** Whisper stretches a word after a pause back into the silence; its end time is reliable. */
function tightenAfterPauses(words: Word[]): Word[] {
  const gaps = words.map((w, i) => w.start - (i ? words[i - 1].end : 0))
  // Letters plus one, so short words like "I" get a realistic length.
  const pace = words.filter((_, i) => gaps[i] <= PAUSE_SEC).map((w) => (w.end - w.start) / (w.word.length + 1))
  if (!pace.length) return words
  const limit = 1.5 * percentile(pace, 50)
  return words.map((w, i) =>
    gaps[i] > PAUSE_SEC ? { ...w, start: round(Math.max(w.start, w.end - limit * (w.word.length + 1))) } : w,
  )
}

/** Put a section's new words into lyrics that cover more of the song. */
export function replaceSection(old: Lyrics, words: Word[], start: number, end: number): Lyrics {
  const base = old.trim_start
  const kept = old.words.filter((w) => {
    const middle = base + (w.start + w.end) / 2
    return middle < start || middle >= end
  })
  const moved = words.map((w) => ({ ...w, start: w.start + start - base, end: w.end + start - base }))
  return { ...old, words: cleanWords([...kept, ...moved], old.trim_end - base) }
}

let worker: Worker | null = null

export async function transcribe(song: Blob, start: number, end: number, model: WhisperModel, onStep: (step: string) => void): Promise<Word[]> {
  const whole = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await song.arrayBuffer())
  const audio = mixDown(whole).slice(Math.round(start * RATE), Math.round(end * RATE))
  worker ??= new Worker(new URL('./lyrics.worker.ts', import.meta.url), { type: 'module' })
  const running = worker
  const words = await new Promise<Word[]>((resolve, reject) => {
    running.onmessage = ({ data }) => {
      if (data.step) onStep(data.step)
      else if (data.error) reject(new Error(data.error))
      else resolve(data.words)
    }
    running.onerror = () => {
      worker = null
      reject(new Error('Listening for lyrics stopped working. Reload the page and try again.'))
    }
    running.postMessage({ audio, model }, [audio.buffer])
  })
  return tightenAfterPauses(cleanWords(words, end - start))
}

/** All channels averaged into one. */
export function mixDown(buffer: AudioBuffer): Float32Array<ArrayBuffer> {
  const mono = new Float32Array(buffer.length)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c)
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / buffer.numberOfChannels
  }
  return mono
}
