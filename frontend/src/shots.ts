// Timeline shot edits: duration, order, speed, reverse, freeze, and per-clip look.
// For `filter`: `undefined` inherits the global variation filter; `'none'` explicitly overrides to Original.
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

export function shotBounds(durations: number[], index: number): { start: number; end: number } {
  let start = 0
  for (let i = 0; i < index && i < durations.length; i++) {
    start += durations[i] ?? 0
  }
  const end = start + (durations[index] ?? 0)
  return { start: round(start), end: round(end) }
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

function currentDurations(shots: ShotEdit[]): number[] {
  return shotDurations(
    shots,
    shots.map((shot) => shot.duration ?? MIN_SHOT),
  )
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
  const durations = currentDurations(shots)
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
  const nextLeft = round(cut - starts[left])
  const nextRight = round(starts[right] + durations[right] - cut)
  if (Math.abs(nextLeft - durations[left]) < 0.001 && Math.abs(nextRight - durations[right]) < 0.001) {
    return shots
  }
  const next = durations.slice()
  next[left] = nextLeft
  next[right] = nextRight
  return withDurations(shots, next)
}

/** Nudge an internal cut boundary by deltaSec. Fine nudges bypass beat snap so small steps always move. */
export function nudgeCut(
  shots: ShotEdit[],
  cutIndex: number,
  deltaSec: number,
  beats: number[],
  trimStart: number,
  trimEnd: number,
): ShotEdit[] {
  if (cutIndex < 1 || cutIndex >= shots.length || !deltaSec) return shots
  const durations = currentDurations(shots)
  let cutTime = trimStart
  for (let i = 0; i < cutIndex; i++) cutTime += durations[i] ?? 0
  const useBeats = Math.abs(deltaSec) >= SNAP_SEC ? beats : []
  return resizeCut(shots, cutIndex, cutTime + deltaSec, useBeats, trimStart, trimEnd)
}

/**
 * Split `shots[index]` at `atSecInTrim` (seconds relative to `trimStart`), snapping to beats.
 * Preserves clip, speed, reverse, freeze, filter, and pan_x; advances the right half's source offset
 * by `leftDur * speed` (or keeps `start` when frozen; reverses symmetrically when reversed).
 */
export function splitShot(
  shots: ShotEdit[],
  index: number,
  atSecInTrim: number,
  beats: number[],
  trimStart: number,
  trimEnd: number,
): ShotEdit[] {
  if (index < 0 || index >= shots.length) return shots
  const durations = currentDurations(shots)
  const dur = durations[index] ?? 0
  if (dur < MIN_SHOT * 2 - 0.001) return shots
  const { start: localStart, end: localEnd } = shotBounds(durations, index)
  if (atSecInTrim <= localStart + 0.001 || atSecInTrim >= localEnd - 0.001) return shots
  const snappedAbs = snapTime(trimStart + atSecInTrim, beats, trimStart, trimEnd)
  const splitLocal = snappedAbs - trimStart
  if (splitLocal < localStart + MIN_SHOT - 0.001 || splitLocal > localEnd - MIN_SHOT + 0.001) {
    return shots
  }
  const leftDur = round(splitLocal - localStart)
  const rightDur = round(dur - leftDur)
  if (leftDur < MIN_SHOT - 0.001 || rightDur < MIN_SHOT - 0.001) return shots

  const shot = shots[index]
  const speed = shotSpeed(shot)
  const leftShot: ShotEdit = shot.freeze
    ? { ...shot, duration: leftDur }
    : shot.reverse
      ? { ...shot, start: round(shot.start + rightDur * speed), duration: leftDur }
      : { ...shot, duration: leftDur }
  const rightShot: ShotEdit = shot.freeze || shot.reverse
    ? { ...shot, duration: rightDur }
    : { ...shot, start: round(shot.start + leftDur * speed), duration: rightDur }

  const next = shots.slice()
  next.splice(index, 1, leftShot, rightShot)
  return next
}

/** Duplicate a shot by splitting it cleanly in half, preserving clip, offset, and look. */
export function duplicateShot(
  shots: ShotEdit[],
  index: number,
  beats: number[],
  trimStart: number,
  trimEnd: number,
): ShotEdit[] {
  if (index < 0 || index >= shots.length) return shots
  const durations = currentDurations(shots)
  const dur = durations[index] ?? 0
  if (dur < MIN_SHOT * 2 - 0.001) return shots
  const { start: localStart } = shotBounds(durations, index)
  const snappedAbs = snapTime(trimStart + localStart + dur / 2, beats, trimStart, trimEnd)
  const leftDur = round(Math.max(MIN_SHOT, Math.min(dur - MIN_SHOT, snappedAbs - trimStart - localStart)))
  const rightDur = round(dur - leftDur)
  if (leftDur < MIN_SHOT - 0.001 || rightDur < MIN_SHOT - 0.001) return shots
  const shot = shots[index]
  const next = shots.slice()
  next.splice(index, 1, { ...shot, duration: leftDur }, { ...shot, duration: rightDur })
  return next
}

/** Shift a shot's source in-point (`start`) within its clip bounds without changing timeline duration. */
export function slipShot(shots: ShotEdit[], index: number, deltaSec: number, clipDuration: number): ShotEdit[] {
  const shot = shots[index]
  if (!shot || !Number.isFinite(deltaSec) || Math.abs(deltaSec) < 0.0001) return shots
  const durations = currentDurations(shots)
  const dur = durations[index] ?? MIN_SHOT
  const speed = shotSpeed(shot)
  const maxStart = clipDuration > 0 ? Math.max(0, clipDuration - dur * speed - 0.04) : Math.max(0, shot.start + deltaSec)
  const nextStart = round(Math.max(0, Math.min(maxStart, shot.start + deltaSec)))
  if (Math.abs(nextStart - shot.start) < 0.001) return shots
  return patchShot(shots, index, { start: nextStart })
}

/**
 * Re-snap timeline durations to `beatLengths` while preserving the user's chosen clips,
 * source offsets, speed, reverse, freeze, filter, and framing. Only pulls from `footage`
 * if `beatLengths.length > shots.length`.
 */
export function rebeatDurations(
  shots: ShotEdit[],
  beatLengths: number[],
  footage?: { id: string; duration: number }[],
): ShotEdit[] {
  if (!beatLengths.length) return shots
  return beatLengths.map((len, i) => {
    const dur = round(Math.max(MIN_SHOT, len))
    if (i < shots.length) {
      return { ...shots[i], duration: dur }
    }
    const pool = footage?.length ? footage : null
    if (pool) {
      const clip = pool[i % pool.length]
      const room = Math.max(0, clip.duration - dur - 0.1)
      return { clip: clip.id, start: round(Math.random() * room), duration: dur, speed: 1 }
    }
    const fallback = shots[i % Math.max(1, shots.length)]
    return fallback ? { ...fallback, duration: dur } : { clip: '', start: 0, duration: dur, speed: 1 }
  })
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
  const durations = currentDurations(shots)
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
  const durations = currentDurations(shots)
  const host = Math.max(0, Math.min(shots.length - 1, atCut === 0 ? 0 : atCut - 1))
  const hostDur = durations[host] ?? 0
  if (hostDur < MIN_SHOT * 2 - 0.001) return shots
  let start = trimStart
  for (let i = 0; i < host; i++) start += durations[i]
  const mid = snapTime(start + hostDur / 2, beats, trimStart, trimEnd)
  const left = round(Math.max(MIN_SHOT, Math.min(hostDur - MIN_SHOT, mid - start)))
  const right = round(hostDur - left)
  const insertedDur = atCut === 0 ? left : right
  const hostRemaining = atCut === 0 ? right : left
  const inserted: ShotEdit = {
    clip: clip.id,
    start: 0,
    duration: insertedDur,
    speed: 1,
  }
  const speed = shotSpeed(inserted)
  const room = Math.max(0, clip.duration - insertedDur * speed - 0.1)
  inserted.start = round(Math.random() * room)

  const next = shots.slice()
  next[host] = { ...next[host], duration: hostRemaining }
  if (atCut === 0) {
    next.splice(0, 0, inserted)
  } else {
    next.splice(host + 1, 0, inserted)
  }
  return next
}

export function patchShot(shots: ShotEdit[], index: number, patch: Partial<ShotEdit>): ShotEdit[] {
  const current = shots[index]
  if (!current) return shots
  const changed = (Object.keys(patch) as (keyof ShotEdit)[]).some((key) => current[key] !== patch[key])
  if (!changed) return shots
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

/**
 * Match the final shot to `shots[0]` so the edit loops seamlessly into frame 0 (`shots[0].start`).
 * ONLY replaces `shots[shots.length - 1]`; every earlier shot `0..N-2` keeps the exact same reference.
 *
 * Uses the exact `sourceTime()` contract shared by `LivePreview.tsx` and `web/render.ts`:
 * - Forward (`reverse: false`): `raw = start + local * speed`
 *   -> when `targetStart >= lastDur * speed`, sets `start = targetStart - lastDur * speed`
 *      so `local -> lastDur` lands on `targetStart`.
 * - Reverse (`reverse: true`): `raw = start + lastDur * speed - local * speed`
 *   -> when `targetStart < lastDur * speed`, sets `start = targetStart` (clamping `speed`
 *      if `targetStart + lastDur * speed > clipDur - 0.04`) so `local -> lastDur` lands on `targetStart`.
 */
export function applySeamlessLoopTail(
  shots: ShotEdit[],
  lengths: number[],
  clipDurations: Record<string, number>,
): ShotEdit[] {
  if (shots.length < 2) return shots
  const first = shots[0]
  const lastIndex = shots.length - 1
  const last = shots[lastIndex]
  const targetStart = Math.max(0, first.start)
  const lastDur = Math.max(MIN_SHOT, lengths[lastIndex] ?? last.duration ?? 1)
  const rawSpeed = shotSpeed(last)
  const clipDur = clipDurations[first.clip] ?? Infinity

  let nextStart: number
  let nextReverse: boolean
  let nextSpeed = rawSpeed

  if (targetStart >= lastDur * rawSpeed) {
    // Forward lead-in directly into frame 0 (`targetStart`).
    nextReverse = false
    nextStart = round(targetStart - lastDur * rawSpeed)
  } else {
    // Reverse fallback so the reversed tail lands precisely on `targetStart`.
    nextReverse = true
    nextStart = round(targetStart)
    if (Number.isFinite(clipDur) && clipDur > 0 && targetStart + lastDur * rawSpeed > clipDur - 0.04) {
      const room = Math.max(0, clipDur - 0.04 - targetStart)
      nextSpeed = round(Math.max(0.1, room / lastDur))
    }
  }

  const nextLast: ShotEdit = {
    ...last,
    clip: first.clip,
    start: nextStart,
    speed: nextSpeed,
    reverse: nextReverse,
    freeze: false,
    filter: first.filter,
    pan_x: first.pan_x,
  }

  const next = shots.slice()
  next[lastIndex] = nextLast
  return next
}

/** Label for a shot's filter state: `undefined` inherits the global filter; `'none'` forces Original. */
export function resolveShotFilterLabel(filter: VideoFilter | undefined, globalLabel?: string): string {
  if (filter === undefined) return globalLabel ? `Inherit (${globalLabel})` : 'Inherit'
  if (filter === 'none') return 'Original'
  return filter
}
