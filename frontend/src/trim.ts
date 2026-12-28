import type { Project } from './api'

export type Trim = { start: number; end: number }
export type Edge = 'start' | 'end'

const MIN_BEATS = 4
const MIN_FREE_SEC = 1.0

function nearest(times: number[], target: number): number {
  return times.reduce((best, t) => (Math.abs(t - target) < Math.abs(best - target) ? t : best))
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** A window of about `length` seconds, starting on a bar and ending on a beat when `snap` is true. */
export function windowAt(project: Project, start: number, length: number, snap = true): Trim {
  const { beats, downbeats, duration_sec: duration } = project
  if (!snap || length >= duration || beats.length < 2) {
    const safeLen = Math.min(length, duration)
    const from = clamp(start, 0, Math.max(0, duration - safeLen))
    return { start: from, end: Math.min(from + safeLen, duration) }
  }
  const latest = beats[beats.length - 1] - length + 30 / project.bpm
  const starts = downbeats.filter((t) => t <= latest)
  const from = starts.length ? nearest(starts, start) : beats[0]
  return { start: from, end: nearest(beats, from + length) }
}

/** Move one edge to the nearest beat (when `snap` is true) or freely to the exact timestamp. */
export function moveEdge(project: Project, trim: Trim, edge: Edge, time: number, snap = true): Trim {
  const duration = project.duration_sec
  if (!snap || project.beats.length < 2) {
    const clamped =
      edge === 'start'
        ? clamp(time, 0, Math.max(0, trim.end - MIN_FREE_SEC))
        : clamp(time, Math.min(duration, trim.start + MIN_FREE_SEC), duration)
    return { ...trim, [edge]: Math.round(clamped * 100) / 100 }
  }
  const gap = (MIN_BEATS - 0.5) * (60 / project.bpm)
  const options = project.beats.filter((t) =>
    edge === 'start' ? t <= trim.end - gap : t >= trim.start + gap,
  )
  return options.length ? { ...trim, [edge]: nearest(options, time) } : { ...trim }
}

/** Nudge one edge by exact seconds (free) or by whole beats (when `snap` is true). */
export function nudgeEdge(
  project: Project,
  trim: Trim,
  edge: Edge,
  direction: -1 | 1,
  snap = true,
  freeStepSec = 0.1,
): Trim {
  if (!snap || project.beats.length < 2) {
    return moveEdge(project, trim, edge, trim[edge] + direction * freeStepSec, false)
  }
  const gap = (MIN_BEATS - 0.5) * (60 / project.bpm)
  const options = project.beats.filter((t) =>
    edge === 'start' ? t <= trim.end - gap : t >= trim.start + gap,
  )
  if (!options.length) return { ...trim }
  const curIdx = options.indexOf(nearest(options, trim[edge]))
  const nextIdx = clamp(curIdx + direction, 0, options.length - 1)
  return { ...trim, [edge]: options[nextIdx] }
}

/** Shift the window by whole bars, keeping its length. */
export function shiftBars(project: Project, trim: Trim, bars: number): Trim {
  const { downbeats } = project
  if (!downbeats.length) return trim
  const index = downbeats.indexOf(nearest(downbeats, trim.start)) + bars
  const target = downbeats[clamp(index, 0, downbeats.length - 1)]
  return windowAt(project, target, trim.end - trim.start, true)
}

export function formatTime(seconds: number): string {
  const tenths = Math.round(Math.max(0, seconds) * 10)
  const minutes = Math.floor(tenths / 600)
  return `${minutes}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`
}

export function formatPreciseTime(seconds: number): string {
  const hundredths = Math.round(Math.max(0, seconds) * 100)
  const minutes = Math.floor(hundredths / 6000)
  const rest = (hundredths % 6000) / 100
  return `${minutes}:${rest.toFixed(2).padStart(5, '0')}`
}

/** Parse `m:ss.cc`, `m:ss`, or raw seconds string (returns null if invalid). */
export function parseTimeInput(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  if (s.includes(':')) {
    const parts = s.split(':')
    if (parts.length !== 2) return null
    const min = Number(parts[0])
    const sec = Number(parts[1])
    if (!Number.isFinite(min) || !Number.isFinite(sec) || min < 0 || sec < 0) return null
    return min * 60 + sec
  }
  const val = Number(s)
  return Number.isFinite(val) && val >= 0 ? val : null
}
