// Timeline shot edits: duration, order, speed, reverse, freeze, and per-clip look.
import type { VideoFilter } from './api'

export const MIN_SHOT = 0.2
export const SNAP_SEC = 0.12
export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4] as const

export type ShotEdit = {
  clip: string
  start: number
  duration?: number
  speed?: number
  reverse?: boolean
  freeze?: boolean
  filter?: VideoFilter
  pan_x?: number
}

const round = (n: number) => Math.round(n * 1000) / 1000

export const shotSpeed = (shot: ShotEdit) => Math.max(0.1, Math.min(8, shot.speed ?? 1))

export function shotDurations(shots: ShotEdit[], fallback: number[]): number[] {
  if (shots.length && shots.every((shot) => (shot.duration ?? 0) >= MIN_SHOT - 0.001)) {
    return shots.map((shot) => shot.duration!)
  }
  if (shots.length === fallback.length) return fallback
  return fallback
}

export function stampDurations<T extends ShotEdit>(shots: T[], lengths: number[]): T[] {
  return shots.map((shot, i) => ({ ...shot, duration: round(lengths[i] ?? shot.duration ?? MIN_SHOT) }))
}

export function customTimeline(shots: ShotEdit[], total: number): boolean {
  if (!shots.length || !shots.every((shot) => (shot.duration ?? 0) >= MIN_SHOT - 0.001)) return false
  const sum = shots.reduce((acc, shot) => acc + (shot.duration ?? 0), 0)
  return Math.abs(sum - total) < 0.08
}

export function sourceTime(shot: ShotEdit, local: number, duration: number, clipDuration: number): number {
  if (shot.freeze) return Math.max(0, shot.start)
  const speed = shotSpeed(shot)
  const span = Math.max(MIN_SHOT, clipDuration)
  const traveled = Math.max(0, local) * speed
  const raw = shot.reverse ? shot.start + duration * speed - traveled : shot.start + traveled
  const wrapped = ((raw % span) + span) % span
  return Math.min(span - 0.04, Math.max(0, wrapped))
}

export function snapTime(time: number, beats: number[], start: number, end: number): number {
  const points = [start, ...beats.filter((beat) => beat > start + 0.01 && beat < end - 0.01), end]
  let best = points[0]
  let dist = Infinity
  for (const point of points) {
    const gap = Math.abs(point - time)
    if (gap < dist) {
      best = point
      dist = gap
    }
  }
  return dist <= SNAP_SEC ? best : time
}

function withDurations(shots: ShotEdit[], durations: number[]): ShotEdit[] {
  return shots.map((shot, i) => ({ ...shot, duration: round(Math.max(MIN_SHOT, durations[i] ?? MIN_SHOT)) }))
}

/** Move an internal cut. The two shots that share it trade time; the section length stays put. */
export function resizeCut(
  shots: ShotEdit[],
  cutIndex: number,
  nextCut: number,
  beats: number[],
  trimStart: number,
  trimEnd: number,
): ShotEdit[] {
  const durations = shotDurations(
    shots,
    shots.map((shot) => shot.duration ?? MIN_SHOT),
  )
  if (cutIndex < 1 || cutIndex >= shots.length) return shots
  const starts: number[] = []
  let at = trimStart
  for (const duration of durations) {
    starts.push(at)
    at += duration
  }
  const left = cutIndex - 1
  const right = cutIndex
  const minLeft = starts[left] + MIN_SHOT
  const maxRight = (starts[right] ?? trimStart) + durations[right] - MIN_SHOT
  const snapped = snapTime(nextCut, beats, trimStart, trimEnd)
  const cut = Math.max(minLeft, Math.min(maxRight, snapped))
  const next = durations.slice()
  next[left] = cut - starts[left]
  next[right] = starts[right] + durations[right] - cut
  return withDurations(shots, next)
}

export function reorderShots(shots: ShotEdit[], from: number, to: number): ShotEdit[] {
  if (from === to || from < 0 || to < 0 || from >= shots.length || to >= shots.length) return shots
  const next = shots.slice()
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

export function deleteShot(shots: ShotEdit[], index: number): ShotEdit[] {
  if (shots.length < 2 || index < 0 || index >= shots.length) return shots
  const durations = shotDurations(
    shots,
    shots.map((shot) => shot.duration ?? MIN_SHOT),
  )
  const neighbor = index < shots.length - 1 ? index + 1 : index - 1
  const next = shots.filter((_, i) => i !== index)
  const nextDurations = durations.filter((_, i) => i !== index)
  const neighborInNext = neighbor > index ? neighbor - 1 : neighbor
  nextDurations[neighborInNext] += durations[index]
  return withDurations(next, nextDurations)
}

export function insertShot(
  shots: ShotEdit[],
  atCut: number,
  clip: { id: string; duration: number },
  beats: number[],
  trimStart: number,
  trimEnd: number,
): ShotEdit[] {
  const durations = shotDurations(
    shots,
    shots.map((shot) => shot.duration ?? MIN_SHOT),
  )
  const host = Math.max(0, Math.min(shots.length - 1, atCut === 0 ? 0 : atCut - 1))
  if ((durations[host] ?? 0) < MIN_SHOT * 2) return shots
  let start = trimStart
  for (let i = 0; i < host; i++) start += durations[i]
  const mid = snapTime(start + durations[host] / 2, beats, trimStart, trimEnd)
  const left = Math.max(MIN_SHOT, Math.min(durations[host] - MIN_SHOT, mid - start))
  const right = durations[host] - left
  const room = Math.max(0, clip.duration - right - 0.1)
  const inserted: ShotEdit = {
    clip: clip.id,
    start: round(Math.random() * room),
    duration: round(right),
    speed: 1,
  }
  const next = shots.slice()
  next[host] = { ...next[host], duration: round(left) }
  next.splice(host + 1, 0, inserted)
  return next
}

export function patchShot(shots: ShotEdit[], index: number, patch: Partial<ShotEdit>): ShotEdit[] {
  return shots.map((shot, i) => (i === index ? { ...shot, ...patch } : shot))
}

export function replaceShotClip(
  shots: ShotEdit[],
  index: number,
  clip: { id: string; duration: number },
): ShotEdit[] {
  const duration = shots[index]?.duration ?? MIN_SHOT
  const speed = shotSpeed(shots[index] ?? { clip: clip.id, start: 0 })
  const room = Math.max(0, clip.duration - duration * speed - 0.1)
  return patchShot(shots, index, {
    clip: clip.id,
    start: round(Math.random() * room),
  })
}
