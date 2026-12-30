import { useEffect, useMemo, useRef, useState } from 'react'
import type { SavedPart } from '../api'
import { formatPreciseTime, formatTime, type Edge, type Trim } from '../trim'

type Props = {
  buffer: AudioBuffer
  trim: Trim
  playing: boolean
  position: () => number
  zoom: number
  onZoomChange: (zoom: number) => void
  beats?: number[]
  downbeats?: number[]
  snap?: boolean
  /** `edge` is undefined when the whole region was dragged. */
  onChange: (trim: Trim, edge?: Edge) => void
  /** Optional click-to-focus scroll request counter from parent ("Focus selection"). */
  focusToken?: number
  /** Bookmarked song parts shown along the waveform ruler. */
  savedParts?: SavedPart[]
  activePartId?: string | null
  onPickPart?: (part: SavedPart) => void
}

type DragState =
  | { kind: 'start' }
  | { kind: 'end' }
  | { kind: 'region'; offsetSec: number; length: number }

const HEIGHT = 92
const RULER_H = 18
const WAVE_TOP = RULER_H
const WAVE_H = HEIGHT - RULER_H
const MAX_CANVAS_W = 4096

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function formatRuler(sec: number): string {
  if (sec < 60) return Number.isInteger(sec) ? `${sec}s` : `${sec.toFixed(1)}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(Math.floor(s)).padStart(2, '0')}`
}

export default function Waveform({
  buffer,
  trim,
  playing,
  position,
  zoom,
  onZoomChange,
  beats = [],
  downbeats = [],
  snap = true,
  onChange,
  focusToken = 0,
  savedParts = [],
  activePartId = null,
  onPickPart,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const [viewW, setViewW] = useState(400)
  const [scrollLeft, setScrollLeft] = useState(0)
  const [hoverSec, setHoverSec] = useState<number | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const latest = useRef({ trim, onChange, duration: buffer.duration })
  latest.current = { trim, onChange, duration: buffer.duration }

  const duration = Math.max(0.1, buffer.duration)
  const totalW = Math.max(viewW, Math.round(viewW * Math.max(1, zoom)))
  const startPct = clamp((trim.start / duration) * 100, 0, 100)
  const endPct = clamp((trim.end / duration) * 100, 0, 100)
  const widthPct = Math.max(0, endPct - startPct)

  // Observe visible viewport width.
  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width
      if (w && w > 0) setViewW(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Focus scroll on selected region when parent increments focusToken.
  useEffect(() => {
    if (focusToken <= 0) return
    const el = scrollRef.current
    if (!el) return
    const centerPx = (((trim.start + trim.end) / 2) / duration) * totalW
    el.scrollLeft = clamp(centerPx - viewW / 2, 0, Math.max(0, totalW - viewW))
    setScrollLeft(el.scrollLeft)
  }, [focusToken, duration, totalW, viewW, trim.start, trim.end])

  // Draw viewport-windowed DPR-aware waveform + beat grid + ruler.
  const channelData = useMemo(() => buffer.getChannelData(0), [buffer])
  const downbeatSet = useMemo(() => new Set(downbeats.map((t) => Math.round(t * 20))), [downbeats])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const drawW = Math.min(MAX_CANVAS_W, Math.max(1, Math.round(viewW * dpr)))
    const drawH = Math.round(HEIGHT * dpr)
    if (canvas.width !== drawW || canvas.height !== drawH) {
      canvas.width = drawW
      canvas.height = drawH
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(drawW / Math.max(1, viewW), 0, 0, drawH / HEIGHT, 0, 0)
    ctx.clearRect(0, 0, viewW, HEIGHT)

    const visStartSec = (scrollLeft / totalW) * duration
    const visEndSec = ((scrollLeft + viewW) / totalW) * duration
    const pxPerSec = totalW / duration

    // Ruler hairline
    ctx.fillStyle = 'rgba(255,255,255,0.06)'
    ctx.fillRect(0, RULER_H - 1, viewW, 1)

    // Zoom-adaptive time ruler labels
    const secSpan = Math.max(0.5, visEndSec - visStartSec)
    const step = secSpan <= 3 ? 0.5 : secSpan <= 8 ? 1 : secSpan <= 18 ? 2 : secSpan <= 40 ? 5 : secSpan <= 90 ? 10 : 20
    const firstTick = Math.floor(visStartSec / step) * step
    ctx.font = '500 9px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.textBaseline = 'top'
    for (let s = firstTick; s <= visEndSec + step; s += step) {
      if (s < 0 || s > duration + 0.01) continue
      const x = (s / duration) * totalW - scrollLeft
      if (x < -30 || x > viewW + 30) continue
      ctx.fillStyle = 'rgba(255,255,255,0.22)'
      ctx.fillRect(x, RULER_H - 5, 1, 5)
      ctx.fillStyle = 'rgba(255,255,255,0.42)'
      const label = formatRuler(Math.round(s * 10) / 10)
      ctx.textAlign = x > viewW - 26 ? 'right' : 'left'
      ctx.fillText(label, x > viewW - 26 ? x - 2 : x + 3, 3)
    }

    // Beat & bar downbeat vertical grid lines (more visible when zoomed in)
    if (beats.length > 0 && pxPerSec >= 10) {
      for (const b of beats) {
        if (b < visStartSec - 0.1 || b > visEndSec + 0.1) continue
        const x = (b / duration) * totalW - scrollLeft
        const isBar = downbeatSet.has(Math.round(b * 20))
        ctx.fillStyle = isBar ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.055)'
        ctx.fillRect(x, WAVE_TOP, 1, WAVE_H)
      }
    }

    // Crisp transient-accurate vertical peak bars
    const barPitch = pxPerSec >= 40 ? 2 : 3
    const barW = barPitch === 2 ? 1.3 : 2
    const samplesPerSec = channelData.length / duration
    const midY = WAVE_TOP + WAVE_H / 2
    const maxAmp = WAVE_H * 0.44

    for (let x = 0; x < viewW; x += barPitch) {
      const t0 = ((scrollLeft + x) / totalW) * duration
      const t1 = ((scrollLeft + x + barPitch) / totalW) * duration
      const i0 = clamp(Math.floor(t0 * samplesPerSec), 0, channelData.length - 1)
      const i1 = clamp(Math.ceil(t1 * samplesPerSec), i0 + 1, channelData.length)
      let peak = 0
      const stride = Math.max(1, Math.floor((i1 - i0) / 24))
      for (let i = i0; i < i1; i += stride) {
        const a = Math.abs(channelData[i])
        if (a > peak) peak = a
      }
      const h = Math.max(2, peak * maxAmp * 2)
      const inTrim = t1 >= trim.start && t0 <= trim.end
      ctx.fillStyle = inTrim ? 'rgba(255,255,255,0.82)' : 'rgba(255,255,255,0.22)'
      ctx.fillRect(x, midY - h / 2, barW, h)
    }
  }, [channelData, viewW, scrollLeft, totalW, duration, trim.start, trim.end, beats, downbeatSet])

  // Pointer drag logic (start edge, end edge, or move whole selection).
  const timeAt = (clientX: number) => {
    const el = trackRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    return clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1) * latest.current.duration
  }

  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const t = timeAt(e.clientX)
      setHoverSec(t)
      if (d.kind === 'start') {
        latest.current.onChange({ start: t, end: latest.current.trim.end }, 'start')
      } else if (d.kind === 'end') {
        latest.current.onChange({ start: latest.current.trim.start, end: t }, 'end')
      } else {
        const nextStart = clamp(t - d.offsetSec, 0, Math.max(0, latest.current.duration - d.length))
        latest.current.onChange({ start: nextStart, end: nextStart + d.length })
      }
    }
    const end = () => {
      dragRef.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('blur', end)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('blur', end)
    }
  }, [drag])

  // Smooth playhead animation + auto-follow when zoomed.
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const draw = () => {
      const pos = position()
      const pct = clamp((pos / duration) * 100, 0, 100)
      if (playheadRef.current) playheadRef.current.style.left = `${pct}%`
      if (zoom > 1.01 && scrollRef.current && !dragRef.current) {
        const el = scrollRef.current
        const px = (pos / duration) * totalW
        if (px < el.scrollLeft + viewW * 0.1 || px > el.scrollLeft + viewW * 0.88) {
          el.scrollLeft = clamp(px - viewW * 0.3, 0, Math.max(0, totalW - viewW))
        }
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [playing, position, duration, zoom, totalW, viewW])

  const startDrag = (next: DragState, e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation()
    dragRef.current = next
    setDrag(next)
    if (e.currentTarget.setPointerCapture) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // Ignore capture errors on synthetic events.
      }
    }
  }

  return (
    <div className="relative overflow-hidden rounded-lg border border-white/[0.10] bg-[#09090b] select-none">
      {/* Pinned viewport waveform canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden
        className="pointer-events-none block h-[92px] w-full"
      />

      {/* Scrollable & zoomable interactive overlay */}
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            const el = e.currentTarget
            const rect = el.getBoundingClientRect()
            const anchorFrac = clamp((e.clientX - rect.left + el.scrollLeft) / Math.max(1, totalW), 0, 1)
            const factor = e.deltaY < 0 ? 1.25 : 0.8
            const nextZoom = clamp(Math.round(zoom * factor * 10) / 10, 1, 16)
            onZoomChange(nextZoom)
            requestAnimationFrame(() => {
              const nextTotal = Math.max(viewW, viewW * nextZoom)
              el.scrollLeft = clamp(anchorFrac * nextTotal - (e.clientX - rect.left), 0, Math.max(0, nextTotal - viewW))
              setScrollLeft(el.scrollLeft)
            })
          } else if (zoom > 1.01 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.currentTarget.scrollLeft += e.deltaY
          }
        }}
        className="absolute inset-0 overflow-x-auto overflow-y-hidden"
      >
        <div
          ref={trackRef}
          style={{ width: `${totalW}px`, height: `${HEIGHT}px` }}
          className="relative"
          onPointerMove={(e) => {
            if (!drag) setHoverSec(timeAt(e.clientX))
          }}
          onPointerLeave={() => {
            if (!drag) setHoverSec(null)
          }}
          onPointerDown={(e) => {
            const t = timeAt(e.clientX)
            const len = trim.end - trim.start
            onChange({ start: clamp(t - len / 2, 0, Math.max(0, duration - len)), end: Math.min(duration, t + len / 2) })
          }}
        >
          {/* Saved part bookmark brackets along the top ruler edge */}
          {savedParts.map((part) => {
            const pStart = clamp((part.start / duration) * 100, 0, 100)
            const pEnd = clamp((part.end / duration) * 100, 0, 100)
            const pWidth = Math.max(0.8, pEnd - pStart)
            const isActive = part.id === activePartId
            return (
              <button
                key={part.id}
                type="button"
                title={`${part.name} (${formatTime(part.start)}–${formatTime(part.end)}) — click to jump`}
                aria-label={`Jump to saved part ${part.name}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onPickPart?.(part)
                }}
                style={{ left: `${pStart}%`, width: `${pWidth}%`, top: '1px', height: `${RULER_H - 2}px` }}
                className={`absolute z-[15] flex items-center overflow-hidden rounded-[3px] border px-1 text-[8px] font-semibold tracking-[0.04em] whitespace-nowrap transition ${
                  isActive
                    ? 'border-[#00c884]/75 bg-[#00c884]/22 text-[#00c884]'
                    : 'border-white/[0.22] bg-white/[0.09] text-white/75 hover:border-white/[0.45] hover:bg-white/[0.16] hover:text-white'
                }`}
              >
                <span className="truncate leading-none">{part.name}</span>
              </button>
            )
          })}

          {/* Selected region fill & drag body */}
          <div
            role="presentation"
            onPointerDown={(e) => {
              const t = timeAt(e.clientX)
              startDrag({ kind: 'region', offsetSec: t - trim.start, length: trim.end - trim.start }, e)
            }}
            style={{
              left: `${startPct}%`,
              width: `${widthPct}%`,
              top: `${WAVE_TOP}px`,
              height: `${WAVE_H}px`,
            }}
            className={`absolute cursor-grab border-y active:cursor-grabbing ${
              snap
                ? 'border-[#00c884]/55 bg-[#00c884]/[0.12]'
                : 'border-white/55 bg-white/[0.12]'
            }`}
          />

          {/* Start handle (wide hit target for effortless precision drag) */}
          <button
            type="button"
            aria-label="Drag section start"
            onPointerDown={(e) => startDrag({ kind: 'start' }, e)}
            style={{ left: `${startPct}%`, top: `${WAVE_TOP}px`, height: `${WAVE_H}px` }}
            className="group absolute z-10 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center focus:outline-none"
          >
            <span
              className={`h-full w-[2.5px] rounded-full transition ${
                drag?.kind === 'start' || snap
                  ? 'bg-[#00c884] shadow-[0_0_8px_rgba(0,200,132,0.75)]'
                  : 'bg-white shadow-[0_0_6px_rgba(255,255,255,0.65)]'
              }`}
            />
            <span
              aria-hidden
              className={`absolute top-1/2 h-5 w-1.5 -translate-y-1/2 rounded-full transition ${
                snap ? 'bg-[#00c884]' : 'bg-white'
              } group-hover:scale-110`}
            />
          </button>

          {/* End handle */}
          <button
            type="button"
            aria-label="Drag section end"
            onPointerDown={(e) => startDrag({ kind: 'end' }, e)}
            style={{ left: `${endPct}%`, top: `${WAVE_TOP}px`, height: `${WAVE_H}px` }}
            className="group absolute z-10 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center focus:outline-none"
          >
            <span
              className={`h-full w-[2.5px] rounded-full transition ${
                drag?.kind === 'end' || snap
                  ? 'bg-[#00c884] shadow-[0_0_8px_rgba(0,200,132,0.75)]'
                  : 'bg-white shadow-[0_0_6px_rgba(255,255,255,0.65)]'
              }`}
            />
            <span
              aria-hidden
              className={`absolute top-1/2 h-5 w-1.5 -translate-y-1/2 rounded-full transition ${
                snap ? 'bg-[#00c884]' : 'bg-white'
              } group-hover:scale-110`}
            />
          </button>

          {/* Live hover / drag timecode hairline */}
          {hoverSec !== null && (
            <div
              aria-hidden
              style={{ left: `${clamp((hoverSec / duration) * 100, 0, 100)}%` }}
              className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-white/35"
            >
              <span className="absolute top-0.5 left-1 rounded bg-black/80 px-1 py-[1px] font-mono text-[8.5px] whitespace-nowrap text-white/90 tabular-nums">
                {formatPreciseTime(
                  drag?.kind === 'start' ? trim.start : drag?.kind === 'end' ? trim.end : hoverSec,
                )}
              </span>
            </div>
          )}

          {/* Live playback playhead */}
          <div
            ref={playheadRef}
            hidden={!playing}
            style={{ top: `${WAVE_TOP}px`, height: `${WAVE_H}px` }}
            className="pointer-events-none absolute z-20 w-px bg-white shadow-[0_0_10px_rgba(255,255,255,0.75)]"
          >
            <span
              aria-hidden
              className="absolute -top-[5px] left-1/2 -translate-x-1/2 border-x-[4px] border-t-[6px] border-x-transparent border-t-white"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
