// Speech recognition in the browser. The model is downloaded once; the song never leaves the device.
import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

type Request = { audio: Float32Array; model: 'base' | 'small' }
type Chunk = { text: string; timestamp: [number, number | null] }

const loaded = new Map<string, Promise<AutomaticSpeechRecognitionPipeline>>()

/**
 * This version of the library times each word by the attention of its own step, but
 * Whisper looks at a word while choosing it, one step earlier. Without this,
 * every word starts when it should end.
 */
function fixTiming(transcriber: AutomaticSpeechRecognitionPipeline) {
  const model = transcriber.model as unknown as { _extract_token_timestamps(...args: unknown[]): { data: Float32Array } }
  const extract = model._extract_token_timestamps.bind(model)
  model._extract_token_timestamps = (...args) => {
    const times = extract(...args)
    times.data.copyWithin(1, 0)
    return times
  }
  return transcriber
}

async function load(model: string): Promise<AutomaticSpeechRecognitionPipeline> {
  const progress_callback = (info: { status: string; progress?: number }) => {
    if (info.status === 'progress_total') self.postMessage({ step: `Downloading once… ${Math.round(info.progress ?? 0)}%` })
  }
  const name = `onnx-community/whisper-${model}_timestamped`
  const gpu = 'gpu' in navigator && (await (navigator.gpu as { requestAdapter(): Promise<unknown> }).requestAdapter().catch(() => null))
  if (gpu) {
    try {
      return await pipeline('automatic-speech-recognition', name, {
        device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, progress_callback,
      })
    } catch (e) {
      console.warn('Graphics card not usable for lyrics, using the processor', e)
    }
  }
  return pipeline('automatic-speech-recognition', name, { device: 'wasm', dtype: 'q8', progress_callback })
}

const RATE = 16000
const WINDOW = 30 // seconds the model hears at once

/** Whisper's own guess at the language, from the middle of the song where there's likely singing. */
async function detectLanguage(transcriber: AutomaticSpeechRecognitionPipeline, audio: Float32Array): Promise<string> {
  const start = Math.max(0, Math.floor((audio.length - WINDOW * RATE) / 2))
  const { input_features } = await transcriber.processor(audio.subarray(start, start + WINDOW * RATE))
  const begin = transcriber.tokenizer.convert_tokens_to_ids(['<|startoftranscript|>'])[0]
  const output = await transcriber.model.generate({
    inputs: input_features, decoder_input_ids: [[begin]], max_new_tokens: 1,
  } as never)
  const token = transcriber.tokenizer.decode((output as { tolist(): bigint[][] }).tolist()[0].slice(-1), { skip_special_tokens: false })
  return /^<\|([a-z]{2,3})\|>$/.exec(token)?.[1] ?? 'en'
}

async function listen(transcriber: AutomaticSpeechRecognitionPipeline, audio: Float32Array) {
  const language = await detectLanguage(transcriber, audio)
  const length = audio.length / RATE
  const words: { word: string; start: number; end: number }[] = []
  for (let at = 0; at < length - 0.1; ) {
    self.postMessage({ step: `Listening… ${Math.round((100 * at) / length)}%` })
    const part = audio.slice(Math.round(at * RATE), Math.round((at + WINDOW) * RATE))
    const result = await transcriber(part, { return_timestamps: 'word', language, task: 'transcribe' })
    const chunks = ((Array.isArray(result) ? result[0] : result).chunks ?? []) as unknown as Chunk[]
    const last = at + WINDOW >= length
    // The final word may be cut off, so the next part starts with it.
    const heard = chunks
      .map(({ text, timestamp: [start, end] }) => ({ word: text, start, end: end ?? start + 0.3 }))
      .filter((w) => last || w.end < WINDOW - 1)
    words.push(...heard.map((w) => ({ ...w, start: w.start + at, end: w.end + at })))
    const until = heard.at(-1)?.end ?? 0
    at += last ? WINDOW : until > WINDOW / 2 ? until : WINDOW - 1
  }
  return words
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    if (!loaded.has(data.model)) loaded.set(data.model, load(data.model).then(fixTiming))
    const transcriber = await loaded.get(data.model)!.catch((e) => {
      loaded.delete(data.model)
      console.error(e)
      throw new Error("The lyrics model couldn't be downloaded. Check your internet connection, then try again.")
    })
    self.postMessage({ words: await listen(transcriber, data.audio) })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
}
