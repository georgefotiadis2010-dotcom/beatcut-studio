import type captions from './captions.json'
import { blobUrl } from './web/blobs'
import { lazy } from './web/lazy'
import type {
  ActiveVideoFilter,
  DotsColorMode,
  FlashMode,
  MonitorScheme,
  PhosphorDensity,
  PhosphorMode,
  PhosphorScheme,
  VideoFilter,
} from './web/filters'

export type {
  ActiveVideoFilter,
  DotsColorMode,
  FlashMode,
  MonitorScheme,
  PhosphorDensity,
  PhosphorMode,
  PhosphorScheme,
  VideoFilter,
}

/** True in the GitHub Pages version, where everything runs inside the browser. */
export const IN_BROWSER = import.meta.env.MODE === 'web'

export type Section = { label: string; start: number; end: number }

/** Times are seconds from the start of the trimmed clip. */
export type Word = {
  word: string
  start: number
  end: number
  /** How sure the finder was, 0 to 1. Missing once a person has checked the word. */
  confidence?: number
  /** Force a brand-new caption group/line before this word. */
  break_before?: boolean
}

export type Lyrics = {
  words: Word[]
  trim_start: number
  trim_end: number
  edited: boolean
}

export type TrimSnapshot = {
  lyrics?: Lyrics
  variations?: Variation[]
  active_variation?: number
}

export type SavedPart = {
  id: string
  name: string
  start: number
  end: number
  created_at?: number
}

export function trimKey(start: number, end: number): string {
  const fmt = (n: number) => (Math.round(n * 10) / 10 || 0).toFixed(1)
  return `${fmt(start)}-${fmt(end)}`
}

export type CaptionStyle = keyof typeof captions

export type TransitionType = 'none' | 'flash' | 'zoom' | 'glitch' | 'dip'

export type Style = {
  cut_density: '0.5' | '1' | '2' | '4' | 'dynamic'
  hook_text: string
  /** Extra hooks; versions take turns through hook_text and these. */
  more_hooks: string[]
  hook_size: number
  hook_position: 'top' | 'upper-mid' | 'center'
  /** Seconds to show the hook before fading out (0 or undefined = full video). */
  hook_duration?: number
  /** Versions take turns through these. */
  caption_styles: CaptionStyle[]
  show: 'both' | 'lyrics' | 'hook' | 'none'
  text_color: string
  accent: string
  invert?: boolean
  text_shadow?: boolean
  /** Subtle shadow strength 0..1 (default 0.35). */
  text_shadow_amount?: number
  lyric_scale?: number
  lyric_position?: 'top' | 'center' | 'bottom'
  safe_zone: boolean
  beat_zoom: boolean
  dark_overlay: number
  bars: boolean
  bar_mode?: 'cinematic' | 'subtle'
  video_filter?: VideoFilter
  dots_size?: number
  dots_color?: DotsColorMode
  monitor_scheme?: MonitorScheme
  phosphor_scheme?: PhosphorScheme
  phosphor_mode?: PhosphorMode
  phosphor_density?: PhosphorDensity
  flash_mode?: FlashMode
  flash_glow?: number
  filter_intensity?: number
  grain: number
  vignette: boolean
  ending: boolean
  ending_text: string
  ending_seconds: number
  variant_count: number
  seamless_loop?: boolean
  transition?: TransitionType
  speed_ramp?: boolean
  auto_color_match?: boolean
}

/** The parts of a style that aren't about one particular song. */
export type TemplateStyle = Omit<Style, 'hook_text' | 'more_hooks' | 'ending' | 'ending_text'>
export type Template = { id: string; name: string; style: TemplateStyle }

export type WhisperModel = 'accurate' | 'fast'

export type Project = {
  id: string
  name: string
  duration_sec: number
  bpm: number
  beats: number[]
  downbeats: number[]
  sections: Section[]
  suggested_start: number
  tempo_factor: number
  trim_start: number | null
  trim_end: number | null
  lyrics?: Lyrics
  style: Style
  excluded_clips?: string[]
  cover?: string
  energy_curve: number[]
  variations?: Variation[]
  active_variation?: number
  trim_snapshots?: Record<string, TrimSnapshot>
  saved_parts?: SavedPart[]
}

export type Variation = {
  hook: string
  look: CaptionStyle
  color?: string
  invert?: boolean
  bars?: boolean
  bar_mode?: 'cinematic' | 'subtle'
  show?: Style['show']
  filter?: VideoFilter
  dots_size?: number
  dots_color?: DotsColorMode
  monitor_scheme?: MonitorScheme
  phosphor_scheme?: PhosphorScheme
  phosphor_mode?: PhosphorMode
  phosphor_density?: PhosphorDensity
  flash_mode?: FlashMode
  flash_glow?: number
  filter_intensity?: number
  starred?: boolean
  shots: {
    clip: string
    start: number
    duration?: number
    speed?: number
    reverse?: boolean
    freeze?: boolean
    filter?: VideoFilter
    pan_x?: number
  }[]
}

export type ProjectSummary = Pick<Project, 'id' | 'name'>

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (IN_BROWSER) {
    const { handle } = await lazy(() => import('./web/backend'))
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body
    return handle(init?.method ?? 'GET', path, body) as Promise<T>
  }
  let res: Response
  try {
    res = await fetch(`/api${path}`, init)
  } catch {
    throw new Error("Can't reach the backend. Start it with ./dev.sh.")
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(
      typeof body?.detail === 'string' ? body.detail : `The backend returned an error (${res.status}).`,
    )
  }
  return res.json()
}

function send<T>(method: 'PUT' | 'POST', path: string, body: unknown): Promise<T> {
  return request(path, {
    method,
    keepalive: true, // lets a save finish if the page is closed or reloaded
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export const listTemplates = () => request<Template[]>('/templates')
export const addTemplate = (name: string, style: Style) =>
  send<Template>('POST', '/templates', { name, style })
export const deleteTemplate = (id: string) =>
  request<{ deleted: string }>(`/templates/${id}`, { method: 'DELETE' })

export const renameProject = (id: string, name: string) =>
  send<ProjectSummary>('PUT', `/projects/${id}/name`, { name })
export const deleteProject = (id: string) =>
  request<{ deleted: string }>(`/projects/${id}`, { method: 'DELETE' })

export const audioUrl = (id: string) =>
  IN_BROWSER ? blobUrl(`audio/${id}`) : `/api/projects/${id}/audio`
export const listProjects = () => request<ProjectSummary[]>('/projects')
export const getProject = (id: string) => request<Project>(`/projects/${id}`)
export const saveTrim = (id: string, trim: { start: number; end: number }) =>
  send<Project>('PUT', `/projects/${id}/trim`, trim)
export const saveTempo = (id: string, factor: number) =>
  send<Project>('PUT', `/projects/${id}/tempo`, { factor })

export const saveStyle = (id: string, style: Style) =>
  send<Style>('PUT', `/projects/${id}/style`, style)
/** What the Mac backend calls each choice. */
const MAC_MODEL: Record<WhisperModel, string> = { accurate: 'small', fast: 'base' }

export const transcribe = (id: string, model: WhisperModel, whole_song: boolean) =>
  send<Lyrics>('POST', '/lyrics/transcribe', {
    project_id: id, model: IN_BROWSER ? model : MAC_MODEL[model], whole_song,
  })
export const saveLyrics = (id: string, { words, trim_start, trim_end }: Lyrics) =>
  send<Lyrics>('POST', '/lyrics/save', { project_id: id, words, trim_start, trim_end })

export function uploadSong(file: File) {
  const body = new FormData()
  body.append('file', file)
  return request<Project>('/audio/upload', { method: 'POST', body })
}

export function uploadCover(id: string, file: File) {
  const body = new FormData()
  body.append('file', file)
  return request<{ cover: string }>(`/projects/${id}/cover`, { method: 'POST', body })
}
// The file name changes with each upload, so the browser never shows an old cover.
export const coverUrl = (id: string, cover: string) =>
  IN_BROWSER ? blobUrl(`cover/${cover}`) : `/api/projects/${id}/cover?${cover}`

export type Clip = {
  id: string
  name: string
  pack_tag: string
  source: 'upload' | 'pack'
  duration: number
  width: number
  height: number
  fps: number
  color: ClipColor
}

export type ClipColor =
  | 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'mono'

/** A named collection of clips from any pack. */
export type Board = { id: string; name: string; clips: string[] }

export const thumbUrl = (id: string) => (IN_BROWSER ? blobUrl(`thumb/${id}`) : `/api/clips/${id}/thumb`)
export const listBoards = () => request<Board[]>('/boards')
export const addBoard = (name: string, clips: string[]) => send<Board>('POST', '/boards', { name, clips })
export const saveBoard = ({ id, name, clips }: Board) => send<Board>('PUT', `/boards/${id}`, { name, clips })
export const deleteBoard = (id: string) => request<{ deleted: string }>(`/boards/${id}`, { method: 'DELETE' })
export const listClips = () => request<Clip[]>('/clips/list')
export const deleteClip = (id: string) =>
  request<{ deleted: string }>(`/clips/${id}`, { method: 'DELETE' })

export function uploadClips(files: File[], packTag: string) {
  const body = new FormData()
  files.forEach((file) => body.append('files', file))
  body.append('pack_tag', packTag)
  return request<{ clips: Clip[]; errors: { name: string; detail: string }[] }>('/clips/upload', {
    method: 'POST',
    body,
  })
}

export const saveExcludedClips = (id: string, excluded: string[]) =>
  send<{ excluded: string[] }>('PUT', `/projects/${id}/clips`, { excluded })
export const saveParts = (id: string, parts: SavedPart[]) =>
  send<Project>('PUT', `/projects/${id}/parts`, { parts })
export const saveVariations = (id: string, variations: Variation[], active: number) =>
  send<{ variations: Variation[]; active: number }>('PUT', `/projects/${id}/variations`, { variations, active })
export const clipUrl = (id: string) => (IN_BROWSER ? blobUrl(`clip/${id}`) : `/api/clips/${id}/preview`)
export const getHealth = () =>
  IN_BROWSER
    ? Promise.resolve({ ffmpeg_ok: true, captions_ok: true })
    : request<{ ffmpeg_ok: boolean; captions_ok: boolean }>('/health')

export type RenderStatus = {
  state: 'idle' | 'running' | 'done' | 'cancelled' | 'error'
  current: number
  total: number
  /** Progress of the current video, from 0 to 1. */
  progress: number
  error: string | null
  note: string | null
  videos: Video[]
}

export type Video = {
  number: number
  url: string
  thumb: string
  size: number
  made_at: string
  /** A small, quick preview that hasn't been exported yet. */
  draft: boolean
  swappable: boolean
}

/** One clip's turn on screen, in seconds from the start of the video. */
export type Shot = { clip: string; at: number; length: number }

export const listShots = (id: string, number: number) => request<Shot[]>(`/render/${id}/${number}/shots`)
export const swapShot = (id: string, number: number, shot: number, clip_id: string) =>
  send<RenderStatus>('POST', `/render/${id}/${number}/swap`, { shot, clip_id })
export const exportPreviews = (id: string, numbers: number[] | null) =>
  send<RenderStatus>('POST', `/render/${id}/export`, { numbers })

export const getRender = (id: string) => request<RenderStatus>(`/render/${id}`)
export const cancelRender = (id: string) => send<RenderStatus>('POST', `/render/${id}/cancel`, {})
export const revealRender = (id: string, number: number) =>
  send<{ shown: string }>('POST', `/render/${id}/${number}/reveal`, {})
export const startRender = (id: string, draft: boolean) =>
  send<RenderStatus>('POST', '/render', { project_id: id, draft })
