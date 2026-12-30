import { Check, ChevronDown, ChevronLeft, ChevronRight, Shuffle, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type {
  ActiveVideoFilter,
  CaptionStyle,
  DotsColorMode,
  FlashMode,
  MonitorScheme,
  PhosphorDensity,
  PhosphorMode,
  PhosphorScheme,
  Style,
  TransitionType,
  Variation,
  VideoFilter,
} from '../api'
import captions from '../captions.json'
import { resolveLook } from '../web/captions'
import {
  DEFAULT_DOTS_COLOR,
  DEFAULT_DOTS_SIZE,
  DEFAULT_FLASH_GLOW,
  DEFAULT_FLASH_MODE,
  DEFAULT_GODRAYS_INTENSITY,
  DEFAULT_MONITOR_SCHEME,
  DOTS_COLOR_MODES,
  FILTER_PRESETS,
  FLASH_MODES,
  MONITOR_SCHEMES,
  PHOSPHOR_DENSITIES,
  PHOSPHOR_MODES,
  PHOSPHOR_SCHEMES,
  resolveVideoFilter,
} from '../web/filters'

const LOOKS = Object.entries(captions) as [
  CaptionStyle,
  (typeof captions)[CaptionStyle] & {
    defaultColor?: string
    defaultInvert?: boolean
    letterSpacing?: string
    lower?: boolean
  },
][]

const INTENSITY_FILTERS = new Set<ActiveVideoFilter>([
  'teal',
  'golden',
  'midnight',
  'matte',
  'digicam',
  'vhs',
  'godrays',
  'bw',
  'flash',
  'film',
  'phosphor',
])

const TRANSITIONS: readonly [TransitionType, string][] = [
  ['none', 'Off'],
  ['flash', 'Flash'],
  ['zoom', 'Zoom'],
  ['glitch', 'Glitch'],
  ['dip', 'Dip'],
]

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

export function rangeFillStyle(value: number, min: number, max: number): CSSProperties {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100))
  return { '--range-pct': `${pct}%` } as CSSProperties
}

function ScopeTag({ label }: { label: string }) {
  return (
    <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1 py-[1px] text-[7.5px] font-semibold tracking-[0.08em] text-white/35 uppercase">
      {label}
    </span>
  )
}

export function Switch({
  id,
  on,
  onChange,
  label,
}: {
  id?: string
  on: boolean
  onChange: () => void
  label: string
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={on}
      onClick={onChange}
      className={`relative h-[15px] w-[28px] shrink-0 cursor-pointer rounded-full transition-colors ${
        on ? 'bg-[#00c884]/80' : 'bg-white/[0.14]'
      }`}
    >
      <span
        className={`absolute top-[2.5px] size-[10px] rounded-full transition-all ${
          on ? 'left-[15px] bg-[#06140e]' : 'left-[2.5px] bg-white/50'
        }`}
      />
    </button>
  )
}

function SwitchRow({
  label,
  on,
  onChange,
  scope,
}: {
  label: string
  on: boolean
  onChange: () => void
  scope?: string
}) {
  return (
    <div
      onClick={onChange}
      className="group flex cursor-pointer items-center justify-between gap-2 select-none"
    >
      <span className="flex min-w-0 items-center gap-1.5 text-[9px] font-semibold tracking-[0.14em] text-white/50 uppercase transition-colors group-hover:text-white/75">
        <span className="truncate">{label}</span>
        {scope && <ScopeTag label={scope} />}
      </span>
      <div onClick={(e) => e.stopPropagation()} className="flex items-center">
        <Switch label={label} on={on} onChange={onChange} />
      </div>
    </div>
  )
}

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  compact = false,
  className = '',
  bgClass = 'bg-[#0f0f0f]',
}: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (val: T) => void
  compact?: boolean
  className?: string
  bgClass?: string
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex rounded-lg border border-white/[0.08] p-[2px] ${bgClass} ${className}`}
    >
      {options.map(([val, text]) => {
        const active = value === val
        return (
          <button
            key={String(val)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(val)}
            className={`min-w-0 flex-1 cursor-pointer rounded-[6px] px-0.5 font-semibold whitespace-nowrap uppercase transition-all ${
              compact ? 'py-1.5 text-[8.5px] tracking-[0.04em]' : 'py-1.5 text-[9px] tracking-[0.1em]'
            } ${active ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/75'}`}
          >
            {text}
          </button>
        )
      })}
    </div>
  )
}

function SliderRow({
  id,
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  format = (v) => `${Math.round(v * 100)}%`,
  onChange,
  scope,
  inline = false,
}: {
  id: string
  label: string
  value: number
  min: number
  max: number
  step: number
  defaultValue: number
  format?: (value: number) => string
  onChange: (value: number) => void
  scope?: string
  inline?: boolean
}) {
  const clamped = Math.max(min, Math.min(max, value))
  const reset = () => {
    if (Math.abs(value - defaultValue) > 1e-4) onChange(defaultValue)
  }

  if (inline) {
    return (
      <div className="flex items-center gap-2.5">
        <label
          htmlFor={id}
          onDoubleClick={reset}
          title="Double-click to reset"
          className="shrink-0 cursor-default text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase select-none"
        >
          {label}
        </label>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={clamped}
          style={rangeFillStyle(clamped, min, max)}
          title="Double-click to reset"
          onDoubleClick={reset}
          onChange={(e) => onChange(Number(e.target.value))}
          className="viryl-range min-w-0 flex-1 cursor-pointer"
        />
        <span className="w-[30px] shrink-0 text-right text-[9px] tabular-nums text-white/60">
          {format(clamped)}
        </span>
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
        <label
          htmlFor={id}
          onDoubleClick={reset}
          title="Double-click to reset"
          className="flex cursor-default items-center gap-1.5 select-none"
        >
          <span>{label}</span>
          {scope && <ScopeTag label={scope} />}
        </label>
        <span className="tabular-nums text-white/60">{format(clamped)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={clamped}
        style={rangeFillStyle(clamped, min, max)}
        title="Double-click to reset"
        onDoubleClick={reset}
        onChange={(e) => onChange(Number(e.target.value))}
        className="viryl-range mt-2 w-full cursor-pointer"
      />
    </div>
  )
}

function Section({
  title,
  open,
  onToggle,
  summary,
  scope,
  headerRight,
  topBorder = true,
  children,
}: {
  title: string
  open: boolean
  onToggle: () => void
  summary?: string
  scope?: string
  headerRight?: ReactNode
  topBorder?: boolean
  children: ReactNode
}) {
  return (
    <section className={topBorder ? 'border-t border-white/[0.08] pt-3' : ''}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="group flex min-w-0 cursor-pointer items-center gap-1.5 text-left"
        >
          <ChevronDown
            size={11}
            strokeWidth={2.2}
            aria-hidden
            className={`shrink-0 text-white/35 transition-transform duration-150 group-hover:text-white/65 ${
              open ? 'rotate-0' : '-rotate-90'
            }`}
          />
          <span className="text-[9px] font-semibold tracking-[0.28em] text-white/55 uppercase transition-colors group-hover:text-white/80">
            {title}
          </span>
          {scope && <ScopeTag label={scope} />}
        </button>
        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          {!open && summary && (
            <span className="max-w-[96px] truncate text-[9.5px] font-medium text-white/50">
              {summary}
            </span>
          )}
          {headerRight}
        </div>
      </div>
      {open && <div className="mt-2.5">{children}</div>}
    </section>
  )
}

/** Harmonized moody studio lighting thumbnails styled for each Viryl filter preset. */
function FilterThumbArt({ id }: { id: ActiveVideoFilter }) {
  const glow = (top: string, mid: string, core: string, base: string): CSSProperties => ({
    background: `radial-gradient(ellipse 90% 58% at 52% 68%, ${core} 0%, ${mid} 34%, transparent 72%), linear-gradient(180deg, ${top} 0%, ${base} 100%)`,
  })

  const grain: CSSProperties = {
    backgroundImage:
      'radial-gradient(circle, rgba(255,255,255,0.28) 0.7px, transparent 1px), radial-gradient(circle, rgba(255,255,255,0.12) 0.7px, transparent 1px)',
    backgroundSize: '11px 11px, 7px 7px',
    backgroundPosition: '0 0, 3px 5px',
    opacity: 0.45,
  }

  switch (id) {
    case 'teal':
      return (
        <div aria-hidden className="absolute inset-0" style={glow('#063e4a', 'rgba(8,130,136,0.58)', 'rgba(182,138,112,0.52)', '#041b36')}>
          <div className="absolute inset-0" style={grain} />
        </div>
      )
    case 'golden':
      return (
        <div aria-hidden className="absolute inset-0" style={glow('#2e3338', 'rgba(196,126,56,0.62)', 'rgba(255,214,142,0.72)', '#1b1109')}>
          <div className="absolute inset-0" style={grain} />
        </div>
      )
    case 'midnight':
      return (
        <div aria-hidden className="absolute inset-0" style={glow('#0e172a', 'rgba(54,88,162,0.48)', 'rgba(186,208,255,0.45)', '#04060d')}>
          <div className="absolute inset-0" style={grain} />
        </div>
      )
    case 'matte':
      return (
        <div aria-hidden className="absolute inset-0" style={glow('#555f5c', 'rgba(164,158,138,0.48)', 'rgba(226,206,184,0.55)', '#282b27')}>
          <div className="absolute inset-0" style={grain} />
        </div>
      )
    case 'digicam':
      return (
        <div aria-hidden className="absolute inset-0" style={glow('#1b3c64', 'rgba(64,132,204,0.48)', 'rgba(226,240,255,0.65)', '#0d1c10')}>
          <div className="absolute inset-0" style={grain} />
        </div>
      )
    case 'vhs':
      return (
        <div aria-hidden className="absolute inset-0 bg-[#141019]">
          <div
            className="absolute inset-0 opacity-75"
            style={{
              background:
                'linear-gradient(90deg, rgba(168,168,176,0.55) 0 18%, rgba(196,186,62,0.45) 18% 36%, rgba(44,186,186,0.48) 36% 54%, rgba(178,56,178,0.48) 54% 76%, rgba(62,88,196,0.48) 76%)',
              filter: 'blur(1px)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{ backgroundImage: 'repeating-linear-gradient(180deg, rgba(0,0,0,0.45) 0 1px, transparent 1px 3px)' }}
          />
          <div className="absolute inset-x-0 bottom-[26%] h-[5%] bg-white/30 blur-[1px]" />
        </div>
      )
    case 'dots':
      return (
        <div aria-hidden className="absolute inset-0 bg-[#070709]">
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: 'radial-gradient(circle, rgba(240,240,244,0.9) 1.25px, transparent 1.5px)',
              backgroundSize: '4.2px 4.2px',
              WebkitMaskImage:
                'radial-gradient(ellipse 84% 70% at 50% 68%, #000 0%, rgba(0,0,0,0.62) 48%, rgba(0,0,0,0.14) 78%, transparent 98%)',
              maskImage:
                'radial-gradient(ellipse 84% 70% at 50% 68%, #000 0%, rgba(0,0,0,0.62) 48%, rgba(0,0,0,0.14) 78%, transparent 98%)',
            }}
          />
        </div>
      )
    case 'godrays':
      return (
        <div aria-hidden className="absolute inset-0" style={glow('#14120f', 'rgba(202,164,116,0.52)', 'rgba(255,238,204,0.82)', '#0c0b09')}>
          <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(255,238,196,0.22) 0%, transparent 56%)' }} />
        </div>
      )
    case 'monitor':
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
    case 'bw':
      return (
        <div aria-hidden className="absolute inset-0" style={glow('#1c1c20', 'rgba(182,182,190,0.45)', 'rgba(248,248,252,0.72)', '#09090b')}>
          <div className="absolute inset-0" style={grain} />
        </div>
      )
    case 'flash':
      return (
        <div aria-hidden className="absolute inset-0 bg-[#141417]">
          <div
            className="absolute inset-0 opacity-65"
            style={{
              backgroundImage:
                'repeating-linear-gradient(96deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent 3px)',
            }}
          />
          <div
            className="absolute inset-y-0 left-[44%] w-[10%]"
            style={{
              background:
                'linear-gradient(90deg, rgba(247,247,252,0) 0%, rgba(250,250,255,0.95) 50%, rgba(247,247,252,0) 100%)',
              boxShadow: '0 0 10px rgba(244,246,255,0.85), 0 0 18px rgba(220,224,240,0.45)',
            }}
          />
          <div
            className="absolute inset-0"
            style={glow('rgba(20,20,24,0)', 'rgba(235,238,248,0.22)', 'rgba(255,255,255,0.82)', 'rgba(16,16,19,0.2)')}
          />
        </div>
      )
    case 'film':
      return (
        <div aria-hidden className="absolute inset-0" style={glow('#042938', 'rgba(12,138,144,0.56)', 'rgba(210,224,218,0.42)', '#021b30')}>
          <div className="absolute inset-0" style={grain} />
        </div>
      )
    case 'phosphor':
      return (
        <div aria-hidden className="absolute inset-0 bg-[#031006]">
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: 'radial-gradient(circle, rgba(82,255,122,0.9) 1.2px, transparent 1.6px)',
              backgroundSize: '4.4px 4.4px',
              WebkitMaskImage:
                'radial-gradient(ellipse 84% 72% at 50% 68%, #000 0%, rgba(0,0,0,0.55) 48%, rgba(0,0,0,0.12) 80%, transparent 98%)',
              maskImage:
                'radial-gradient(ellipse 84% 72% at 50% 68%, #000 0%, rgba(0,0,0,0.55) 48%, rgba(0,0,0,0.12) 80%, transparent 98%)',
            }}
          />
        </div>
      )
    default:
      return (
        <div aria-hidden className="absolute inset-0" style={glow('#141210', 'rgba(196,120,56,0.34)', 'rgba(255,214,158,0.62)', '#09090b')}>
          <div className="absolute inset-0" style={grain} />
        </div>
      )
  }
}

type Props = {
  style: Style
  variation: Variation
  onStyle: (style: Style) => void
  onPatch: (changes: Partial<Variation>) => void
  onAutoDirect?: () => void
  autoDirectSummary?: string | null
  selectedShotIndex?: number
  selectedShotFilter?: VideoFilter
  onClearShotFilter?: () => void
  variationIndex?: number
}

/** Left studio panel matching the Viryl obsidian editing workflow. */
export default function LookPanel({
  style,
  variation,
  onStyle,
  onPatch,
  onAutoDirect,
  autoDirectSummary,
  selectedShotIndex,
  selectedShotFilter,
  onClearShotFilter,
  variationIndex,
}: Props) {
  const [spin, setSpin] = useState(0)
  const [autoFlash, setAutoFlash] = useState(false)
  const autoTimerRef = useRef<number | null>(null)
  const carouselRef = useRef<HTMLDivElement | null>(null)
  const activeTileRef = useRef<HTMLButtonElement | null>(null)
  const didMountRef = useRef(false)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(true)

  const [openSections, setOpenSections] = useState({
    filter: true,
    lyrics: true,
    text: true,
    pacing: true,
    automate: true,
  })
  const toggleSection = (key: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))

  useEffect(() => () => {
    if (autoTimerRef.current !== null) window.clearTimeout(autoTimerRef.current)
  }, [])

  const varTag = variationIndex !== undefined ? `V${variationIndex + 1}` : 'Var'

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
  const shotOverrideActive = selectedShotFilter !== undefined
  const shotOverrideLabel = shotOverrideActive
    ? (FILTER_PRESETS.find((f) => f.id === resolveVideoFilter(selectedShotFilter))?.label ?? String(selectedShotFilter))
    : ''

  const dotsSize = variation.dots_size ?? style.dots_size ?? DEFAULT_DOTS_SIZE
  const dotsColor: DotsColorMode = variation.dots_color ?? style.dots_color ?? DEFAULT_DOTS_COLOR
  const monitorScheme: MonitorScheme = variation.monitor_scheme ?? style.monitor_scheme ?? DEFAULT_MONITOR_SCHEME
  const activePhosphor: PhosphorScheme = variation.phosphor_scheme ?? style.phosphor_scheme ?? 'green'
  const activePhosphorMode: PhosphorMode = variation.phosphor_mode ?? style.phosphor_mode ?? 'dot'
  const activePhosphorDensity: PhosphorDensity = variation.phosphor_density ?? style.phosphor_density ?? 'med'
  const activeFlashMode: FlashMode = variation.flash_mode ?? style.flash_mode ?? DEFAULT_FLASH_MODE
  const flashGlow = variation.flash_glow ?? style.flash_glow ?? DEFAULT_FLASH_GLOW
  const defaultIntensity = activeFilter === 'godrays' ? DEFAULT_GODRAYS_INTENSITY : 1
  const filterIntensity = variation.filter_intensity ?? style.filter_intensity ?? defaultIntensity
  const intensityMin = activeFilter === 'film' || activeFilter === 'flash' ? 0 : activeFilter === 'godrays' ? 0.1 : 0.15
  const invert = variation.invert ?? style.invert ?? false
  const activeLook = resolveLook(variation.look)
  const activeLookLabel = captions[activeLook]?.label ?? activeLook
  const color = variation.color ?? style.text_color ?? '#ffffff'
  const scale = style.lyric_scale ?? 1
  const showHook = mode === 'hook' || mode === 'both'
  const hookDuration = style.hook_duration ?? 0
  const shadowOn = Boolean(style.text_shadow)
  const shadowAmt = style.text_shadow_amount ?? 0.35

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

  // Keep the active filter chip visible after variation switches or undo.
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      return
    }
    if (!openSections.filter) return
    activeTileRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  }, [activeFilter, openSections.filter])

  function scrollCarousel(dir: -1 | 1) {
    carouselRef.current?.scrollBy({ left: dir * 140, behavior: 'smooth' })
  }

  function selectFilter(id: ActiveVideoFilter) {
    if (id === activeFilter) return
    const patch: Partial<Variation> = { filter: id }
    const stylePatch: Partial<Style> = { video_filter: id }
    if (id === 'godrays') {
      patch.filter_intensity = DEFAULT_GODRAYS_INTENSITY
      stylePatch.filter_intensity = DEFAULT_GODRAYS_INTENSITY
    } else if (activeFilter === 'godrays') {
      patch.filter_intensity = 1
      stylePatch.filter_intensity = 1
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

  const runAutoDirect = () => {
    onAutoDirect?.()
    setAutoFlash(true)
    if (autoTimerRef.current !== null) window.clearTimeout(autoTimerRef.current)
    autoTimerRef.current = window.setTimeout(() => setAutoFlash(false), 3000)
  }

  const autoAppliedCount =
    (seamlessLoop ? 1 : 0) + (speedRamp ? 1 : 0) + (autoColorMatch ? 1 : 0)
  const autoLiveSummary =
    autoDirectSummary ??
    [
      transition !== 'none' ? TRANSITIONS.find(([id]) => id === transition)?.[1] : null,
      seamlessLoop ? 'Loop' : null,
      speedRamp ? 'Ramp' : null,
      autoColorMatch ? 'Match' : null,
    ]
      .filter(Boolean)
      .join(' · ')

  const carouselMask =
    canScrollLeft && canScrollRight
      ? 'linear-gradient(to right, transparent, #000 18px, #000 calc(100% - 18px), transparent)'
      : canScrollLeft
        ? 'linear-gradient(to right, transparent, #000 18px, #000 100%)'
        : canScrollRight
          ? 'linear-gradient(to right, #000 0%, #000 calc(100% - 18px), transparent)'
          : undefined

  return (
    <div className="space-y-3">
      {/* Promoted 1-click Auto-Direct control */}
      {onAutoDirect && (
        <div>
          <button
            type="button"
            onClick={runAutoDirect}
            className={`flex h-[30px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border text-[9.5px] font-semibold tracking-[0.14em] uppercase transition-all ${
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
          {(autoFlash || (autoDirectSummary && isAutoDirected)) && autoLiveSummary && (
            <p className="mt-1 text-center text-[8.5px] font-medium tracking-[0.06em] text-[#00c884]/85">
              {autoLiveSummary}
            </p>
          )}
        </div>
      )}

      {/* Filter Carousel + Contextual Sub-Controls */}
      <Section
        title="Filter"
        topBorder={Boolean(onAutoDirect)}
        scope={varTag}
        open={openSections.filter}
        onToggle={() => toggleSection('filter')}
        summary={activePreset.activeLabel || 'original'}
        headerRight={
          openSections.filter && activePreset.activeLabel ? (
            <span className="text-[10.5px] font-medium leading-none text-white/90">
              {activePreset.activeLabel}
            </span>
          ) : null
        }
      >
        {shotOverrideActive && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-400/25 bg-amber-400/[0.07] px-2 py-1">
            <span className="min-w-0 truncate text-[9px] font-medium text-amber-200/90">
              Shot #{(selectedShotIndex ?? 0) + 1} uses <span className="font-semibold text-amber-100">{shotOverrideLabel}</span>
            </span>
            {onClearShotFilter && (
              <button
                type="button"
                onClick={onClearShotFilter}
                className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-1 py-0.5 text-[8.5px] font-semibold tracking-[0.08em] text-amber-200 uppercase transition-colors hover:bg-amber-400/15 hover:text-white"
              >
                <X size={9} aria-hidden />
                Clear
              </button>
            )}
          </div>
        )}

        <div className="relative">
          <div
            ref={carouselRef}
            onScroll={syncCarouselScroll}
            role="listbox"
            aria-label="Video filter"
            style={{ maskImage: carouselMask, WebkitMaskImage: carouselMask }}
            className="scrollbar-hide flex gap-1.5 overflow-x-auto scroll-smooth py-0.5"
          >
            {FILTER_PRESETS.map((f) => {
              const active = activeFilter === f.id
              return (
                <button
                  key={f.id}
                  ref={active ? activeTileRef : undefined}
                  type="button"
                  role="option"
                  aria-selected={active}
                  title={f.activeLabel ? `${f.label} (${f.activeLabel})` : f.label}
                  onClick={() => selectFilter(f.id)}
                  className={`relative h-[68px] w-[41px] shrink-0 cursor-pointer overflow-hidden rounded-[8px] transition-all ${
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
              className="absolute top-1/2 left-0 flex size-[24px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/[0.18] bg-[#141416]/95 text-white/85 shadow-lg backdrop-blur-sm transition-colors hover:border-white/35 hover:bg-[#1f1f24] hover:text-white"
            >
              <ChevronLeft size={12} strokeWidth={2.2} aria-hidden />
            </button>
          )}
          {canScrollRight && (
            <button
              type="button"
              onClick={() => scrollCarousel(1)}
              aria-label="Scroll filters right"
              className="absolute top-1/2 right-0 flex size-[24px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/[0.18] bg-[#141416]/95 text-white/85 shadow-lg backdrop-blur-sm transition-colors hover:border-white/35 hover:bg-[#1f1f24] hover:text-white"
            >
              <ChevronRight size={12} strokeWidth={2.2} aria-hidden />
            </button>
          )}
        </div>

        {/* Contextual sub-controls card — hidden on ORIGINAL */}
        {activeFilter !== 'none' && (
          <div className="mt-2 space-y-2.5 rounded-xl border border-white/[0.08] bg-[#0f0f0f] px-3 py-2.5">
            {activeFilter === 'dots' && (
              <>
                <SliderRow
                  id="dots-size"
                  label="Size"
                  value={dotsSize}
                  min={0}
                  max={1}
                  step={0.02}
                  defaultValue={DEFAULT_DOTS_SIZE}
                  inline
                  onChange={(v) => {
                    onPatch({ dots_size: v })
                    set({ dots_size: v })
                  }}
                />
                <div className="flex items-center gap-3">
                  <span className="w-[30px] shrink-0 text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
                    Dots
                  </span>
                  <Segmented
                    label="Dots color mode"
                    value={dotsColor}
                    options={DOTS_COLOR_MODES.map((m) => [m.id, m.label] as const)}
                    bgClass="bg-[#0a0a0b]"
                    className="flex-1"
                    compact
                    onChange={(m) => {
                      onPatch({ dots_color: m })
                      set({ dots_color: m })
                    }}
                  />
                </div>
              </>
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

            {activeFilter === 'flash' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Mode</span>
                  <Segmented
                    label="Flash B&W mode"
                    value={activeFlashMode}
                    options={FLASH_MODES.map((m) => [m.id, m.label] as const)}
                    bgClass="bg-[#0a0a0b]"
                    className="w-[146px]"
                    compact
                    onChange={(m) => {
                      onPatch({ flash_mode: m })
                      set({ flash_mode: m })
                    }}
                  />
                </div>
                <SliderRow
                  id="flash-glow"
                  label="Glow"
                  value={flashGlow}
                  min={0}
                  max={1}
                  step={0.05}
                  defaultValue={DEFAULT_FLASH_GLOW}
                  inline
                  onChange={(v) => {
                    onPatch({ flash_glow: v })
                    set({ flash_glow: v })
                  }}
                />
              </>
            )}

            {activeFilter === 'phosphor' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Mode</span>
                  <Segmented
                    label="Phosphor mode"
                    value={activePhosphorMode}
                    options={PHOSPHOR_MODES.map((m) => [m.id, m.label] as const)}
                    bgClass="bg-[#0a0a0b]"
                    className="w-[136px]"
                    compact
                    onChange={(m) => {
                      onPatch({ phosphor_mode: m })
                      set({ phosphor_mode: m })
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">Grid</span>
                  <Segmented
                    label="Phosphor grid density"
                    value={activePhosphorDensity}
                    options={PHOSPHOR_DENSITIES.map((d) => [d.id, d.label] as const)}
                    bgClass="bg-[#0a0a0b]"
                    className="w-[136px]"
                    compact
                    onChange={(d) => {
                      onPatch({ phosphor_density: d })
                      set({ phosphor_density: d })
                    }}
                  />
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
              <SliderRow
                id="filter-intensity"
                label="Intensity"
                value={filterIntensity}
                min={intensityMin}
                max={1}
                step={0.05}
                defaultValue={defaultIntensity}
                inline
                onChange={(v) => {
                  onPatch({ filter_intensity: v })
                  set({ filter_intensity: v })
                }}
              />
            )}
          </div>
        )}
      </Section>

      {/* Mode + Hook + Hide After + Cinematic Bars */}
      <Section
        title="Lyrics"
        scope={varTag}
        open={openSections.lyrics}
        onToggle={() => toggleSection('lyrics')}
        summary={mode === 'none' ? 'off' : bars ? `${mode} · bars` : mode}
      >
        <Segmented
          label="Text mode"
          value={mode}
          options={[
            ['lyrics', 'Lyrics'],
            ['hook', 'Hook'],
            ['both', 'Both'],
            ['none', 'Off'],
          ]}
          onChange={(val) => {
            const nextBars = val === 'both' ? true : bars
            onPatch({ show: val, bars: nextBars })
            set({ show: val, bars: nextBars })
          }}
        />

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
                className="block w-full resize-none bg-transparent py-2 pr-9 pl-3 text-[11px] leading-snug text-white/80 outline-none placeholder:text-white/25 [@media(pointer:coarse)]:text-[16px]"
              />
              <button
                type="button"
                onClick={shuffleHook}
                aria-label="Try a preset hook"
                title="Random hook"
                className="absolute top-0 right-0 cursor-pointer rounded-tr-xl rounded-bl-xl border-b border-l border-white/[0.07] bg-white/[0.03] px-2.5 py-2 text-white/45 transition-colors hover:bg-white/[0.08] hover:text-white/90"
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

            <div className="mt-2.5 space-y-2">
              <div className="flex items-center justify-between text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
                <span className="flex items-center gap-1.5">
                  Hide after
                  <ScopeTag label="All" />
                </span>
                <span className="tabular-nums text-white/60">
                  {hookDuration > 0 ? `${hookDuration.toFixed(hookDuration % 1 === 0 ? 0 : 1)}s` : 'Full'}
                </span>
              </div>
              <Segmented
                label="Hide hook after"
                value={([0, 2, 3, 5, 8] as const).find((v) => Math.abs(hookDuration - v) < 0.01) ?? -1}
                options={[
                  [0, 'Full'],
                  [2, '2s'],
                  [3, '3s'],
                  [5, '5s'],
                  [8, '8s'],
                ]}
                compact
                onChange={(val) => set({ hook_duration: val })}
              />
              {hookDuration > 0 && (
                <SliderRow
                  id="hook-duration"
                  label="Duration"
                  value={hookDuration}
                  min={1}
                  max={15}
                  step={0.5}
                  defaultValue={3}
                  format={(v) => `${v.toFixed(v % 1 === 0 ? 0 : 1)}s`}
                  inline
                  onChange={(v) => set({ hook_duration: v })}
                />
              )}
            </div>
          </>
        )}

        <div className="mt-3 space-y-2.5">
          <SwitchRow
            label="Cinematic bars"
            on={bars}
            onChange={() => {
              onPatch({ bars: !bars })
              set({ bars: !bars })
            }}
          />
          {bars && (
            <Segmented
              label="Letterbox ratio"
              value={barMode}
              options={[
                ['cinematic', '16:9 Frame'],
                ['subtle', 'Subtle'],
              ]}
              compact
              onChange={(val) => {
                onPatch({ bar_mode: val })
                set({ bar_mode: val })
              }}
            />
          )}
          {mode === 'hook' && (
            <div className="space-y-1.5">
              <span className="flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
                Hook position
                <ScopeTag label="All" />
              </span>
              <Segmented
                label="Hook position"
                value={style.hook_position}
                options={[
                  ['top', 'Top'],
                  ['upper-mid', 'Upper'],
                  ['center', 'Mid'],
                ]}
                compact
                onChange={(val) => set({ hook_position: val })}
              />
            </div>
          )}
        </div>
      </Section>

      {/* 13 Text Styles */}
      <Section
        title="Text"
        scope={varTag}
        open={openSections.text}
        onToggle={() => toggleSection('text')}
        summary={`${activeLookLabel}${invert ? ' · invert' : ''}`}
      >
        <div className="grid grid-cols-2 gap-1.5">
          {LOOKS.map(([id, cfg]) => {
            const selected = activeLook === id
            const spanStyle: CSSProperties = {
              whiteSpace: 'nowrap',
              ...(id === 'blur'
                ? { filter: 'blur(0.6px)', textShadow: '0 0 8px rgba(255,255,255,0.55)' }
                : {}),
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
                className={`viryl-style-block flex h-[32px] shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg px-2 transition-all last:odd:col-span-2 ${
                  selected ? 'viryl-style-block-selected' : 'viryl-style-block-default'
                }`}
                style={{
                  fontFamily: `"${cfg.cssFont}", sans-serif`,
                  fontWeight: cfg.weight,
                  fontStyle: cfg.italic ? 'italic' : 'normal',
                  fontSize: id === 'bold' ? 15.5 : id === 'ink' || id === 'edgy' ? 14.5 : 12,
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
        <div className="mt-3.5 flex items-center justify-between">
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
                  className={`size-[17px] cursor-pointer rounded-full border transition-all ${
                    active ? 'scale-110 border-white' : 'border-white/15 hover:scale-105'
                  }`}
                  style={{ background: hex }}
                />
              )
            })}
          </div>
        </div>

        <div className="mt-3 space-y-2.5">
          <SwitchRow
            label="Invert"
            on={invert}
            onChange={() => {
              onPatch({ invert: !invert })
              set({ invert: !invert })
            }}
          />
          <SwitchRow
            label="Shadow"
            scope="All"
            on={shadowOn}
            onChange={() =>
              set({
                text_shadow: !shadowOn,
                text_shadow_amount: shadowAmt,
              })
            }
          />
          {shadowOn && (
            <SliderRow
              id="text-shadow-amount"
              label="Amount"
              value={shadowAmt}
              min={0}
              max={1}
              step={0.05}
              defaultValue={0.35}
              inline
              onChange={(v) => set({ text_shadow_amount: v })}
            />
          )}
        </div>

        {(mode === 'lyrics' || mode === 'both') && (
          <div className="mt-3 space-y-1.5">
            <span className="flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
              Position
              <ScopeTag label="All" />
            </span>
            <Segmented
              label="Lyrics position"
              value={style.lyric_position ?? 'center'}
              options={[
                ['top', 'Top'],
                ['center', 'Center'],
                ['bottom', 'Bottom'],
              ]}
              compact
              onChange={(val) => set({ lyric_position: val })}
            />
          </div>
        )}

        <div className="mt-3">
          <SliderRow
            id="text-scale"
            label="Size"
            scope="All"
            value={scale}
            min={0.65}
            max={1.45}
            step={0.05}
            defaultValue={1}
            onChange={(v) => set({ lyric_scale: v })}
          />
        </div>
      </Section>

      {/* Cut Pacing */}
      <Section
        title="Pacing"
        scope="All"
        open={openSections.pacing}
        onToggle={() => toggleSection('pacing')}
        summary={`${style.cut_density === 'dynamic' ? 'auto' : style.cut_density}${style.beat_zoom ? ' · zoom' : ''}`}
        headerRight={
          openSections.pacing ? (
            <span className="text-[8.5px] tracking-[0.1em] text-white/35 uppercase">beats/cut</span>
          ) : null
        }
      >
        <Segmented
          label="Cut every"
          value={style.cut_density}
          options={[
            ['0.5', '½'],
            ['1', '1'],
            ['2', '2'],
            ['4', 'Bar'],
            ['dynamic', 'Auto'],
          ]}
          compact
          onChange={(val) => set({ cut_density: val })}
        />
        <div className="mt-2.5">
          <SwitchRow
            label="Beat zoom"
            on={style.beat_zoom}
            onChange={() => set({ beat_zoom: !style.beat_zoom })}
          />
        </div>
      </Section>

      {/* Automate: Transitions, Loop, Speed Ramp & Color Match */}
      <Section
        title="Automate"
        scope="All"
        open={openSections.automate}
        onToggle={() => toggleSection('automate')}
        summary={
          isAutoDirected
            ? 'active'
            : `${TRANSITIONS.find(([id]) => id === transition)?.[1] ?? 'Off'} · ${autoAppliedCount} on`
        }
        headerRight={
          isAutoDirected ? (
            <span className="inline-flex items-center gap-0.5 text-[8.5px] font-semibold tracking-[0.1em] text-[#00c884] uppercase">
              <Check size={10} strokeWidth={2.5} aria-hidden />
              On
            </span>
          ) : null
        }
      >
        <div>
          <span className="mb-1.5 block text-[9px] font-semibold tracking-[0.14em] text-white/45 uppercase">
            Transition
          </span>
          <Segmented
            label="Shot transition"
            value={transition}
            options={TRANSITIONS}
            compact
            onChange={(val) => set({ transition: val })}
          />
        </div>

        <div className="mt-3 space-y-2.5">
          <SwitchRow
            label="Seamless loop"
            on={seamlessLoop}
            onChange={() => set({ seamless_loop: !seamlessLoop })}
          />
          <SwitchRow
            label="Drop speed ramp"
            on={speedRamp}
            onChange={() => set({ speed_ramp: !speedRamp })}
          />
          <SwitchRow
            label="Auto color match"
            on={autoColorMatch}
            onChange={() => set({ auto_color_match: !autoColorMatch })}
          />
        </div>
      </Section>
    </div>
  )
}
