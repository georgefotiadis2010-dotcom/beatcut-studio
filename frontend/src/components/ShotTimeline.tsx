import {
  Check,
  ChevronDown,
  Copy,
  Move,
  Plus,
  RotateCw,
  Scissors,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { thumbUrl, type Clip, type VideoFilter } from '../api'
import { FILTER_PRESETS, resolveVideoFilter } from '../web/filters'
import {
  MIN_SHOT,
  SNAP_SEC,
  SPEEDS,
  deleteShot,
  duplicateShot,
  insertShot,
  nudgeCut,
  patchShot,
  reorderShots,
  replaceShotClip,
  resizeCut,
  shotBounds,
  shotDurations,
  shotSpeed,
  slipShot,
  snapTime,
  splitShot,
  type ShotEdit,
} from '../shots'

type Props = {
  shots: ShotEdit[]
  lengths: number[]
  clips: Clip[]
  footage: Clip[]
  beats: number[]
  trim: { start: number; end: number }
  zoom: number
  playProgress: number
  selected: number
  secondMarkers: { sec: number; pct: number }[]
  beatTicks: number[]
  shuffleKey: number
  edited: boolean
  globalFilter?: VideoFilter
  playheadSec?: number
  playing?: boolean
  showRebeat?: boolean
  onSelect: (index: number) => void
  onSelectOnly?: (index: number) => void
  /** The user clicked a clip, so its settings should come up. */
  onOpen?: (index: number) => void
  onSeekShare: (share: number) => void
  onBeginEdit: () => void
  onChange: (shots: ShotEdit[]) => void
  onSwap: (index: number) => void
  onRebeat: () => void
  onDropClip?: (index: number, clip: Clip) => void
}

type Drag =
  | { kind: 'seek' }
  | {
      kind: 'cut'
      cut: number
      pct: number
      snapped: boolean
      leftDur: number
      rightDur: number
    }
  | { kind: 'move'; from: number; over: number; moved: boolean }
  | {
      kind: 'slip'
      index: number
      startX: number
      baseStart: number
      clipDuration: number
      currentStart: number
    }

const round1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1)
const round2 = (n: number) => n.toFixed(2)

const formatRuler = (sec: number) => {
  if (sec >= 60) {
    const m = Math.floor(sec / 60)
    const s = Math.floor(sec % 60)
    return `${m}:${String(s).padStart(2, '0')}`
  }
  return Number.isInteger(Math.round(sec * 10) / 10) ? `${Math.round(sec)}s` : `${sec.toFixed(1)}s`
}

const formatTimecode = (sec: number) => {
  const clamped = Math.max(0, sec)
  const m = Math.floor(clamped / 60)
  const s = Math.floor(clamped % 60)
  const t = Math.floor((clamped % 1) * 10)
  return `${m}:${String(s).padStart(2, '0')}.${t}`
}

const presetFor = (id: VideoFilter | undefined) => {
  const resolved = resolveVideoFilter(id)
  return FILTER_PRESETS.find((preset) => preset.id === resolved) ?? FILTER_PRESETS[0]
}

const SWATCH_BG: Record<string, string> = {
  none: 'linear-gradient(135deg, #2b2d34 0%, #15161a 100%)',
  teal: 'linear-gradient(135deg, #1b6b7a 0%, #c77b3d 100%)',
  golden: 'linear-gradient(135deg, #e0a54a 0%, #6b3c1b 100%)',
  midnight: 'linear-gradient(135deg, #263464 0%, #0d101f 100%)',
  matte: 'linear-gradient(135deg, #5c5a57 0%, #2b2a28 100%)',
  digicam: 'linear-gradient(135deg, #62a58c 0%, #c29b59 100%)',
  vhs: 'linear-gradient(135deg, #b85b7a 0%, #3a558c 100%)',
  dots: 'radial-gradient(circle, #f5f5f5 1.1px, #121214 1.2px)',
  godrays: 'radial-gradient(circle at 25% 20%, rgba(255,244,210,0.95), rgba(40,36,30,0.9) 70%)',
  monitor: 'linear-gradient(135deg, #3c7be0 0%, #14223d 100%)',
  bw: 'linear-gradient(135deg, #e5e5e5 0%, #1a1a1a 100%)',
  flash: 'linear-gradient(90deg, #141417 0%, #1b1b20 38%, #f7f7fb 50%, #1b1b20 62%, #141417 100%)',
  film: 'linear-gradient(135deg, #4b5d4e 0%, #b58c63 100%)',
  phosphor: 'linear-gradient(135deg, #33e08f 0%, #0b1c14 100%)',
}

export default function ShotTimeline({
  shots,
  lengths,
  clips,
  footage,
  beats,
  trim,
  zoom,
  playProgress,
  selected,
  secondMarkers,
  beatTicks,
  shuffleKey,
  edited,
  globalFilter,
  playheadSec,
  playing = false,
  showRebeat = false,
  onSelect,
  onSelectOnly,
  onOpen,
  onSeekShare,
  onBeginEdit,
  onChange,
  onSwap,
  onRebeat,
  onDropClip,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const filterWrapRef = useRef<HTMLDivElement>(null)
  const filterBtnRef = useRef<HTMLButtonElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [hoverSec, setHoverSec] = useState<number | null>(null)
  const [dropOver, setDropOver] = useState<number | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterAnchor, setFilterAnchor] = useState<{ right: number } | null>(null)
  const [stripWidth, setStripWidth] = useState(800)
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const shotsRef = useRef(shots)
  const durationsRef = useRef<number[]>([])
  const committed = useRef(false)
  const keysRef = useRef<number[]>([])
  const nextKeyRef = useRef(1)
  shotsRef.current = shots

  // Keep stable React keys across reorder/split/insert/delete so nodes never unmount mid-drag.
  if (keysRef.current.length !== shots.length) {
    const nextKeys = keysRef.current.slice(0, shots.length)
    while (nextKeys.length < shots.length) nextKeys.push(nextKeyRef.current++)
    keysRef.current = nextKeys
  }

  const total = Math.max(0.1, trim.end - trim.start)
  const durations = shotDurations(shots, lengths)
  durationsRef.current = durations
  const current = shots[selected]
  const currentDur = durations[selected] ?? MIN_SHOT
  const currentBounds = shotBounds(durations, selected)
  const livePlayhead = playheadSec ?? (Math.min(100, Math.max(0, playProgress)) / 100) * total
  const canSplit = Boolean(
    current &&
      currentDur >= MIN_SHOT * 2 - 0.001 &&
      livePlayhead > currentBounds.start + MIN_SHOT - 0.01 &&
      livePlayhead < currentBounds.end - MIN_SHOT + 0.01,
  )
  const canDuplicate = Boolean(current && currentDur >= MIN_SHOT * 2 - 0.001)
  const canDelete = shots.length > 1
  const currentHasOverride = Boolean(
    current &&
      (shotSpeed(current) !== 1 ||
        current.reverse ||
        current.freeze ||
        current.filter !== undefined ||
        (current.pan_x !== undefined && Math.abs(current.pan_x - 0.5) > 0.01)),
  )

  const globalPreset = presetFor(globalFilter)
  const currentFilterPreset = current?.filter !== undefined ? presetFor(current.filter) : null

  const clipMap = useMemo(() => {
    const map = new Map<string, Clip>()
    for (const clip of clips) map.set(clip.id, clip)
    return map
  }, [clips])

  // Zoom-adaptive ruler markers (uses prop when unzoomed if reasonable).
  const rulerMarkers = useMemo(() => {
    if (zoom <= 1.25 && secondMarkers.length > 0) return secondMarkers
    const visibleSec = total / Math.max(1, zoom)
    const step = visibleSec <= 6 ? 1 : visibleSec <= 14 ? 2 : visibleSec <= 28 ? 4 : 6
    const out: { sec: number; pct: number }[] = []
    for (let s = 0; s <= total + 0.01; s += step) {
      out.push({ sec: s, pct: Math.min(100, (s / total) * 100) })
    }
    return out
  }, [zoom, secondMarkers, total])

  // Track strip pixel width to cleanly toggle dense badges / actions on narrow clips.
  useEffect(() => {
    const el = strip.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width
      if (w && w > 0) setStripWidth(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Auto-scroll horizontally to keep playhead inside [15%, 85%] when zoomed during playback/scrubbing.
  useEffect(() => {
    if (zoom <= 1.01) return
    if (!playing && dragRef.current?.kind !== 'seek') return
    const container = scrollRef.current
    if (!container) return
    const contentW = container.scrollWidth
    const viewW = container.clientWidth
    if (contentW <= viewW + 2) return
    const px = (Math.min(100, Math.max(0, playProgress)) / 100) * contentW
    const leftEdge = container.scrollLeft + viewW * 0.15
    const rightEdge = container.scrollLeft + viewW * 0.85
    if (px < leftEdge) {
      container.scrollLeft = Math.max(0, px - viewW * 0.25)
    } else if (px > rightEdge) {
      container.scrollLeft = Math.min(contentW - viewW, px - viewW * 0.75)
    }
  }, [playProgress, zoom, playing])

  // Dismiss filter popover on outside click / Escape.
  useEffect(() => {
    if (!filterOpen) return
    const onDown = (event: PointerEvent) => {
      if (filterWrapRef.current && !filterWrapRef.current.contains(event.target as Node)) {
        setFilterOpen(false)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setFilterOpen(false)
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [filterOpen])

  const shareAt = (clientX: number) => {
    const el = strip.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    return Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)))
  }

  const timeAt = (clientX: number) => trim.start + shareAt(clientX) * total

  const indexAt = (clientX: number) => {
    const t = timeAt(clientX) - trim.start
    const durs = durationsRef.current
    let at = 0
    for (let i = 0; i < durs.length; i++) {
      at += durs[i]
      if (t < at) return i
    }
    return Math.max(0, durs.length - 1)
  }

  const commit = (next: ShotEdit[]) => {
    if (next === shotsRef.current) return false
    if (!committed.current) {
      committed.current = true
      onBeginEdit()
    }
    onChange(next)
    return true
  }

  const edit = (next: ShotEdit[]) => {
    if (next === shots) return
    onBeginEdit()
    onChange(next)
  }

  const moveKey = (from: number, to: number) => {
    const keys = keysRef.current.slice()
    const [moved] = keys.splice(from, 1)
    if (moved !== undefined) keys.splice(to, 0, moved)
    keysRef.current = keys
  }

  const insertKeyAt = (index: number) => {
    const keys = keysRef.current.slice()
    keys.splice(index, 0, nextKeyRef.current++)
    keysRef.current = keys
  }

  const removeKeyAt = (index: number) => {
    const keys = keysRef.current.slice()
    keys.splice(index, 1)
    keysRef.current = keys
  }

  useEffect(() => {
    if (!drag) return
    const move = (event: PointerEvent) => {
      const state = dragRef.current
      if (!state) return
      if (state.kind === 'seek') {
        const share = shareAt(event.clientX)
        setHoverSec(share * total)
        onSeekShare(share)
        return
      }
      if (state.kind === 'slip') {
        const el = strip.current
        if (!el) return
        const rect = el.getBoundingClientRect()
        const deltaSec = ((event.clientX - state.startX) / Math.max(1, rect.width)) * total
        const baseShots = shotsRef.current
        const target = baseShots[state.index]
        if (!target) return
        const nextShots = slipShot(
          patchShot(baseShots, state.index, { start: state.baseStart }),
          state.index,
          deltaSec,
          state.clipDuration,
        )
        const updatedStart = nextShots[state.index]?.start ?? state.currentStart
        if (Math.abs(updatedStart - target.start) >= 0.001) {
          commit(nextShots)
        }
        const nextDrag: Drag = { ...state, currentStart: updatedStart }
        dragRef.current = nextDrag
        setDrag(nextDrag)
        return
      }
      if (state.kind === 'cut') {
        const rawCut = timeAt(event.clientX)
        const snappedRaw = snapTime(rawCut, beats, trim.start, trim.end)
        const isSnapPoint =
          Math.abs(snappedRaw - rawCut) <= SNAP_SEC &&
          (Math.abs(snappedRaw - trim.start) < 0.005 ||
            Math.abs(snappedRaw - trim.end) < 0.005 ||
            beats.some((beat) => Math.abs(beat - snappedRaw) < 0.005))
        const nextShots = resizeCut(shotsRef.current, state.cut, rawCut, beats, trim.start, trim.end)
        commit(nextShots)
        const nextDurs = shotDurations(nextShots, durationsRef.current)
        const { end: cutEnd } = shotBounds(nextDurs, state.cut - 1)
        const cutAbs = trim.start + cutEnd
        const nextDrag: Drag = {
          kind: 'cut',
          cut: state.cut,
          pct: Math.min(100, Math.max(0, (cutEnd / total) * 100)),
          snapped: isSnapPoint && Math.abs(cutAbs - snappedRaw) < 0.006,
          leftDur: nextDurs[state.cut - 1] ?? MIN_SHOT,
          rightDur: nextDurs[state.cut] ?? MIN_SHOT,
        }
        dragRef.current = nextDrag
        setDrag(nextDrag)
        return
      }
      const over = indexAt(event.clientX)
      if (over !== state.from) {
        const nextShots = reorderShots(shotsRef.current, state.from, over)
        if (nextShots !== shotsRef.current) {
          moveKey(state.from, over)
          commit(nextShots)
          if (onSelectOnly) onSelectOnly(over)
          else onSelect(over)
          const nextDrag: Drag = { kind: 'move', from: over, over, moved: true }
          dragRef.current = nextDrag
          setDrag(nextDrag)
        }
      }
    }
    const finish = () => {
      const state = dragRef.current
      if (state?.kind === 'move' && !state.moved) {
        if (onSelectOnly) onSelect(state.from)
        onOpen?.(state.from)
      }
      dragRef.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('blur', finish)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('blur', finish)
    }
  }, [drag, beats, trim.start, trim.end, total, onBeginEdit, onChange, onSeekShare, onSelect, onSelectOnly, onOpen])

  const begin = (next: Drag, event?: React.PointerEvent<HTMLElement>) => {
    committed.current = false
    dragRef.current = next
    setDrag(next)
    if (event?.currentTarget?.setPointerCapture) {
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Ignore if capture is unsupported by synthetic events.
      }
    }
  }

  const unusedClip = () => {
    const used = new Set(shots.map((shot) => shot.clip))
    return footage.find((clip) => !used.has(clip.id)) ?? footage[0]
  }

  const handleSplit = (index = selected) => {
    const next = splitShot(shots, index, livePlayhead, beats, trim.start, trim.end)
    if (next === shots) return
    insertKeyAt(index + 1)
    edit(next)
    if (onSelectOnly) onSelectOnly(index + 1)
    else onSelect(index + 1)
  }

  const handleDuplicate = (index = selected) => {
    const next = duplicateShot(shots, index, beats, trim.start, trim.end)
    if (next === shots) return
    insertKeyAt(index + 1)
    edit(next)
    if (onSelectOnly) onSelectOnly(index + 1)
    else onSelect(index + 1)
  }

  const handleDelete = (index = selected) => {
    if (shots.length <= 1) return
    const next = deleteShot(shots, index)
    if (next === shots) return
    removeKeyAt(index)
    edit(next)
    const nextSel = Math.max(0, index - (index === shots.length - 1 ? 1 : 0))
    if (onSelectOnly) onSelectOnly(nextSel)
    else onSelect(nextSel)
  }

  const handleInsert = (atCut: number) => {
    const clip = unusedClip()
    if (!clip) return
    const next = insertShot(shots, atCut, clip, beats, trim.start, trim.end)
    if (next === shots) return
    insertKeyAt(atCut === 0 ? 0 : Math.min(shots.length, atCut))
    edit(next)
  }

  const openFilterPopover = () => {
    if (filterOpen) {
      setFilterOpen(false)
      return
    }
    const wrapRect = filterWrapRef.current?.getBoundingClientRect()
    const btnRect = filterBtnRef.current?.getBoundingClientRect()
    if (wrapRect && btnRect) {
      const maxRight = Math.max(0, wrapRect.width - 264)
      setFilterAnchor({ right: Math.max(0, Math.min(maxRight, wrapRect.right - btnRect.right)) })
    } else {
      setFilterAnchor({ right: 0 })
    }
    setFilterOpen(true)
  }

  return (
    <div className="space-y-1.5">
      {/* Compact single-row shot inspector toolbar (popover floats outside overflow-x-auto) */}
      {current && (
        <div ref={filterWrapRef} className="relative">
          <div className="scrollbar-hide flex min-h-[34px] items-center gap-1.5 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#101012] px-2 py-1">
            {/* Active shot readout */}
            <span className="inline-flex h-[24px] shrink-0 items-center gap-1.5 rounded-md bg-white/[0.06] px-2 text-[10px] font-semibold tracking-[0.06em] whitespace-nowrap text-white/90 uppercase tabular-nums">
              {currentHasOverride && (
                <span className="size-1.5 rounded-full bg-[#00c884]" aria-hidden />
              )}
              <span>Shot {selected + 1}</span>
              <span className="text-white/40">·</span>
              <span className="font-mono text-[10px] text-white/70">{round1(currentDur)}s</span>
            </span>

            {/* Quick shot actions */}
            <div className="inline-flex h-[24px] shrink-0 items-center overflow-hidden rounded-md border border-white/[0.1] bg-[#161618]">
              <button
                type="button"
                disabled={!canSplit}
                aria-label="Split shot at playhead"
                title="Split shot at playhead (B)"
                onClick={() => handleSplit(selected)}
                className="flex h-full items-center gap-1 px-1.5 text-[10px] font-medium text-white/75 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-30"
              >
                <Scissors size={11} aria-hidden />
                <span className="hidden lg:inline">Split</span>
              </button>
              <button
                type="button"
                disabled={!canDuplicate}
                aria-label="Duplicate shot"
                title="Duplicate shot (D)"
                onClick={() => handleDuplicate(selected)}
                className="flex h-full items-center gap-1 border-l border-white/[0.08] px-1.5 text-[10px] font-medium text-white/75 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-30"
              >
                <Copy size={11} aria-hidden />
                <span className="hidden xl:inline">Dup</span>
              </button>
              <button
                type="button"
                aria-label={`Swap shot ${selected + 1}`}
                title="Swap with new footage"
                onClick={() => onSwap(selected)}
                className="flex h-full items-center border-l border-white/[0.08] px-1.5 text-white/75 transition hover:bg-white/[0.08] hover:text-white"
              >
                <RotateCw size={11} aria-hidden />
              </button>
              <button
                type="button"
                disabled={!canDelete}
                aria-label={`Delete shot ${selected + 1}`}
                title={canDelete ? 'Delete shot (Backspace)' : 'Keep at least one shot'}
                onClick={() => handleDelete(selected)}
                className="flex h-full items-center border-l border-white/[0.08] px-1.5 text-white/65 transition hover:bg-red-500/20 hover:text-red-300 disabled:opacity-30"
              >
                <Trash2 size={11} aria-hidden />
              </button>
            </div>

            <span className="h-3.5 w-px shrink-0 bg-white/[0.1]" aria-hidden />

            {/* Speed selector (compact 0.5× / 1× / 2× pills — reduces toolbar clutter) */}
            <div className="inline-flex h-[24px] shrink-0 items-center overflow-hidden rounded-md border border-white/[0.1] bg-[#161618]">
              {SPEEDS.filter((s) => s === 0.5 || s === 1 || s === 2).map((speed) => {
                const on = Math.abs(shotSpeed(current) - speed) < 0.01
                return (
                  <button
                    key={speed}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      if (on) return
                      edit(patchShot(shots, selected, { speed }))
                    }}
                    className={`h-full px-1.5 text-[10px] font-medium whitespace-nowrap tabular-nums transition ${
                      on ? 'bg-[#2a2a2e] text-white' : 'text-white/45 hover:text-white/80'
                    }`}
                  >
                    {speed}×
                  </button>
                )
              })}
            </div>

            {/* Reverse / Freeze (mutually exclusive) */}
            <button
              type="button"
              aria-pressed={Boolean(current.reverse)}
              onClick={() => {
                const nextRev = !current.reverse
                edit(patchShot(shots, selected, { reverse: nextRev, ...(nextRev ? { freeze: false } : {}) }))
              }}
              className={`h-[24px] shrink-0 rounded-md border px-2 text-[9.5px] font-semibold tracking-[0.07em] whitespace-nowrap uppercase transition ${
                current.reverse
                  ? 'border-white/30 bg-white text-[#09090b]'
                  : 'border-white/[0.1] bg-[#161618] text-white/60 hover:text-white'
              }`}
            >
              Rev
            </button>
            <button
              type="button"
              aria-pressed={Boolean(current.freeze)}
              onClick={() => {
                const nextFreeze = !current.freeze
                edit(patchShot(shots, selected, { freeze: nextFreeze, ...(nextFreeze ? { reverse: false } : {}) }))
              }}
              className={`h-[24px] shrink-0 rounded-md border px-2 text-[9.5px] font-semibold tracking-[0.07em] whitespace-nowrap uppercase transition ${
                current.freeze
                  ? 'border-white/30 bg-white text-[#09090b]'
                  : 'border-white/[0.1] bg-[#161618] text-white/60 hover:text-white'
              }`}
            >
              Freeze
            </button>

            {/* Per-shot Framing (L / C / R) */}
            <div
              className="inline-flex h-[24px] shrink-0 items-center overflow-hidden rounded-md border border-white/[0.1] bg-[#161618]"
              title="Horizontal framing (pan)"
            >
              {(
                [
                  ['L', 0],
                  ['C', 0.5],
                  ['R', 1],
                ] as const
              ).map(([label, value]) => {
                const on = Math.abs((current.pan_x ?? 0.5) - value) < 0.01
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={on}
                    aria-label={`Frame shot ${selected + 1} ${label === 'L' ? 'left' : label === 'C' ? 'center' : 'right'}`}
                    onClick={() => {
                      if (on) return
                      edit(patchShot(shots, selected, { pan_x: value }))
                    }}
                    className={`h-full w-5 text-[9.5px] font-semibold transition ${
                      on ? 'bg-[#2a2a2e] text-white' : 'text-white/45 hover:text-white/80'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>

            {/* Per-shot Filter Popover Trigger */}
            <button
              ref={filterBtnRef}
              type="button"
              aria-expanded={filterOpen}
              aria-haspopup="menu"
              onClick={openFilterPopover}
              className={`inline-flex h-[24px] shrink-0 items-center gap-1.5 rounded-md border px-2 text-[10px] font-medium whitespace-nowrap transition ${
                current.filter !== undefined
                  ? 'border-[#00c884]/40 bg-[#00c884]/[0.08] text-white'
                  : 'border-white/[0.1] bg-[#161618] text-white/75 hover:border-white/25 hover:text-white'
              }`}
            >
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-full border border-white/25"
                style={{
                  background: SWATCH_BG[(currentFilterPreset ?? globalPreset).id] ?? SWATCH_BG.none,
                  backgroundSize: (currentFilterPreset ?? globalPreset).id === 'dots' ? '4px 4px' : undefined,
                }}
              />
              <span>{current.filter === undefined ? 'Inherit' : currentFilterPreset?.label ?? 'Original'}</span>
              <ChevronDown
                size={10}
                className={`text-white/45 transition-transform ${filterOpen ? 'rotate-180' : ''}`}
                aria-hidden
              />
            </button>

            {showRebeat && edited && (
              <button
                type="button"
                onClick={onRebeat}
                className="h-[24px] shrink-0 rounded-md border border-[#00c884]/35 bg-[#00c884]/10 px-2 text-[9.5px] font-semibold tracking-[0.08em] whitespace-nowrap text-[#00c884] uppercase transition hover:bg-[#00c884]/20"
              >
                Rebeat Sync
              </button>
            )}

            {/* Right-aligned timeline summary */}
            <span className="ml-auto shrink-0 pl-2 font-mono text-[9.5px] whitespace-nowrap text-white/40 tabular-nums">
              {shots.length} {shots.length === 1 ? 'shot' : 'shots'}
            </span>
          </div>

          {/* Filter Popover Grid (floats cleanly above timeline) */}
          {filterOpen && (
            <div
              role="menu"
              className="absolute bottom-full z-40 mb-2 w-[264px] max-w-[calc(100vw-2rem)] rounded-xl border border-white/[0.12] bg-[#111113] p-2.5 shadow-[0_20px_50px_rgba(0,0,0,0.9)]"
              style={{ right: filterAnchor?.right ?? 0 }}
            >
              <div className="mb-2 flex items-center justify-between px-0.5">
                <span className="text-[9.5px] font-semibold tracking-[0.16em] text-white/45 uppercase">
                  Shot {selected + 1} Filter
                </span>
                <span className="text-[9.5px] text-white/40">
                  Global: <span className="text-white/75">{globalPreset.label}</span>
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1">
                {/* Inherit global variation filter */}
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={current.filter === undefined}
                  onClick={() => {
                    if (current.filter !== undefined) {
                      edit(patchShot(shots, selected, { filter: undefined }))
                    }
                    setFilterOpen(false)
                  }}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[10px] font-medium transition ${
                    current.filter === undefined
                      ? 'border-white/40 bg-white/[0.1] text-white'
                      : 'border-white/[0.08] bg-white/[0.02] text-white/65 hover:border-white/20 hover:text-white'
                  }`}
                >
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-full border border-white/25"
                    style={{
                      background: SWATCH_BG[globalPreset.id] ?? SWATCH_BG.none,
                      backgroundSize: globalPreset.id === 'dots' ? '4px 4px' : undefined,
                    }}
                  />
                  <span className="truncate">Inherit</span>
                  {current.filter === undefined && <Check size={10} className="ml-auto shrink-0 text-[#00c884]" />}
                </button>

                {/* Explicit Original override ('none') */}
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={current.filter === 'none'}
                  onClick={() => {
                    if (current.filter !== 'none') {
                      edit(patchShot(shots, selected, { filter: 'none' }))
                    }
                    setFilterOpen(false)
                  }}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[10px] font-medium transition ${
                    current.filter === 'none'
                      ? 'border-[#00c884]/60 bg-[#00c884]/[0.1] text-white'
                      : 'border-white/[0.08] bg-white/[0.02] text-white/65 hover:border-white/20 hover:text-white'
                  }`}
                >
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-full border border-white/25"
                    style={{ background: SWATCH_BG.none }}
                  />
                  <span className="truncate">Original</span>
                  {current.filter === 'none' && <Check size={10} className="ml-auto shrink-0 text-[#00c884]" />}
                </button>

                {FILTER_PRESETS.filter((preset) => preset.id !== 'none').map((preset) => {
                  const active = current.filter === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      title={preset.label}
                      onClick={() => {
                        if (!active) {
                          edit(patchShot(shots, selected, { filter: preset.id }))
                        }
                        setFilterOpen(false)
                      }}
                      className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[10px] font-medium transition ${
                        active
                          ? 'border-[#00c884]/60 bg-[#00c884]/[0.1] text-white'
                          : 'border-white/[0.08] bg-white/[0.02] text-white/65 hover:border-white/20 hover:text-white'
                      }`}
                    >
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0 rounded-full border border-white/20"
                        style={{
                          background: SWATCH_BG[preset.id] ?? SWATCH_BG.none,
                          backgroundSize: preset.id === 'dots' ? '4px 4px' : undefined,
                        }}
                      />
                      <span className="truncate">{preset.label}</span>
                    </button>
                  )
                })}
              </div>
              <p className="mt-2 px-0.5 text-[9.5px] text-white/35">
                Alt+drag a shot to slip its in-point · B splits at playhead.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Timeline Track */}
      <div
        ref={scrollRef}
        className="overflow-x-auto rounded-[6px] border border-white/[0.10] bg-[#09090b]"
      >
        <div
          ref={strip}
          className="relative min-w-full"
          style={{
            width: `${zoom * 100}%`,
            cursor:
              drag?.kind === 'cut'
                ? 'ew-resize'
                : drag?.kind === 'slip'
                  ? 'col-resize'
                  : drag?.kind === 'move'
                    ? 'grabbing'
                    : 'pointer',
          }}
          onPointerMove={(event) => {
            if (drag) return
            const share = shareAt(event.clientX)
            setHoverSec(share * total)
          }}
          onPointerLeave={() => {
            if (!drag) setHoverSec(null)
          }}
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest('[data-shot-ui]')) return
            begin({ kind: 'seek' }, event)
            const share = shareAt(event.clientX)
            setHoverSec(share * total)
            onSeekShare(share)
          }}
        >
          {/* Ruler */}
          <div className="relative h-[22px] border-b border-white/[0.06]" aria-hidden>
            {rulerMarkers.map((marker) => {
              const nearEnd = marker.pct > 92
              return (
                <span
                  key={`sec-${marker.sec}`}
                  className={`absolute top-0 bottom-0 flex flex-col justify-between ${nearEnd ? '-translate-x-full items-end' : ''}`}
                  style={{ left: `${marker.pct}%` }}
                >
                  <span className={`pt-[3px] font-mono text-[9px] leading-none text-white/40 tabular-nums whitespace-nowrap ${nearEnd ? 'pr-1' : 'pl-1'}`}>
                    {formatRuler(marker.sec)}
                  </span>
                  <span className="h-2 w-px bg-white/30" />
                </span>
              )
            })}
            {beatTicks.map((pct, i) => (
              <span
                key={`beat-${i}`}
                className={`absolute bottom-0 w-px ${i % 4 === 0 ? 'h-2 bg-white/25' : 'h-1 bg-white/[0.12]'}`}
                style={{ left: `${pct}%` }}
              />
            ))}
          </div>

          {/* Shot Blocks */}
          <div className="relative flex h-[54px] gap-0 md:h-[72.5px]" aria-label="Shots">
            {shots.map((item, i) => {
              const key = keysRef.current[i] ?? i
              const isActive = i === selected
              const isHover = hover === i || dropOver === i
              const moving = drag?.kind === 'move' && drag.from === i
              const over = drag?.kind === 'move' && drag.over === i && drag.from !== i
              const shotDur = durations[i] ?? MIN_SHOT
              const approxPx = (shotDur / total) * stripWidth
              const showDuration = approxPx >= 42
              const showMiniActions = approxPx >= 34 && (isHover || isActive) && !drag
              const showMoveIcon = approxPx >= 72
              const showInsert = isHover && !drag && shotDur >= MIN_SHOT * 2 - 0.001
              const hasPan = item.pan_x !== undefined && Math.abs(item.pan_x - 0.5) > 0.01
              const resolvedFilter = presetFor(item.filter ?? globalFilter)
              const hasBadge =
                shotSpeed(item) !== 1 || Boolean(item.reverse) || Boolean(item.freeze) || item.filter !== undefined
              const filterTag =
                item.filter === 'none'
                  ? 'Orig'
                  : item.filter !== undefined
                    ? presetFor(item.filter).label
                    : null

              return (
                <div
                  key={key}
                  data-shot-ui
                  role="button"
                  tabIndex={0}
                  aria-pressed={isActive}
                  aria-label={`Shot ${i + 1}, ${round1(shotDur)} seconds`}
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover((now) => (now === i ? null : now))}
                  onPointerDown={(event) => {
                    if ((event.target as HTMLElement).closest('button, [data-cut], [data-insert], [data-slip]')) return
                    event.stopPropagation()
                    if (onSelectOnly) onSelectOnly(i)
                    else onSelect(i)
                    if (event.altKey) {
                      event.preventDefault()
                      const clipDur = clipMap.get(item.clip)?.duration ?? 0
                      begin(
                        {
                          kind: 'slip',
                          index: i,
                          startX: event.clientX,
                          baseStart: item.start,
                          clipDuration: clipDur,
                          currentStart: item.start,
                        },
                        event,
                      )
                      return
                    }
                    begin({ kind: 'move', from: i, over: i, moved: false }, event)
                  }}
                  onDragOver={(event) => {
                    event.preventDefault()
                    setDropOver(i)
                  }}
                  onDragLeave={() => setDropOver((now) => (now === i ? null : now))}
                  onDrop={(event) => {
                    event.preventDefault()
                    const id =
                      event.dataTransfer.getData('text/beatcut-clip') ||
                      event.dataTransfer.getData('text/plain')
                    const clip = clips.find((entry) => entry.id === id)
                    setDropOver(null)
                    if (!clip) return
                    if (onDropClip) {
                      onDropClip(i, clip)
                    } else {
                      edit(replaceShotClip(shots, i, clip))
                    }
                    if (onSelectOnly) onSelectOnly(i)
                  }}
                  onKeyDown={(event) => {
                    if (event.metaKey || event.ctrlKey) return
                    const k = event.key.toLowerCase()
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      onSelect(i)
                      onOpen?.(i)
                    } else if (event.key === 'Delete' || event.key === 'Backspace') {
                      event.preventDefault()
                      event.stopPropagation()
                      handleDelete(i)
                    } else if (k === 'b' || k === 's') {
                      event.preventDefault()
                      event.stopPropagation()
                      handleSplit(i)
                    } else if (k === 'd') {
                      event.preventDefault()
                      event.stopPropagation()
                      handleDuplicate(i)
                    } else if (event.key === '[') {
                      event.preventDefault()
                      event.stopPropagation()
                      const cutIdx = i > 0 ? i : 1
                      if (shots.length > 1) {
                        edit(nudgeCut(shots, cutIdx, -0.05, beats, trim.start, trim.end))
                      }
                    } else if (event.key === ']') {
                      event.preventDefault()
                      event.stopPropagation()
                      const cutIdx = i > 0 ? i : 1
                      if (shots.length > 1) {
                        edit(nudgeCut(shots, cutIdx, 0.05, beats, trim.start, trim.end))
                      }
                    }
                  }}
                  className="group relative min-w-0 overflow-hidden transition-[filter,transform] duration-150 focus-visible:z-[4] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white"
                  style={{
                    flex: `${Math.max(0.2, shotDur)} 1 0%`,
                    transform: moving ? 'scale(0.96)' : undefined,
                    outline: over || dropOver === i ? '1.5px solid rgba(0,200,132,0.95)' : undefined,
                    cursor:
                      drag?.kind === 'slip'
                        ? 'col-resize'
                        : drag?.kind === 'move'
                          ? 'grabbing'
                          : 'grab',
                  }}
                >
                  <img
                    src={thumbUrl(item.clip)}
                    alt=""
                    draggable={false}
                    className="size-full object-cover"
                    style={{
                      filter: `${resolvedFilter.css !== 'none' ? `${resolvedFilter.css} ` : ''}${isActive ? '' : 'brightness(0.76)'}`.trim() || undefined,
                      objectPosition:
                        item.pan_x !== undefined ? `${Math.round(item.pan_x * 100)}% 50%` : undefined,
                    }}
                  />

                  {/* Border frame */}
                  <span
                    className="pointer-events-none absolute inset-0"
                    style={{
                      boxShadow: isActive
                        ? 'inset 0 0 0 1.5px rgba(255,255,255,0.92)'
                        : 'inset -1px 0 0 rgba(0,0,0,0.55)',
                    }}
                  />

                  {/* Per-shot speed / reverse / freeze / filter override badge */}
                  {hasBadge && approxPx >= 30 && (
                    <span
                      className={`pointer-events-none absolute top-1 left-1 max-w-[calc(100%-8px)] truncate rounded px-1 py-[1px] text-[8.5px] font-semibold tracking-[0.03em] uppercase ${
                        item.filter !== undefined
                          ? 'bg-[#00c884]/85 text-[#04140c]'
                          : 'bg-black/75 text-white/95'
                      }`}
                    >
                      {item.freeze
                        ? 'Freeze'
                        : item.reverse
                          ? 'Rev'
                          : shotSpeed(item) !== 1
                            ? `${shotSpeed(item)}×`
                            : ''}
                      {(item.freeze || item.reverse || shotSpeed(item) !== 1) && filterTag ? ' · ' : ''}
                      {filterTag ?? ''}
                    </span>
                  )}

                  {/* Framing pan dot when non-center */}
                  {hasPan && approxPx >= 28 && (
                    <span
                      title={`Framing: ${item.pan_x === 0 ? 'Left' : item.pan_x === 1 ? 'Right' : `${Math.round((item.pan_x ?? 0.5) * 100)}%`}`}
                      className="pointer-events-none absolute bottom-1.5 left-1.5 size-1.5 rounded-full bg-white/90 shadow-[0_0_4px_rgba(0,0,0,0.9)]"
                    />
                  )}

                  {/* Duration micro-badge */}
                  {showDuration && (
                    <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-black/70 px-1 py-[1px] font-mono text-[8.5px] leading-tight text-white/85 tabular-nums">
                      {round1(shotDur)}s
                    </span>
                  )}

                  {/* Drop target overlay */}
                  {dropOver === i && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#00c884]/35 text-[10px] font-semibold tracking-[0.14em] text-white uppercase">
                      Replace
                    </span>
                  )}

                  {/* Horizontal mini-action bar (fits cleanly inside 54px mobile row, visible on hover OR active shot) */}
                  {showMiniActions && (
                    <span className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 items-center justify-center">
                      <span className="pointer-events-auto inline-flex items-center gap-0.5 rounded-full border border-white/[0.14] bg-black/75 p-0.5 backdrop-blur-xs">
                        {showMoveIcon && (
                          <span
                            title="Drag to reorder · Alt+drag to slip"
                            className="flex size-5 items-center justify-center rounded-full text-white/75"
                          >
                            <Move size={10} aria-hidden />
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label={`Swap shot ${i + 1}`}
                          title="Replace with new footage"
                          onClick={(event) => {
                            event.stopPropagation()
                            onSwap(i)
                          }}
                          className="flex size-5 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15 hover:text-white"
                        >
                          <RotateCw size={10} aria-hidden />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            aria-label={`Remove shot ${i + 1}`}
                            title="Remove shot (neighbor takes its space)"
                            onClick={(event) => {
                              event.stopPropagation()
                              handleDelete(i)
                            }}
                            className="flex size-5 items-center justify-center rounded-full text-white/75 transition hover:bg-red-500/80 hover:text-white"
                          >
                            <X size={10} aria-hidden />
                          </button>
                        )}
                      </span>
                    </span>
                  )}

                  {/* Subtle bottom slip grip on selected shot */}
                  {isActive && approxPx >= 46 && (
                    <span
                      data-slip
                      title="Drag to slip source in-point"
                      onPointerDown={(event) => {
                        event.stopPropagation()
                        event.preventDefault()
                        const clipDur = clipMap.get(item.clip)?.duration ?? 0
                        begin(
                          {
                            kind: 'slip',
                            index: i,
                            startX: event.clientX,
                            baseStart: item.start,
                            clipDuration: clipDur,
                            currentStart: item.start,
                          },
                          event,
                        )
                      }}
                      className="absolute right-6 bottom-0 left-3 z-[2] h-2.5 cursor-col-resize"
                    >
                      <span className="absolute right-1 bottom-[2px] left-1 h-[2px] rounded-full bg-white/40 opacity-0 transition group-hover:opacity-100" />
                    </span>
                  )}

                  {/* Live slip readout tooltip */}
                  {drag?.kind === 'slip' && drag.index === i && (
                    <span className="pointer-events-none absolute bottom-1.5 left-1/2 z-[5] -translate-x-1/2 rounded border border-[#00c884]/50 bg-[#0c0c0e]/95 px-1.5 py-0.5 font-mono text-[9px] font-semibold whitespace-nowrap text-[#00c884] tabular-nums shadow-lg">
                      in: {drag.currentStart.toFixed(1)}s
                    </span>
                  )}

                  {/* Wider cut resize handle (12px hit area) */}
                  {i > 0 && (
                    <span
                      data-cut
                      title="Drag to resize cut (snaps to beats)"
                      onPointerDown={(event) => {
                        event.stopPropagation()
                        event.preventDefault()
                        const b = shotBounds(durations, i - 1)
                        begin(
                          {
                            kind: 'cut',
                            cut: i,
                            pct: Math.min(100, Math.max(0, (b.end / total) * 100)),
                            snapped: false,
                            leftDur: durations[i - 1] ?? MIN_SHOT,
                            rightDur: durations[i] ?? MIN_SHOT,
                          },
                          event,
                        )
                      }}
                      className="group/cut absolute top-0 bottom-0 left-0 z-[3] w-3 -translate-x-1/2 cursor-ew-resize"
                    >
                      <span
                        className={`absolute top-1/2 left-1/2 h-8 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full transition ${
                          drag?.kind === 'cut' && drag.cut === i
                            ? 'bg-[#00c884] opacity-100'
                            : 'bg-white/0 group-hover:bg-white/65 group-hover/cut:bg-white'
                        }`}
                      />
                    </span>
                  )}

                  {/* Insert buttons (hover only, when host shot has room) */}
                  <button
                    type="button"
                    data-insert
                    aria-label={i === 0 ? 'Insert a clip at the start' : `Insert a clip before shot ${i + 1}`}
                    title="Insert a clip"
                    onClick={(event) => {
                      event.stopPropagation()
                      handleInsert(i)
                    }}
                    className={`absolute top-1/2 z-[4] flex size-4 -translate-y-1/2 items-center justify-center rounded-full bg-[#00c884] text-[#04140c] shadow-[0_0_0_2px_rgba(0,0,0,0.5)] transition ${
                      i === 0 ? 'left-1' : '-left-2'
                    } ${showInsert ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                  >
                    <Plus size={10} aria-hidden />
                  </button>
                  {i === shots.length - 1 && (
                    <button
                      type="button"
                      data-insert
                      aria-label="Insert a clip at the end"
                      title="Insert a clip"
                      onClick={(event) => {
                        event.stopPropagation()
                        handleInsert(shots.length)
                      }}
                      className={`absolute top-1/2 right-1 z-[4] flex size-4 -translate-y-1/2 items-center justify-center rounded-full bg-[#00c884] text-[#04140c] shadow-[0_0_0_2px_rgba(0,0,0,0.5)] transition ${
                        showInsert ? 'opacity-100' : 'pointer-events-none opacity-0'
                      }`}
                    >
                      <Plus size={10} aria-hidden />
                    </button>
                  )}
                </div>
              )
            })}

            {shuffleKey > 0 && (
              <span
                key={shuffleKey}
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-white"
                style={{ animation: 'shuffle-flash 450ms ease-out forwards' }}
              />
            )}
          </div>

          {/* Beat-snap vertical guide & duration readout pill while resizing a cut */}
          {drag?.kind === 'cut' && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-0 bottom-0 z-[6]"
              style={{ left: `${drag.pct}%` }}
            >
              {drag.snapped && (
                <>
                  <span className="absolute top-0 bottom-0 w-px -translate-x-1/2 bg-[#00c884] shadow-[0_0_8px_rgba(0,200,132,0.75)]" />
                  <span className="absolute top-[18px] left-0 size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-[#00c884]" />
                </>
              )}
              <span className="absolute top-1 left-0 -translate-x-1/2 rounded border border-white/15 bg-[#0c0c0e]/95 px-1.5 py-0.5 font-mono text-[9px] font-semibold whitespace-nowrap text-white tabular-nums shadow-lg">
                {round2(drag.leftDur)}s <span className="text-white/35">|</span> {round2(drag.rightDur)}s
              </span>
            </span>
          )}

          {/* Hover / scrub live timecode pill */}
          {(drag?.kind === 'seek' || hoverSec !== null) && !drag?.kind?.match(/cut|slip|move/) && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-0.5 z-[5] -translate-x-1/2 rounded border border-white/15 bg-[#0c0c0e]/90 px-1 py-[1px] font-mono text-[8.5px] leading-none whitespace-nowrap text-white/90 tabular-nums"
              style={{
                left: `${Math.min(
                  96,
                  Math.max(4, (((drag?.kind === 'seek' ? livePlayhead : hoverSec) ?? 0) / total) * 100),
                )}%`,
              }}
            >
              {formatTimecode((drag?.kind === 'seek' ? livePlayhead : hoverSec) ?? 0)}
            </span>
          )}

          {/* Playhead */}
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 bottom-0 z-[7] w-px bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]"
            style={{ left: `${Math.min(100, Math.max(0, playProgress))}%` }}
          >
            <span
              className="absolute top-0 left-1/2 -translate-x-1/2"
              style={{
                width: 0,
                height: 0,
                borderLeft: '4.5px solid transparent',
                borderRight: '4.5px solid transparent',
                borderTop: '6px solid #ffffff',
              }}
            />
          </span>
        </div>
      </div>
    </div>
  )
}
