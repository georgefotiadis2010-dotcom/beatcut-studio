import { Check, ChevronLeft, ChevronRight, Images, RotateCcw, RotateCw, Trash2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { thumbUrl, type Clip } from '../api'
import { SPEEDS, shotSpeed, type ShotEdit } from '../shots'
import { formatTime } from '../trim'
import { FILTER_PRESETS, resolveVideoFilter, type ActiveVideoFilter } from '../web/filters'
import { Switch, rangeFillStyle } from './LookPanel'

type Props = {
  shot: ShotEdit
  index: number
  count: number
  clip: Clip | undefined
  /** Where the shot starts inside the section, in seconds. */
  at: number
  duration: number
  /** The filter this variation's look applies when the shot has none of its own. */
  lookFilter: ActiveVideoFilter
  onBeginEdit: () => void
  onPatch: (patch: Partial<ShotEdit>) => void
  onPrev: () => void
  onNext: () => void
  onSwap: () => void
  onReplace: () => void
  onRemove: () => void
  /** Shows the sticky Done pill; omitted where the host already has a close button. */
  onDone?: () => void
}

const FRAMES = [
  ['Left', 0],
  ['Center', 0.5],
  ['Right', 1],
] as const

function Label({ children }: { children: string }) {
  return <span className="block text-[9px] font-semibold tracking-[0.28em] text-white/55 uppercase">{children}</span>
}

const segment = (on: boolean) =>
  `min-w-0 flex-1 rounded-[6px] py-1.5 text-[8.5px] font-semibold tracking-[0.08em] tabular-nums uppercase transition-all ${
    on ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
  }`

/** Right studio panel for the selected timeline clip, styled to match the left Look panel. */
export default function ClipPanel({
  shot,
  index,
  count,
  clip,
  at,
  duration,
  lookFilter,
  onBeginEdit,
  onPatch,
  onPrev,
  onNext,
  onSwap,
  onReplace,
  onRemove,
  onDone,
}: Props) {
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    root.current?.animate(
      [
        { opacity: 0, transform: 'translateX(10px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
  }, [])

  const edit = (patch: Partial<ShotEdit>) => {
    onBeginEdit()
    onPatch(patch)
  }

  const speed = shotSpeed(shot)
  const panX = shot.pan_x ?? 0.5
  const ownFilter = shot.filter == null ? null : resolveVideoFilter(shot.filter)
  const shownFilter = ownFilter ?? lookFilter
  const shownPreset = FILTER_PRESETS.find((f) => f.id === shownFilter) ?? FILTER_PRESETS[0]
  const lookPreset = FILTER_PRESETS.find((f) => f.id === lookFilter) ?? FILTER_PRESETS[0]
  const landscape = clip ? clip.width / Math.max(1, clip.height) > 0.6 : true
  const edited = speed !== 1 || Boolean(shot.reverse || shot.freeze) || ownFilter !== null || shot.pan_x != null
  const thumb = thumbUrl(shot.clip)
  const position = `${panX * 100}% 50%`

  return (
    <div ref={root} className={`relative flex min-h-full flex-col gap-4 ${onDone ? 'pb-14' : ''}`}>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[9.5px] font-semibold tracking-[0.22em] text-white/45 uppercase">Clip</span>
          <button
            type="button"
            disabled={!edited}
            onClick={() => edit({ speed: 1, reverse: false, freeze: false, filter: undefined, pan_x: undefined })}
            className="inline-flex items-center gap-1 text-[9.5px] font-semibold tracking-[0.16em] text-white/50 uppercase transition hover:text-white disabled:opacity-30 disabled:hover:text-white/50"
          >
            <RotateCcw size={10} aria-hidden /> Reset
          </button>
        </div>

        <div className="flex items-center gap-2.5 rounded-2xl border border-white/[0.12] bg-[#0d0d0d] p-2.5">
          <span className="relative h-[54px] w-[31px] shrink-0 overflow-hidden rounded-lg border border-white/[0.08] bg-[#161618]">
            <img
              src={thumb}
              alt=""
              className="size-full object-cover"
              style={{ filter: shownPreset.css, objectPosition: position }}
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-semibold tracking-[0.02em] text-white uppercase tabular-nums">
              Shot {index + 1}
              <span className="text-white/35"> / {count}</span>
            </span>
            <span className="block truncate text-[10.5px] text-white/45">{clip?.name ?? 'Clip'}</span>
            <span className="block text-[10.5px] text-white/45 tabular-nums">
              {formatTime(at)} · {duration.toFixed(2)}s
            </span>
          </span>
          <span className="flex shrink-0 flex-col gap-1">
            <button
              type="button"
              aria-label="Previous clip"
              disabled={index === 0}
              onClick={onPrev}
              className="flex size-[22px] items-center justify-center rounded-full border border-white/[0.12] text-white/60 transition hover:border-white/30 hover:text-white disabled:opacity-30"
            >
              <ChevronLeft size={12} aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Next clip"
              disabled={index >= count - 1}
              onClick={onNext}
              className="flex size-[22px] items-center justify-center rounded-full border border-white/[0.12] text-white/60 transition hover:border-white/30 hover:text-white disabled:opacity-30"
            >
              <ChevronRight size={12} aria-hidden />
            </button>
          </span>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {(
            [
              { label: 'Swap', icon: RotateCw, onClick: onSwap, title: 'Replace with random footage from the mix', danger: false },
              { label: 'Replace', icon: Images, onClick: onReplace, title: 'Pick footage from your media', danger: false },
              { label: 'Remove', icon: Trash2, onClick: onRemove, title: 'Remove this clip; its neighbor fills the gap', danger: true },
            ] as const
          ).map(({ label, icon: Icon, onClick, title, danger }) => (
            <button
              key={label}
              type="button"
              title={title}
              disabled={danger && count < 2}
              onClick={onClick}
              className={`flex flex-col items-center gap-1 rounded-xl border border-white/[0.08] bg-[#1b1b1b] py-2 text-[8.5px] font-semibold tracking-[0.14em] uppercase transition disabled:opacity-30 ${
                danger
                  ? 'text-white/60 hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200'
                  : 'text-white/70 hover:border-white/[0.22] hover:text-white'
              }`}
            >
              <Icon size={13} aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="h-px bg-white/[0.07]" />

      <section>
        <div className="flex items-center justify-between">
          <Label>Speed</Label>
          <span className="text-[11px] font-medium leading-none text-white/90 tabular-nums">
            {shot.freeze ? 'frozen' : `${speed}×`}
          </span>
        </div>
        <div
          role="group"
          aria-label="Clip speed"
          className={`mt-2.5 flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px] transition-opacity ${
            shot.freeze ? 'pointer-events-none opacity-35' : ''
          }`}
        >
          {SPEEDS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={Math.abs(speed - value) < 0.01}
              disabled={Boolean(shot.freeze)}
              onClick={() => edit({ speed: value })}
              className={segment(Math.abs(speed - value) < 0.01)}
            >
              {value}×
            </button>
          ))}
        </div>

        <div className="mt-3.5 flex items-center justify-between">
          <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Reverse</span>
          <Switch label="Reverse" on={Boolean(shot.reverse)} onChange={() => edit({ reverse: !shot.reverse, freeze: false })} />
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Freeze frame</span>
          <Switch label="Freeze frame" on={Boolean(shot.freeze)} onChange={() => edit({ freeze: !shot.freeze, reverse: false })} />
        </div>
      </section>

      {landscape && (
        <section className="border-t border-white/[0.08] pt-4">
          <div className="flex items-center justify-between">
            <Label>Framing</Label>
            <span className="text-[11px] font-medium leading-none text-white/90 tabular-nums">{Math.round(panX * 100)}%</span>
          </div>
          <div role="group" aria-label="Clip framing" className="mt-2.5 flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px]">
            {FRAMES.map(([label, value]) => (
              <button
                key={label}
                type="button"
                aria-pressed={Math.abs(panX - value) < 0.01}
                onClick={() => edit({ pan_x: value })}
                className={segment(Math.abs(panX - value) < 0.01)}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="range"
            aria-label="Horizontal framing"
            min={0}
            max={1}
            step={0.01}
            value={panX}
            style={rangeFillStyle(panX, 0, 1)}
            onPointerDown={onBeginEdit}
            onChange={(e) => onPatch({ pan_x: Number(e.target.value) })}
            className="viryl-range mt-3 w-full cursor-pointer"
          />
        </section>
      )}

      <section className="border-t border-white/[0.08] pt-4">
        <div className="flex items-center justify-between">
          <Label>Filter</Label>
          <span className="text-[11px] font-medium leading-none text-white/90">
            {ownFilter === null ? `look${lookPreset.activeLabel ? ` · ${lookPreset.activeLabel}` : ''}` : shownPreset.activeLabel || 'original'}
          </span>
        </div>
        <div role="listbox" aria-label="Clip filter" className="mt-2.5 grid grid-cols-4 gap-1.5">
          {[{ id: null, label: 'Look', css: lookPreset.css }, ...FILTER_PRESETS].map((f) => {
            const active = ownFilter === f.id
            return (
              <button
                key={f.id ?? 'look'}
                type="button"
                role="option"
                aria-selected={active}
                title={f.id === null ? `Follow the look's filter (${lookPreset.label})` : f.label}
                onClick={() => edit({ filter: f.id ?? undefined })}
                className={`relative aspect-[9/14] overflow-hidden rounded-[8px] transition-all ${
                  active ? 'border-2 border-[#eeeef0]' : 'border border-white/[0.10] hover:border-white/[0.26]'
                }`}
              >
                <img
                  src={thumb}
                  alt=""
                  draggable={false}
                  className="absolute inset-0 size-full object-cover"
                  style={{ filter: f.css, objectPosition: position }}
                />
                <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                {f.id === null && (
                  <span className="absolute top-1 left-1 rounded-full bg-black/60 px-1 py-px text-[6.5px] font-semibold tracking-[0.1em] text-white/80 uppercase backdrop-blur-xs">
                    Auto
                  </span>
                )}
                <span className="absolute inset-x-0.5 bottom-1 text-center text-[7px] font-semibold leading-[1.05] tracking-[0.06em] text-white/95 uppercase">
                  {f.label}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {onDone && (
        <div className="pointer-events-none sticky bottom-0 -mx-4 -mb-4 mt-auto flex justify-center bg-gradient-to-t from-[#0a0a0c] via-[#0a0a0c]/85 to-transparent pt-7 pb-3">
          <button
            type="button"
            onClick={onDone}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/[0.18] bg-[#18181b]/95 px-4 py-2 text-[10px] font-semibold tracking-[0.16em] text-white/90 uppercase shadow-[0_12px_28px_rgba(0,0,0,0.85)] backdrop-blur-md transition hover:border-white/35 hover:text-white"
          >
            <Check size={12} aria-hidden /> Done
          </button>
        </div>
      )}
    </div>
  )
}
