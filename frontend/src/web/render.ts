// Makes one video in the browser: decodes the clips, draws each frame and encodes an MP4.
import {
  ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, CanvasSource, Input, Mp4OutputFormat,
  Output, VideoSampleSink, canEncodeAudio, canEncodeVideo, type VideoSample,
} from 'mediabunny'
import { captionPainter, HEIGHT, makeEndingCard, WIDTH } from './captions'
import { endingStart, FPS, toFrames } from './plan'
import type { Recipe } from './store'

const BAR_SHARE = 0.11

export class Cancelled extends Error {}

type Job = {
  recipe: Recipe
  song: Blob
  cover: Blob | null
  clips: Map<string, Blob>
  onProgress: (share: number) => void
  cancelled: () => boolean
}

export const toJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture couldn't be saved."))), 'image/jpeg', 0.85),
  )

/** Just the trimmed part of the song. */
async function cutSong(song: Blob, start: number, end: number): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, 1, 48000)
  const whole = await context.decodeAudioData(await song.arrayBuffer())
  const from = Math.round(start * 48000), length = Math.round((end - start) * 48000)
  const part = context.createBuffer(2, length, 48000)
  for (const side of [0, 1]) {
    part.copyToChannel(whole.getChannelData(Math.min(side, whole.numberOfChannels - 1)).subarray(from, from + length), side)
  }
  return part
}

/** One clip's frames at the video's own frame rate, looping if the clip is too short. */
async function* framesOf(sink: VideoSampleSink, first: number, end: number, start: number, count: number) {
  const length = Math.max(1 / FPS, end - first)
  const times = Array.from({ length: count }, (_, i) => first + ((start + i / FPS) % length) + 0.001)
  yield* sink.samplesAtTimestamps(times)
}

/** Random light and dark specks, moved around for each frame. */
function makeGrain(percent: number): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 })
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(512, 512)
  for (let i = 0; i < image.data.length; i += 4) {
    const amount = (Math.random() - 0.5) * percent * 0.3
    image.data.fill(amount > 0 ? 255 : 0, i, i + 3)
    image.data[i + 3] = Math.round(Math.abs(amount) * 2)
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

export async function renderVideo({ recipe, song, cover, clips, onProgress, cancelled }: Job): Promise<{ file: Blob; thumb: Blob }> {
  const { style, plan, trim, draft } = recipe
  const width = draft ? WIDTH / 2 : WIDTH, height = draft ? HEIGHT / 2 : HEIGHT
  const video = { codec: 'avc' as const, bitrate: draft ? 1_800_000 : 12_000_000, keyFrameInterval: 2 }
  if (!(await canEncodeVideo('avc', { width, height, bitrate: video.bitrate }))) {
    throw new Error("This browser can't make videos. Use an up-to-date Chrome, Edge or Safari.")
  }
  if (!(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, bitrate: 192_000 }))) {
    const { registerAacEncoder } = await import('@mediabunny/aac-encoder')
    registerAacEncoder()
  }

  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.imageSmoothingQuality = 'high'
  const ending = style.ending && cover ? endingStart(plan, style.ending_seconds) : null
  const card = ending === null ? null : makeEndingCard(await createImageBitmap(cover!))
  const drawText = captionPainter({ words: recipe.words, hook: recipe.hook, look: recipe.look, style, ending })
  const pulses = style.beat_zoom
    ? recipe.downbeats.filter((t) => t >= trim[0] - 0.01 && t < trim[1]).map((t) => Math.round((t - trim[0]) * FPS))
    : []
  const grain = style.grain ? ctx.createPattern(makeGrain(style.grain), 'repeat') : null
  const vignette = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.hypot(width, height) / 2)
  for (let i = 0; i <= 10; i++) vignette.addColorStop(i / 10, `rgb(0 0 0 / ${1 - Math.cos((Math.PI / 4.5) * (i / 10)) ** 4})`)

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const picture = new CanvasSource(canvas, video)
  const sound = new AudioBufferSource({ codec: 'aac', bitrate: 192_000 })
  output.addVideoTrack(picture, { frameRate: FPS })
  output.addAudioTrack(sound)

  const inputs = new Map<string, Promise<{ input: Input; sink: VideoSampleSink; first: number; end: number }>>()
  const openClip = (id: string) => {
    if (!inputs.has(id)) {
      inputs.set(id, (async () => {
        const input = new Input({ source: new BlobSource(clips.get(id)!), formats: ALL_FORMATS })
        const track = (await input.getPrimaryVideoTrack())!
        return { input, sink: new VideoSampleSink(track), first: await track.getFirstTimestamp(), end: await track.computeDuration() }
      })())
    }
    return inputs.get(id)!
  }

  let thumb: Blob | null = null
  let sample: VideoSample | null = null
  try {
    await output.start()
    await sound.add(await cutSong(song, ...trim))
    const lengths = toFrames(plan), total = lengths.reduce((a, b) => a + b, 0)
    let frame = 0
    for (const [index, count] of lengths.entries()) {
      const shot = recipe.shots[index]
      const { sink, first, end } = await openClip(shot.clip)
      for await (const next of framesOf(sink, first, end, shot.start, count)) {
        if (cancelled()) {
          next?.close()
          throw new Cancelled()
        }
        if (next) {
          sample?.close()
          sample = next
        }
        const time = frame / FPS
        if (card && time >= ending! - 0.5 / FPS) ctx.drawImage(card, 0, 0, width, height)
        else {
          if (sample) {
            const zoom = 1 + 0.04 * pulses.reduce((sum, f) => sum + (frame >= f && frame <= f + 9 ? 1 - (frame - f) / 9 : 0), 0)
            const scale = Math.max(width / sample.displayWidth, height / sample.displayHeight) * zoom
            const w = sample.displayWidth * scale, h = sample.displayHeight * scale
            sample.draw(ctx, (width - w) / 2, (height - h) / 2, w, h)
          }
          if (style.dark_overlay) {
            ctx.fillStyle = `rgb(0 0 0 / ${style.dark_overlay / 100})`
            ctx.fillRect(0, 0, width, height)
          }
          if (style.vignette) {
            ctx.fillStyle = vignette
            ctx.fillRect(0, 0, width, height)
          }
          if (grain) {
            const x = Math.floor(Math.random() * 512), y = Math.floor(Math.random() * 512)
            ctx.save()
            ctx.translate(-x, -y)
            ctx.fillStyle = grain
            ctx.fillRect(0, 0, width + x, height + y)
            ctx.restore()
          }
          if (style.bars) {
            const bar = Math.round(height * BAR_SHARE)
            ctx.fillStyle = '#000000'
            ctx.fillRect(0, 0, width, bar)
            ctx.fillRect(0, height - bar, width, bar)
          }
        }
        ctx.save()
        ctx.scale(width / WIDTH, height / HEIGHT)
        drawText(ctx, time)
        ctx.restore()

        await picture.add(time, 1 / FPS)
        if (frame === Math.min(FPS, total - 1)) {
          const small = Object.assign(document.createElement('canvas'), { width: 120, height: 214 })
          small.getContext('2d')!.drawImage(canvas, 0, 0, 120, 214)
          thumb = await toJpeg(small)
        }
        frame++
        onProgress(frame / total)
      }
    }
    await output.finalize()
    return { file: new Blob([output.target.buffer!], { type: 'video/mp4' }), thumb: thumb! }
  } catch (e) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {})
    throw e
  } finally {
    sample?.close()
    for (const opened of inputs.values()) opened.then(({ input }) => input.dispose(), () => {})
  }
}
