import { Check, ChevronLeft, ChevronRight, Shuffle, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type {
  ActiveVideoFilter,
  CaptionStyle,
  DotsColorMode,
  MonitorScheme,
  PhosphorDensity,
  PhosphorMode,
  PhosphorScheme,
  Style,
  TransitionType,
  Variation,
} from '../api'
import captions from '../captions.json'
import { resolveLook } from '../web/captions'
import {
  DEFAULT_DOTS_COLOR,
  DEFAULT_DOTS_SIZE,
  DEFAULT_GODRAYS_INTENSITY,
  DEFAULT_MONITOR_SCHEME,
  DOTS_COLOR_MODES,
  FILTER_PRESETS,
  MONITOR_SCHEMES,
  PHOSPHOR_DENSITIES,
  PHOSPHOR_MODES,
  PHOSPHOR_SCHEMES,
  resolveVideoFilter,
} from '../web/filters'

const LOOKS = Object.entries(captions) as [
  CaptionStyle,
  (typeof captions)[CaptionStyle] & { defaultColor?: string; defaultInvert?: boolean; letterSpacing?: string; lower?: boolean },
][]

const INTENSITY_FILTERS = new Set<ActiveVideoFilter>([
  'teal',
  'golden',
  'midnight',
  'matte',
  'digicam',
  'vhs',
  'bw',
  'film',
  'phosphor',
])

export const VIRYL_SWATCHES = ['#ffffff', '#ff5fa2', '#5fd0ff', '#b9ff5f', '#ffd15f', '#c08bff']

const PRESET_HOOKS = [
  'pov: you just found your new favorite song',
  'wait for the drop on this one',
  'recorded this at 3am and couldn’t stop playing it',
  'don’t scroll until the chorus hits',
  'if you like late night drives, listen to this',
  'my friends told me not to release this yet',
  'tell me what this song makes you feel',
  'the part that gets stuck in your head',
  'you’re hearing this before everyone else',
  'turn your volume up for this second',
]

function Label({ children }: { children: string }) {
  return <span className="block text-[9px] font-semibold tracking-[0.28em] text-white/55 uppercase">{children}</span>
}

function Switch({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={on}
      onClick={onChange}
      className={`relative h-[15px] w-[28px] shrink-0 cursor-pointer rounded-full transition-colors ${
        on ? 'bg-white/60' : 'bg-white/[0.14]'
      }`}
    >
      <span
        className={`absolute top-[2.5px] size-[10px] rounded-full transition-all ${
          on ? 'left-[15px] bg-[#111]' : 'left-[2.5px] bg-white/45'
        }`}
      />
    </button>
  )
}

function rangeFillStyle(value: number, min: number, max: number): CSSProperties {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100))
  return { '--range-pct': `${pct}%` } as CSSProperties
}

const DEFAULT_FILM_INTENSITY = 1

/** Miniature firework/spark burst preview styled for each Viryl filter chip. */
function FilterThumbArt({ id }: { id: ActiveVideoFilter }) {
  const burst: CSSProperties = {
    background:
      'radial-gradient(circle at 56% 74%, rgba(255,214,158,0.62) 0%, rgba(196,120,56,0.28) 26%, rgba(30,22,16,0.08) 54%, transparent 74%), radial-gradient(circle at 42% 62%, rgba(255,240,215,0.28) 0%, transparent 45%)',
  }
  const sparks: CSSProperties = {
    backgroundImage:
      'radial-gradient(1.1px 1.1px at 34% 72%, rgba(255,232,196,0.92), transparent 100%), radial-gradient(1.3px 1.3px at 49% 60%, rgba(255,198,130,0.88), transparent 100%), radial-gradient(1.0px 1.0px at 66% 68%, rgba(255,235,205,0.85), transparent 100%), radial-gradient(1.2px 1.2px at 42% 48%, rgba(255,180,104,0.75), transparent 100%), radial-gradient(1.0px 1.0px at 72% 52%, rgba(255,214,160,0.72), transparent 100%), radial-gradient(1.1px 1.1px at 26% 58%, rgba(255,200,136,0.68), transparent 100%), radial-gradient(1.4px 1.4px at 56% 76%, rgba(255,244,226,0.95), transparent 100%), radial-gradient(1.0px 1.0px at 62% 82%, rgba(255,176,92,0.8), transparent 100%), radial-gradient(0.9px 0.9px at 40% 80%, rgba(255,220,170,0.75), transparent 100%)',
  }

  if (id === 'teal') {
    return (
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: 'linear-gradient(180deg, #047384 0%, #0b7f86 46%, #08423d 72%, #041f3d 100%)' }}
      >
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(ellipse 34% 20% at 62% 52%, rgba(214,150,118,0.9) 0%, rgba(169,117,90,0.4) 55%, transparent 100%)' }}
        />
      </div>
    )
  }

  if (id === 'golden') {
    return (
      <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, #5d7f86 0%, #c48a4a 52%, #3a2614 100%)' }}>
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(circle at 50% 46%, rgba(255,226,160,0.95) 0%, rgba(255,166,74,0.5) 26%, transparent 62%)' }}
        />
      </div>
    )
  }

  if (id === 'midnight') {
    return (
      <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, #1b2c4c 0%, #0c1426 58%, #03050d 100%)' }}>
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(circle at 64% 30%, rgba(206,224,255,0.85) 0%, rgba(110,150,230,0.3) 18%, transparent 44%)' }}
        />
      </div>
    )
  }

  if (id === 'matte') {
    return (
      <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, #b9c7c4 0%, #d8cdb8 48%, #7d8a72 78%, #3a3c35 100%)' }}>
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(ellipse 34% 20% at 50% 56%, rgba(232,196,170,0.85) 0%, transparent 100%)' }}
        />
      </div>
    )
  }

  if (id === 'digicam') {
    return (
      <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(180deg, #2f8dff 0%, #8fc8ff 40%, #3fa33a 72%, #0d1a0c 100%)' }}>
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(circle at 50% 54%, rgba(255,255,255,0.95) 0%, rgba(228,240,255,0.55) 16%, transparent 40%)' }}
        />
      </div>
    )
  }

  if (id === 'vhs') {
    return (
      <div aria-hidden className="absolute inset-0 bg-[#1a1420]">
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, #c9c9c9 0 14%, #c9c43a 14% 28%, #2fc4c4 28% 42%, #34c23a 42% 57%, #c234c2 57% 71%, #c2343a 71% 85%, #3438c2 85%)',
            filter: 'blur(0.6px) saturate(0.85)',
            opacity: 0.8,
          }}
        />
        <div
          className="absolute inset-0"
          style={{ backgroundImage: 'repeating-linear-gradient(180deg, rgba(0,0,0,0.35) 0 1px, transparent 1px 3px)' }}
        />
        <div className="absolute inset-x-0 bottom-[22%] h-[6%] bg-white/35 blur-[1px]" />
      </div>
    )
  }

  if (id === 'dots') {
    return (
      <div aria-hidden className="absolute inset-0 bg-[#070709]">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: 'radial-gradient(circle, rgba(242,242,246,0.92) 1.3px, transparent 1.55px)',
            backgroundSize: '4.2px 4.2px',
            WebkitMaskImage:
              'radial-gradient(ellipse 78% 68% at 48% 72%, #000 0%, rgba(0,0,0,0.65) 45%, rgba(0,0,0,0.14) 76%, transparent 96%)',
            maskImage:
              'radial-gradient(ellipse 78% 68% at 48% 72%, #000 0%, rgba(0,0,0,0.65) 45%, rgba(0,0,0,0.14) 76%, transparent 96%)',
          }}
        />
      </div>
    )
  }

  if (id === 'godrays') {
    return (
      <div aria-hidden className="absolute inset-0 bg-[#0b0a08]">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 52% 68%, rgba(255,232,192,0.85) 0%, rgba(206,166,118,0.42) 30%, rgba(92,84,66,0.22) 60%, rgba(16,15,12,0.9) 92%)',
            filter: 'blur(2px)',
          }}
        />
        <div className="absolute inset-0 opacity-65" style={sparks} />
      </div>
    )
  }

  if (id === 'monitor') {
    return (
      <div aria-hidden className="absolute inset-0 bg-[#0b0d12]">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 92% 72% at 50% 62%, rgba(179,198,253,0.72) 0%, rgba(64,104,178,0.48) 44%, rgba(18,24,38,0.92) 86%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(11,13,18,0.82) 1px, transparent 1px), linear-gradient(to bottom, rgba(11,13,18,0.78) 1px, transparent 1px)',
            backgroundSize: '3px 5px',
          }}
        />
      </div>
    )
  }

  if (id === 'bw') {
    return (
      <div aria-hidden className="absolute inset-0 bg-[#09090b]" style={{ filter: 'grayscale(1) contrast(1.35)' }}>
        <div className="absolute inset-0" style={burst} />
        <div className="absolute inset-0" style={sparks} />
      </div>
    )
  }

  if (id === 'film') {
    return (
      <div aria-hidden className="absolute inset-0 bg-[#021b2c]">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 52% 28%, rgba(6,148,156,0.72) 0%, rgba(12,112,124,0.34) 36%, rgba(2,28,58,0.88) 78%), radial-gradient(circle at 58% 72%, rgba(212,222,216,0.28) 0%, rgba(140,164,97,0.18) 32%, transparent 66%)',
          }}
        />
        <div className="absolute inset-0 opacity-75" style={sparks} />
      </div>
    )
  }

  if (id === 'phosphor') {
    return (
      <div aria-hidden className="absolute inset-0 bg-[#031006]">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: 'radial-gradient(circle, rgba(82,255,122,0.9) 1.25px, transparent 1.65px)',
            backgroundSize: '4.4px 4.4px',
            WebkitMaskImage:
              'radial-gradient(ellipse 80% 70% at 50% 70%, #000 0%, rgba(0,0,0,0.58) 48%, rgba(0,0,0,0.12) 80%, transparent 98%)',
            maskImage:
              'radial-gradient(ellipse 80% 70% at 50% 70%, #000 0%, rgba(0,0,0,0.58) 48%, rgba(0,0,0,0.12) 80%, transparent 98%)',
          }}
        />
      </div>
    )
  }

  return (
    <div aria-hidden className="absolute inset-0 bg-[#09090b]">
      <div className="absolute inset-0" style={burst} />
      <div className="absolute inset-0" style={sparks} />
    </div>
  )
}

type Props = {
  style: Style
  variation: Variation
  onStyle: (style: Style) => void
  onPatch: (changes: Partial<Variation>) => void
  onAutoDirect?: () => void
}

const TRANSITIONS: readonly [TransitionType, string][] = [
  ['none', 'Off'],
  ['flash', 'Flash'],
  ['zoom', 'Zoom'],
  ['glitch', 'Glitch'],
  ['dip', 'Dip'],
]

/** Left studio panel matching the real Viryl Studio recording controls. */
export default function LookPanel({ style, variation, onStyle, onPatch, onAutoDirect }: Props) {
  const [spin, setSpin] = useState(0)
  const [autoFlash, setAutoFlash] = useState(false)
  const autoTimerRef = useRef<number | null>(null)
  const carouselRef = useRef<HTMLDivElement | null>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(true)

  useEffect(() => () => {
    if (autoTimerRef.current !== null) window.clearTimeout(autoTimerRef.current)
  }, [])

  const transition: TransitionType = style.transition ?? 'none'
  const seamlessLoop = style.seamless_loop ?? false
  const speedRamp = style.speed_ramp ?? false
  const autoColorMatch = style.auto_color_match ?? false
  const isAutoDirected = seamlessLoop && speedRamp && autoColorMatch && transition !== 'none'

  const mode = variation.show ?? style.show
  const bars = variation.bars ?? style.bars
  const barMode = variation.bar_mode ?? style.bar_mode ?? 'cinematic'
  const activeFilter = resolveVideoFilter(variation.filter ?? style.video_filter)
  const activePreset = FILTER_PRESETS.find((f) => f.id === activeFilter) ?? FILTER_PRESETS[0]
  const dotsSize = variation.dots_size ?? style.dots_size ?? DEFAULT_DOTS_SIZE
  const dotsColor: DotsColorMode = variation.dots_color ?? style.dots_color ?? DEFAULT_DOTS_COLOR
  const monitorScheme: MonitorScheme = variation.monitor_scheme ?? style.monitor_scheme ?? DEFAULT_MONITOR_SCHEME
  const activePhosphor: PhosphorScheme = variation.phosphor_scheme ?? style.phosphor_scheme ?? 'green'
  const activePhosphorMode: PhosphorMode = variation.phosphor_mode ?? style.phosphor_mode ?? 'dot'
  const activePhosphorDensity: PhosphorDensity = variation.phosphor_density ?? style.phosphor_density ?? 'med'
  const defaultIntensity =
    activeFilter === 'godrays'
      ? DEFAULT_GODRAYS_INTENSITY
      : activeFilter === 'film'
        ? DEFAULT_FILM_INTENSITY
        : 1
  const filterIntensity = variation.filter_intensity ?? style.filter_intensity ?? defaultIntensity
  const intensityMin = activeFilter === 'film' ? 0 : 0.15
  const invert = variation.invert ?? style.invert ?? false
  const activeLook = resolveLook(variation.look)
  const color = variation.color ?? style.text_color ?? '#ffffff'
  const scale = style.lyric_scale ?? 1
  const showHook = mode === 'hook' || mode === 'both'

  const set = (changes: Partial<Style>) => onStyle({ ...style, ...changes })

  function syncCarouselScroll() {
    const el = carouselRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 4)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
  }

  useEffect(() => {
    syncCarouselScroll()
    const el = carouselRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(syncCarouselScroll)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  function scrollCarousel(dir: -1 | 1) {
    carouselRef.current?.scrollBy({ left: dir * 140, behavior: 'smooth' })
  }

  function selectFilter(id: ActiveVideoFilter) {
    if (id === activeFilter) return
    const nextIntensity =
      id === 'godrays'
        ? DEFAULT_GODRAYS_INTENSITY
        : id === 'film'
          ? DEFAULT_FILM_INTENSITY
          : activeFilter === 'godrays' || activeFilter === 'film'
            ? 1
            : filterIntensity
    const patch: Partial<Variation> = { filter: id }
    const stylePatch: Partial<Style> = { video_filter: id }
    if (id === 'godrays' || activeFilter === 'godrays' || id === 'film' || activeFilter === 'film') {
      patch.filter_intensity = nextIntensity
      stylePatch.filter_intensity = nextIntensity
    }
    onPatch(patch)
    set(stylePatch)
  }

  function selectLook(nextId: CaptionStyle) {
    const nextCfg = captions[nextId] as { defaultColor?: string; defaultInvert?: boolean }
    const prevCfg = captions[activeLook] as { defaultColor?: string; defaultInvert?: boolean }
    const patch: Partial<Variation> = { look: nextId }

    if (nextCfg.defaultColor) patch.color = nextCfg.defaultColor
    else if (prevCfg.defaultColor) patch.color = '#ffffff'

    if (nextCfg.defaultInvert) patch.invert = true
    else if (prevCfg.defaultInvert) patch.invert = false

    onPatch(patch)

    const nextLooks = style.caption_styles.includes(nextId)
      ? style.caption_styles
      : [nextId, ...style.caption_styles.slice(0, 5)]
    if (nextLooks !== style.caption_styles) set({ caption_styles: nextLooks })
  }

  function shuffleHook() {
    const choices = PRESET_HOOKS.filter((h) => h !== variation.hook.trim())
    const pick = choices[Math.floor(Math.random() * choices.length)] ?? PRESET_HOOKS[0]
    onPatch({ hook: pick })
    setSpin((n) => n + 1)
  }

  return (
    <div className="space-y-4">
      {/* Viryl FILTER Thumbnail Carousel + Contextual Sub-Controls */}
      <section>
        <div className="flex items-center justify-between">
          <Label>Filter</Label>
          {activePreset.activeLabel && (
            <span className="text-[11px] font-medium leading-none text-white/90">{activePreset.activeLabel}</span>
          )}
        </div>

        <div className="relative mt-2.5">
          <div
            ref={carouselRef}
            onScroll={syncCarouselScroll}
            role="listbox"
            aria-label="Video filter"
            className="scrollbar-hide flex gap-1.5 overflow-x-auto scroll-smooth py-0.5"
          >
            {FILTER_PRESETS.map((f) => {
              const active = activeFilter === f.id
              return (
                <button
                  key={f.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => selectFilter(f.id)}
                  className={`relative h-[70px] w-[41px] shrink-0 cursor-pointer overflow-hidden rounded-[8px] transition-all ${
                    active
                      ? 'border-2 border-[#eeeef0]'
                      : 'border border-white/[0.10] hover:border-white/[0.26]'
                  }`}
                >
                  <FilterThumbArt id={f.id} />
                  <span
                    aria-hidden
                    className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent"
                  />
                  <span className="absolute inset-x-0.5 bottom-1 text-center text-[7px] font-semibold leading-[1.05] tracking-[0.06em] text-white/95 uppercase">
                    {f.label}
                  </span>
                </button>
              )
            })}
          </div>

          {canScrollLeft && (
            <button
              type="button"
              onClick={() => scrollCarousel(-1)}
              aria-label="Scroll filters left"
              className="absolute top-1/2 left-0 flex size-[26px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/[0.18] bg-[#141416]/90 text-white/85 shadow-lg backdrop-blur-sm transition-colors hover:border-white/35 hover:bg-[#1f1f24] hover:text-white"
            >
              <ChevronLeft size={13} strokeWidth={2.2} aria-hidden />
            </button>
          )}
          {canScrollRight && (
            <button
              type="button"
              onClick={() => scrollCarousel(1)}
              aria-label="Scroll filters right"
              className="absolute top-1/2 right-0 flex size-[26px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/[0.18] bg-[#141416]/90 text-white/85 shadow-lg backdrop-blur-sm transition-colors hover:border-white/35 hover:bg-[#1f1f24] hover:text-white"
            >
              <ChevronRight size={13} strokeWidth={2.2} aria-hidden />
            </button>
          )}
        </div>

        {/* Contextual sub-controls card — hidden on ORIGINAL */}
        {activeFilter !== 'none' && (
          <div className="mt-2.5 space-y-2.5 rounded-xl border border-white/[0.08] bg-[#0f0f0f] px-3 py-2.5">
            {activeFilter === 'dots' && (
              <>
                <div className="flex items-center gap-3">
                  <label
                    htmlFor="dots-size"
                    className="w-[38px] shrink-0 text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase"
                  >
                    Size
                  </label>
                  <input
                    id="dots-size"
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={dotsSize}
                    style={rangeFillStyle(dotsSize, 0, 1)}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      onPatch({ dots_size: v })
                      set({ dots_size: v })
                    }}
                    className="viryl-range flex-1 cursor-pointer"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-[38px] shrink-0 text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
                    Dots
                  </span>
                  <div
                    role="group"
                    aria-label="Dots color mode"
                    className="flex flex-1 rounded-lg border border-white/[0.08] bg-[#0a0a0b] p-[2px]"
                  >
                    {DOTS_COLOR_MODES.map((m) => {
                      const active = dotsColor === m.id
                      return (
                        <button
                          key={m.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            onPatch({ dots_color: m.id })
                            set({ dots_color: m.id })
                          }}
                          className={`flex-1 rounded-[6px] py-1 text-[9px] font-semibold tracking-[0.12em] uppercase transition-all ${
                            active ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                          }`}
                        >
                          {m.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </>
            )}

            {activeFilter === 'godrays' && (
              <div className="flex items-center gap-2.5">
                <label
                  htmlFor="filter-intensity"
                  className="shrink-0 whitespace-nowrap text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase"
                >
                  Intensity
                </label>
                <input
                  id="filter-intensity"
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={filterIntensity}
                  style={rangeFillStyle(filterIntensity, 0.1, 1)}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    onPatch({ filter_intensity: v })
                    set({ filter_intensity: v })
                  }}
                  className="viryl-range min-w-0 flex-1 cursor-pointer"
                />
              </div>
            )}

            {activeFilter === 'monitor' && (
              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
                  Color
                </span>
                <div className="flex items-center gap-2">
                  {MONITOR_SCHEMES.map((s) => {
                    const active = monitorScheme === s.id
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-label={`Monitor ${s.label}`}
                        title={s.label}
                        aria-pressed={active}
                        onClick={() => {
                          onPatch({ monitor_scheme: s.id })
                          set({ monitor_scheme: s.id })
                        }}
                        className={`size-[14px] cursor-pointer rounded-full transition-transform ${
                          active
                            ? 'scale-110 ring-[1.5px] ring-white ring-offset-[2px] ring-offset-[#0f0f0f]'
                            : 'border border-white/15 hover:scale-110'
                        }`}
                        style={{ background: s.color }}
                      />
                    )
                  })}
                </div>
              </div>
            )}

            {activeFilter === 'phosphor' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Mode</span>
                  <div
                    role="group"
                    aria-label="Phosphor mode"
                    className="flex w-[136px] rounded-lg border border-white/[0.08] bg-[#0a0a0b] p-[2px]"
                  >
                    {PHOSPHOR_MODES.map((m) => {
                      const active = activePhosphorMode === m.id
                      return (
                        <button
                          key={m.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            onPatch({ phosphor_mode: m.id })
                            set({ phosphor_mode: m.id })
                          }}
                          className={`min-w-0 flex-1 rounded-[5px] py-1 text-[8.5px] font-semibold tracking-[0.1em] uppercase transition-all ${
                            active ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                          }`}
                        >
                          {m.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Grid</span>
                  <div
                    role="group"
                    aria-label="Phosphor grid density"
                    className="flex w-[136px] rounded-lg border border-white/[0.08] bg-[#0a0a0b] p-[2px]"
                  >
                    {PHOSPHOR_DENSITIES.map((d) => {
                      const active = activePhosphorDensity === d.id
                      return (
                        <button
                          key={d.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            onPatch({ phosphor_density: d.id })
                            set({ phosphor_density: d.id })
                          }}
                          className={`min-w-0 flex-1 rounded-[5px] py-1 text-[8.5px] font-semibold tracking-[0.1em] uppercase transition-all ${
                            active ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                          }`}
                        >
                          {d.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Color</span>
                  <div className="flex items-center gap-2">
                    {PHOSPHOR_SCHEMES.map((s) => {
                      const active = activePhosphor === s.id
                      return (
                        <button
                          key={s.id}
                          type="button"
                          aria-label={`Phosphor ${s.label}`}
                          title={s.label}
                          aria-pressed={active}
                          onClick={() => {
                            onPatch({ phosphor_scheme: s.id })
                            set({ phosphor_scheme: s.id })
                          }}
                          className={`size-[14px] cursor-pointer rounded-full transition-transform ${
                            active
                              ? 'scale-110 ring-[1.5px] ring-white ring-offset-[2px] ring-offset-[#0f0f0f]'
                              : 'border border-white/15 hover:scale-110'
                          }`}
                          style={{
                            background: s.color,
                            ...(active ? { boxShadow: `0 0 10px -1px ${s.color}` } : {}),
                          }}
                        />
                      )
                    })}
                  </div>
                </div>
              </>
            )}

            {INTENSITY_FILTERS.has(activeFilter) && (
              <div className="flex items-center gap-2.5">
                <label
                  htmlFor="filter-intensity"
                  className="shrink-0 whitespace-nowrap text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase"
                >
                  Intensity
                </label>
                <input
                  id="filter-intensity"
                  type="range"
                  min={intensityMin}
                  max={1}
                  step={0.05}
                  value={filterIntensity}
                  style={rangeFillStyle(filterIntensity, intensityMin, 1)}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    onPatch({ filter_intensity: v })
                    set({ filter_intensity: v })
                  }}
                  className="viryl-range min-w-0 flex-1 cursor-pointer"
                />
                <span className="w-[28px] shrink-0 text-right text-[9px] tabular-nums text-white/60">
                  {Math.round(filterIntensity * 100)}%
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Mode + Hook + Cinematic Bars */}
      <section className="border-t border-white/[0.08] pt-4">
        <Label>Lyrics</Label>
        <div
          role="group"
          aria-label="Text mode"
          className="mt-2.5 flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px]"
        >
          {(['lyrics', 'hook', 'both', 'none'] as const).map((val) => {
            const active = mode === val
            const text = val === 'none' ? 'off' : val
            return (
              <button
                key={val}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  const nextBars = val === 'both' ? true : bars
                  onPatch({ show: val, bars: nextBars })
                  set({ show: val, bars: nextBars })
                }}
                className={`flex-1 rounded-[6px] px-1.5 py-1.5 text-[9px] font-semibold tracking-[0.14em] uppercase transition-all ${
                  active ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                }`}
              >
                {text}
              </button>
            )
          })}
        </div>

        {showHook && (
          <>
            <div className="relative mt-2.5 rounded-xl border border-white/[0.10] bg-white/[0.02]">
              <textarea
                value={variation.hook}
                onChange={(e) => onPatch({ hook: e.target.value.slice(0, 120) })}
                rows={2}
                spellCheck={false}
                placeholder="Write your opening hook…"
                aria-label="Hook text"
                className="block w-full resize-none bg-transparent py-2 pr-9 pl-3 text-[11px] leading-snug text-white/75 outline-none placeholder:text-white/25 [@media(pointer:coarse)]:text-[16px]"
              />
              <button
                type="button"
                onClick={shuffleHook}
                aria-label="Try a preset hook"
                title="Random hook"
                className="absolute top-0 right-0 rounded-tr-xl rounded-bl-xl border-b border-l border-white/[0.07] bg-white/[0.03] px-2.5 py-2 text-white/45 transition-colors hover:bg-white/[0.08] hover:text-white/90"
              >
                <span className="block size-[13px] overflow-hidden">
                  <Shuffle
                    key={spin}
                    size={13}
                    strokeWidth={2}
                    className={spin > 0 ? 'viryl-shuffle-in' : ''}
                    aria-hidden
                  />
                </span>
              </button>
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
                <span>Hide after</span>
                <span className="tabular-nums text-white/60">
                  {style.hook_duration && style.hook_duration > 0 ? `${style.hook_duration.toFixed(style.hook_duration % 1 === 0 ? 0 : 1)}s` : 'Full'}
                </span>
              </div>
              <div
                role="group"
                aria-label="Hide hook after"
                className="mt-1.5 flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px]"
              >
                {([
                  [0, 'Full'],
                  [2, '2s'],
                  [3, '3s'],
                  [5, '5s'],
                  [8, '8s'],
                ] as const).map(([val, label]) => {
                  const cur = style.hook_duration ?? 0
                  const active = Math.abs(cur - val) < 0.01
                  return (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={active}
                      onClick={() => set({ hook_duration: val })}
                      className={`min-w-0 flex-1 rounded-[6px] px-0.5 py-1 text-[8.5px] font-semibold tracking-[0.06em] whitespace-nowrap uppercase transition-all ${
                        active ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                      }`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
              {(style.hook_duration ?? 0) > 0 && (
                <input
                  type="range"
                  aria-label="Hook duration in seconds"
                  min={1}
                  max={15}
                  step={0.5}
                  value={style.hook_duration ?? 3}
                  style={rangeFillStyle(style.hook_duration ?? 3, 1, 15)}
                  onChange={(e) => set({ hook_duration: Number(e.target.value) })}
                  className="viryl-range mt-2 w-full cursor-pointer"
                />
              )}
            </div>
          </>
        )}

        <div className="mt-3.5 flex items-center justify-between">
          <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Cinematic bars</span>
          <Switch
            label="Cinematic bars"
            on={bars}
            onChange={() => {
              onPatch({ bars: !bars })
              set({ bars: !bars })
            }}
          />
        </div>
        {bars && (
          <div
            role="group"
            aria-label="Letterbox ratio"
            className="mt-2 flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px]"
          >
            {([
              ['cinematic', '16:9 Frame'],
              ['subtle', 'Subtle'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={barMode === val}
                onClick={() => {
                  onPatch({ bar_mode: val })
                  set({ bar_mode: val })
                }}
                className={`flex-1 rounded-[6px] py-1 text-[9px] font-semibold tracking-[0.12em] uppercase transition-all ${
                  barMode === val ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {mode === 'hook' && (
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Hook pos</span>
            <div className="flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px]">
              {([
                ['top', 'Top'],
                ['upper-mid', 'Upper'],
                ['center', 'Mid'],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={style.hook_position === val}
                  onClick={() => set({ hook_position: val })}
                  className={`rounded-[5px] px-2 py-1 text-[8.5px] font-semibold tracking-[0.1em] uppercase transition-all ${
                    style.hook_position === val ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 13 Text Styles */}
      <section className="border-t border-white/[0.08] pt-4">
        <Label>Text</Label>
        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          {LOOKS.map(([id, cfg]) => {
            const selected = activeLook === id
            const spanStyle: CSSProperties = {
              whiteSpace: 'nowrap',
              ...(id === 'blur' ? { filter: 'blur(0.7px)' } : {}),
              ...(id === 'ink' ? { filter: 'url(#la2-ink-chip)', padding: '2px 8px' } : {}),
              ...(id === 'hollow'
                ? { WebkitTextFillColor: 'transparent', WebkitTextStroke: '1px currentColor' }
                : {}),
            }
            return (
              <button
                key={id}
                type="button"
                aria-pressed={selected}
                onClick={() => selectLook(id)}
                className={`viryl-style-block flex h-[36px] shrink-0 items-center justify-center overflow-hidden rounded-lg px-2 transition-all ${
                  selected ? 'viryl-style-block-selected' : 'viryl-style-block-default'
                }`}
                style={{
                  fontFamily: `"${cfg.cssFont}", sans-serif`,
                  fontWeight: cfg.weight,
                  fontStyle: cfg.italic ? 'italic' : 'normal',
                  fontSize: id === 'bold' ? 16 : id === 'ink' || id === 'edgy' ? 15 : 12.5,
                  letterSpacing: cfg.letterSpacing,
                  textTransform: cfg.upper ? 'uppercase' : cfg.lower ? 'lowercase' : undefined,
                }}
              >
                <span style={spanStyle}>{cfg.label}</span>
              </button>
            )
          })}
        </div>

        {/* Color swatches */}
        <div className="mt-4 flex items-center justify-between">
          <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Color</span>
          <div className="flex items-center gap-2">
            {VIRYL_SWATCHES.map((hex) => {
              const active = color.toLowerCase() === hex.toLowerCase() && !invert
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Text color ${hex}`}
                  aria-pressed={active}
                  onClick={() => {
                    onPatch({ color: hex, invert: false })
                    set({ text_color: hex, invert: false })
                  }}
                  className={`size-[18px] rounded-full border transition-all ${
                    active ? 'scale-110 border-white' : 'border-white/15 hover:scale-105'
                  }`}
                  style={{ background: hex }}
                />
              )
            })}
          </div>
        </div>

        {/* Invert (difference blend mode) */}
        <div className="mt-3 flex items-center justify-between">
          <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Invert</span>
          <Switch
            label="Invert text color"
            on={invert}
            onChange={() => {
              onPatch({ invert: !invert })
              set({ invert: !invert })
            }}
          />
        </div>

        {/* Subtle Text Shadow */}
        <div className="mt-3 flex items-center justify-between">
          <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Shadow</span>
          <Switch
            label="Subtle text shadow"
            on={Boolean(style.text_shadow)}
            onChange={() =>
              set({
                text_shadow: !style.text_shadow,
                text_shadow_amount: style.text_shadow_amount ?? 0.35,
              })
            }
          />
        </div>
        {style.text_shadow && (
          <div className="mt-2.5">
            <div className="flex items-center justify-between text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
              <label htmlFor="text-shadow-amount">Amount</label>
              <span className="tabular-nums text-white/60">
                {Math.round((style.text_shadow_amount ?? 0.35) * 100)}%
              </span>
            </div>
            <input
              id="text-shadow-amount"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={style.text_shadow_amount ?? 0.35}
              style={rangeFillStyle(style.text_shadow_amount ?? 0.35, 0, 1)}
              onChange={(e) => set({ text_shadow_amount: Number(e.target.value) })}
              className="viryl-range mt-2 w-full cursor-pointer"
            />
          </div>
        )}

        {/* Lyrics Position (Top / Center / Bottom) */}
        {(mode === 'lyrics' || mode === 'both') && (
          <div className="mt-3.5 flex items-center justify-between gap-2">
            <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Position</span>
            <div
              role="group"
              aria-label="Lyrics position"
              className="flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px]"
            >
              {([
                ['top', 'Top'],
                ['center', 'Center'],
                ['bottom', 'Bottom'],
              ] as const).map(([val, label]) => {
                const active = (style.lyric_position ?? 'center') === val
                return (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={active}
                    onClick={() => set({ lyric_position: val })}
                    className={`rounded-[5px] px-2 py-1 text-[8.5px] font-semibold tracking-[0.08em] uppercase transition-all ${
                      active ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Size Slider */}
        <div className="mt-3.5">
          <div className="flex items-center justify-between text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
            <label htmlFor="text-scale">Size</label>
            <span className="tabular-nums text-white/60">{Math.round(scale * 100)}%</span>
          </div>
          <input
            id="text-scale"
            type="range"
            min={0.65}
            max={1.45}
            step={0.05}
            value={scale}
            style={rangeFillStyle(scale, 0.65, 1.45)}
            onChange={(e) => set({ lyric_scale: Number(e.target.value) })}
            className="viryl-range mt-2 w-full cursor-pointer"
          />
        </div>
      </section>

      {/* Cut Pacing */}
      <section className="border-t border-white/[0.08] pt-4">
        <div className="flex items-center justify-between">
          <Label>Pacing</Label>
          <span className="text-[9px] tracking-[0.12em] text-white/35 uppercase">beats/cut</span>
        </div>
        <div
          role="group"
          aria-label="Cut every"
          className="mt-2 flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px]"
        >
          {([
            ['0.5', '½'],
            ['1', '1'],
            ['2', '2'],
            ['4', 'Bar'],
            ['dynamic', 'Auto'],
          ] as const).map(([val, text]) => {
            const active = style.cut_density === val
            return (
              <button
                key={val}
                type="button"
                aria-pressed={active}
                onClick={() => set({ cut_density: val })}
                className={`min-w-0 flex-1 rounded-[6px] px-0.5 py-1.5 text-[9px] font-semibold tracking-[0.06em] whitespace-nowrap uppercase transition-all ${
                  active ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                }`}
              >
                {text}
              </button>
            )
          })}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Beat zoom</span>
          <Switch label="Beat zoom" on={style.beat_zoom} onChange={() => set({ beat_zoom: !style.beat_zoom })} />
        </div>
      </section>

      {/* Automate: Auto-Direct, Transitions, Loop, Speed Ramp & Color Match */}
      <section className="border-t border-white/[0.08] pt-4">
        <div className="flex items-center justify-between">
          <Label>Automate</Label>
          {isAutoDirected && (
            <span className="inline-flex items-center gap-1 text-[8.5px] font-semibold tracking-[0.12em] text-[#00c884] uppercase">
              <Check size={10} strokeWidth={2.5} aria-hidden />
              Active
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={!onAutoDirect}
          onClick={() => {
            onAutoDirect?.()
            setAutoFlash(true)
            if (autoTimerRef.current !== null) window.clearTimeout(autoTimerRef.current)
            autoTimerRef.current = window.setTimeout(() => setAutoFlash(false), 2200)
          }}
          className={`mt-2.5 flex h-[30px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border text-[9.5px] font-semibold tracking-[0.14em] uppercase transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
            autoFlash || isAutoDirected
              ? 'border-[#00c884]/40 bg-[#00c884]/[0.10] text-[#00c884]'
              : 'border-white/[0.12] bg-[#0f0f0f] text-white/85 hover:border-white/[0.24] hover:bg-[#19191b] hover:text-white'
          }`}
        >
          {autoFlash ? (
            <>
              <Check size={12} strokeWidth={2.4} aria-hidden />
              Auto-Directed
            </>
          ) : (
            <>
              <Sparkles size={11} strokeWidth={2} aria-hidden />
              Auto-Direct
            </>
          )}
        </button>

        <div className="mt-3.5">
          <span className="block text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Transition</span>
          <div
            role="group"
            aria-label="Shot transition"
            className="mt-2 flex rounded-lg border border-white/[0.08] bg-[#0f0f0f] p-[2px]"
          >
            {TRANSITIONS.map(([val, text]) => {
              const active = transition === val
              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={active}
                  onClick={() => set({ transition: val })}
                  className={`min-w-0 flex-1 rounded-[6px] px-0.5 py-1.5 text-[8px] font-semibold tracking-[0.04em] whitespace-nowrap uppercase transition-all ${
                    active ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/70'
                  }`}
                >
                  {text}
                </button>
              )
            })}
          </div>
        </div>

        <div className="mt-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Seamless loop</span>
            <Switch
              label="Seamless loop"
              on={seamlessLoop}
              onChange={() => set({ seamless_loop: !seamlessLoop })}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Drop speed ramp</span>
            <Switch
              label="Drop speed ramp"
              on={speedRamp}
              onChange={() => set({ speed_ramp: !speedRamp })}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Auto color match</span>
            <Switch
              label="Auto color match"
              on={autoColorMatch}
              onChange={() => set({ auto_color_match: !autoColorMatch })}
            />
          </div>
        </div>
      </section>
    </div>
  )
}
