import { Move, Plus, RotateCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { thumbUrl, type Clip } from '../api'
import { FILTER_PRESETS, resolveVideoFilter } from '../web/filters'
import {
  SPEEDS,
  deleteShot,
  insertShot,
  patchShot,
  reorderShots,
  replaceShotClip,
  resizeCut,
  shotDurations,
  shotSpeed,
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
  onSelect: (index: number) => void
  onSeekShare: (share: number) => void
  onBeginEdit: () => void
  onChange: (shots: ShotEdit[]) => void
  onSwap: (index: number) => void
  onRebeat: () => void
}

type Drag =
  | { kind: 'cut'; cut: number }
  | { kind: 'move'; from: number; over: number }
  | { kind: 'seek' }

const round = (n: number) => Math.round(n * 1000) / 1000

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
  onSelect,
  onSeekShare,
  onBeginEdit,
  onChange,
  onSwap,
  onRebeat,
}: Props) {
  const strip = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [dropOver, setDropOver] = useState<number | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const shotsRef = useRef(shots)
  const committed = useRef(false)
  shotsRef.current = shots
  const total = Math.max(0.1, trim.end - trim.start)
  const durations = shotDurations(shots, lengths)
  const current = shots[selected]

  const timeAt = (clientX: number) => {
    const el = strip.current
    if (!el) return trim.start
    const rect = el.getBoundingClientRect()
    const share = Math.min(0.999, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)))
    return trim.start + share * total
  }

  const indexAt = (clientX: number) => {
    const t = timeAt(clientX) - trim.start
    let at = 0
    for (let i = 0; i < durations.length; i++) {
      at += durations[i]
      if (t < at) return i
    }
    return Math.max(0, durations.length - 1)
  }

  useEffect(() => {
    if (!drag) return
    const move = (event: PointerEvent) => {
      const state = dragRef.current
      if (!state) return
      if (state.kind === 'seek') {
        const el = strip.current
        if (!el) return
        const rect = el.getBoundingClientRect()
        onSeekShare(Math.min(0.999, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width))))
        return
      }
      if (state.kind === 'cut') {
        if (!committed.current) {
          committed.current = true
          onBeginEdit()
        }
        onChange(resizeCut(shotsRef.current, state.cut, timeAt(event.clientX), beats, trim.start, trim.end))
        return
      }
      const over = indexAt(event.clientX)
      if (over !== state.from) {
        if (!committed.current) {
          committed.current = true
          onBeginEdit()
        }
        onChange(reorderShots(shotsRef.current, state.from, over))
        onSelect(over)
        dragRef.current = { kind: 'move', from: over, over }
        setDrag({ kind: 'move', from: over, over })
      }
    }
    const up = () => {
      dragRef.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [drag, beats, trim.start, trim.end, onBeginEdit, onChange, onSeekShare, onSelect])

  const begin = (next: Drag) => {
    committed.current = false
    dragRef.current = next
    setDrag(next)
  }

  const edit = (next: ShotEdit[]) => {
    onBeginEdit()
    onChange(next)
  }

  const unusedClip = () => {
    const used = new Set(shots.map((shot) => shot.clip))
    return footage.find((clip) => !used.has(clip.id)) ?? footage[0]
  }

  return (
    <div className="space-y-2">
      {current && (
        <div className="flex min-h-[34px] flex-wrap items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#101012] px-2 py-1">
          <span className="px-1 text-[10px] font-semibold tracking-[0.12em] text-white/45 uppercase">
            Shot {selected + 1}
          </span>
          <div className="inline-flex h-[26px] items-center overflow-hidden rounded-md border border-white/[0.1] bg-[#161618]">
            {SPEEDS.map((speed) => {
              const on = Math.abs(shotSpeed(current) - speed) < 0.01
              return (
                <button
                  key={speed}
                  type="button"
                  onClick={() => edit(patchShot(shots, selected, { speed }))}
                  className={`h-full px-1.5 text-[10px] font-medium tabular-nums transition ${
                    on ? 'bg-[#2a2a2e] text-white' : 'text-white/45 hover:text-white/80'
                  }`}
                >
                  {speed}×
                </button>
              )
            })}
          </div>
          <button
            type="button"
            aria-pressed={Boolean(current.reverse)}
            onClick={() => edit(patchShot(shots, selected, { reverse: !current.reverse, freeze: false }))}
            className={`h-[26px] rounded-md border px-2 text-[10px] font-semibold tracking-[0.08em] uppercase transition ${
              current.reverse
                ? 'border-white/30 bg-white text-[#09090b]'
                : 'border-white/[0.1] bg-[#161618] text-white/60 hover:text-white'
            }`}
          >
            Reverse
          </button>
          <button
            type="button"
            aria-pressed={Boolean(current.freeze)}
            onClick={() => edit(patchShot(shots, selected, { freeze: !current.freeze }))}
            className={`h-[26px] rounded-md border px-2 text-[10px] font-semibold tracking-[0.08em] uppercase transition ${
              current.freeze
                ? 'border-white/30 bg-white text-[#09090b]'
                : 'border-white/[0.1] bg-[#161618] text-white/60 hover:text-white'
            }`}
          >
            Freeze
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {FILTER_PRESETS.map((preset) => {
              const on = resolveVideoFilter(current.filter) === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  onClick={() =>
                    edit(patchShot(shots, selected, { filter: preset.id === 'none' ? undefined : preset.id }))
                  }
                  className={`h-[26px] shrink-0 rounded-md border px-2 text-[10px] font-medium transition ${
                    on
                      ? 'border-white/30 bg-white/[0.12] text-white'
                      : 'border-white/[0.08] bg-transparent text-white/45 hover:text-white/80'
                  }`}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
          {edited && (
            <button
              type="button"
              onClick={onRebeat}
              className="ml-auto h-[26px] rounded-md border border-[#00c884]/35 bg-[#00c884]/10 px-2 text-[10px] font-semibold tracking-[0.08em] text-[#00c884] uppercase"
            >
              Rebeat Sync
            </button>
          )}
        </div>
      )}

      <div className="overflow-x-auto rounded-[6px] border border-white/[0.10] bg-[#09090b]">
        <div
          ref={strip}
          className="relative min-w-full"
          style={{ width: `${zoom * 100}%`, cursor: drag?.kind === 'cut' ? 'ew-resize' : drag?.kind === 'move' ? 'grabbing' : 'pointer' }}
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest('[data-shot-ui]')) return
            begin({ kind: 'seek' })
            const rect = event.currentTarget.getBoundingClientRect()
            onSeekShare(Math.min(0.999, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width))))
          }}
        >
          <div className="relative h-[24px] border-b border-white/[0.06]" aria-hidden>
            {secondMarkers.map((marker) => (
              <span
                key={`sec-${marker.sec}`}
                className="absolute top-0 bottom-0 flex flex-col justify-between"
                style={{ left: `${marker.pct}%` }}
              >
                <span className="pt-[3px] pl-1 font-mono text-[9px] leading-none text-white/40 tabular-nums">
                  {Math.round(marker.sec)}
                </span>
                <span className="h-2 w-px bg-white/30" />
              </span>
            ))}
            {beatTicks.map((pct, i) => (
              <span
                key={`beat-${i}`}
                className={`absolute bottom-0 w-px ${i % 4 === 0 ? 'h-2 bg-white/25' : 'h-1 bg-white/[0.12]'}`}
                style={{ left: `${pct}%` }}
              />
            ))}
          </div>

          <div className="relative flex h-[54px] gap-0 md:h-[72.5px]" aria-label="Shots">
            {shots.map((item, i) => {
              const isActive = i === selected
              const isHover = hover === i || dropOver === i
              const moving = drag?.kind === 'move' && drag.from === i
              const over = drag?.kind === 'move' && drag.over === i && drag.from !== i
              return (
                <div
                  key={`${item.clip}-${i}-${item.start}`}
                  data-shot-ui
                  role="button"
                  tabIndex={0}
                  aria-pressed={isActive}
                  aria-label={`Shot ${i + 1}`}
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover((now) => (now === i ? null : now))}
                  onPointerDown={(event) => {
                    if ((event.target as HTMLElement).closest('button, [data-cut], [data-insert]')) return
                    event.stopPropagation()
                    onSelect(i)
                    begin({ kind: 'move', from: i, over: i })
                  }}
                  onDragOver={(event) => {
                    event.preventDefault()
                    setDropOver(i)
                  }}
                  onDragLeave={() => setDropOver((now) => (now === i ? null : now))}
                  onDrop={(event) => {
                    event.preventDefault()
                    const id = event.dataTransfer.getData('text/beatcut-clip')
                    const clip = clips.find((entry) => entry.id === id)
                    setDropOver(null)
                    if (clip) edit(replaceShotClip(shots, i, clip))
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onSelect(i)
                    }
                  }}
                  className="group relative min-w-0 overflow-hidden transition-[filter,transform] duration-150"
                  style={{
                    flex: `${Math.max(0.25, durations[i] ?? 1)} 1 0%`,
                    filter: isActive ? 'none' : 'brightness(0.72)',
                    transform: moving ? 'scale(0.96)' : undefined,
                    outline: over || dropOver === i ? '1.5px solid rgba(0,200,132,0.9)' : undefined,
                    cursor: drag?.kind === 'move' ? 'grabbing' : 'grab',
                  }}
                >
                  <img src={thumbUrl(item.clip)} alt="" className="size-full object-cover" draggable={false} />
                  <span
                    className="pointer-events-none absolute inset-0"
                    style={{
                      boxShadow: isActive
                        ? 'inset 0 0 0 1.5px rgba(255,255,255,0.92)'
                        : 'inset -1px 0 0 rgba(0,0,0,0.45)',
                    }}
                  />
                  {(shotSpeed(item) !== 1 || item.reverse || item.freeze || item.filter) && (
                    <span className="pointer-events-none absolute top-1 left-1 rounded bg-black/70 px-1 py-0.5 text-[8.5px] font-semibold tracking-[0.04em] text-white/90 uppercase">
                      {item.freeze ? 'Freeze' : item.reverse ? 'Rev' : `${shotSpeed(item)}×`}
                      {item.filter ? ` · ${item.filter}` : ''}
                    </span>
                  )}
                  {dropOver === i && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#00c884]/35 text-[10px] font-semibold tracking-[0.16em] text-white uppercase">
                      Replace
                    </span>
                  )}
                  <span
                    className={`absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/20 transition-opacity ${
                      isHover && !drag ? 'opacity-100' : 'pointer-events-none opacity-0'
                    }`}
                  >
                    <span className="flex size-6 items-center justify-center rounded-full bg-black/70 text-white/90">
                      <Move size={11} aria-hidden />
                    </span>
                    <button
                      type="button"
                      aria-label={`Swap shot ${i + 1}`}
                      title="Replace with new footage from the mix"
                      onClick={(event) => {
                        event.stopPropagation()
                        onSwap(i)
                      }}
                      className="flex size-6 items-center justify-center rounded-full bg-black/70 text-white/90 transition hover:scale-105 hover:bg-black"
                    >
                      <RotateCw size={11} aria-hidden />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove shot ${i + 1}`}
                      title="Remove this clip - the neighbor takes over its space, everything else stays put."
                      onClick={(event) => {
                        event.stopPropagation()
                        edit(deleteShot(shots, i))
                        onSelect(Math.max(0, i - (i === shots.length - 1 ? 1 : 0)))
                      }}
                      className="flex size-6 items-center justify-center rounded-full bg-black/70 text-white/80 transition hover:scale-105 hover:bg-red-500/80 hover:text-white"
                    >
                      <X size={11} aria-hidden />
                    </button>
                  </span>
                  {i > 0 && (
                    <span
                      data-cut
                      title="Drag to change duration"
                      onPointerDown={(event) => {
                        event.stopPropagation()
                        event.preventDefault()
                        begin({ kind: 'cut', cut: i })
                      }}
                      className="absolute top-0 bottom-0 left-0 z-[2] w-2 -translate-x-1/2 cursor-ew-resize"
                    >
                      <span className="absolute top-1/2 left-1/2 h-7 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/0 transition group-hover:bg-white/80" />
                    </span>
                  )}
                  <button
                    type="button"
                    data-insert
                    aria-label={i === 0 ? 'Insert a clip at the start' : `Insert a clip before shot ${i + 1}`}
                    title="Insert a clip"
                    onClick={(event) => {
                      event.stopPropagation()
                      const clip = unusedClip()
                      if (clip) edit(insertShot(shots, i, clip, beats, trim.start, trim.end))
                    }}
                    className={`absolute top-1/2 z-[3] flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-[#00c884] text-[#04140c] shadow-[0_0_0_2px_rgba(0,0,0,0.45)] transition ${
                      i === 0 ? 'left-1' : '-left-2.5'
                    } ${isHover && !drag ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                  >
                    <Plus size={12} aria-hidden />
                  </button>
                  {i === shots.length - 1 && (
                    <button
                      type="button"
                      data-insert
                      aria-label="Insert a clip at the end"
                      title="Insert a clip"
                      onClick={(event) => {
                        event.stopPropagation()
                        const clip = unusedClip()
                        if (clip) edit(insertShot(shots, shots.length, clip, beats, trim.start, trim.end))
                      }}
                      className={`absolute top-1/2 right-1 z-[3] flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-[#00c884] text-[#04140c] shadow-[0_0_0_2px_rgba(0,0,0,0.45)] transition ${
                        isHover && !drag ? 'opacity-100' : 'pointer-events-none opacity-0'
                      }`}
                    >
                      <Plus size={12} aria-hidden />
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

          <span
            aria-hidden
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]"
            style={{ left: `${playProgress}%` }}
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
      <p className="px-0.5 text-[10px] text-white/35">
        Drag a clip to move it. Drag a cut to lengthen or shorten. Drop footage on a clip to replace it.
        {durations.length ? ` · ${round(durations.reduce((a, b) => a + b, 0))}s` : ''}
      </p>
    </div>
  )
}
