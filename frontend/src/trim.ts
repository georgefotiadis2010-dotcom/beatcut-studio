import type { Project } from './api'

export type Trim = { start: number; end: number }
export type Edge = 'start' | 'end'

const MIN_BEATS = 4

function nearest(times: number[], target: number): number {
  return times.reduce((best, t) => (Math.abs(t - target) < Math.abs(best - target) ? t : best))
}

/** A window of about `length` seconds, starting on a bar and ending on a beat. */
export function windowAt(project: Project, start: number, length: number): Trim {
  const { beats, downbeats, duration_sec: duration } = project
  if (length >= duration || beats.length < 2) {
    const from = Math.max(0, Math.min(start, duration - length))
    return { start: from, end: Math.min(from + length, duration) }
  }
  const latest = beats[beats.length - 1] - length + 30 / project.bpm
  const starts = downbeats.filter((t) => t <= latest)
  const from = starts.length ? nearest(starts, start) : beats[0]
  return { start: from, end: nearest(beats, from + length) }
}

/** Move one edge to the nearest beat, keeping at least a bar selected. */
export function moveEdge(project: Project, trim: Trim, edge: Edge, time: number): Trim {
  const gap = (MIN_BEATS - 0.5) * (60 / project.bpm)
  const options = project.beats.filter((t) =>
    edge === 'start' ? t <= trim.end - gap : t >= trim.start + gap,
  )
  return options.length ? { ...trim, [edge]: nearest(options, time) } : { ...trim }
}

/** Shift the window by whole bars, keeping its length. */
export function shiftBars(project: Project, trim: Trim, bars: number): Trim {
  const { downbeats } = project
  if (!downbeats.length) return trim
  const index = downbeats.indexOf(nearest(downbeats, trim.start)) + bars
  const target = downbeats[Math.max(0, Math.min(index, downbeats.length - 1))]
  return windowAt(project, target, trim.end - trim.start)
}

export function formatTime(seconds: number): string {
  const tenths = Math.round(seconds * 10)
  const minutes = Math.floor(tenths / 600)
  return `${minutes}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`
}
