import { Shield, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { clipUrl, coverUrl, type Project, type Style, type Variation, type Word } from '../api'
import captions from '../captions.json'
import { buildBeatPlan, captionWords, endingStart, FPS, toFrames } from '../plan'
import { shotDurations, shotSpeed, sourceTime } from '../shots'
import { captionPainter, HEIGHT, makeEndingCard, resolveLook, WIDTH } from '../web/captions'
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
  type FilterProcessor,
} from '../web/filters'

function makeSampleWords(lookId: string, duration: number): Word[] {
  const resolved = resolveLook(lookId)
  const sample = captions[resolved]?.sample ?? ['this', 'is', 'it']
  const span = Math.min(2.6, Math.max(1.6, duration))
  const step = span / sample.length
  return sample.map((word, i) => ({ word, start: i * step, end: (i + 1) * step }))
}

type VideoSlot = {
  id: number
  clipId: string
  url: string
  el: HTMLVideoElement
  /** Latest requested seek offset while an earlier seek or load is still in flight. */
  pendingSeek: number | null
  lastSeekAt: number
  preparedFor: string | null
  playPending: boolean
  decoded: boolean
  failed: boolean
  cleanup: () => void
}

function clampVideoTime(el: HTMLVideoElement, target: number): number {
  const max = Number.isFinite(el.duration) && el.duration > 0 ? Math.max(0, el.duration - 0.05) : 9999
  return Math.max(0, Math.min(max, target))
}

function requestSeek(slot: VideoSlot, target: number, now: number, cooldownMs: number) {
  const clamped = clampVideoTime(slot.el, target)
  if (slot.el.readyState < 1) {
    slot.pendingSeek = clamped
    return
  }
  if (Math.abs(slot.el.currentTime - clamped) <= 0.03) {
    slot.pendingSeek = null
    return
  }
  if (slot.el.seeking || now - slot.lastSeekAt < cooldownMs) {
    slot.pendingSeek = clamped
    return
  }
  slot.pendingSeek = null
  slot.lastSeekAt = now
  try {
    slot.el.currentTime = clamped
  } catch {
    slot.pendingSeek = clamped
  }
}

function createVideoSlot(id: number, clipId: string, url: string, onStateChange: () => void): VideoSlot {
  const el = document.createElement('video')
  el.muted = true
  el.playsInline = true
  el.preload = 'auto'

  const slot: VideoSlot = {
    id,
    clipId,
    url,
    el,
    pendingSeek: null,
    lastSeekAt: -1000,
    preparedFor: null,
    playPending: false,
    decoded: false,
    failed: false,
    cleanup: () => {},
  }

  const flushPending = () => {
    if (slot.pendingSeek === null || el.readyState < 1 || el.seeking) return
    const next = clampVideoTime(el, slot.pendingSeek)
    slot.pendingSeek = null
    if (Math.abs(el.currentTime - next) > 0.03) {
      slot.lastSeekAt = performance.now()
      try {
        el.currentTime = next
      } catch {
        slot.pendingSeek = next
      }
    }
  }

  const onLoadedMeta = () => {
    flushPending()
  }
  const onLoadedData = () => {
    slot.failed = false
    if (el.videoWidth > 0 && el.videoHeight > 0) slot.decoded = true
    flushPending()
    onStateChange()
  }
  const onSeeked = () => {
    if (el.videoWidth > 0 && el.videoHeight > 0) slot.decoded = true
    flushPending()
  }
  const onError = () => {
    slot.failed = true
    onStateChange()
  }

  el.addEventListener('loadedmetadata', onLoadedMeta)
  el.addEventListener('loadeddata', onLoadedData)
  el.addEventListener('seeked', onSeeked)
  el.addEventListener('error', onError)
  el.src = url
  try {
    el.load()
  } catch {
    // browsers may ignore redundant load calls
  }

  slot.cleanup = () => {
    el.removeEventListener('loadedmetadata', onLoadedMeta)
    el.removeEventListener('loadeddata', onLoadedData)
    el.removeEventListener('seeked', onSeeked)
    el.removeEventListener('error', onError)
    el.pause()
    el.removeAttribute('src')
    try {
      el.load()
    } catch {
      // ignore teardown errors
    }
  }

  return slot
}

type Props = {
  project: Project
  style: Style
  variation: Variation
  trim: { start: number; end: number }
  playing: boolean
  muted: boolean
  onToggleMute: () => void
  onFilterSwitch?: () => void
  time: () => number
}

/** 9:16 live canvas preview with double-buffered beat-cut seeking, 310ms filter crossfade, and WebGL2 export parity. */
export default function LivePreview({
  project,
  style,
  variation,
  trim,
  playing,
  muted,
  onToggleMute,
  onFilterSwitch,
  time,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const slotsRef = useRef<VideoSlot[]>([])
  const nextSlotIdRef = useRef(1)
  const grainRef = useRef<HTMLCanvasElement | null>(null)
  const processorRef = useRef<FilterProcessor | null>(null)
  const stagingCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const lastRawFrameRef = useRef<HTMLCanvasElement | null>(null)
  const colorStatsRef = useRef(new Map<string, ColorStats>())
  const filteredFrameRef = useRef<HTMLCanvasElement | null>(null)
  const prevFilteredRef = useRef<HTMLCanvasElement | null>(null)
  const hasRawFrameRef = useRef(false)
  const hasFilteredFrameRef = useRef(false)
  const filterKeyRef = useRef<string | null>(null)
  const filterFadeRef = useRef<{ active: boolean; start: number }>({ active: false, start: 0 })
  const onFilterSwitchRef = useRef(onFilterSwitch)
  onFilterSwitchRef.current = onFilterSwitch

  const [ready, setReady] = useState(0)
  const [note, setNote] = useState<string | null>('Preparing clips…')
  const [showZones, setShowZones] = useState(false)
  const cover = useRef<HTMLCanvasElement | null>(null)

  const effectiveShow = variation.show ?? style.show
  const effectiveBars = variation.bars ?? style.bars
  const effectiveBarMode = variation.bar_mode ?? style.bar_mode ?? 'cinematic'
  const effectiveBarShare = getBarShare(effectiveBars, effectiveBarMode)
  const effectiveFilter = resolveVideoFilter(variation.filter ?? style.video_filter)
  const effectiveDotsSize = variation.dots_size ?? style.dots_size ?? DEFAULT_DOTS_SIZE
  const effectiveDotsColor = variation.dots_color ?? style.dots_color ?? DEFAULT_DOTS_COLOR
  const effectiveMonitorScheme = variation.monitor_scheme ?? style.monitor_scheme ?? DEFAULT_MONITOR_SCHEME
  const effectivePhosphor = variation.phosphor_scheme ?? style.phosphor_scheme ?? 'green'
  const effectivePhosphorMode = variation.phosphor_mode ?? style.phosphor_mode ?? 'dot'
  const effectivePhosphorDensity = variation.phosphor_density ?? style.phosphor_density ?? 'med'
  const rawIntensity = variation.filter_intensity ?? style.filter_intensity
  const filterIntensity = rawIntensity ?? (effectiveFilter === 'godrays' ? DEFAULT_GODRAYS_INTENSITY : 1)
  const effectiveInvert = variation.invert ?? style.invert ?? false
  const effectiveColor = variation.color ?? style.text_color ?? '#ffffff'
  const lookId = resolveLook(variation.look)
  const filterKey = `${effectiveFilter}|${effectiveDotsColor}|${effectiveMonitorScheme}|${effectivePhosphor}|${effectivePhosphorMode}|${effectivePhosphorDensity}`

  const currentBarShareRef = useRef(effectiveBarShare)
  const barAnimRef = useRef({ from: effectiveBarShare, to: effectiveBarShare, start: 0 })

  useEffect(() => {
    if (barAnimRef.current.to !== effectiveBarShare) {
      barAnimRef.current = {
        from: currentBarShareRef.current,
        to: effectiveBarShare,
        start: performance.now(),
      }
    }
  }, [effectiveBarShare])

  // Trigger Viryl ~310ms filter crossfade + chassis halftone glow pulse whenever treatment changes.
  useEffect(() => {
    if (filterKeyRef.current === null) {
      filterKeyRef.current = filterKey
      return
    }
    if (filterKeyRef.current === filterKey) return
    filterKeyRef.current = filterKey
    if (hasFilteredFrameRef.current && filteredFrameRef.current) {
      if (!prevFilteredRef.current) {
        const c = document.createElement('canvas')
        c.width = WIDTH
        c.height = HEIGHT
        prevFilteredRef.current = c
      }
      prevFilteredRef.current.getContext('2d', { alpha: false })!.drawImage(filteredFrameRef.current, 0, 0)
      filterFadeRef.current = { active: true, start: performance.now() }
    }
    onFilterSwitchRef.current?.()
  }, [filterKey])

  const plan = useMemo(
    () => buildBeatPlan(project.beats, trim.start, trim.end, style.cut_density, project.energy_curve ?? []),
    [project.beats, project.energy_curve, trim.start, trim.end, style.cut_density],
  )
  const beatLengths = useMemo(() => toFrames(plan).map((n) => n / FPS), [plan])
  const lengths = useMemo(() => shotDurations(variation.shots, beatLengths), [variation.shots, beatLengths])
  const effectiveTransition = style.transition ?? 'none'
  const effectiveColorMatch = Boolean(style.auto_color_match)
  // Drop shot used for the 0.5x -> 1x speed ramp (mirrors export in web/render.ts)
  const dropShot = useMemo(() => {
    if (!style.speed_ramp || lengths.length < 2) return -1
    const frames = lengths.map((l) => Math.round(l * FPS))
    const target = project.downbeats.find((t) => t >= trim.start + (trim.end - trim.start) * 0.15 && t < trim.end)
    let drop = -1
    if (target !== undefined) {
      const dropFrame = Math.round((target - trim.start) * FPS)
      let acc = 0
      for (let i = 0; i < frames.length; i++) {
        if (dropFrame >= acc && dropFrame < acc + frames[i]) {
          drop = i === 0 ? 1 : i
          break
        }
        acc += frames[i]
      }
    }
    if (drop < 0) drop = Math.min(frames.length - 1, Math.max(1, Math.floor(frames.length * 0.35)))
    return drop
  }, [style.speed_ramp, lengths, project.downbeats, trim.start, trim.end])
  const realWords = useMemo(
    () =>
      effectiveShow === 'both' || effectiveShow === 'lyrics'
        ? captionWords({ ...project, trim_start: trim.start, trim_end: trim.end })
        : [],
    [project, effectiveShow, trim.start, trim.end],
  )
  const usingSample = (effectiveShow === 'both' || effectiveShow === 'lyrics') && realWords.length === 0
  const words = useMemo(
    () => (usingSample ? makeSampleWords(lookId, trim.end - trim.start) : realWords),
    [usingSample, lookId, trim.end, trim.start, realWords],
  )
  const hook = effectiveShow === 'both' || effectiveShow === 'hook' ? variation.hook : ''
  const ending = style.ending && project.cover ? endingStart(lengths, style.ending_seconds) : null
  const shotKey = variation.shots.map((s) => s.clip).join(',')

  // Maintain a ping-pong pool of decoded <video> elements (up to 2 per clip when consecutive shots reuse a clip).
  useEffect(() => {
    const shots = variation.shots
    if (!shots.length) {
      setNote('Add clips to see the video.')
      return
    }
    const needed = new Set(shots.map((s) => s.clip))
    const needDouble = new Set<string>()
    for (let i = 0; i < shots.length; i++) {
      const a = shots[i].clip
      const b = shots[(i + 1) % shots.length]?.clip
      const c = shots[(i + 2) % shots.length]?.clip
      if (b === a || c === a) needDouble.add(a)
    }

    const updateStatus = () => {
      const activePool = slotsRef.current
      const byClip = new Map<string, VideoSlot[]>()
      for (const s of activePool) {
        const list = byClip.get(s.clipId) ?? []
        list.push(s)
        byClip.set(s.clipId, list)
      }
      const anyReady = [...needed].some((id) => (byClip.get(id) ?? []).some((s) => s.decoded || s.el.readyState >= 2))
      const allReady = [...needed].every((id) => (byClip.get(id) ?? []).some((s) => s.decoded || s.el.readyState >= 2))
      const anyFailed = [...needed].some((id) => {
        const list = byClip.get(id) ?? []
        return list.length > 0 && list.every((s) => s.failed)
      })
      if (allReady) setNote(null)
      else if (anyFailed && !anyReady) setNote("A clip couldn't be opened for preview.")
      else if (!anyReady) setNote('Preparing clips…')
      else setNote(null)
      setReady((n) => n + 1)
    }

    // Prune unused clip slots (keep up to 2 per clip in needed set)
    const kept: VideoSlot[] = []
    const counts = new Map<string, number>()
    for (const s of slotsRef.current) {
      const url = new URL(clipUrl(s.clipId), location.href).href
      const maxSlots = needDouble.has(s.clipId) ? 2 : 1
      const c = counts.get(s.clipId) ?? 0
      if (needed.has(s.clipId) && s.url === url && c < maxSlots) {
        kept.push(s)
        counts.set(s.clipId, c + 1)
      } else {
        s.cleanup()
      }
    }

    for (const id of needed) {
      const url = new URL(clipUrl(id), location.href).href
      const targetCount = needDouble.has(id) ? 2 : 1
      while ((counts.get(id) ?? 0) < targetCount) {
        kept.push(createVideoSlot(nextSlotIdRef.current++, id, url, updateStatus))
        counts.set(id, (counts.get(id) ?? 0) + 1)
      }
    }

    slotsRef.current = kept
    // Reset preparation tags so upcoming shots pre-seek to their new start offsets
    for (const s of kept) s.preparedFor = null
    updateStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shotKey])

  // Assign each shot a deterministic slot ID so consecutive shots sharing a clip never fight over one <video>.
  const shotSlotMap = useMemo(() => {
    const out: number[] = []
    const byClip = new Map<string, number[]>()
    for (const s of slotsRef.current) {
      const list = byClip.get(s.clipId) ?? []
      list.push(s.id)
      byClip.set(s.clipId, list)
    }
    const lastUsed = new Map<string, number>()
    for (let i = 0; i < variation.shots.length; i++) {
      const clipId = variation.shots[i].clip
      const pool = byClip.get(clipId) ?? []
      if (!pool.length) {
        out.push(-1)
        continue
      }
      if (pool.length === 1) {
        out.push(pool[0])
        continue
      }
      const prevIdx = lastUsed.get(clipId) ?? -1
      const nextIdx = (prevIdx + 1) % pool.length
      lastUsed.set(clipId, nextIdx)
      out.push(pool[nextIdx])
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shotKey, ready])

  useEffect(() => {
    return () => {
      for (const s of slotsRef.current) s.cleanup()
      slotsRef.current = []
      processorRef.current?.dispose()
      processorRef.current = null
      stagingCanvasRef.current = null
      lastRawFrameRef.current = null
      filteredFrameRef.current = null
      prevFilteredRef.current = null
    }
  }, [])

  useEffect(() => {
    cover.current = null
    if (!style.ending || !project.cover) return
    let gone = false
    const image = new Image()
    image.onload = () => {
      if (gone) return
      createImageBitmap(image).then((bitmap) => {
        if (!gone) cover.current = makeEndingCard(bitmap)
      })
    }
    image.src = coverUrl(project.id, project.cover)
    return () => {
      gone = true
    }
  }, [project.cover, project.id, style.ending])

  useEffect(() => {
    const node = canvas.current
    if (!node) return
    const ctx = node.getContext('2d', { alpha: false })!
    const ensureCanvas = (ref: React.MutableRefObject<HTMLCanvasElement | null>) => {
      if (!ref.current) {
        const c = document.createElement('canvas')
        c.width = WIDTH
        c.height = HEIGHT
        ref.current = c
      } else if (ref.current.width !== WIDTH || ref.current.height !== HEIGHT) {
        ref.current.width = WIDTH
        ref.current.height = HEIGHT
      }
      return ref.current
    }

    const drawText = captionPainter({
      words,
      hook,
      look: lookId,
      style,
      ending,
      color: effectiveColor,
      invert: effectiveInvert,
      bars: effectiveBars,
      barShare: effectiveBarShare,
      show: effectiveShow,
      lyricScale: style.lyric_scale,
    })
    const pulses = style.beat_zoom
      ? project.downbeats.filter((t) => t >= trim.start - 0.01 && t < trim.end).map((t) => Math.round((t - trim.start) * FPS))
      : []
    const vignette = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 0, WIDTH / 2, HEIGHT / 2, Math.hypot(WIDTH, HEIGHT) / 2)
    for (let i = 0; i <= 10; i++) vignette.addColorStop(i / 10, `rgb(0 0 0 / ${1 - Math.cos((Math.PI / 4.5) * (i / 10)) ** 4})`)
    if (!grainRef.current) grainRef.current = makeGrainCanvas()
    const grainPattern = ctx.createPattern(grainRef.current, 'repeat')

    const findSlot = (shotIndex: number): VideoSlot | undefined => {
      const slotId = shotSlotMap[shotIndex]
      const clipId = variation.shots[shotIndex]?.clip
      if (!clipId) return undefined
      return slotsRef.current.find((s) => s.id === slotId) ?? slotsRef.current.find((s) => s.clipId === clipId)
    }

    let frame = 0
    const startWall = performance.now()
    /** Extra seconds to add to `local` so the drop shot plays 0.5x -> 1x like the export. */
    const rampOffset = (local: number, shotIndex: number) => {
      if (shotIndex !== dropShot) return 0
      const count = Math.max(1, Math.round((lengths[shotIndex] ?? 1) * FPS))
      const ramp = Math.max(1, count * 0.45)
      const i = Math.max(0, local * FPS)
      const p = Math.min(1, i / ramp)
      const off = i <= ramp ? ramp * (p - (1 - (1 - p) ** 3) / 6) : ramp * (1 - 1 / 6) + (i - ramp)
      return off / FPS - local
    }
    const rampRate = (local: number, shotIndex: number) => {
      if (shotIndex !== dropShot) return 1
      const count = Math.max(1, Math.round((lengths[shotIndex] ?? 1) * FPS))
      const p = Math.min(1, Math.max(0, local * FPS) / Math.max(1, count * 0.45))
      return 0.5 + 0.5 * (1 - (1 - p) ** 2)
    }
    const tick = () => {
      const now = performance.now()
      const duration = Math.max(0.1, trim.end - trim.start)
      const t = Math.max(0, Math.min(duration - 0.001, time() - trim.start))
      let at = 0
      let shot = 0
      while (shot < lengths.length - 1 && t >= at + lengths[shot]) {
        at += lengths[shot]
        shot++
      }
      const local = t - at
      const pick = variation.shots[shot]
      const activeSlot = findSlot(shot)
      const nextShot = variation.shots.length > 1 ? (shot + 1) % variation.shots.length : -1
      const next2Shot =
        variation.shots.length > 2 && (lengths[nextShot] ?? 1) < 0.85 ? (shot + 2) % variation.shots.length : -1
      const nextSlot = nextShot >= 0 ? findSlot(nextShot) : undefined
      const next2Slot = next2Shot >= 0 ? findSlot(next2Shot) : undefined

      // Pause any slot that isn't currently active
      for (const s of slotsRef.current) {
        if (s !== activeSlot && !s.el.paused) {
          s.el.pause()
          s.playPending = false
        }
      }

      // Proactively pre-seek upcoming shot(s) so beat cuts swap cleanly with zero stall or black flash
      if (nextSlot && nextSlot !== activeSlot && variation.shots[nextShot]) {
        const nextPick = variation.shots[nextShot]
        const nextDuration = Number.isFinite(nextSlot.el.duration) && nextSlot.el.duration > 0 ? nextSlot.el.duration : 1
        const nextWant = sourceTime(nextPick, 0, lengths[nextShot] ?? 1, nextDuration)
        const tag = `${nextShot}:${nextWant.toFixed(3)}`
        if (nextSlot.preparedFor !== tag) {
          nextSlot.preparedFor = tag
          requestSeek(nextSlot, nextWant, now, 80)
        }
      }
      if (next2Slot && next2Slot !== activeSlot && next2Slot !== nextSlot && variation.shots[next2Shot]) {
        const next2Pick = variation.shots[next2Shot]
        const next2Duration = Number.isFinite(next2Slot.el.duration) && next2Slot.el.duration > 0 ? next2Slot.el.duration : 1
        const next2Want = sourceTime(next2Pick, 0, lengths[next2Shot] ?? 1, next2Duration)
        const tag = `${next2Shot}:${next2Want.toFixed(3)}`
        if (next2Slot.preparedFor !== tag) {
          next2Slot.preparedFor = tag
          requestSeek(next2Slot, next2Want, now, 120)
        }
      }

      const showingCover = Boolean(cover.current && ending !== null && t >= ending)
      if (showingCover) {
        ctx.drawImage(cover.current!, 0, 0, WIDTH, HEIGHT)
      } else {
        const rawCanvas = ensureCanvas(lastRawFrameRef)
        const filteredCanvas = ensureCanvas(filteredFrameRef)

        if (activeSlot && pick) {
          const clipDuration = Number.isFinite(activeSlot.el.duration) && activeSlot.el.duration > 0 ? activeSlot.el.duration : 1
          const want = clampVideoTime(
            activeSlot.el,
            sourceTime(pick, local + rampOffset(local, shot), lengths[shot] ?? 1, clipDuration),
          )
          const speed = shotSpeed(pick)
          const scrub = Boolean(pick.freeze || pick.reverse || speed !== 1)
          // Clear preparedFor so if this slot is later reused for a different offset it re-prepares cleanly
          activeSlot.preparedFor = null
          const wantRate = pick.freeze || pick.reverse ? 1 : speed * rampRate(local, shot)
          if (Math.abs(activeSlot.el.playbackRate - wantRate) > 0.01) activeSlot.el.playbackRate = wantRate

          if (playing && !pick.freeze && !pick.reverse) {
            requestSeek(activeSlot, want, now, scrub ? 80 : 280)
            if (!activeSlot.el.seeking && activeSlot.el.paused && !activeSlot.playPending && activeSlot.el.readyState >= 2) {
              activeSlot.playPending = true
              void activeSlot.el
                .play()
                .catch(() => {})
                .finally(() => {
                  activeSlot.playPending = false
                })
            }
          } else {
            if (!activeSlot.el.paused) {
              activeSlot.el.pause()
              activeSlot.playPending = false
            }
            requestSeek(activeSlot, want, now, 45)
          }

          const readyFrame =
            activeSlot.el.readyState >= 2 &&
            activeSlot.el.videoWidth > 0 &&
            activeSlot.el.videoHeight > 0 &&
            !activeSlot.el.seeking

          if (readyFrame) {
            const rctx = rawCanvas.getContext('2d', { alpha: false })!
            const n = Math.round(t * FPS)
            const zoom = 1 + 0.04 * pulses.reduce((sum, f) => sum + (n >= f && n <= f + 9 ? 1 - (n - f) / 9 : 0), 0)
            const scale = Math.max(WIDTH / activeSlot.el.videoWidth, HEIGHT / activeSlot.el.videoHeight) * zoom
            const w = activeSlot.el.videoWidth * scale
            const h = activeSlot.el.videoHeight * scale
            const panX = Math.max(0, Math.min(1, pick.pan_x ?? 0.5))
            rctx.fillStyle = '#09090b'
            rctx.fillRect(0, 0, WIDTH, HEIGHT)
            rctx.drawImage(activeSlot.el, (WIDTH - w) * panX, (HEIGHT - h) / 2, w, h)
            hasRawFrameRef.current = true
          }
        }

        // Render filtered video layer to filteredCanvas (holding last good raw frame during seeks = zero black flash)
        const fctx = filteredCanvas.getContext('2d', { alpha: false })!
        if (hasRawFrameRef.current) {
          const shotFilter = resolveVideoFilter(variation.shots[shot]?.filter ?? effectiveFilter)
          if (shotFilter !== 'none' || effectiveColorMatch) {
            const sc = ensureCanvas(stagingCanvasRef)
            const sctx = sc.getContext('2d', { alpha: false })!
            sctx.drawImage(rawCanvas, 0, 0)
            if (effectiveColorMatch && activeSlot) {
              let stats = colorStatsRef.current.get(activeSlot.clipId)
              if (!stats) {
                stats = computeColorStats(sc)
                colorStatsRef.current.set(activeSlot.clipId, stats)
              }
              applyColorMatch(sctx, WIDTH, HEIGHT, stats)
            }
            if (shotFilter === 'none') {
              fctx.drawImage(sc, 0, 0)
            } else {
              if (!processorRef.current) processorRef.current = createFilterProcessor()
              processorRef.current.process(
                sc,
                fctx,
                WIDTH,
                HEIGHT,
                {
                  filter: shotFilter,
                  dotsSize: effectiveDotsSize,
                  dotsColorMode: effectiveDotsColor,
                  monitorScheme: effectiveMonitorScheme,
                  phosphorScheme: effectivePhosphor,
                  phosphorMode: effectivePhosphorMode,
                  phosphorDensity: effectivePhosphorDensity,
                  intensity: filterIntensity,
                },
                t,
              )
            }
          } else {
            fctx.drawImage(rawCanvas, 0, 0)
          }
          hasFilteredFrameRef.current = true
        } else {
          fctx.fillStyle = '#09090b'
          fctx.fillRect(0, 0, WIDTH, HEIGHT)
        }

        // Composite optional 310ms Viryl filter-switch crossfade behind overlays & tack-sharp text
        const fade = filterFadeRef.current
        if (fade.active && prevFilteredRef.current) {
          const elapsed = now - fade.start
          const p = Math.min(1, Math.max(0, elapsed / 310))
          const eased = 1 - (1 - p) ** 3
          ctx.drawImage(prevFilteredRef.current, 0, 0)
          ctx.save()
          ctx.globalAlpha = eased
          ctx.drawImage(filteredCanvas, 0, 0)
          ctx.restore()
          if (p >= 1) fade.active = false
        } else {
          ctx.drawImage(filteredCanvas, 0, 0)
        }

        // Beat-synced cut transition on each shot onset (matches export: 0.14s envelope)
        if (effectiveTransition !== 'none' && shot > 0) {
          drawTransition(ctx, WIDTH, HEIGHT, effectiveTransition, local, 0.14)
        }

        const anim = barAnimRef.current
        let animatedBarShare = anim.to
        if (anim.from !== anim.to) {
          const p = Math.min(1, Math.max(0, (now - anim.start) / 500))
          const eased = 1 - (1 - p) ** 3
          animatedBarShare = anim.from + (anim.to - anim.from) * eased
          if (p >= 1) anim.from = anim.to
        }
        currentBarShareRef.current = animatedBarShare
        drawOverlays(ctx, WIDTH, HEIGHT, {
          darkOverlay: style.dark_overlay,
          grain: style.grain,
          vignette: style.vignette,
          barShare: animatedBarShare,
          grainPattern,
          vignetteGradient: vignette,
        })
      }

      // Draw hook + captions AFTER video filter/crossfade so text always stays tack-sharp
      ctx.save()
      const sampleSpan = Math.min(2.6, Math.max(1.6, duration))
      const captionTime = usingSample ? ((now - startWall) / 1000) % sampleSpan : t
      drawText(ctx, captionTime)
      ctx.restore()

      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [
    variation,
    style,
    trim,
    playing,
    ready,
    shotSlotMap,
    words,
    hook,
    ending,
    lengths,
    project.downbeats,
    time,
    usingSample,
    lookId,
    effectiveColor,
    effectiveInvert,
    effectiveBars,
    effectiveBarShare,
    effectiveFilter,
    effectiveDotsSize,
    effectiveDotsColor,
    effectiveMonitorScheme,
    effectivePhosphor,
    effectivePhosphorMode,
    effectivePhosphorDensity,
    filterIntensity,
    effectiveShow,
    effectiveTransition,
    effectiveColorMatch,
    dropShot,
  ])

  return (
    <div className="relative size-full overflow-hidden rounded-t-[20px] rounded-b-[10px] bg-black">
      <canvas ref={canvas} width={WIDTH} height={HEIGHT} className="size-full object-cover" />

      {/* Top-right Viryl-style mute & safe-zone buttons */}
      <div className="absolute top-2.5 right-2.5 z-[5] flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setShowZones((on) => !on)}
          aria-label="Toggle TikTok/Reels safe zones"
          aria-pressed={showZones}
          title="Safe zones"
          className={`inline-flex size-8 items-center justify-center rounded-full border backdrop-blur-md transition active:scale-90 ${
            showZones
              ? 'border-white bg-white text-black'
              : 'border-white/15 bg-black/55 text-white/75 hover:bg-black/75 hover:text-white'
          }`}
        >
          <Shield size={13} aria-hidden />
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute' : 'Mute'}
          aria-pressed={!muted}
          className={`inline-flex size-8 items-center justify-center rounded-full border backdrop-blur-md transition active:scale-90 ${
            muted
              ? 'border-white/20 bg-black/55 text-white hover:bg-black/75'
              : 'border-white bg-white text-black shadow-[0_0_24px_-2px_rgba(255,255,255,0.55)]'
          }`}
        >
          {muted ? <VolumeX size={15} aria-hidden /> : <Volume2 size={15} aria-hidden />}
        </button>
      </div>

      {showZones && (
        <div className="pointer-events-none absolute inset-0 z-[4]" aria-hidden>
          <div className="absolute inset-x-0 top-0 h-[7%] border-b border-red-400/50 bg-red-500/20" />
          <div className="absolute inset-x-0 bottom-0 h-[20%] border-t border-red-400/50 bg-red-500/20" />
          <div className="absolute top-[40%] right-0 bottom-[20%] w-[11%] border-l border-red-400/50 bg-red-500/20" />
        </div>
      )}

      {note && (
        <p className="pointer-events-none absolute inset-x-3 bottom-3 z-[4] rounded-full border border-white/[0.10] bg-[#0b0b0c]/85 px-3 py-1 text-center text-[10px] tracking-[0.04em] text-white/75 backdrop-blur-md">
          {note}
        </p>
      )}
    </div>
  )
}
