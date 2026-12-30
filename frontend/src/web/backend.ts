// The whole backend, running inside the page. Used by the GitHub Pages version,
// where songs, clips and videos stay in this browser. Mirrors backend/main.py.
import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, type InputVideoTrack,
} from 'mediabunny'
import type { Board, Clip, ClipColor, Lyrics, RenderStatus, Shot, Style, WhisperModel } from '../api'
import { SAMPLE_RATE, scaleTempo, type Analysis } from './analysis'
import { register, release } from './blobs'
import { DEFAULT_DOTS_COLOR, DEFAULT_DOTS_SIZE, DEFAULT_MONITOR_SCHEME } from './filters'
import { lazy } from './lazy'
import { mixDown, replaceSection, transcribe } from './lyrics'
import { buildBeatPlan, captionWords, FPS, lookFor, pickSlices, toFrames } from './plan'
import { customTimeline, shotDurations } from '../shots'
import { Cancelled, renderVideo, toJpeg } from './render'
import * as store from './store'
import type { Recipe, SavedPart, StoredClip, StoredProject, StoredVideo, TrimSnapshot } from './store'

const DEFAULT_STYLE: Style = {
  cut_density: '2', hook_text: '', more_hooks: [], hook_size: 84, hook_position: 'top',
  hook_duration: 0,
  caption_styles: ['blur', 'brat', 'bold'], show: 'lyrics', text_color: '#ffffff', accent: '#ffffff',
  invert: false, text_shadow: false, text_shadow_amount: 0.35, lyric_scale: 1, lyric_position: 'center', safe_zone: true,
  beat_zoom: true, dark_overlay: 10, bars: false, bar_mode: 'cinematic',
  video_filter: 'none', dots_size: DEFAULT_DOTS_SIZE, dots_color: DEFAULT_DOTS_COLOR,
  monitor_scheme: DEFAULT_MONITOR_SCHEME, phosphor_scheme: 'green',
  phosphor_mode: 'dot', phosphor_density: 'med', flash_mode: 'noir', flash_glow: 0.72, filter_intensity: 1,
  grain: 0, vignette: false,
  ending: false, ending_text: '', ending_seconds: 3, variant_count: 3,
  seamless_loop: false, transition: 'none', speed_ramp: false, auto_color_match: false,
}

const MAX_TRIM_SNAPSHOTS = 25
const MAX_SAVED_PARTS = 50

const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12)
const extension = (name: string) => name.slice(name.lastIndexOf('.')).toLowerCase()
const round = (n: number) => Math.round(n * 1000) / 1000
const byName = (a: { name: string }, b: { name: string }) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())

/** Rounded timeframe key shared with backend/main.py: `"start-end"` to 0.1s precision. */
export const trimKey = (start: number, end: number) => {
  const s = Math.round(start * 10) / 10 || 0
  const e = Math.round(end * 10) / 10 || 0
  return `${s.toFixed(1)}-${e.toFixed(1)}`
}

export function pinnedTrimKeys(parts?: SavedPart[]): Set<string> {
  const pinned = new Set<string>()
  if (!parts) return pinned
  for (const part of parts) {
    if (Number.isFinite(part.start) && Number.isFinite(part.end)) {
      pinned.add(trimKey(part.start, part.end))
    }
  }
  return pinned
}

export function writeTrimSnapshot(
  existing: Record<string, TrimSnapshot> | undefined,
  key: string,
  patch: TrimSnapshot,
  pinnedKeys?: Set<string>,
): Record<string, TrimSnapshot> {
  const next: Record<string, TrimSnapshot> = {}
  if (existing) {
    for (const [k, v] of Object.entries(existing)) {
      if (k !== key) next[k] = v
    }
  }
  const prev = existing?.[key]
  next[key] = { ...prev, ...patch }
  const keys = Object.keys(next)
  while (keys.length > MAX_TRIM_SNAPSHOTS) {
    const evictIdx = keys.findIndex((k) => !pinnedKeys?.has(k))
    if (evictIdx === -1) break
    const [oldest] = keys.splice(evictIdx, 1)
    delete next[oldest]
  }
  return next
}

function validateSavedParts(raw: unknown, durationSec: number): SavedPart[] {
  if (!Array.isArray(raw)) throw new Error('Parts must be a list.')
  if (raw.length > MAX_SAVED_PARTS) throw new Error(`You can save up to ${MAX_SAVED_PARTS} parts per song.`)
  const seenIds = new Set<string>()
  return raw.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid saved part.')
    const candidate = item as Record<string, unknown>
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : ''
    const name = typeof candidate.name === 'string' ? candidate.name.trim() : ''
    if (!id || id.length > 32) throw new Error('Each saved part needs an id between 1 and 32 characters.')
    if (seenIds.has(id)) throw new Error('Saved part ids must be unique.')
    seenIds.add(id)
    if (!name || name.length > 60) throw new Error('Each saved part needs a name between 1 and 60 characters.')
    const rawStart = Number(candidate.start)
    const rawEnd = Number(candidate.end)
    if (
      !Number.isFinite(rawStart) || !Number.isFinite(rawEnd)
      || rawStart < -0.05 || rawEnd > durationSec + 0.05
    ) {
      throw new Error('Saved part times must sit inside the song.')
    }
    const start = Math.max(0, rawStart)
    const end = Math.min(rawEnd, durationSec)
    if (start >= end) throw new Error('Saved part end time must be after its start time.')
    const part: SavedPart = { id, name, start, end }
    if (typeof candidate.created_at === 'number' && Number.isFinite(candidate.created_at)) {
      part.created_at = candidate.created_at
    }
    return part
  })
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Partial<T> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) (out as Record<string, unknown>)[k] = v
  }
  return out
}

function completeStyle(saved?: Partial<Style> & { caption_style?: Style['caption_styles'][number] }): Style {
  const copy = stripUndefined((saved ?? {}) as Record<string, unknown>) as Partial<Style> & {
    caption_style?: Style['caption_styles'][number]
  }
  if (copy.caption_style) {
    if (!copy.caption_styles?.length) copy.caption_styles = [copy.caption_style]
    delete copy.caption_style
  }
  return { ...DEFAULT_STYLE, ...copy }
}

const withCompletedStyle = (project: StoredProject): StoredProject => ({
  ...project,
  style: completeStyle(project.style),
})

/** Ask the browser not to clear BeatCut's files when it runs low on space. */
const keepFiles = () => void navigator.storage?.persist?.().catch(() => {})

async function requireProject(id: string): Promise<StoredProject> {
  const project = await store.get('projects', id)
  if (!project) throw new Error('Project not found.')
  return withCompletedStyle(project)
}

async function requireFile(id: string): Promise<Blob> {
  const found = await store.get('files', id)
  if (!found) throw new Error('A file this needs is missing from this browser.')
  return found.file
}

// --- Songs ------------------------------------------------------------------

function analyzeInBackground(samples: Float32Array<ArrayBuffer>): Promise<Analysis> {
  const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<Analysis>((resolve, reject) => {
    worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.result))
    worker.onerror = () => reject(new Error("The beat couldn't be found. Reload the page and try again."))
    worker.postMessage(samples, [samples.buffer])
  }).finally(() => worker.terminate())
}

async function addSong(file: File): Promise<StoredProject> {
  if (!['.mp3', '.wav', '.m4a'].includes(extension(file.name))) throw new Error('Upload an .mp3, .wav or .m4a file.')
  let song: AudioBuffer
  try {
    song = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error("This file couldn't be read as audio.")
  }
  const result = await analyzeInBackground(mixDown(song))
  const id = newId()
  const project: StoredProject = {
    id,
    name: file.name.slice(0, -extension(file.name).length),
    created_at: new Date().toISOString(),
    ...result,
    // Kept so tempo changes always start from the original detection.
    detected: { bpm: result.bpm, beats: result.beats, downbeats: result.downbeats },
    tempo_factor: 1,
    trim_start: null,
    trim_end: null,
    style: DEFAULT_STYLE,
  }
  await store.put('files', { id: `audio/${id}`, file })
  await store.put('projects', project)
  register(`audio/${id}`, file)
  keepFiles()
  return project
}

async function openProject(id: string): Promise<StoredProject> {
  const project = await requireProject(id)
  register(`audio/${id}`, await requireFile(`audio/${id}`))
  if (project.cover) {
    const cover = await store.get('files', `cover/${project.cover}`)
    if (cover) register(`cover/${project.cover}`, cover.file)
  }
  return project
}

async function deleteProject(id: string) {
  const { cover } = await requireProject(id)
  if (jobs.get(id)?.state === 'running') throw new Error("This song's videos are still being made. Stop them first.")
  for (const video of await store.videosOf(id)) await removeVideo(video)
  for (const key of [`audio/${id}`, ...(cover ? [`cover/${cover}`] : [])]) {
    await store.remove('files', key)
    release(key)
  }
  await store.remove('projects', id)
  return { deleted: id }
}

async function setCover(id: string, file: File) {
  await requireProject(id)
  let image: ImageBitmap
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error("This file couldn't be read as an image. Try a JPG or PNG.")
  }
  const scale = Math.min(1, 1600 / image.width)
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.round(image.width * scale), height: Math.round(image.height * scale),
  })
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  const cover = `${id}-${newId().slice(0, 6)}.jpg`, picture = await toJpeg(canvas)
  await store.put('files', { id: `cover/${cover}`, file: picture })
  let old: string | undefined
  try {
    const updated = await store.modifyProject(id, () => ({ cover }))
    old = updated.previous.cover
  } catch (err) {
    await store.remove('files', `cover/${cover}`).catch(() => {})
    throw err
  }
  register(`cover/${cover}`, picture)
  if (old && old !== cover) {
    await store.remove('files', `cover/${old}`)
    release(`cover/${old}`)
  }
  return { cover }
}

// --- Lyrics -----------------------------------------------------------------

async function makeLyrics(id: string, model: WhisperModel, wholeSong: boolean): Promise<Lyrics> {
  const project = await requireProject(id)
  const start = wholeSong ? 0 : project.trim_start, end = wholeSong ? project.duration_sec : project.trim_end
  if (start === null || end === null) throw new Error('Choose a section of the song first.')
  const step = (detail: string) => window.dispatchEvent(new CustomEvent('beatcut:lyrics', { detail }))
  const words = await transcribe(await requireFile(`audio/${id}`), start, end, model, step)
  const fresh: Lyrics = { words, trim_start: start, trim_end: end, edited: false }
  let saved: Lyrics = fresh
  await store.modifyProject(id, (current) => {
    const old = current.lyrics
    // Redoing one section keeps the lyrics already made for the rest of the song.
    saved = old && old.trim_start <= start && old.trim_end >= end ? replaceSection(old, words, start, end) : fresh
    const pinned = pinnedTrimKeys(current.saved_parts)
    let snapshots = current.trim_snapshots
    const savedKey = trimKey(saved.trim_start, saved.trim_end)
    if (old) {
      const oldKey = trimKey(old.trim_start, old.trim_end)
      if (oldKey !== savedKey) snapshots = writeTrimSnapshot(snapshots, oldKey, { lyrics: old }, pinned)
    }
    snapshots = writeTrimSnapshot(snapshots, savedKey, { lyrics: saved }, pinned)
    const activeKey = current.trim_start !== null && current.trim_end !== null ? trimKey(current.trim_start, current.trim_end) : null
    const oldMatchesActive = Boolean(old && activeKey && trimKey(old.trim_start, old.trim_end) === activeKey)
    const shouldReplaceActive = wholeSong || !activeKey || activeKey === trimKey(start, end) || !oldMatchesActive
    return shouldReplaceActive
      ? { lyrics: saved, trim_snapshots: snapshots }
      : { trim_snapshots: snapshots }
  })
  return saved
}

// --- Clips ------------------------------------------------------------------

// Where each color family ends, in degrees around the color wheel.
const HUES: [number, ClipColor][] = [
  [16, 'red'], [42, 'orange'], [68, 'yellow'], [160, 'green'], [195, 'teal'],
  [255, 'blue'], [290, 'purple'], [342, 'pink'], [361, 'red'],
]

/** The color family that stands out most in a picture. */
function mainColor(picture: CanvasImageSource): ClipColor {
  const canvas = Object.assign(document.createElement('canvas'), { width: 48, height: 48 })
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(picture, 0, 0, 48, 48)
  const { data } = ctx.getImageData(0, 0, 48, 48)
  const totals = new Map<ClipColor, number>()
  let sum = 0
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]
    const high = Math.max(r, g, b), chroma = high - Math.min(r, g, b)
    if (!chroma) continue
    sum += chroma
    const sixth = high === r ? ((g - b) / chroma + 6) % 6 : high === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
    const name = HUES.find(([end]) => sixth * 60 < end)![1]
    // Vivid pixels count for more than dull ones.
    totals.set(name, (totals.get(name) ?? 0) + chroma)
  }
  if (sum / (48 * 48) < 0.07) return 'mono'
  return [...totals].reduce((best, next) => (next[1] > best[1] ? next : best))[0]
}

let proresReady = false

/** ProRes files are huge and slow to read, so keep a compact H.264 copy instead. */
async function compact(input: Input, track: InputVideoTrack): Promise<Blob> {
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const height = Math.min(1920, await track.getDisplayHeight())
  const conversion = await Conversion.init({
    input,
    output,
    video: { height: height - (height % 2), fit: 'cover', codec: 'avc', bitrate: 16_000_000, keyFrameInterval: 1, forceTranscode: true },
    audio: { discard: true },
    tags: {}, // clips can carry location and other personal details
  })
  await conversion.execute()
  return new Blob([output.target.buffer!], { type: 'video/mp4' })
}

async function addClip(file: Blob, name: string, tag: string): Promise<Clip> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryVideoTrack().catch(() => null)
    if (!track) throw new Error("This file couldn't be read as a video.")
    if ((await track.getCodec()) === 'prores') {
      const { registerProresDecoder } = await lazy(() => import('@mediabunny/prores'))
      if (!proresReady) registerProresDecoder()
      proresReady = true
      return await addClip(await compact(input, track), name, tag)
    }
    if (!(await track.canDecode())) {
      throw new Error("This browser can't open this kind of video. Try Chrome or Safari, or save it as H.264 first.")
    }
    const first = await track.getFirstTimestamp(), duration = (await track.computeDuration()) - first
    // A quarter of the way in avoids the black or shaky frames clips often open with.
    const still = await new CanvasSink(track, { width: 320 }).getCanvas(first + duration / 4)
    if (!still || duration <= 0) throw new Error('No frames could be read from this video.')
    const picture = Object.assign(document.createElement('canvas'), { width: still.canvas.width, height: still.canvas.height })
    picture.getContext('2d')!.drawImage(still.canvas, 0, 0)
    const id = newId(), thumb = await toJpeg(picture)
    const clip: StoredClip = {
      id,
      name,
      pack_tag: tag.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'my-footage',
      source: 'upload',
      added_at: new Date().toISOString(),
      duration: round(duration),
      width: await track.getDisplayWidth(),
      height: await track.getDisplayHeight(),
      fps: Math.round((await track.computePacketStats(120)).averagePacketRate * 100) / 100,
      color: mainColor(picture),
    }
    await store.put('files', { id: `clip/${id}`, file })
    await store.put('files', { id: `thumb/${id}`, file: thumb })
    await store.put('clips', clip)
    register(`thumb/${id}`, thumb)
    keepFiles()
    return clip
  } finally {
    input.dispose()
  }
}

async function addClips(files: File[], tag: string) {
  const clips: Clip[] = [], errors: { name: string; detail: string }[] = []
  for (const file of files) {
    try {
      if (!['.mp4', '.mov', '.webm'].includes(extension(file.name))) throw new Error('Only .mp4, .mov or .webm files work here.')
      clips.push(await addClip(file, file.name, tag))
    } catch (e) {
      errors.push({ name: file.name, detail: e instanceof Error ? e.message : String(e) })
    }
  }
  return { clips, errors }
}

async function listClips(): Promise<StoredClip[]> {
  const clips = await store.list('clips')
  await Promise.all(clips.map(async ({ id }) => {
    register(`thumb/${id}`, await requireFile(`thumb/${id}`))
    register(`clip/${id}`, await requireFile(`clip/${id}`))
  }))
  return clips.sort((a, b) => b.added_at.localeCompare(a.added_at))
}

async function deleteClip(id: string) {
  await store.remove('clips', id)
  await store.remove('files', `clip/${id}`)
  await store.remove('files', `thumb/${id}`)
  release(`thumb/${id}`)
  release(`clip/${id}`)
  return { deleted: id }
}

// --- Videos -----------------------------------------------------------------

type Job = Omit<RenderStatus, 'videos'>
const jobs = new Map<string, Job>()
let stopping = false

const videoKey = (video: StoredVideo) => `video/${video.id}/${video.made_at}`

async function removeVideo(video: StoredVideo) {
  await store.remove('videos', video.id)
  release(videoKey(video))
  release(`${videoKey(video)}/thumb`)
}

async function status(id: string): Promise<RenderStatus> {
  const job = jobs.get(id) ?? { state: 'idle', current: 0, total: 0, progress: 0, error: null, note: null }
  const videos = (await store.videosOf(id)).sort((a, b) => a.number - b.number)
  return {
    ...job,
    videos: videos.map((v) => ({
      number: v.number,
      draft: v.recipe.draft,
      swappable: true,
      url: register(videoKey(v), v.file),
      thumb: register(`${videoKey(v)}/thumb`, v.thumb),
      size: v.file.size,
      made_at: v.made_at,
    })),
  }
}

async function start(id: string, draft: boolean) {
  const project = await requireProject(id)
  const { trim_start, trim_end, style } = project
  if (trim_start === null || trim_end === null) throw new Error('Choose a section of the song first.')
  const excluded = new Set(project.excluded_clips)
  const footage = (await store.list('clips')).filter((c) => !excluded.has(c.id))
  if (!footage.length) throw new Error('Add or select at least one clip first.')

  const beatPlan = buildBeatPlan(project.beats, trim_start, trim_end, style.cut_density, project.energy_curve)
  const lengths = toFrames(beatPlan).map((n) => n / FPS)
  const tasks = new Map<number, Recipe>()
  const known = new Set(footage.map((c) => c.id))
  const saved = project.variations ?? []
  const useSaved = saved.length > 0 && saved.every((item) => item.shots.length > 0 && item.shots.every((s) => known.has(s.clip)) && (item.shots.length === beatPlan.length || customTimeline(item.shots, trim_end - trim_start)))
  const count = useSaved ? saved.length : style.variant_count
  const wantsLyrics =
    useSaved
      ? saved.some((v) => {
          const s = v.show ?? style.show
          return s === 'both' || s === 'lyrics'
        })
      : style.show === 'both' || style.show === 'lyrics'
  const words = wantsLyrics ? captionWords(project) : []
  for (let number = 1; number <= count; number++) {
    const chosen = useSaved ? saved[number - 1] : null
    const [hook, look] = chosen ? [chosen.hook, chosen.look] : lookFor(style, number)
    const effectiveStyle: Style = chosen
      ? {
          ...style,
          text_color: chosen.color ?? style.text_color,
          invert: chosen.invert ?? style.invert ?? false,
          bars: chosen.bars ?? style.bars,
          bar_mode: chosen.bar_mode ?? style.bar_mode ?? 'cinematic',
          video_filter: chosen.filter ?? style.video_filter ?? 'none',
          dots_size: chosen.dots_size ?? style.dots_size ?? DEFAULT_DOTS_SIZE,
          dots_color: chosen.dots_color ?? style.dots_color ?? DEFAULT_DOTS_COLOR,
          monitor_scheme: chosen.monitor_scheme ?? style.monitor_scheme ?? DEFAULT_MONITOR_SCHEME,
          phosphor_scheme: chosen.phosphor_scheme ?? style.phosphor_scheme ?? 'green',
          phosphor_mode: chosen.phosphor_mode ?? style.phosphor_mode ?? 'dot',
          phosphor_density: chosen.phosphor_density ?? style.phosphor_density ?? 'med',
          flash_mode: chosen.flash_mode ?? style.flash_mode ?? 'noir',
          flash_glow: chosen.flash_glow ?? style.flash_glow ?? 0.72,
          filter_intensity: chosen.filter_intensity ?? style.filter_intensity ?? 1,
          show: chosen.show ?? style.show,
        }
      : style
    const effectiveShow = effectiveStyle.show
    const shots = chosen
      ? chosen.shots
      : pickSlices(footage.map((c) => c.duration), lengths).map((s, i) => ({ clip: footage[s.clip].id, start: round(s.start), duration: round(lengths[i]), speed: 1 }))
    const plan = shotDurations(shots, lengths)
    tasks.set(number, {
      draft, plan, words: effectiveShow === 'both' || effectiveShow === 'lyrics' ? words : [], look, style: effectiveStyle,
      trim: [trim_start, trim_end],
      hook: effectiveShow === 'both' || effectiveShow === 'hook' ? hook : '',
      downbeats: project.downbeats,
      shots,
    })
  }
  const note = words.length || !wantsLyrics ? null : 'Made without captions, because this section has no lyrics yet.'
  return launch(project, tasks, note, true)
}

async function exportPreviews(id: string, numbers: number[] | null) {
  const tasks = new Map<number, Recipe>()
  for (const { number, recipe } of await store.videosOf(id)) {
    if (recipe.draft && (!numbers || numbers.includes(number))) tasks.set(number, { ...recipe, draft: false })
  }
  if (!tasks.size) throw new Error('There are no previews to export.')
  return launch(await requireProject(id), tasks)
}

/** Use another clip for one shot. Choosing the same clip picks a different moment from it. */
async function swap(id: string, number: number, shot: number, clipId: string) {
  const video = await store.get('videos', `${id}/${number}`), clip = await store.get('clips', clipId)
  if (!video || !clip || !video.recipe.shots[shot]) throw new Error('That clip or shot no longer exists.')
  const previous = video.recipe.shots[shot]
  const speed = previous.speed ?? 1
  const room = Math.max(0, clip.duration - video.recipe.plan[shot] * speed - 0.1)
  const shots = video.recipe.shots.with(shot, { ...previous, clip: clipId, start: round(Math.random() * room) })
  return launch(await requireProject(id), new Map([[number, { ...video.recipe, shots }]]))
}

export type BatchProgress = {
  projectId: string
  index: number
  total: number
  status: RenderStatus
}

export type BatchResult = {
  completed: string[]
  failed: { projectId: string; error: string }[]
  cancelled: boolean
}

/** Queue multiple projects sequentially through the browser render engine (Multi-Song Album Batch Mode). */
export async function startBatchRender(
  projectIds: string[],
  draft: boolean,
  onProjectProgress?: (info: BatchProgress) => void,
): Promise<BatchResult> {
  const ids = [...new Set(projectIds.filter(Boolean))]
  const completed: string[] = []
  const failed: { projectId: string; error: string }[] = []
  let cancelled = false

  for (let index = 0; index < ids.length; index++) {
    const projectId = ids[index]
    try {
      let current = await start(projectId, draft)
      onProjectProgress?.({ projectId, index, total: ids.length, status: current })
      while (current.state === 'running') {
        await new Promise((resolve) => setTimeout(resolve, 250))
        current = await status(projectId)
        onProjectProgress?.({ projectId, index, total: ids.length, status: current })
      }
      if (current.state === 'done') {
        completed.push(projectId)
      } else if (current.state === 'cancelled') {
        cancelled = true
        break
      } else {
        failed.push({ projectId, error: current.error ?? 'Render failed.' })
      }
    } catch (e) {
      failed.push({ projectId, error: e instanceof Error ? e.message : String(e) })
    }
  }

  return { completed, failed, cancelled }
}

async function launch(project: StoredProject, tasks: Map<number, Recipe>, note: string | null = null, replaceAll = false) {
  if ([...tasks.values()].some((r) => r.style.ending) && !project.cover) {
    throw new Error('Add your cover art under Ending in the Style tab, or turn the ending off.')
  }
  const known = new Set((await store.list('clips')).map((c) => c.id))
  for (const [number, recipe] of tasks) {
    if (recipe.shots.some((s) => !known.has(s.clip))) {
      throw new Error(`Version ${number} uses a clip you've deleted. Swap that shot, or generate again.`)
    }
  }
  if ([...jobs.values()].some((j) => j.state === 'running')) {
    throw new Error('Videos are already being made. Wait for them to finish.')
  }
  const job: Job = { state: 'running', current: 1, total: tasks.size, progress: 0, error: null, note }
  jobs.set(project.id, job)
  stopping = false
  void makeAll(project, tasks, job, replaceAll)
  return status(project.id)
}

const warnBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault()

async function makeAll(project: StoredProject, tasks: Map<number, Recipe>, job: Job, replaceAll: boolean) {
  addEventListener('beforeunload', warnBeforeLeaving)
  // A phone that goes to sleep would pause the work.
  const awake = await navigator.wakeLock?.request('screen').catch(() => null)
  let made = 0
  try {
    const song = await requireFile(`audio/${project.id}`)
    const cover = project.cover ? await requireFile(`cover/${project.cover}`) : null
    for (const [number, recipe] of tasks) {
      Object.assign(job, { current: made + 1, progress: 0 })
      const used = [...new Set(recipe.shots.map((s) => s.clip))]
      const clips = new Map(await Promise.all(used.map(async (c) => [c, await requireFile(`clip/${c}`)] as const)))
      const result = await renderVideo({
        recipe, song, cover, clips,
        onProgress: (share) => (job.progress = share),
        cancelled: () => stopping,
      })
      const id = `${project.id}/${number}`, old = await store.get('videos', id)
      await store.put('videos', { id, project: project.id, number, made_at: new Date().toISOString(), recipe, ...result })
      if (old) {
        release(videoKey(old))
        release(`${videoKey(old)}/thumb`)
      }
      made++
    }
    if (replaceAll) {
      // Drop leftovers from an earlier, larger batch.
      for (const video of await store.videosOf(project.id)) if (!tasks.has(video.number)) await removeVideo(video)
    }
    job.state = 'done'
  } catch (e) {
    if (e instanceof Cancelled) {
      Object.assign(job, { state: 'cancelled', note: `Stopped after ${made} new video${made === 1 ? '' : 's'}.` })
    } else {
      console.error(e)
      Object.assign(job, { state: 'error', error: e instanceof Error ? e.message : 'Something went wrong while making the video.' })
    }
  } finally {
    removeEventListener('beforeunload', warnBeforeLeaving)
    void awake?.release()
  }
}

async function listShots(id: string, number: number): Promise<Shot[]> {
  const video = await store.get('videos', `${id}/${number}`)
  if (!video) throw new Error('Video not found.')
  let at = 0
  return video.recipe.shots.map(({ clip }, i) => {
    const length = video.recipe.plan[i], shot = { clip, at: round(at), length: round(length) }
    at += length
    return shot
  })
}

// --- Requests ---------------------------------------------------------------

/** Answers the same requests as the Mac's backend. */
export async function handle(method: string, path: string, body: any): Promise<unknown> {
  const [area, id, action, extra] = path.slice(1).split('/')
  switch (`${method} ${area}`) {
    case 'GET projects':
      if (id) return openProject(id)
      return (await store.list('projects'))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((p) => ({ id: p.id, name: p.name }))
    case 'DELETE projects':
      return deleteProject(id)
    case 'POST projects':
      return setCover(id, body.get('file'))
    case 'PUT projects':
      switch (action) {
        case 'name': {
          const name = String(body.name ?? '').slice(0, 100)
          await store.modifyProject(id, () => ({ name }))
          return { id, name }
        }
        case 'trim': {
          const { project } = await store.modifyProject(id, (current) => {
            const rawStart = Number(body.start)
            const rawEnd = Number(body.end)
            if (
              !Number.isFinite(rawStart) || !Number.isFinite(rawEnd)
              || rawStart < 0 || rawStart >= rawEnd || rawEnd > current.duration_sec + 0.05
            ) {
              throw new Error('The trim must sit inside the song.')
            }
            const start = rawStart
            const end = Math.min(rawEnd, current.duration_sec)
            if (start >= end) throw new Error('The trim must sit inside the song.')
            const oldKey = current.trim_start !== null && current.trim_end !== null
              ? trimKey(current.trim_start, current.trim_end)
              : null
            const newKey = trimKey(start, end)
            const pinned = pinnedTrimKeys(current.saved_parts)
            let snapshots = current.trim_snapshots
            if (current.lyrics) {
              const lyricsKey = trimKey(current.lyrics.trim_start, current.lyrics.trim_end)
              snapshots = writeTrimSnapshot(snapshots, lyricsKey, { lyrics: current.lyrics }, pinned)
            }
            if (oldKey && oldKey !== newKey && current.variations?.length) {
              snapshots = writeTrimSnapshot(snapshots, oldKey, {
                variations: current.variations,
                active_variation: current.active_variation ?? 0,
              }, pinned)
            }
            const changes: Partial<StoredProject> = {
              trim_start: start,
              trim_end: end,
              ...(snapshots ? { trim_snapshots: snapshots } : {}),
            }
            if (oldKey !== newKey) {
              const restored = snapshots?.[newKey]
              if (restored?.lyrics) changes.lyrics = restored.lyrics
              if (restored?.variations?.length) {
                changes.variations = restored.variations
                changes.active_variation = Math.max(
                  0,
                  Math.min(restored.active_variation ?? 0, restored.variations.length - 1),
                )
              }
            }
            return changes
          })
          return withCompletedStyle(project)
        }
        case 'tempo': {
          const { project } = await store.modifyProject(id, (current) => scaleTempo(current.detected, body.factor))
          return withCompletedStyle(project)
        }
        case 'style': {
          const incoming = stripUndefined((body ?? {}) as Record<string, unknown>) as Partial<Style>
          const { project } = await store.modifyProject(id, (current) => ({
            style: completeStyle({ ...current.style, ...incoming }),
          }))
          return project.style
        }
        case 'clips': {
          const excluded = Array.isArray(body.excluded) ? body.excluded : []
          await store.modifyProject(id, () => ({ excluded_clips: excluded }))
          return { excluded }
        }
        case 'variations': {
          const variations = Array.isArray(body.variations) ? body.variations : []
          const active = Number.isFinite(body.active)
            ? Math.max(0, Math.min(Math.trunc(body.active), Math.max(0, variations.length - 1)))
            : 0
          await store.modifyProject(id, (current) => {
            const changes: Partial<StoredProject> = { variations, active_variation: active }
            if (current.trim_start !== null && current.trim_end !== null && variations.length > 0) {
              changes.trim_snapshots = writeTrimSnapshot(
                current.trim_snapshots,
                trimKey(current.trim_start, current.trim_end),
                { variations, active_variation: active },
                pinnedTrimKeys(current.saved_parts),
              )
            }
            return changes
          })
          return { variations, active }
        }
        case 'parts': {
          const { project } = await store.modifyProject(id, (current) => {
            const saved_parts = validateSavedParts(body?.parts, current.duration_sec)
            const pinned = pinnedTrimKeys(saved_parts)
            let snapshots = current.trim_snapshots
            if (current.lyrics) {
              const lKey = trimKey(current.lyrics.trim_start, current.lyrics.trim_end)
              if (pinned.has(lKey)) {
                snapshots = writeTrimSnapshot(snapshots, lKey, { lyrics: current.lyrics }, pinned)
              }
            }
            if (current.trim_start !== null && current.trim_end !== null && current.variations?.length) {
              const tKey = trimKey(current.trim_start, current.trim_end)
              if (pinned.has(tKey)) {
                snapshots = writeTrimSnapshot(snapshots, tKey, {
                  variations: current.variations,
                  active_variation: current.active_variation ?? 0,
                }, pinned)
              }
            }
            return {
              saved_parts,
              ...(snapshots ? { trim_snapshots: snapshots } : {}),
            }
          })
          return withCompletedStyle(project)
        }
      }
      break
    case 'POST audio':
      return addSong(body.get('file'))
    case 'POST lyrics': {
      if (id === 'transcribe') return makeLyrics(body.project_id, body.model, body.whole_song)
      const { project_id, words, trim_start, trim_end } = body
      const cleanWord = (w: { word: string; start: number; end: number; confidence?: number; break_before?: boolean }) => {
        const { break_before, ...rest } = w
        return break_before ? { ...rest, break_before: true } : rest
      }
      const lyrics: Lyrics = {
        words: (Array.isArray(words) ? words : [])
          .map(cleanWord)
          .toSorted((a: { start: number }, b: { start: number }) => a.start - b.start),
        trim_start,
        trim_end,
        edited: true,
      }
      await store.modifyProject(project_id, (current) => {
        const pinned = pinnedTrimKeys(current.saved_parts)
        const newKey = trimKey(trim_start, trim_end)
        let snapshots = current.trim_snapshots
        if (current.lyrics) {
          const oldKey = trimKey(current.lyrics.trim_start, current.lyrics.trim_end)
          if (oldKey !== newKey) snapshots = writeTrimSnapshot(snapshots, oldKey, { lyrics: current.lyrics }, pinned)
        }
        snapshots = writeTrimSnapshot(snapshots, newKey, { lyrics }, pinned)
        return { lyrics, trim_snapshots: snapshots }
      })
      return lyrics
    }
    case 'GET clips':
      return listClips()
    case 'POST clips':
      return addClips(body.getAll('files'), body.get('pack_tag'))
    case 'DELETE clips':
      return deleteClip(id)
    case 'GET templates':
      return (await store.list('templates')).sort(byName)
    case 'POST templates': {
      // These belong to a song, so templates leave them alone.
      const { hook_text, more_hooks, ending, ending_text, ...style } = body.style as Style
      const template = { id: newId(), name: body.name, style }
      await store.put('templates', template)
      return template
    }
    case 'GET boards':
      return (await store.list('boards')).sort(byName)
    case 'POST boards':
    case 'PUT boards': {
      const board: Board = { id: id ?? newId(), name: body.name, clips: body.clips }
      await store.put('boards', board)
      return board
    }
    case 'DELETE templates':
    case 'DELETE boards':
      await store.remove(area as 'templates' | 'boards', id)
      return { deleted: id }
    case 'GET render':
      return action ? listShots(id, Number(action)) : status(id)
    case 'POST render':
      if (!id) return start(body.project_id, body.draft)
      if (action === 'export') return exportPreviews(id, body.numbers)
      if (action === 'cancel') {
        if (jobs.get(id)?.state === 'running') stopping = true
        return status(id)
      }
      if (extra === 'swap') return swap(id, Number(action), body.shot, body.clip_id)
  }
  throw new Error("This isn't available in the browser version.")
}
