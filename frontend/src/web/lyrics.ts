// Tidying up recognized words. The browser's version of backend/lyrics.py.
import type { Lyrics, WhisperModel, Word } from '../api'
import { percentile } from './analysis'

export type BrowserWhisperModel = WhisperModel | 'tiny' | 'base' | 'small'
const WORKER_MODEL: Record<BrowserWhisperModel, 'tiny' | 'base' | 'small'> = {
  accurate: 'small',
  fast: 'base',
  tiny: 'tiny',
  base: 'base',
  small: 'small',
}
/** Whisper's attention moves on to a word a little before it is sung. Measured on JamendoLyrics. */
const ONSET_DELAY = 0.04
export type LyricsPhase = 'decode' | 'download' | 'init' | 'detect' | 'transcribe' | 'done'
export type LyricsProgress = {
  phase: LyricsPhase
  progress: number
  step: string
  device?: 'webgpu' | 'wasm'
}

const MIN_WORD_SEC = 0.05
const PAUSE_SEC = 0.2
const RATE = 16000
const round = (n: number) => Math.round(n * 1000) / 1000

const HALLUCINATION_TOKEN =
  /^(?:\[[^\]]*\]|\([^)]*\)|♪+|♫+|music|applause|laughter|instrumental|silence|amara\.org|subtitles?)$/i
const CONTRACTION_OR_PUNCT = /^(?:['’](?:t|s|re|ve|ll|d|m|em|til|all)|n['’]t|[,.;:!?…]+|[)\]}]+)$/i

function emitProgress(detail: LyricsProgress, onStep?: (step: string) => void) {
  onStep?.(detail.step)
  window.dispatchEvent(new CustomEvent('beatcut:lyrics', { detail: detail.step }))
  window.dispatchEvent(new CustomEvent<LyricsProgress>('beatcut:lyrics-progress', { detail }))
}

/** Merge split punctuation/contractions onto the previous token and drop Whisper artifacts. */
function normalizeTokens(words: Word[]): Word[] {
  const out: Word[] = []
  let repeatCount = 0
  let lastNorm = ''
  for (const item of words) {
    if (!item || typeof item.word !== 'string' || !Number.isFinite(item.start)) continue
    const text = item.word.replace(/[\u200B-\u200D\uFEFF♪♫]+/g, '').trim()
    if (!text || HALLUCINATION_TOKEN.test(text)) continue
    const start = Math.max(0, item.start)
    const end = Number.isFinite(item.end) && item.end > start ? item.end : start + 0.3

    const prev = out.at(-1)
    if (prev && CONTRACTION_OR_PUNCT.test(text) && start - prev.end < 0.35) {
      prev.word = `${prev.word}${text}`
      prev.end = Math.max(prev.end, end)
      continue
    }

    const norm = text.toLowerCase().replace(/[^a-z0-9']+/g, '')
    if (norm && norm === lastNorm) {
      repeatCount++
      if (repeatCount >= 4 && prev && start - prev.start < 0.4) continue
    } else {
      repeatCount = 0
      lastNorm = norm
    }
    out.push({ word: text, start, end, ...(item.break_before ? { break_before: true } : {}) })
  }
  return out
}

/** Sort words, merge split contractions/punctuation, keep them inside the clip and stop them overlapping. */
export function cleanWords(words: Word[], length: number): Word[] {
  if (!Number.isFinite(length) || length <= 0) return []
  const sorted = words
    .filter((w) => w && typeof w.word === 'string' && Number.isFinite(w.start))
    .toSorted((a, b) => a.start - b.start)
  const merged = normalizeTokens(sorted)
  const cleaned: Word[] = []
  for (const item of merged) {
    const word = item.word.trim()
    const last = cleaned.at(-1)
    const start = Math.max(0, item.start, last ? last.start + MIN_WORD_SEC : 0)
    const end = Math.min(Math.max(item.end, start + MIN_WORD_SEC), length)
    if (!word || start >= length || end - start < MIN_WORD_SEC / 2) continue
    if (last) {
      const clampedPrevEnd = Math.max(last.start, Math.min(last.end, round(start)))
      if (clampedPrevEnd <= last.start) continue
      last.end = clampedPrevEnd
    }
    const rs = round(start)
    const re = round(end)
    if (re <= rs) continue
    cleaned.push({ word, start: rs, end: re, ...(item.break_before ? { break_before: true } : {}) })
  }
  return cleaned
}

/** Whisper stretches a word after a pause back into the silence; its end time is reliable. */
function tightenAfterPauses(words: Word[]): Word[] {
  if (!words.length) return words
  const gaps = words.map((w, i) => w.start - (i ? words[i - 1].end : 0))
  // Letters plus one, so short words like "I" get a realistic length.
  const pace = words
    .filter((_, i) => gaps[i] <= PAUSE_SEC)
    .map((w) => (w.end - w.start) / (w.word.length + 1))
    .filter((p) => Number.isFinite(p) && p > 0)
  if (!pace.length) return words
  const limit = 1.5 * percentile(pace, 50)
  if (!Number.isFinite(limit) || limit <= 0) return words
  return words.map((w, i) => {
    if (gaps[i] <= PAUSE_SEC) return w
    const maxStart = Math.max(w.start, w.end - MIN_WORD_SEC)
    const tightened = Math.min(maxStart, Math.max(w.start, w.end - limit * (w.word.length + 1)))
    return { ...w, start: round(tightened) }
  })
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

type PendingJob = {
  resolve: (words: Word[]) => void
  reject: (err: Error) => void
  onStep: (step: string) => void
}

let worker: Worker | null = null
let nextRequestId = 1
let activeRequestId: number | null = null
const pending = new Map<number, PendingJob>()

function ensureWorker(): Worker {
  if (worker) return worker
  const instance = new Worker(new URL('./lyrics.worker.ts', import.meta.url), { type: 'module' })
  instance.onmessage = ({ data }) => {
    const id = typeof data?.id === 'number' ? data.id : activeRequestId
    const job = id !== null && id !== undefined ? pending.get(id) : undefined
    if (data?.step) {
      const progress: LyricsProgress = {
        phase: data.phase ?? 'transcribe',
        progress: Number.isFinite(data.progress) ? data.progress : 0,
        step: String(data.step),
        device: data.device,
      }
      if (job) emitProgress(progress, job.onStep)
      else emitProgress(progress)
      return
    }
    if (!job || id === null || id === undefined) return
    pending.delete(id)
    if (activeRequestId === id) activeRequestId = null
    if (data?.cancelled) {
      job.reject(new Error('Transcription cancelled.'))
    } else if (data?.error) {
      job.reject(new Error(String(data.error)))
    } else {
      job.resolve(Array.isArray(data?.words) ? data.words : [])
    }
  }
  const failAll = () => {
    worker = null
    activeRequestId = null
    const err = new Error('Listening for lyrics stopped working. Reload the page and try again.')
    for (const job of pending.values()) job.reject(err)
    pending.clear()
  }
  instance.onerror = failAll
  instance.onmessageerror = failAll
  worker = instance
  return instance
}

/** Cancel the currently running browser transcription job, if any. */
export function cancelTranscription(): void {
  if (!worker || activeRequestId === null) return
  const id = activeRequestId
  activeRequestId = null
  worker.postMessage({ type: 'cancel', id })
  const job = pending.get(id)
  if (job) {
    pending.delete(id)
    job.reject(new Error('Transcription cancelled.'))
  }
}

/** Release the cached Whisper model and terminate the background worker. */
export function disposeTranscriptionWorker(): void {
  cancelTranscription()
  if (!worker) return
  const old = worker
  worker = null
  try {
    old.postMessage({ type: 'dispose' })
  } catch {
    // Worker may already be closed.
  }
  old.terminate()
}

export async function transcribe(
  song: Blob,
  start: number,
  end: number,
  model: BrowserWhisperModel,
  onStep: (step: string) => void,
): Promise<Word[]> {
  if (activeRequestId !== null) cancelTranscription()
  emitProgress({ phase: 'decode', progress: 0, step: 'Decoding audio…' }, onStep)

  let whole: AudioBuffer
  try {
    whole = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await song.arrayBuffer())
  } catch {
    throw new Error("This audio couldn't be decoded in the browser. Try another .mp3, .wav, or .m4a file.")
  }

  const safeStart = Math.max(0, Math.min(start, whole.duration))
  const safeEnd = Math.max(safeStart, Math.min(end, whole.duration))
  const length = safeEnd - safeStart
  if (length < 0.1) throw new Error('The selected section is too short to transcribe.')

  const audio = mixDown(whole).slice(Math.round(safeStart * RATE), Math.round(safeEnd * RATE))
  if (!audio.length) throw new Error('No audio samples found in the selected section.')

  const running = ensureWorker()
  const id = nextRequestId++
  activeRequestId = id

  const words = await new Promise<Word[]>((resolve, reject) => {
    pending.set(id, { resolve, reject, onStep })
    running.postMessage({ id, type: 'transcribe', audio, model: WORKER_MODEL[model] ?? 'small' }, [audio.buffer])
  })
  const later = words.map((w) => ({ ...w, start: Math.min(w.start + ONSET_DELAY, Math.max(w.start, w.end - 0.05)) }))
  return tightenAfterPauses(cleanWords(later, length))
}

/** All channels averaged into one. */
export function mixDown(buffer: AudioBuffer): Float32Array<ArrayBuffer> {
  const mono = new Float32Array(buffer.length)
  const channels = buffer.numberOfChannels
  if (!channels) return mono
  const inv = 1 / channels
  for (let c = 0; c < channels; c++) {
    const channel = buffer.getChannelData(c)
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] * inv
  }
  return mono
}
