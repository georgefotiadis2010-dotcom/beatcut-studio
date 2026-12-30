// Deciding the cuts, shots and hooks. Shared by the live preview and the browser renderer.
import type { CaptionStyle, Lyrics, Project, Style, TransitionType, Variation, VideoFilter, Word } from './api'
import { percentile } from './web/analysis'

export const FPS = 30
const MIN_CUT_SEC = 0.2

/** Segment durations that cut on beats and add up to the trim length. */
export function buildBeatPlan(beats: number[], start: number, end: number, density: Style['cut_density'], energy: number[]): number[] {
  let inside = beats.filter((b) => b >= start - 0.01 && b < end - MIN_CUT_SEC)
  if (density === '0.5') {
    const halves: number[] = []
    for (let i = 0; i < inside.length - 1; i++) halves.push(inside[i], (inside[i] + inside[i + 1]) / 2)
    if (inside.length) halves.push(inside[inside.length - 1])
    inside = halves
  }
  // Compare with the whole song, so a loud section cuts fast throughout.
  const medium = percentile(energy, 35), high = percentile(energy, 70)
  const stepAt = (beat: number) => {
    if (density === '0.5') return 1
    if (density !== 'dynamic') return Number(density)
    const level = energy[Math.min(Math.floor(beat), energy.length - 1)]
    return level >= high ? 1 : level >= medium ? 2 : 4
  }
  const cuts = [start]
  for (let i = 0; i < inside.length; i += stepAt(inside[i])) {
    if (inside[i] - cuts.at(-1)! >= MIN_CUT_SEC) cuts.push(inside[i])
  }
  cuts.push(end)
  return cuts.slice(1).map((cut, i) => cut - cuts[i])
}

/** Whole frames per segment, rounding each cut (not each length) so no drift builds up. */
export function toFrames(plan: number[]): number[] {
  let at = 0, edge = 0
  return plan.map((length) => {
    at += length
    const next = Math.round(at * FPS), frames = next - edge
    edge = next
    return frames
  })
}

/**
 * Choose a clip and start time for each segment. Every clip is used once before
 * any repeats, never twice in a row, and footage isn't reused while a clip has
 * an unused stretch left.
 */
export function pickSlices(durations: number[], lengths: number[]): { clip: number; start: number }[] {
  const used: [number, number][][] = durations.map(() => [])
  const slices: { clip: number; start: number }[] = []
  let order: number[] = []
  for (const length of lengths) {
    if (!order.length) {
      order = durations.map((_, i) => i)
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[order[i], order[j]] = [order[j], order[i]]
      }
      if (order.length > 1 && order.at(-1) === slices.at(-1)?.clip) order.unshift(order.pop()!)
    }
    const clip = order.pop()!
    const room = Math.max(0, durations[clip] - length - 0.1)
    let start = 0, least = Infinity
    for (let i = 0; i < 40; i++) {
      const option = Math.random() * room
      const overlap = used[clip].reduce((sum, [a, b]) => sum + Math.max(0, Math.min(option + length, b) - Math.max(option, a)), 0)
      if (overlap < least) {
        least = overlap
        start = option
      }
    }
    used[clip].push([start, start + length])
    slices.push({ clip, start })
  }
  return slices
}

/** The hook and caption style for one version, so every hook meets every style in time. */
export function lookFor(style: Style, number: number): [string, CaptionStyle] {
  const written = [style.hook_text, ...style.more_hooks].filter((h) => h.trim())
  const hooks = written.length ? written : ['']
  const looks = style.caption_styles, turn = number - 1
  let repeat = hooks.length
  while (repeat % looks.length) repeat += hooks.length
  return [hooks[turn % hooks.length], looks[(turn + Math.floor(turn / repeat)) % looks.length]]
}

/** When the cover art comes in: the cut closest to `seconds` before the end. */
export function endingStart(plan: number[], seconds: number): number {
  let at = 0
  const cuts = plan.map((length) => (at += length))
  const target = at - seconds
  const options = cuts.slice(0, -1).filter((c) => at - c >= 1)
  return options.length
    ? options.reduce((best, c) => (Math.abs(c - target) < Math.abs(best - target) ? c : best))
    : Math.max(0, target)
}

type Timed = { lyrics?: Lyrics; trim_start: number | null; trim_end: number | null }

/** The lyrics re-timed to the current trim, in case it moved after transcribing. */
export function captionWords({ lyrics, trim_start, trim_end }: Timed): Word[] {
  if (!lyrics || trim_start === null || trim_end === null) return []
  const shift = lyrics.trim_start - trim_start
  return lyrics.words
    .map((w) => ({
      word: w.word,
      start: Math.max(0, w.start + shift),
      end: Math.min(trim_end - trim_start, w.end + shift),
      ...(w.break_before ? { break_before: true } : {}),
    }))
    .filter((w) => w.end - w.start >= 0.05)
}

export type ShotPick = {
  clip: string
  start: number
  duration?: number
  speed?: number
  reverse?: boolean
  freeze?: boolean
  filter?: VideoFilter
  pan_x?: number
}

export function shotsFor(clips: { id: string; duration: number }[], lengths: number[]): ShotPick[] {
  return pickSlices(clips.map((c) => c.duration), lengths).map((s, i) => ({
    clip: clips[s.clip].id,
    start: Math.round(s.start * 1000) / 1000,
    duration: Math.round(lengths[i] * 1000) / 1000,
    speed: 1,
  }))
}

/** 1-click automation: choose optimal pacing/transition/polish settings from BPM and energy curve. */
export function autoDirect(project: Pick<Project, 'bpm' | 'energy_curve'>, style: Style): Style {
  const bpm = Number.isFinite(project.bpm) ? project.bpm : 120
  const curve = project.energy_curve ?? []
  const avg = curve.length ? curve.reduce((sum, v) => sum + v, 0) / curve.length : 0.5
  const peak = curve.length ? Math.max(...curve) : 0.7
  const punchy = peak - avg >= 0.35

  let transition: TransitionType
  if (bpm >= 134 || (bpm >= 124 && punchy)) transition = 'glitch'
  else if (bpm >= 120 || punchy) transition = 'flash'
  else if (bpm >= 98) transition = 'zoom'
  else transition = 'dip'

  return {
    ...style,
    transition,
    speed_ramp: true,
    seamless_loop: true,
    auto_color_match: true,
    beat_zoom: true,
  }
}

/** Keep a winning variation's hook, look, and filter stack while generating `count` fresh cuts. */
export function iterateFromWinner(
  winner: Variation,
  footage: { id: string; duration: number }[],
  lengths: number[],
  count: number,
): Variation[] {
  const total = Math.max(0, Math.floor(count))
  if (!total || !footage.length || !lengths.length) return []
  return Array.from({ length: total }, () => ({
    hook: winner.hook,
    look: winner.look,
    color: winner.color,
    invert: winner.invert,
    bars: winner.bars,
    bar_mode: winner.bar_mode,
    show: winner.show,
    filter: winner.filter,
    dots_size: winner.dots_size,
    dots_color: winner.dots_color,
    monitor_scheme: winner.monitor_scheme,
    phosphor_scheme: winner.phosphor_scheme,
    phosphor_mode: winner.phosphor_mode,
    phosphor_density: winner.phosphor_density,
    flash_mode: winner.flash_mode,
    flash_glow: winner.flash_glow,
    filter_intensity: winner.filter_intensity,
    starred: false,
    shots: shotsFor(footage, lengths),
  }))
}
