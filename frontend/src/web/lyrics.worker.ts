// Speech recognition in the browser. The model is downloaded once; the song never leaves the device.
import { pipeline, Tensor, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

export type WorkerModel = 'tiny' | 'base' | 'small'
type Phase = 'download' | 'init' | 'detect' | 'transcribe' | 'done'
type Device = 'webgpu' | 'wasm'

type TranscribeRequest = {
  id?: number
  type?: 'transcribe'
  audio: Float32Array
  model: WorkerModel
}
type ControlRequest = { type: 'cancel'; id?: number } | { type: 'dispose' }
type Request = TranscribeRequest | ControlRequest

type RawChunk = { text?: string; timestamp?: [number | null, number | null] }
type TimedWord = { word: string; start: number; end: number }

const RATE = 16000
const WINDOW = 29 // 30s windows trip a Transformers.js timestamp bug
const SILENCE_RMS = 0.008
const MAX_SILENT_GAIN = 6

const MODEL_IDS: Record<WorkerModel, string> = {
  tiny: 'onnx-community/whisper-tiny_timestamped',
  base: 'onnx-community/whisper-base_timestamped',
  small: 'onnx-community/whisper-small_timestamped',
}

// Common Whisper hallucinations on songs, intros, and heavy instrumentals.
const ARTIFACT_LINE =
  /^(?:\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪+|♫+|thank(?:s| you)(?: so much| very much)?(?: for (?:watching|listening))?\.?|please subscribe\.?|subscribe(?: to my channel)?\.?|subtitles? by .*|captions? by .*|transcribed by .*|www\.[^\s]+|https?:\/\/[^\s]+|amara\.org|mbc news|music|applause|laughter|instrumental|silence)$/i

let cached: {
  key: string
  device: Device
  promise: Promise<AutomaticSpeechRecognitionPipeline>
} | null = null
let activeCancelId: number | null = null
let cancelAll = false

function emitProgress(id: number | undefined, phase: Phase, progress: number, step: string, device?: Device) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(progress) ? Math.round(progress) : 0))
  self.postMessage({ id, phase, progress: clamped, step, device })
}

function isCancelled(id: number | undefined): boolean {
  return cancelAll || (id !== undefined && activeCancelId === id)
}

/**
 * This version of the library times each word by the attention of its own step, but
 * Whisper looks at a word while choosing it, one step earlier. Without this,
 * every word starts when it should end.
 */
function fixTiming(transcriber: AutomaticSpeechRecognitionPipeline) {
  const model = transcriber.model as unknown as {
    _extract_token_timestamps?: (...args: unknown[]) => { data: Float32Array; dims?: number[] }
  }
  if (typeof model._extract_token_timestamps !== 'function') return transcriber
  const extract = model._extract_token_timestamps.bind(model)
  model._extract_token_timestamps = (...args) => {
    const times = extract(...args)
    const data = times?.data
    if (data && data.length > 1) {
      const rows = times.dims?.[0] ?? 1
      const cols = rows > 1 ? Math.floor(data.length / rows) : data.length
      if (cols > 1) {
        for (let r = 0; r < rows; r++) {
          const offset = r * cols
          data.copyWithin(offset + 1, offset, offset + cols - 1)
        }
      }
    }
    return times
  }
  return transcriber
}

async function disposeCached() {
  if (!cached) return
  const entry = cached
  cached = null
  try {
    const pipe = await entry.promise
    await pipe.dispose?.()
  } catch {
    // Ignore errors while tearing down a failed or already-disposed session.
  }
}

function friendlyLoadError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error)
  if (/fetch|network|offline|failed to load|status|timeout|err_/i.test(message)) {
    return new Error("The lyrics model couldn't be downloaded. Check your internet connection, then try again.")
  }
  if (/memory|oom|allocation|buffer/i.test(message)) {
    return new Error('Not enough memory to load this model. Try a smaller model (Tiny or Base).')
  }
  return new Error(`Could not initialize the lyrics model: ${message}`)
}

async function hasWebGpu(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator)) return false
  try {
    const adapter = await (navigator.gpu as { requestAdapter(): Promise<unknown> }).requestAdapter()
    return Boolean(adapter)
  } catch {
    return false
  }
}

async function loadPipeline(
  model: WorkerModel,
  id: number | undefined,
  forceWasm = false,
): Promise<{ transcriber: AutomaticSpeechRecognitionPipeline; device: Device }> {
  const name = MODEL_IDS[model] ?? MODEL_IDS.small
  let device: Device = !forceWasm && (await hasWebGpu()) ? 'webgpu' : 'wasm'
  const progress_callback = (info: { status: string; progress?: number; file?: string }) => {
    if (info.status === 'progress_total') {
      const pct = Number.isFinite(info.progress) ? Math.round(info.progress!) : 0
      if (pct >= 100) {
        emitProgress(id, 'init', 96, `Loading ${model} model into memory…`, device)
      } else {
        emitProgress(id, 'download', pct, `Downloading ${model} model… ${pct}%`, device)
      }
    } else if (info.status === 'initiate' && info.file?.endsWith('.onnx')) {
      emitProgress(id, 'download', 2, `Preparing ${model} model…`, device)
    } else if (info.status === 'ready') {
      emitProgress(id, 'init', 100, `Model ready (${device === 'webgpu' ? 'WebGPU' : 'CPU'})`, device)
    }
  }

  if (device === 'webgpu') {
    try {
      const pipe = await pipeline('automatic-speech-recognition', name, {
        device: 'webgpu',
        dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
        progress_callback,
      })
      return { transcriber: fixTiming(pipe), device }
    } catch (e) {
      console.warn('WebGPU unavailable for lyrics, falling back to WASM CPU', e)
      device = 'wasm'
      emitProgress(id, 'init', 10, 'Switching to CPU mode…', device)
    }
  }

  const pipe = await pipeline('automatic-speech-recognition', name, {
    device: 'wasm',
    dtype: 'q8',
    progress_callback,
  })
  return { transcriber: fixTiming(pipe), device: 'wasm' }
}

async function getTranscriber(
  model: WorkerModel,
  id: number | undefined,
  forceWasm = false,
): Promise<{ transcriber: AutomaticSpeechRecognitionPipeline; device: Device }> {
  const key = `${model}:${forceWasm ? 'wasm' : 'auto'}`
  if (cached && cached.key !== key) {
    await disposeCached()
  }
  if (!cached) {
    let resolvedDevice: Device = forceWasm ? 'wasm' : 'webgpu'
    const promise = loadPipeline(model, id, forceWasm).then((res) => {
      resolvedDevice = res.device
      if (cached && cached.promise === promise) cached.device = res.device
      return res.transcriber
    })
    cached = { key, device: resolvedDevice, promise }
  }
  try {
    const transcriber = await cached.promise
    return { transcriber, device: cached.device }
  } catch (e) {
    cached = null
    console.error(e)
    throw friendlyLoadError(e)
  }
}

/**
 * Remove DC offset, cut bass and air that hide the vocal, and lift quiet tracks.
 * Whisper hears sung words more clearly once the kick and cymbals are pulled back.
 */
function preprocessAudio(input: Float32Array): Float32Array {
  if (!input.length) return input
  let mean = 0
  for (let i = 0; i < input.length; i++) mean += input[i]
  mean /= input.length

  const out = new Float32Array(input.length)
  const dt = 1 / RATE
  // ~140 Hz high-pass, then a ~4.8 kHz low-pass so the vocal band stays forward.
  const hpRc = 1 / (2 * Math.PI * 140)
  const hpAlpha = hpRc / (hpRc + dt)
  const lpRc = 1 / (2 * Math.PI * 4800)
  const lpAlpha = dt / (lpRc + dt)
  let prevX = 0
  let prevY = 0
  let low = 0
  let peak = 0
  for (let i = 0; i < input.length; i++) {
    const x = input[i] - mean
    const high = hpAlpha * (prevY + x - prevX)
    prevX = x
    prevY = high
    low += lpAlpha * (high - low)
    out[i] = low
    const abs = low < 0 ? -low : low
    if (abs > peak) peak = abs
  }

  if (peak > 0.005 && peak < 0.25) {
    const gain = Math.min(MAX_SILENT_GAIN, 0.7 / peak)
    for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i] * gain))
  }
  return out
}

function rms(samples: Float32Array): number {
  if (!samples.length) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / samples.length)
}

/**
 * Pick the 30s window most likely to contain singing rather than an intro or silence.
 * Scores mid-band activity (approximated via first-difference energy vs raw energy).
 */
function findVocalWindowStart(audio: Float32Array): number {
  const winLen = WINDOW * RATE
  if (audio.length <= winLen) return 0
  const hop = 5 * RATE
  let bestStart = Math.floor((audio.length - winLen) / 2)
  let bestScore = -1
  for (let start = 0; start <= audio.length - winLen; start += hop) {
    const end = start + winLen
    let energy = 0
    let midDiff = 0
    // Sample every 4th point for instant scoring (< 2ms on a 4-minute song).
    for (let i = start + 4; i < end; i += 4) {
      const s = audio[i]
      energy += s * s
      const d = s - audio[i - 4]
      midDiff += d * d
    }
    const count = (end - start) / 4
    const level = Math.sqrt(energy / count)
    if (level < SILENCE_RMS) continue
    // Mid/high energy scaled against overall loudness favors vocal regions over sub-bass breaks.
    const vocalScore = Math.sqrt(midDiff / count) * Math.min(1, level / 0.12)
    if (vocalScore > bestScore) {
      bestScore = vocalScore
      bestStart = start
    }
  }
  return bestStart
}

/** Whisper's own guess at the language, from the strongest vocal-energy window. */
async function detectLanguage(
  transcriber: AutomaticSpeechRecognitionPipeline,
  audio: Float32Array,
): Promise<string> {
  const start = findVocalWindowStart(audio)
  const slice = audio.subarray(start, Math.min(audio.length, start + WINDOW * RATE))
  if (rms(slice) < SILENCE_RMS) return 'en'

  let inputFeatures: Tensor | null = null
  let output: Record<string, Tensor> | null = null
  try {
    const processed = (await transcriber.processor(slice)) as { input_features: Tensor }
    inputFeatures = processed.input_features
    const begin = transcriber.tokenizer.convert_tokens_to_ids(['<|startoftranscript|>'])[0]
    const model = transcriber.model as unknown as ((inputs: Record<string, unknown>) => Promise<Record<string, Tensor>>) & {
      generation_config: { lang_to_id?: Record<string, number> }
    }
    output = await model({ input_features: inputFeatures, decoder_input_ids: new Tensor('int64', BigInt64Array.of(BigInt(begin)), [1, 1]) })
    const logits = output.logits.data as Float32Array
    const ids = Object.entries(model.generation_config.lang_to_id ?? {})
    if (!ids.length) return 'en'
    const top = Math.max(...ids.map(([, i]) => logits[logits.length - output!.logits.dims[2] + i]))
    const odds = ids.map(([t, i]) => [t.slice(2, -2), Math.exp(logits[logits.length - output!.logits.dims[2] + i] - top)] as const)
    const sum = odds.reduce((a, [, p]) => a + p, 0)
    const [best, p] = odds.reduce((a, b) => (b[1] > a[1] ? b : a))
    const english = odds.find(([t]) => t === 'en')?.[1] ?? 0
    // A wrong language ruins every word, so anything unclear counts as English.
    return p / sum >= 0.5 && p > 2 * english ? best : 'en'
  } catch (e) {
    console.warn('Language detection failed, defaulting to English', e)
    return 'en'
  } finally {
    inputFeatures?.dispose?.()
    if (output) for (const t of Object.values(output)) t?.dispose?.()
  }
}

function isHallucinationWord(raw: string): boolean {
  const cleaned = raw.trim().replace(/[♪♫]+/g, '').trim()
  if (!cleaned) return true
  if (ARTIFACT_LINE.test(cleaned)) return true
  // Filter standalone brackets like "[Music" or "applause]" emitted per-word.
  if (/^[\[\](*]+[A-Za-z0-9_.\s-]*[\]\])*$/.test(cleaned) && /[\[\]()]/.test(cleaned)) return true
  return false
}

function normalizeToken(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9']+/g, '')
}

function filterWindowWords(rawWords: TimedWord[]): TimedWord[] {
  const kept: TimedWord[] = []
  // Check full-window text for classic Whisper outro/music hallucinations.
  const full = rawWords.map((w) => w.word.trim()).join(' ').trim()
  if (!full || ARTIFACT_LINE.test(full)) return []

  let repeatCount = 0
  let lastNorm = ''
  for (const w of rawWords) {
    const text = w.word.replace(/[♪♫]+/g, '').trim()
    if (!text || isHallucinationWord(text)) continue
    if (!Number.isFinite(w.start)) continue
    const start = Math.max(0, w.start)
    const end = Number.isFinite(w.end) && w.end > start ? w.end : start + 0.3
    const norm = normalizeToken(text)
    if (norm && norm === lastNorm) {
      repeatCount++
      // Collapse runaway Whisper loops (same word 5+ times in a row very tightly packed).
      const prev = kept.at(-1)
      if (repeatCount >= 4 && prev && start - prev.start < 0.4) continue
    } else {
      repeatCount = 0
      lastNorm = norm
    }
    kept.push({ word: text, start, end })
  }
  return kept
}

async function listen(
  transcriber: AutomaticSpeechRecognitionPipeline,
  audio: Float32Array,
  id: number | undefined,
  device: Device,
): Promise<TimedWord[] | null> {
  if (isCancelled(id)) return null
  emitProgress(id, 'detect', 5, 'Detecting song language…', device)
  const language = await detectLanguage(transcriber, audio)
  if (isCancelled(id)) return null

  const length = audio.length / RATE
  const words: TimedWord[] = []
  for (let at = 0; at < length - 0.1; ) {
    if (isCancelled(id)) return null
    const pct = Math.min(99, Math.max(5, Math.round((100 * at) / Math.max(length, 0.1))))
    emitProgress(id, 'transcribe', pct, `Listening… ${pct}%`, device)

    const sliceStart = Math.round(at * RATE)
    const sliceEnd = Math.min(audio.length, Math.round((at + WINDOW) * RATE))
    const part = audio.slice(sliceStart, sliceEnd)
    const last = at + WINDOW >= length

    // Skip near-silent instrumental/blank windows to save time and avoid hallucinations.
    if (rms(part) < SILENCE_RMS) {
      at += last ? WINDOW : WINDOW - 1
      continue
    }

    const result = await transcriber(part, {
      return_timestamps: 'word',
      language,
      task: 'transcribe',
      repetition_penalty: 1.08,
    })
    if (isCancelled(id)) return null

    const chunks = ((Array.isArray(result) ? result[0] : result).chunks ?? []) as unknown as RawChunk[]
    const windowDuration = part.length / RATE
    // The final word near a window cut may be truncated, so re-hear it in the next window.
    const mapped = chunks
      .map((chunk): TimedWord | null => {
        const ts = chunk.timestamp
        if (!ts || !Number.isFinite(ts[0])) return null
        const s = Math.max(0, Number(ts[0]))
        const e = Number.isFinite(ts[1]) && Number(ts[1]) > s ? Number(ts[1]) : Math.min(windowDuration, s + 0.3)
        return { word: String(chunk.text ?? ''), start: s, end: e }
      })
      .filter((w): w is TimedWord => w !== null && (last || w.end < WINDOW - 1))

    const heard = filterWindowWords(mapped)
    for (const w of heard) {
      const shifted: TimedWord = { word: w.word, start: w.start + at, end: w.end + at }
      const prev = words.at(-1)
      // Deduplicate boundary word echoed across overlapping windows.
      if (
        prev &&
        normalizeToken(prev.word) === normalizeToken(shifted.word) &&
        Math.abs(shifted.start - prev.start) < 0.14
      ) {
        continue
      }
      words.push(shifted)
    }

    const rawUntil = heard.at(-1)?.end ?? 0
    const safeAdvance = last
      ? WINDOW
      : Number.isFinite(rawUntil) && rawUntil > WINDOW / 2
        ? Math.min(WINDOW - 0.5, Math.max(1, rawUntil))
        : WINDOW - 1
    at += safeAdvance
  }
  emitProgress(id, 'done', 100, 'Cleaning up timings…', device)
  return words
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  if ('type' in data && data.type === 'cancel') {
    if (data.id !== undefined) activeCancelId = data.id
    else cancelAll = true
    return
  }
  if ('type' in data && data.type === 'dispose') {
    cancelAll = true
    await disposeCached()
    return
  }

  const req = data as TranscribeRequest
  const id = req.id
  cancelAll = false
  if (id !== undefined && activeCancelId === id) activeCancelId = null

  try {
    const audio = preprocessAudio(req.audio)
    let { transcriber, device } = await getTranscriber(req.model, id, false)
    if (isCancelled(id)) {
      self.postMessage({ id, cancelled: true })
      return
    }

    let words: TimedWord[] | null
    try {
      words = await listen(transcriber, audio, id, device)
    } catch (e) {
      // If WebGPU succeeded at load time but crashed during inference, retry transparently on WASM.
      if (device === 'webgpu' && !isCancelled(id)) {
        console.warn('WebGPU inference failed, retrying on CPU WASM', e)
        emitProgress(id, 'init', 10, 'Graphics card error — retrying on CPU…', 'wasm')
        await disposeCached()
        const fallback = await getTranscriber(req.model, id, true)
        transcriber = fallback.transcriber
        device = fallback.device
        words = await listen(transcriber, audio, id, device)
      } else {
        throw e
      }
    }

    if (words === null || isCancelled(id)) {
      self.postMessage({ id, cancelled: true })
      return
    }
    self.postMessage({ id, words })
  } catch (e) {
    self.postMessage({ id, error: e instanceof Error ? e.message : String(e) })
  }
}
