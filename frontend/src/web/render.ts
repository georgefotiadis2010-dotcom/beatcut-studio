// Makes one video in the browser: decodes the clips, draws each frame and encodes an MP4.
import {
  ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, CanvasSource, Input, Mp4OutputFormat,
  Output, VideoSampleSink, canEncodeAudio, canEncodeVideo, type VideoSample,
} from 'mediabunny'
import { captionPainter, HEIGHT, makeEndingCard, WIDTH } from './captions'
import {
  applyColorMatch,
  computeColorStats,
  createFilterProcessor,
  DEFAULT_DOTS_COLOR,
  DEFAULT_DOTS_SIZE,
  DEFAULT_GODRAYS_INTENSITY,
  DEFAULT_MONITOR_SCHEME,
  drawOverlays,
  drawTransition,
  getBarShare,
  makeGrainCanvas,
  resolveVideoFilter,
  type ColorStats,
} from './filters'
import { lazy } from './lazy'
import { endingStart, FPS, toFrames } from './plan'
import { shotDurations, sourceTime } from '../shots'
import type { Recipe } from './store'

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

/** Just the trimmed part of the song, with optional 0.4s seamless loop tail-to-head crossfade. */
async function cutSong(song: Blob, start: number, end: number, seamlessLoop = false): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, 1, 48000)
  const whole = await context.decodeAudioData(await song.arrayBuffer())
  const from = Math.round(start * 48000), length = Math.round((end - start) * 48000)
  const part = context.createBuffer(2, length, 48000)
  const fadeLen = seamlessLoop && length >= 48000 ? Math.min(Math.round(0.4 * 48000), Math.floor(length / 4)) : 0
  const hasPreRoll = fadeLen > 0 && from >= fadeLen

  for (const side of [0, 1]) {
    const ch = whole.getChannelData(Math.min(side, whole.numberOfChannels - 1))
    const out = part.getChannelData(side)
    out.set(ch.subarray(from, Math.min(ch.length, from + length)))
    if (fadeLen > 0) {
      for (let i = 0; i < fadeLen; i++) {
        const p = i / Math.max(1, fadeLen - 1)
        const idx = length - fadeLen + i
        if (hasPreRoll) {
          // Equal-power crossfade tail into audio immediately before `start` for click-free beat-locked loops
          out[idx] = out[idx] * Math.cos(p * Math.PI * 0.5) + ch[from - fadeLen + i] * Math.sin(p * Math.PI * 0.5)
        } else {
          // Soft cosine fade-out + micro fade-in when trimmed right at 0:00
          out[idx] *= Math.cos(p * Math.PI * 0.5)
        }
      }
      if (!hasPreRoll) {
        const micro = Math.min(960, length) // 20ms click guard
        for (let i = 0; i < micro; i++) out[i] *= i / Math.max(1, micro - 1)
      }
    }
  }
  return part
}

/** One clip's frames at the video's own frame rate, looping if short and optionally ramping 0.5x -> 1x on drop cuts. */
async function* framesOf(
  sink: VideoSampleSink,
  first: number,
  end: number,
  shot: Recipe['shots'][number],
  count: number,
  speedRamp = false,
) {
  const length = Math.max(1 / FPS, end - first)
  const duration = count / FPS
  const rampFrames = Math.max(1, count * 0.45)
  let local = 0
  const times = Array.from({ length: count }, (_, i) => {
    const t = first + sourceTime(shot, local, duration, length) + 0.001
    if (speedRamp) {
      const p = Math.min(1, i / rampFrames)
      local += (0.5 + 0.5 * (1 - (1 - p) ** 2)) / FPS
    } else {
      local += 1 / FPS
    }
    return t
  })
  yield* sink.samplesAtTimestamps(times)
}

/** Random grain texture sized to the export frame. */
const makeGrain = (percent: number) => makeGrainCanvas(percent > 0 ? 512 : 16)

export async function renderVideo({ recipe, song, cover, clips, onProgress, cancelled }: Job): Promise<{ file: Blob; thumb: Blob }> {
  const { style, plan, trim, draft } = recipe
  const width = draft ? WIDTH / 2 : WIDTH, height = draft ? HEIGHT / 2 : HEIGHT
  const video = { codec: 'avc' as const, bitrate: draft ? 1_800_000 : 12_000_000, keyFrameInterval: 2 }
  if (!(await canEncodeVideo('avc', { width, height, bitrate: video.bitrate }))) {
    throw new Error("This browser can't make videos. Use an up-to-date Chrome, Edge or Safari.")
  }
  if (!(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, bitrate: 192_000 }))) {
    const { registerAacEncoder } = await lazy(() => import('@mediabunny/aac-encoder'))
    registerAacEncoder()
  }

  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.imageSmoothingQuality = 'high'
  const ending = style.ending && cover ? endingStart(plan, style.ending_seconds) : null
  const card = ending === null ? null : makeEndingCard(await createImageBitmap(cover!))
  const barShare = getBarShare(style.bars, style.bar_mode)
  const videoFilter = resolveVideoFilter(style.video_filter)
  const dotsSize = style.dots_size ?? DEFAULT_DOTS_SIZE
  const dotsColorMode = style.dots_color ?? DEFAULT_DOTS_COLOR
  const monitorScheme = style.monitor_scheme ?? DEFAULT_MONITOR_SCHEME
  const phosphorScheme = style.phosphor_scheme ?? 'green'
  const phosphorMode = style.phosphor_mode ?? 'dot'
  const phosphorDensity = style.phosphor_density ?? 'med'
  const filterIntensity = style.filter_intensity ?? (videoFilter === 'godrays' ? DEFAULT_GODRAYS_INTENSITY : 1)
  const anyShotFilter = recipe.shots.some((shot) => resolveVideoFilter(shot.filter) !== 'none')
  const seamlessLoop = Boolean(style.seamless_loop)
  const transition = style.transition ?? 'none'
  const speedRamp = Boolean(style.speed_ramp)
  const autoColorMatch = Boolean(style.auto_color_match)
  const processor = videoFilter !== 'none' || anyShotFilter ? createFilterProcessor() : null
  const stagingCanvas = processor || autoColorMatch || seamlessLoop
    ? Object.assign(document.createElement('canvas'), { width, height })
    : null
  const stagingCtx = stagingCanvas ? stagingCanvas.getContext('2d', { alpha: false })! : null
  if (stagingCtx) stagingCtx.imageSmoothingQuality = 'high'
  const loopHeadCanvas = seamlessLoop ? Object.assign(document.createElement('canvas'), { width, height }) : null
  const loopHeadCtx = loopHeadCanvas ? loopHeadCanvas.getContext('2d', { alpha: false })! : null
  const colorCache = new Map<string, ColorStats>()
  const drawText = captionPainter({
    words: recipe.words,
    hook: recipe.hook,
    look: recipe.look,
    style,
    ending,
    color: style.text_color,
    invert: style.invert,
    bars: style.bars,
    barShare,
    show: style.show,
    lyricScale: style.lyric_scale,
  })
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
    await sound.add(await cutSong(song, ...trim, seamlessLoop))
    const lengths = toFrames(shotDurations(recipe.shots, plan)), total = lengths.reduce((a, b) => a + b, 0)
    const loopBlendFrames = seamlessLoop ? Math.min(Math.round(0.4 * FPS), Math.floor(total / 4)) : 0
    // Determine the drop shot (first shot hitting a downbeat after 15% of video, fallback ~35%)
    let dropShot = -1
    if (speedRamp && lengths.length > 1) {
      const targetDownbeat = recipe.downbeats.find((t) => t >= trim[0] + (trim[1] - trim[0]) * 0.15 && t < trim[1])
      if (targetDownbeat !== undefined) {
        const dropFrame = Math.round((targetDownbeat - trim[0]) * FPS)
        let acc = 0
        for (let i = 0; i < lengths.length; i++) {
          if (dropFrame >= acc && dropFrame < acc + lengths[i]) {
            dropShot = i === 0 ? 1 : i
            break
          }
          acc += lengths[i]
        }
      }
      if (dropShot < 0) dropShot = Math.min(lengths.length - 1, Math.max(1, Math.floor(lengths.length * 0.35)))
    }
    let frame = 0
    let hasLoopHead = false
    for (const [index, count] of lengths.entries()) {
      const shot = recipe.shots[index]
      const panX = Math.max(0, Math.min(1, (shot as { pan_x?: number }).pan_x ?? 0.5))
      const { sink, first, end } = await openClip(shot.clip)
      let localFrame = 0
      for await (const next of framesOf(sink, first, end, shot, count, index === dropShot)) {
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
            const drawX = (width - w) * panX
            const drawY = (height - h) / 2
            const shotFilter = resolveVideoFilter(shot.filter ?? videoFilter)
            if ((shotFilter !== 'none' || autoColorMatch) && stagingCanvas && stagingCtx) {
              stagingCtx.fillStyle = '#000000'
              stagingCtx.fillRect(0, 0, width, height)
              sample.draw(stagingCtx, drawX, drawY, w, h)
              if (autoColorMatch) {
                let stats = colorCache.get(shot.clip)
                if (!stats) {
                  stats = computeColorStats(stagingCanvas)
                  colorCache.set(shot.clip, stats)
                }
                applyColorMatch(stagingCtx, width, height, stats)
              }
              if (processor && shotFilter !== 'none') {
                processor.process(
                  stagingCanvas,
                  ctx,
                  width,
                  height,
                  {
                    filter: shotFilter,
                    dotsSize,
                    dotsColorMode,
                    monitorScheme,
                    phosphorScheme,
                    phosphorMode,
                    phosphorDensity,
                    intensity: filterIntensity,
                  },
                  time,
                )
              } else {
                ctx.drawImage(stagingCanvas, 0, 0, width, height)
              }
            } else {
              sample.draw(ctx, drawX, drawY, w, h)
            }
          }
          if (index > 0 && transition !== 'none') {
            drawTransition(ctx, width, height, transition, localFrame / FPS, 0.14)
          }
          // Capture frame 0 (post-filter, pre-text) and cross-blend tail frames back for seamless looping
          if (seamlessLoop && loopHeadCanvas && loopHeadCtx) {
            if (!hasLoopHead && frame === 0) {
              loopHeadCtx.drawImage(ctx.canvas, 0, 0, width, height)
              hasLoopHead = true
            } else if (hasLoopHead && loopBlendFrames > 0 && frame >= total - loopBlendFrames) {
              const p = (frame - (total - loopBlendFrames)) / Math.max(1, loopBlendFrames - 1)
              ctx.save()
              ctx.globalAlpha = Math.max(0, Math.min(1, p ** 1.6))
              ctx.drawImage(loopHeadCanvas, 0, 0, width, height)
              ctx.restore()
            }
          }
          drawOverlays(ctx, width, height, {
            darkOverlay: style.dark_overlay,
            grain: style.grain,
            vignette: style.vignette,
            barShare,
            grainPattern: grain,
            vignetteGradient: vignette,
          })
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
        localFrame++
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
    processor?.dispose()
    if (stagingCanvas) {
      stagingCanvas.width = 0
      stagingCanvas.height = 0
    }
    if (loopHeadCanvas) {
      loopHeadCanvas.width = 0
      loopHeadCanvas.height = 0
    }
    sample?.close()
    for (const opened of inputs.values()) opened.then(({ input }) => input.dispose(), () => {})
  }
}
