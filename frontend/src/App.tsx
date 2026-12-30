import {
  ArrowUpRight,
  AudioWaveform,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Film,
  HelpCircle,
  Layers,
  Repeat2,
  Star,
  Mic,
  Music,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  audioUrl,
  cancelRender,
  coverUrl,
  deleteProject,
  exportPreviews,
  getHealth,
  getProject,
  getRender,
  IN_BROWSER,
  listClips,
  listProjects,
  renameProject,
  revealRender,
  saveExcludedClips,
  saveParts,
  saveStyle,
  saveTempo,
  saveTrim,
  saveVariations,
  startRender,
  swapShot,
  thumbUrl,
  trimKey as formatTrimKey,
  uploadCover,
  uploadSong,
  type Clip,
  type Project,
  type ProjectSummary,
  type SavedPart,
  type Style,
  type Variation,
} from './api'
import captions from './captions.json'
import ClipPanel from './components/ClipPanel'
import FileDrop from './components/FileDrop'
import FootageTab from './components/FootageTab'
import LivePreview from './components/LivePreview'
import LookPanel from './components/LookPanel'
import LyricsTab from './components/LyricsTab'
import MediaPanel from './components/MediaPanel'
import ShotTimeline from './components/ShotTimeline'
import StyleTab from './components/StyleTab'
import TrimEditor from './components/TrimEditor'
import VideoStage from './components/VideoStage'
import { autoDirect, buildBeatPlan, FPS, iterateFromWinner, lookFor, shotsFor, toFrames } from './plan'
import {
  applySeamlessLoopTail,
  customTimeline,
  deleteShot,
  duplicateShot,
  patchShot,
  rebeatDurations,
  shotDurations,
  splitShot,
  stampDurations,
  type ShotEdit,
} from './shots'
import { formatTime, windowAt, type Trim } from './trim'
import { useLoopPlayer } from './useLoopPlayer'
import { useRender } from './useRender'
import { resolveLook } from './web/captions'
import { DEFAULT_DOTS_COLOR, DEFAULT_DOTS_SIZE, DEFAULT_MONITOR_SCHEME, resolveVideoFilter } from './web/filters'

const LAST_PROJECT = 'beatcut.project'
const LAST_SHEET = 'beatcut.sheet'
const LAST_EXPORTS = 'beatcut.exports'
const timelineZoomKey = (id: string) => `beatcut.timelineZoom.${id}`
const trimKey = (trim: Trim) => formatTrimKey(trim.start, trim.end)
const SHEETS = [
  { id: 'Look', label: 'Look', icon: Palette },
  { id: 'Song', label: 'Song', icon: Music },
  { id: 'Media', label: 'Media', icon: Film },
  { id: 'Words', label: 'Lyrics', icon: Mic },
  { id: 'More', label: 'More', icon: SlidersHorizontal },
] as const
type Sheet = (typeof SHEETS)[number]['id'] | 'Clip'

const PERSISTED_SHEETS = new Set<string>(SHEETS.map((s) => s.id))

function readSavedSheet(): Sheet | null {
  try {
    const raw = localStorage.getItem(LAST_SHEET)
    return raw && PERSISTED_SHEETS.has(raw) ? (raw as Sheet) : null
  } catch {
    return null
  }
}

function readSavedExports(): boolean {
  try {
    return localStorage.getItem(LAST_EXPORTS) === '1'
  } catch {
    return false
  }
}

function readTimelineZoom(id: string): number {
  try {
    const raw = Number(localStorage.getItem(timelineZoomKey(id)))
    return Number.isFinite(raw) ? Math.max(1, Math.min(3, raw)) : 1
  } catch {
    return 1
  }
}

function variationsSig(list: Variation[], activeIndex: number): string {
  return JSON.stringify([activeIndex, list])
}

const isDesktop = () => window.matchMedia?.('(min-width: 768px)').matches ?? true

const PACING_OPTIONS: { value: Style['cut_density']; label: string }[] = [
  { value: '0.5', label: '0.5×' },
  { value: '1', label: '1×' },
  { value: '2', label: '2×' },
]

type HistoryEntry = {
  variations: Variation[]
  excluded: string[]
  active: number
  shot: number
}

const TRANSITION_LABELS: Record<string, string> = {
  flash: 'Flash',
  zoom: 'Zoom',
  glitch: 'Glitch',
  dip: 'Dip',
  none: 'Cut',
}

function shotIndexAt(songTime: number, trim: Trim, lengths: number[]): number {
  if (!lengths.length) return 0
  const t = songTime - trim.start
  let at = 0
  let index = 0
  while (index < lengths.length - 1 && t >= at + lengths[index]) {
    at += lengths[index]
    index++
  }
  return index
}

// Viryl's 3 signature starting variations when creating a fresh batch
const INITIAL_PRESETS: Partial<Variation>[] = [
  { show: 'lyrics', look: 'blur', color: '#ffffff', invert: false, bars: false },
  { show: 'both', look: 'brat', color: '#5fd0ff', invert: false, bars: true },
  { show: 'lyrics', look: 'bold', color: '#ffd15f', invert: true, bars: false },
]

const lengthsOf = (project: Project, trim: Trim, style: Style) =>
  toFrames(buildBeatPlan(project.beats, trim.start, trim.end, style.cut_density, project.energy_curve ?? [])).map((n) => n / FPS)

function makeVariation(style: Style, footage: Clip[], lengths: number[], number: number): Variation {
  const [hook, rawLook] = lookFor(style, number)
  const preset = INITIAL_PRESETS[(number - 1) % INITIAL_PRESETS.length]
  const look = resolveLook(preset?.look && number <= 3 ? preset.look : rawLook)
  const lookCfg = captions[look] as { defaultColor?: string; defaultInvert?: boolean }
  return {
    hook,
    look,
    color: preset && number <= 3 ? preset.color : (lookCfg.defaultColor ?? style.text_color ?? '#ffffff'),
    invert: preset && number <= 3 ? preset.invert : (lookCfg.defaultInvert ?? style.invert ?? false),
    bars: preset && number <= 3 ? preset.bars : style.bars,
    bar_mode: style.bar_mode ?? 'cinematic',
    filter: style.video_filter ?? 'none',
    dots_size: style.dots_size ?? DEFAULT_DOTS_SIZE,
    dots_color: style.dots_color ?? DEFAULT_DOTS_COLOR,
    monitor_scheme: style.monitor_scheme ?? DEFAULT_MONITOR_SCHEME,
    phosphor_scheme: style.phosphor_scheme ?? 'green',
    phosphor_mode: style.phosphor_mode ?? 'dot',
    phosphor_density: style.phosphor_density ?? 'med',
    flash_mode: style.flash_mode ?? 'noir',
    flash_glow: style.flash_glow ?? 0.72,
    filter_intensity: style.filter_intensity,
    show: preset && number <= 3 ? preset.show : style.show,
    shots: shotsFor(footage, lengths),
  }
}

function fitVariations(saved: Variation[], style: Style, footage: Clip[], lengths: number[], total: number): Variation[] {
  const known = new Set(footage.map((c) => c.id))
  const count = Math.max(saved.length, style.variant_count, 1)
  return Array.from({ length: Math.min(50, count) }, (_, i) => {
    const prev = saved[i]
    const custom = Boolean(prev && prev.shots.every((s) => known.has(s.clip)) && customTimeline(prev.shots, total))
    const ok = prev && ((prev.shots.length === lengths.length && prev.shots.every((s) => known.has(s.clip))) || custom)
    if (ok) return { ...prev, look: resolveLook(prev.look), shots: custom ? prev.shots : stampDurations(prev.shots, lengths) }
    const made = makeVariation(style, footage, lengths, i + 1)
    return prev
      ? {
          ...made,
          hook: prev.hook || made.hook,
          look: resolveLook(prev.look || made.look),
          color: prev.color ?? made.color,
          invert: prev.invert ?? made.invert,
          bars: prev.bars ?? made.bars,
          bar_mode: prev.bar_mode ?? made.bar_mode,
          filter: prev.filter ?? made.filter,
          dots_size: prev.dots_size ?? made.dots_size,
          dots_color: prev.dots_color ?? made.dots_color,
          monitor_scheme: prev.monitor_scheme ?? made.monitor_scheme,
          phosphor_scheme: prev.phosphor_scheme ?? made.phosphor_scheme,
          phosphor_mode: prev.phosphor_mode ?? made.phosphor_mode,
          phosphor_density: prev.phosphor_density ?? made.phosphor_density,
          flash_mode: prev.flash_mode ?? made.flash_mode,
          flash_glow: prev.flash_glow ?? made.flash_glow,
          filter_intensity: prev.filter_intensity ?? made.filter_intensity,
          starred: prev.starred,
          show: prev.show ?? made.show,
        }
      : made
  })
}

/** Pure-white horizontal wireframe pill globe brand mark (exact Viryl silhouette). */
function BrandMark() {
  return (
    <svg viewBox="0 0 36 16" className="h-[13px] w-[28px] shrink-0 text-white" fill="none" aria-hidden>
      <rect x="0.75" y="1" width="34.5" height="14" rx="7" stroke="currentColor" strokeWidth="1.4" />
      <ellipse cx="18" cy="8" rx="11.5" ry="7" stroke="currentColor" strokeWidth="1.2" />
      <ellipse cx="18" cy="8" rx="5.5" ry="7" stroke="currentColor" strokeWidth="1.2" />
      <line x1="18" y1="1" x2="18" y2="15" stroke="currentColor" strokeWidth="1.2" />
      <line x1="1" y1="8" x2="35" y2="8" stroke="currentColor" strokeWidth="1.2" />
      <line x1="2.8" y1="4.4" x2="33.2" y2="4.4" stroke="currentColor" strokeWidth="1" />
      <line x1="2.8" y1="11.6" x2="33.2" y2="11.6" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

export default function App() {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [project, setProject] = useState<Project | null>(null)
  const [trim, setTrim] = useState<Trim | null>(null)
  const [style, setStyle] = useState<Style | null>(null)
  const [excluded, setExcluded] = useState<string[]>([])
  const [clips, setClips] = useState<Clip[]>([])
  const [variations, setVariations] = useState<Variation[]>([])
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([])
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([])
  const [toast, setToast] = useState<{ message: string; undo?: boolean } | null>(null)
  const [autoDirectSummary, setAutoDirectSummary] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const [shot, setShot] = useState(0)
  const [shuffleKey, setShuffleKey] = useState(0)
  const [timelineZoom, setTimelineZoom] = useState(1)
  const [sheet, setSheet] = useState<Sheet | null>(() => readSavedSheet())
  const [clipView, setClipView] = useState<'closed' | 'open' | 'replacing'>('closed')
  const [projectMenuOpen, setProjectMenuOpen] = useState(false)
  const [projectEditOpen, setProjectEditOpen] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [switchingProjectId, setSwitchingProjectId] = useState<string | null>(null)
  const [busyPart, setBusyPart] = useState(false)
  const [trimSettledTick, setTrimSettledTick] = useState(0)
  const [helpOpen, setHelpOpen] = useState(false)
  const [muted, setMuted] = useState(false)
  const [exportsOpen, setExportsOpen] = useState(() => readSavedExports())
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchIds, setBatchIds] = useState<string[]>([])
  const [batchRunning, setBatchRunning] = useState(false)
  const [batchProgress, setBatchProgress] = useState<{ index: number; total: number; name: string; share: number } | null>(null)
  const [batchNote, setBatchNote] = useState<string | null>(null)
  const batchCancel = useRef(false)
  const batchCurrent = useRef<string | null>(null)
  const [clock, setClock] = useState(0)
  const [setup, setSetup] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pendingStylesRef = useRef<Map<string, Style>>(new Map())
  const styleSavePromiseRef = useRef<Promise<void> | null>(null)
  const pendingExcludedRef = useRef<Map<string, string[]>>(new Map())
  const excludedSavePromiseRef = useRef<Promise<void> | null>(null)
  const pendingPartsRef = useRef<Map<string, SavedPart[]>>(new Map())
  const partsSavePromiseRef = useRef<Promise<void> | null>(null)
  const pendingTrimsRef = useRef<Map<string, Trim>>(new Map())
  const trimTimersRef = useRef<Map<string, number>>(new Map())
  const trimInFlightRef = useRef<Map<string, Promise<Project | null>>>(new Map())
  const trimPreFlushRef = useRef<Map<string, Promise<void>>>(new Map())
  const trimTokenRef = useRef(0)
  const committedTrimKeyRef = useRef<{ id: string; key: string } | null>(null)
  const pendingVariationsRef = useRef<Map<string, { variations: Variation[]; active: number }>>(new Map())
  const variationsInFlightRef = useRef<Map<string, Promise<void>>>(new Map())
  const lastSavedVariationsSigRef = useRef<{ id: string; sig: string } | null>(null)
  const loadTokenRef = useRef(0)
  const songInputRef = useRef<HTMLInputElement>(null)
  const glowElRef = useRef<HTMLDivElement>(null)
  const rimElRef = useRef<HTMLDivElement>(null)
  const projectMenuRef = useRef<HTMLDivElement>(null)
  const helpRef = useRef<HTMLDivElement>(null)
  const toastTimerRef = useRef<number | null>(null)
  const autoDirectTimerRef = useRef<number | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  const loadedProjectIdRef = useRef<string | null>(null)
  const variationUidMap = useRef<WeakMap<Variation, string>>(new WeakMap())
  const nextUidRef = useRef(1)
  const latestRef = useRef({
    project: null as Project | null,
    trim: null as Trim | null,
    style: null as Style | null,
    variations: [] as Variation[],
    excluded: [] as string[],
    active: 0,
    shot: 0,
    undoStack: [] as HistoryEntry[],
    redoStack: [] as HistoryEntry[],
  })
  const shortcutRef = useRef<{
    onKeyDown: (e: KeyboardEvent) => void
  }>({ onKeyDown: () => {} })

  function getVarKey(v: Variation): string {
    let key = variationUidMap.current.get(v)
    if (!key) {
      key = `v-${nextUidRef.current++}`
      variationUidMap.current.set(v, key)
    }
    return key
  }

  function carryUid(prev: Variation, next: Variation): Variation {
    const key = variationUidMap.current.get(prev)
    if (key) variationUidMap.current.set(next, key)
    return next
  }

  function showToast(message: string, undo = false) {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    setToast({ message, undo })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, undo ? 5000 : 2800)
  }

  useEffect(() => {
    try {
      if (sheet && PERSISTED_SHEETS.has(sheet)) localStorage.setItem(LAST_SHEET, sheet)
      else if (sheet === null) localStorage.removeItem(LAST_SHEET)
    } catch {
      // Ignore storage quota errors for ephemeral UI prefs.
    }
  }, [sheet])

  useEffect(() => {
    try {
      if (exportsOpen) localStorage.setItem(LAST_EXPORTS, '1')
      else localStorage.removeItem(LAST_EXPORTS)
    } catch {
      // Ignore storage quota errors for ephemeral UI prefs.
    }
  }, [exportsOpen])

  useEffect(() => {
    if (!project?.id) return
    try {
      localStorage.setItem(timelineZoomKey(project.id), String(timelineZoom))
    } catch {
      // Ignore storage quota errors for ephemeral UI prefs.
    }
  }, [project?.id, timelineZoom])

  const render = useRender(project?.id ?? null)
  const player = useLoopPlayer(project ? audioUrl(project.id) : '', trim, muted)

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  const footage = useMemo(() => clips.filter((c) => !excluded.includes(c.id)), [clips, excluded])
  const beatLengths = project && trim && style ? lengthsOf(project, trim, style) : []
  const current = variations[active] ?? variations[0]
  const lengths = current ? shotDurations(current.shots, beatLengths) : beatLengths
  const sameAsBeats = lengths.length === beatLengths.length && lengths.every((n, i) => Math.abs(n - beatLengths[i]) < 0.002)
  const timelineEdited = Boolean(trim && current && customTimeline(current.shots, trim.end - trim.start) && !sameAsBeats)
  const safeShot = Math.min(shot, Math.max(0, (current?.shots.length ?? 1) - 1))
  const playingClip = current?.shots[safeShot]?.clip ?? null
  const totalDuration = trim ? Math.max(0.1, trim.end - trim.start) : 0
  const playProgress = trim ? Math.min(100, Math.max(0, ((clock - trim.start) / totalDuration) * 100)) : 0
  const usedClipIds = useMemo(
    () => (current ? Array.from(new Set(current.shots.map((s) => s.clip))) : []),
    [current],
  )
  const clipDurations = useMemo(() => {
    const map: Record<string, number> = {}
    for (const c of clips) map[c.id] = c.duration
    return map
  }, [clips])

  latestRef.current = {
    project,
    trim,
    style,
    variations,
    excluded,
    active,
    shot: safeShot,
    undoStack,
    redoStack,
  }

  const beatTicks = useMemo(() => {
    if (!project || !trim) return []
    return project.beats
      .filter((b) => b >= trim.start - 0.01 && b <= trim.end + 0.01)
      .map((b) => ((b - trim.start) / totalDuration) * 100)
  }, [project, trim, totalDuration])

  const secondMarkers = useMemo(() => {
    if (!trim) return []
    const step = totalDuration <= 10 ? 2 : totalDuration <= 28 ? 4 : 6
    const out: { sec: number; pct: number }[] = []
    for (let s = 0; s <= totalDuration + 0.01; s += step) {
      out.push({ sec: s, pct: Math.min(100, (s / totalDuration) * 100) })
    }
    return out
  }, [trim, totalDuration])

  // Trigger Viryl's luminous bezel rim glow + 45° outward halftone-dot halo pulse on filter/variation switch
  const triggerBezelGlow = useCallback(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    glowElRef.current?.animate(
      [
        { opacity: 0, transform: 'scale(0.96)' },
        { opacity: 0.95, transform: 'scale(1.0)', offset: 0.22 },
        { opacity: 0, transform: 'scale(1.03)' },
      ],
      { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' },
    )
    rimElRef.current?.animate(
      [
        { opacity: 0 },
        { opacity: 1, offset: 0.18 },
        { opacity: 0 },
      ],
      { duration: 440, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' },
    )
  }, [])

  // Dismiss popovers cleanly on outside click
  useEffect(() => {
    if (!projectMenuOpen && !projectEditOpen && !helpOpen) return
    const onDown = (e: PointerEvent) => {
      if (projectMenuRef.current && !projectMenuRef.current.contains(e.target as Node)) {
        setProjectMenuOpen(false)
        setProjectEditOpen(false)
      }
      if (helpRef.current && !helpRef.current.contains(e.target as Node)) {
        setHelpOpen(false)
      }
    }
    document.addEventListener('pointerdown', onDown)
    return () => {
      document.removeEventListener('pointerdown', onDown)
    }
  }, [projectMenuOpen, projectEditOpen, helpOpen])

  function pushUndo(
    snapshot: Variation[] = latestRef.current.variations,
    excludedSnapshot: string[] = latestRef.current.excluded,
    activeSnapshot: number = latestRef.current.active,
    shotSnapshot: number = latestRef.current.shot,
  ) {
    setUndoStack((stack) => [
      ...stack.slice(-29),
      { variations: snapshot, excluded: excludedSnapshot, active: activeSnapshot, shot: shotSnapshot },
    ])
    setRedoStack([])
  }

  function applyHistoryEntry(entry: HistoryEntry) {
    const clampedActive = Math.max(0, Math.min(entry.active, Math.max(0, entry.variations.length - 1)))
    const maxShot = Math.max(0, (entry.variations[clampedActive]?.shots.length ?? 1) - 1)
    setVariations(entry.variations)
    setActive(clampedActive)
    setShot(Math.max(0, Math.min(entry.shot, maxShot)))
    const latest = latestRef.current
    if (latest.project && entry.excluded.join(',') !== latest.excluded.join(',')) {
      changeExcluded(latest.project.id, entry.excluded)
    }
  }

  function handleUndo() {
    const latest = latestRef.current
    if (!latest.undoStack.length) return
    const previous = latest.undoStack[latest.undoStack.length - 1]
    const currentEntry: HistoryEntry = {
      variations: latest.variations,
      excluded: latest.excluded,
      active: latest.active,
      shot: latest.shot,
    }
    setUndoStack(latest.undoStack.slice(0, -1))
    setRedoStack([...latest.redoStack.slice(-29), currentEntry])
    applyHistoryEntry(previous)
    if (toast?.undo) setToast(null)
  }

  function handleRedo() {
    const latest = latestRef.current
    if (!latest.redoStack.length) return
    const nextEntry = latest.redoStack[latest.redoStack.length - 1]
    const currentEntry: HistoryEntry = {
      variations: latest.variations,
      excluded: latest.excluded,
      active: latest.active,
      shot: latest.shot,
    }
    setRedoStack(latest.redoStack.slice(0, -1))
    setUndoStack([...latest.undoStack.slice(-29), currentEntry])
    applyHistoryEntry(nextEntry)
  }

  function clearPendingSavesFor(id: string) {
    pendingStylesRef.current.delete(id)
    pendingExcludedRef.current.delete(id)
    pendingPartsRef.current.delete(id)
    pendingTrimsRef.current.delete(id)
    pendingVariationsRef.current.delete(id)
    const trimTimer = trimTimersRef.current.get(id)
    if (trimTimer !== undefined) {
      window.clearTimeout(trimTimer)
      trimTimersRef.current.delete(id)
    }
    if (loadedProjectIdRef.current === id && saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
  }

  function flushStyleSaves(): Promise<void> {
    if (styleSavePromiseRef.current) {
      if (!pendingStylesRef.current.size) return styleSavePromiseRef.current
      return styleSavePromiseRef.current.then(() => flushStyleSaves())
    }
    if (!pendingStylesRef.current.size) return Promise.resolve()
    const run = (async () => {
      while (pendingStylesRef.current.size) {
        const entry = pendingStylesRef.current.entries().next().value as [string, Style] | undefined
        if (!entry) break
        const [id, nextStyle] = entry
        pendingStylesRef.current.delete(id)
        try {
          await saveStyle(id, nextStyle)
          if (loadedProjectIdRef.current === id) setError(null)
        } catch (e) {
          fail(e)
        }
      }
    })().finally(() => {
      styleSavePromiseRef.current = null
    })
    styleSavePromiseRef.current = run
    return run
  }

  function flushExcludedSaves(): Promise<void> {
    if (excludedSavePromiseRef.current) {
      if (!pendingExcludedRef.current.size) return excludedSavePromiseRef.current
      return excludedSavePromiseRef.current.then(() => flushExcludedSaves())
    }
    if (!pendingExcludedRef.current.size) return Promise.resolve()
    const run = (async () => {
      while (pendingExcludedRef.current.size) {
        const entry = pendingExcludedRef.current.entries().next().value as [string, string[]] | undefined
        if (!entry) break
        const [id, ids] = entry
        pendingExcludedRef.current.delete(id)
        try {
          await saveExcludedClips(id, ids)
          if (loadedProjectIdRef.current === id) setError(null)
        } catch (e) {
          fail(e)
        }
      }
    })().finally(() => {
      excludedSavePromiseRef.current = null
    })
    excludedSavePromiseRef.current = run
    return run
  }

  function flushPartsSaves(rollback?: { id: string; parts: SavedPart[] | undefined }): Promise<void> {
    if (partsSavePromiseRef.current) {
      if (!pendingPartsRef.current.size) return partsSavePromiseRef.current
      return partsSavePromiseRef.current.then(() => flushPartsSaves(rollback))
    }
    if (!pendingPartsRef.current.size) return Promise.resolve()
    const run = (async () => {
      while (pendingPartsRef.current.size) {
        const entry = pendingPartsRef.current.entries().next().value as [string, SavedPart[]] | undefined
        if (!entry) break
        const [id, parts] = entry
        pendingPartsRef.current.delete(id)
        try {
          const saved = await saveParts(id, parts)
          if (loadedProjectIdRef.current === id && !pendingPartsRef.current.has(id)) {
            setProject((now) =>
              now?.id === id
                ? {
                    ...now,
                    saved_parts: saved.saved_parts,
                    ...(pendingTrimsRef.current.has(id)
                      ? null
                      : { trim_snapshots: saved.trim_snapshots ?? now.trim_snapshots }),
                  }
                : now,
            )
            setError(null)
          }
        } catch (e) {
          if (rollback?.id === id && loadedProjectIdRef.current === id && !pendingPartsRef.current.has(id)) {
            setProject((now) => (now?.id === id ? { ...now, saved_parts: rollback.parts } : now))
          }
          fail(e)
        }
      }
    })().finally(() => {
      partsSavePromiseRef.current = null
    })
    partsSavePromiseRef.current = run
    return run
  }

  function flushVariationSave(targetId?: string): Promise<void> {
    if (saveTimerRef.current !== null && (!targetId || loadedProjectIdRef.current === targetId)) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const ids = targetId
      ? pendingVariationsRef.current.has(targetId) ? [targetId] : []
      : Array.from(pendingVariationsRef.current.keys())
    const jobs: Promise<void>[] = []
    if (targetId && variationsInFlightRef.current.has(targetId)) {
      jobs.push(variationsInFlightRef.current.get(targetId)!)
    } else if (!targetId) {
      jobs.push(...variationsInFlightRef.current.values())
    }
    for (const id of ids) {
      const payload = pendingVariationsRef.current.get(id)
      if (!payload || !payload.variations.length) {
        pendingVariationsRef.current.delete(id)
        continue
      }
      pendingVariationsRef.current.delete(id)
      const sig = variationsSig(payload.variations, payload.active)
      const prev = variationsInFlightRef.current.get(id) ?? Promise.resolve()
      const task = prev
        .catch(() => {})
        .then(() => saveVariations(id, payload.variations, payload.active))
        .then(
          () => {
            if (!pendingVariationsRef.current.has(id) && loadedProjectIdRef.current === id) {
              lastSavedVariationsSigRef.current = { id, sig }
            }
            if (loadedProjectIdRef.current === id) setError(null)
          },
          fail,
        )
        .finally(() => {
          if (variationsInFlightRef.current.get(id) === task) {
            variationsInFlightRef.current.delete(id)
          }
        })
      variationsInFlightRef.current.set(id, task)
      jobs.push(task)
    }
    return jobs.length ? Promise.all(jobs).then(() => {}) : Promise.resolve()
  }

  function applySavedTrimResponse(id: string, nextTrim: Trim, saved: Project, token: number) {
    if (loadedProjectIdRef.current !== id || trimTokenRef.current !== token || pendingTrimsRef.current.has(id)) {
      return
    }
    const nextKey = trimKey(nextTrim)
    committedTrimKeyRef.current = { id, key: nextKey }
    setProject(saved)
    const snap = saved.trim_snapshots?.[nextKey]
    if (snap?.variations?.length) {
      const restoredActive = Math.max(
        0,
        Math.min(snap.active_variation ?? saved.active_variation ?? 0, snap.variations.length - 1),
      )
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      pendingVariationsRef.current.delete(id)
      lastSavedVariationsSigRef.current = { id, sig: variationsSig(snap.variations, restoredActive) }
      setVariations(snap.variations)
      setActive(restoredActive)
      setShot((s) => Math.max(0, Math.min(s, Math.max(0, (snap.variations?.[restoredActive]?.shots.length ?? 1) - 1))))
    }
    setTrimSettledTick((t) => t + 1)
  }

  function flushTrimSave(targetId?: string, syncForUnload = false): Promise<Project | null> {
    const ids = targetId
      ? [targetId]
      : Array.from(new Set([
          ...pendingTrimsRef.current.keys(),
          ...trimTimersRef.current.keys(),
          ...trimInFlightRef.current.keys(),
          ...trimPreFlushRef.current.keys(),
        ]))
    const jobs: Promise<Project | null>[] = []
    for (const id of ids) {
      const timer = trimTimersRef.current.get(id)
      if (timer !== undefined) {
        window.clearTimeout(timer)
        trimTimersRef.current.delete(id)
      }
      const nextTrim = pendingTrimsRef.current.get(id)
      const existing = trimInFlightRef.current.get(id)
      const preFlush = trimPreFlushRef.current.get(id)
      if (!nextTrim) {
        if (existing) jobs.push(existing)
        if (preFlush) jobs.push(preFlush.then(() => null))
        continue
      }
      pendingTrimsRef.current.delete(id)
      trimPreFlushRef.current.delete(id)
      const token = ++trimTokenRef.current
      if (syncForUnload) {
        // Unload/pagehide must dispatch synchronously so keepalive fetches start before teardown.
        const task = saveTrim(id, nextTrim)
          .then(
            (saved) => {
              applySavedTrimResponse(id, nextTrim, saved, token)
              if (loadedProjectIdRef.current === id) setError(null)
              return saved
            },
            (e) => {
              fail(e)
              return null
            },
          )
          .finally(() => {
            if (trimInFlightRef.current.get(id) === task) trimInFlightRef.current.delete(id)
          })
        trimInFlightRef.current.set(id, task)
        jobs.push(task)
      } else {
        const waitFor = Promise.all([
          existing?.catch(() => null) ?? Promise.resolve(null),
          preFlush?.catch(() => {}) ?? Promise.resolve(),
        ])
        const task = waitFor
          .then(() => saveTrim(id, nextTrim))
          .then(
            (saved) => {
              applySavedTrimResponse(id, nextTrim, saved, token)
              if (loadedProjectIdRef.current === id) setError(null)
              return saved
            },
            (e) => {
              fail(e)
              return null
            },
          )
          .finally(() => {
            if (trimInFlightRef.current.get(id) === task) trimInFlightRef.current.delete(id)
            if (pendingTrimsRef.current.has(id)) void flushTrimSave(id)
          })
        trimInFlightRef.current.set(id, task)
        jobs.push(task)
      }
    }
    return jobs.length ? Promise.all(jobs).then((results) => results[results.length - 1] ?? null) : Promise.resolve(null)
  }

  function flushAllPendingSaves(syncForUnload = false): Promise<void> {
    if (syncForUnload) {
      // Flush variations & parts BEFORE trim so the backend/IDB snapshots the latest edits and pinned parts.
      void flushVariationSave()
      void flushStyleSaves()
      void flushExcludedSaves()
      void flushPartsSaves()
      void flushTrimSave(undefined, true)
      return Promise.resolve()
    }
    return (async () => {
      await Promise.all([flushVariationSave(), flushStyleSaves(), flushExcludedSaves(), flushPartsSaves()])
      await flushTrimSave()
      // Drain anything queued while awaiting the previous batch.
      if (
        pendingVariationsRef.current.size ||
        pendingStylesRef.current.size ||
        pendingExcludedRef.current.size ||
        pendingPartsRef.current.size ||
        pendingTrimsRef.current.size
      ) {
        await Promise.all([flushVariationSave(), flushStyleSaves(), flushExcludedSaves(), flushPartsSaves()])
        await flushTrimSave()
      }
    })()
  }

  const flushUnloadRef = useRef<() => void>(() => {})
  flushUnloadRef.current = () => {
    void flushAllPendingSaves(true)
  }

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flushUnloadRef.current()
    }
    const onPageHide = () => flushUnloadRef.current()
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onPageHide)
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
      if (autoDirectTimerRef.current !== null) window.clearTimeout(autoDirectTimerRef.current)
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
      for (const timer of trimTimersRef.current.values()) window.clearTimeout(timer)
      trimTimersRef.current.clear()
      flushUnloadRef.current()
    }
  }, [])

  function changeTrim(id: string, next: Trim, opts?: { immediate?: boolean }): Promise<Project | null> {
    const nextKey = trimKey(next)
    const committed = committedTrimKeyRef.current
    if (
      committed?.id === id &&
      committed.key !== nextKey &&
      !pendingTrimsRef.current.has(id) &&
      !trimPreFlushRef.current.has(id)
    ) {
      // Capture and flush outgoing timeframe's latest variations synchronously before React re-renders fitVariations.
      const latest = latestRef.current
      if (latest.project?.id === id && latest.variations.length) {
        const sig = variationsSig(latest.variations, latest.active)
        const isDirty =
          pendingVariationsRef.current.has(id) ||
          lastSavedVariationsSigRef.current?.id !== id ||
          lastSavedVariationsSigRef.current.sig !== sig
        if (isDirty) {
          if (saveTimerRef.current !== null) {
            window.clearTimeout(saveTimerRef.current)
            saveTimerRef.current = null
          }
          pendingVariationsRef.current.delete(id)
          const prevInFlight = variationsInFlightRef.current.get(id) ?? Promise.resolve()
          const pre = prevInFlight
            .catch(() => {})
            .then(() => saveVariations(id, latest.variations, latest.active))
            .then(() => {
              if (loadedProjectIdRef.current === id) {
                lastSavedVariationsSigRef.current = { id, sig }
              }
            }, fail)
          trimPreFlushRef.current.set(id, pre)
        }
      }
    }
    setTrim(next)
    pendingTrimsRef.current.set(id, next)
    const oldTimer = trimTimersRef.current.get(id)
    if (oldTimer !== undefined) {
      window.clearTimeout(oldTimer)
      trimTimersRef.current.delete(id)
    }
    if (opts?.immediate) {
      return flushTrimSave(id)
    }
    const timer = window.setTimeout(() => {
      trimTimersRef.current.delete(id)
      void flushTrimSave(id)
    }, 180)
    trimTimersRef.current.set(id, timer)
    return Promise.resolve(null)
  }

  function changeParts(id: string, nextParts: SavedPart[]) {
    const previous = latestRef.current.project?.id === id ? latestRef.current.project.saved_parts : undefined
    setProject((now) => (now?.id === id ? { ...now, saved_parts: nextParts } : now))
    pendingPartsRef.current.set(id, nextParts)
    void flushPartsSaves({ id, parts: previous })
  }

  function jumpToPart(part: SavedPart) {
    if (!project) return
    const nextTrim = { start: part.start, end: part.end }
    if (trim && trimKey(trim) === trimKey(nextTrim)) {
      setClock(part.start)
      return
    }
    setClock(part.start)
    void changeTrim(project.id, nextTrim, { immediate: true })
  }

  async function makeMoreFromPart(part: SavedPart) {
    if (!project || !style) return
    const targetId = project.id
    const token = loadTokenRef.current
    const partTrim = { start: part.start, end: part.end }
    const partKey = trimKey(partTrim)
    setBusyPart(true)
    try {
      await flushPartsSaves()
      let activeProject = latestRef.current.project?.id === targetId ? latestRef.current.project : project
      const needsSwitch =
        committedTrimKeyRef.current?.id !== targetId ||
        committedTrimKeyRef.current.key !== partKey ||
        pendingTrimsRef.current.has(targetId) ||
        trimInFlightRef.current.has(targetId)
      if (needsSwitch) {
        const saved = await changeTrim(targetId, partTrim, { immediate: true })
        if (loadedProjectIdRef.current !== targetId || loadTokenRef.current !== token) return
        if (saved) activeProject = saved
      }
      if (!activeProject || loadedProjectIdRef.current !== targetId || loadTokenRef.current !== token) return

      if (!footage.length) {
        setSheet(null)
        setExportsOpen(false)
        showToast(`Add footage to make more variations for "${part.name}"`)
        return
      }

      const activeStyle = latestRef.current.style ?? style
      const partLengths = lengthsOf(activeProject, partTrim, activeStyle)
      if (!partLengths.length) {
        showToast('Part is too short for beat-synced cuts')
        return
      }

      const partTotal = part.end - part.start
      const snap = activeProject.trim_snapshots?.[partKey]
      const liveVars =
        !needsSwitch && latestRef.current.project?.id === targetId && latestRef.current.variations.length
          ? latestRef.current.variations
          : null
      const rawBaseVars = liveVars ?? (snap?.variations?.length ? snap.variations : [])
      const baseVars = rawBaseVars.length
        ? fitVariations(rawBaseVars, { ...activeStyle, variant_count: rawBaseVars.length }, footage, partLengths, partTotal)
        : []
      const baseActive = liveVars
        ? Math.max(0, Math.min(latestRef.current.active, Math.max(0, baseVars.length - 1)))
        : snap?.variations?.length
          ? Math.max(0, Math.min(snap.active_variation ?? activeProject.active_variation ?? 0, Math.max(0, baseVars.length - 1)))
          : 0

      const room = Math.max(0, 50 - baseVars.length)
      if (room <= 0) {
        setSheet(null)
        setExportsOpen(false)
        showToast(`"${part.name}" already has 50 variations`)
        return
      }

      const count = Math.min(3, room)
      const starred = baseVars.find((v) => v.starred)
      const rawFresh = starred
        ? iterateFromWinner(starred, footage, partLengths, count)
        : Array.from({ length: count }, (_, idx) =>
            makeVariation(activeStyle, footage, partLengths, baseVars.length + 1 + idx),
          )
      const fresh = activeStyle.seamless_loop
        ? rawFresh.map((v) =>
            v.shots.length >= 2 ? { ...v, shots: applySeamlessLoopTail(v.shots, partLengths, clipDurations) } : v,
          )
        : rawFresh

      if (!fresh.length) return
      const combined = [...baseVars, ...fresh]
      const nextActive = baseVars.length > 0 ? baseVars.length : baseActive
      setVariations(combined)
      setActive(nextActive)
      setShot(0)
      setClock(part.start)
      setSheet(null)
      setExportsOpen(false)
      pendingVariationsRef.current.set(targetId, { variations: combined, active: nextActive })
      void flushVariationSave(targetId)
      triggerBezelGlow()
      showToast(`Added ${fresh.length} fresh ${fresh.length === 1 ? 'variation' : 'variations'} for "${part.name}"`)
    } finally {
      if (loadedProjectIdRef.current === targetId) setBusyPart(false)
    }
  }

  async function changeStyle(id: string, next: Style, opts?: { skipLoopToast?: boolean }) {
    const turningOnLoop = Boolean(next.seamless_loop && !style?.seamless_loop)
    setStyle(next)
    if (turningOnLoop && current && current.shots.length >= 2) {
      const looped = applySeamlessLoopTail(current.shots, lengths, clipDurations)
      if (looped !== current.shots) {
        pushUndo()
        patchActive((item) => ({ ...item, shots: looped }))
        if (!opts?.skipLoopToast) {
          showToast('Last clip matched to first frame for a seamless loop', true)
        }
      }
    }
    pendingStylesRef.current.set(id, next)
    await flushStyleSaves()
  }

  function changeExcluded(id: string, ids: string[]) {
    setExcluded(ids)
    pendingExcludedRef.current.set(id, ids)
    void flushExcludedSaves()
  }

  function open(next: Project, token?: number) {
    if (token !== undefined && loadTokenRef.current !== token) return
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const prevId = loadedProjectIdRef.current
    if (prevId && prevId !== next.id) {
      void flushAllPendingSaves(true)
    }
    loadedProjectIdRef.current = next.id
    localStorage.setItem(LAST_PROJECT, next.id)
    const clampedActive = Math.max(0, Math.min(next.active_variation ?? 0, Math.max(0, (next.variations?.length ?? 1) - 1)))
    lastSavedVariationsSigRef.current = next.variations?.length
      ? { id: next.id, sig: variationsSig(next.variations, clampedActive) }
      : null
    setProject(next)
    setStyle(next.style)
    setExcluded(next.excluded_clips ?? [])
    setVariations(next.variations ?? [])
    setUndoStack([])
    setRedoStack([])
    setAutoDirectSummary(null)
    setToast(null)
    setActive(clampedActive)
    setShot(0)
    setTimelineZoom(readTimelineZoom(next.id))
    setClipView('closed')
    setProjectMenuOpen(false)
    setProjectEditOpen(false)
    setRenaming(null)
    if (next.trim_start !== null && next.trim_end !== null) {
      committedTrimKeyRef.current = { id: next.id, key: trimKey({ start: next.trim_start, end: next.trim_end }) }
      setTrim({ start: next.trim_start, end: next.trim_end })
      setClock(next.trim_start)
    } else {
      const win = windowAt(next, next.suggested_start, 30)
      committedTrimKeyRef.current = { id: next.id, key: trimKey(win) }
      setTrim(win)
      setClock(win.start)
      pendingTrimsRef.current.set(next.id, win)
      void flushTrimSave(next.id)
    }
  }

  async function switchProject(targetId: string) {
    setProjectMenuOpen(false)
    setProjectEditOpen(false)
    setRenaming(null)
    if (targetId === loadedProjectIdRef.current) return
    const token = ++loadTokenRef.current
    setSwitchingProjectId(targetId)
    try {
      await flushAllPendingSaves(false)
      const next = await getProject(targetId)
      if (loadTokenRef.current !== token) return
      open(next, token)
    } catch (e) {
      if (loadTokenRef.current === token) fail(e)
    } finally {
      if (loadTokenRef.current === token) setSwitchingProjectId(null)
    }
  }

  useEffect(() => {
    const token = ++loadTokenRef.current
    getHealth().then((health) => {
      if (!health.ffmpeg_ok) setSetup("FFmpeg isn't installed, so clips and videos can't be made.")
      else if (!health.captions_ok) setSetup("This FFmpeg can't draw captions. Install a build that includes the subtitles filter.")
    }, fail)
    listProjects()
      .then(async (list) => {
        setProjects(list)
        if (loadTokenRef.current !== token) return
        const last = localStorage.getItem(LAST_PROJECT)
        const pick = list.find((p) => p.id === last) ?? list[0]
        if (pick) {
          const loaded = await getProject(pick.id)
          if (loadTokenRef.current === token) open(loaded, token)
        }
      })
      .catch(fail)
    listClips().then(setClips, fail)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!project || !trim || !style || !footage.length || !beatLengths.length) return
    if (pendingTrimsRef.current.has(project.id) || trimInFlightRef.current.has(project.id)) return
    const prev = loadedProjectIdRef.current === project.id ? latestRef.current.variations : []
    const source = prev.length ? prev : project.variations ?? []
    const next = fitVariations(source, style, footage, beatLengths, trim.end - trim.start)
    const nextActive = Math.max(0, Math.min(latestRef.current.active, next.length - 1))
    const longest = Math.max(1, beatLengths.length, ...next.map((item) => item.shots.length))
    const nextShot = Math.max(0, Math.min(latestRef.current.shot, longest - 1))
    if (variationsSig(next, nextActive) !== variationsSig(prev, latestRef.current.active)) {
      setVariations(next)
    }
    if (nextActive !== latestRef.current.active) setActive(nextActive)
    if (nextShot !== latestRef.current.shot) setShot(nextShot)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, trim?.start, trim?.end, style?.cut_density, footage, beatLengths.join(','), trimSettledTick])

  useEffect(() => {
    if (!project || !variations.length || loadedProjectIdRef.current !== project.id) return
    if (pendingTrimsRef.current.has(project.id) || trimInFlightRef.current.has(project.id)) return
    const targetId = project.id
    const sig = variationsSig(variations, active)
    if (lastSavedVariationsSigRef.current?.id === targetId && lastSavedVariationsSigRef.current.sig === sig) {
      pendingVariationsRef.current.delete(targetId)
      return
    }
    pendingVariationsRef.current.set(targetId, { variations, active })
    const timer = window.setTimeout(() => {
      if (saveTimerRef.current === timer) saveTimerRef.current = null
      if (loadedProjectIdRef.current === targetId) {
        void flushVariationSave(targetId)
      }
    }, 250)
    saveTimerRef.current = timer
    return () => {
      window.clearTimeout(timer)
      if (saveTimerRef.current === timer) saveTimerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, variations, active, trimSettledTick])

  // Sync playhead smoothly ONLY while playing (stops idle 60fps re-renders across the workspace)
  useEffect(() => {
    if (!trim) return
    setClock(player.position())
    if (!player.playing) return
    let frame = 0
    const tick = () => {
      const pos = player.position()
      setClock((prev) => (Math.abs(prev - pos) > 0.004 ? pos : prev))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [trim, player.playing, player.position])

  useEffect(() => {
    if (!trim || !lengths.length || !player.playing) return
    const index = shotIndexAt(clock, trim, lengths)
    setShot((now) => (now === index ? now : index))
  }, [clock, trim, lengths, player.playing])

  function seekAndSync(songTime: number) {
    if (!trim) return
    const clamped = Math.max(trim.start, Math.min(trim.end - 0.001, songTime))
    player.seek(clamped)
    setClock(clamped)
    if (lengths.length) setShot(shotIndexAt(clamped, trim, lengths))
  }

  function jumpToShot(index: number) {
    if (!trim || !current) return
    const clamped = Math.max(0, Math.min(index, current.shots.length - 1))
    setShot(clamped)
    const at = lengths.slice(0, clamped).reduce((sum, n) => sum + n, 0)
    const target = Math.max(trim.start, Math.min(trim.end - 0.001, trim.start + at))
    player.seek(target)
    setClock(target)
  }

  function toggleStar(index: number) {
    setVariations((list) =>
      list.map((item, i) => (i === index ? carryUid(item, { ...item, starred: !item.starred }) : item)),
    )
  }

  function addVariation() {
    if (!style || variations.length >= 50 || !footage.length) return
    pushUndo()
    const made = makeVariation(style, footage, lengths, variations.length + 1)
    const next = style.seamless_loop && made.shots.length >= 2
      ? { ...made, shots: applySeamlessLoopTail(made.shots, lengths, clipDurations) }
      : made
    setVariations((list) => [...list, next])
    setActive(variations.length)
    triggerBezelGlow()
  }

  function duplicateVariation(index = active) {
    const source = variations[index]
    if (!source || variations.length >= 50) return
    pushUndo()
    const copy: Variation = {
      ...source,
      starred: false,
      shots: source.shots.map((s) => ({ ...s })),
    }
    const nextList = [...variations]
    nextList.splice(index + 1, 0, copy)
    setVariations(nextList)
    setActive(index + 1)
    triggerBezelGlow()
    showToast(`Duplicated variation ${String(index + 1).padStart(2, '0')}`)
  }

  function deleteVariation(index: number) {
    if (variations.length <= 1) return
    pushUndo()
    const next = variations.filter((_, idx) => idx !== index)
    setVariations(next)
    setActive((curr) => Math.max(0, Math.min(curr > index ? curr - 1 : curr, next.length - 1)))
    showToast(`Deleted variation ${String(index + 1).padStart(2, '0')}`, true)
  }

  /** Keep the winner's look/filter/hook and roll fresh footage cuts for it. */
  function iterateWinner() {
    if (!current || !footage.length || !lengths.length) return
    const room = Math.max(0, 50 - variations.length)
    if (!room) return
    const fresh = iterateFromWinner(current, footage, lengths, Math.min(5, room))
    if (!fresh.length) return
    pushUndo()
    setVariations((list) => [...list, ...fresh])
    setActive(variations.length)
    triggerBezelGlow()
    showToast(`Added ${fresh.length} fresh variations`)
  }

  function clearSelectedShotFilter() {
    if (!current || current.shots[safeShot]?.filter === undefined) return
    pushUndo()
    patchActive((item) => ({
      ...item,
      shots: item.shots.map((s, i) => {
        if (i !== safeShot) return s
        const { filter: _removed, ...rest } = s
        return rest
      }),
    }))
  }

  function applyAutoDirect() {
    if (!project || !style) return
    const next = autoDirect(project, style)
    const wasLoop = Boolean(style.seamless_loop)
    void changeStyle(project.id, next, { skipLoopToast: true })
    if (wasLoop && next.seamless_loop && current && current.shots.length >= 2) {
      const looped = applySeamlessLoopTail(current.shots, lengths, clipDurations)
      if (looped !== current.shots) {
        pushUndo()
        patchActive((item) => ({ ...item, shots: looped }))
      }
    }
    const parts = [
      TRANSITION_LABELS[next.transition ?? 'none'] ?? next.transition,
      next.speed_ramp ? 'Ramp' : null,
      next.seamless_loop ? 'Loop' : null,
      next.auto_color_match ? 'Match' : null,
      next.beat_zoom ? 'Beat Zoom' : null,
    ].filter(Boolean)
    const summary = parts.join(' · ')
    setAutoDirectSummary(summary)
    showToast(`Auto-Direct: ${summary}`)
    if (autoDirectTimerRef.current !== null) window.clearTimeout(autoDirectTimerRef.current)
    autoDirectTimerRef.current = window.setTimeout(() => {
      setAutoDirectSummary(null)
      autoDirectTimerRef.current = null
    }, 6000)
  }

  async function runBatch(draft: boolean) {
    const ids = projects.filter((p) => batchIds.includes(p.id))
    if (!ids.length || batchRunning) return
    setBatchRunning(true)
    setBatchNote(null)
    batchCancel.current = false
    let done = 0
    const failed: string[] = []
    try {
      await flushAllPendingSaves(false)
      for (let index = 0; index < ids.length; index++) {
        if (batchCancel.current) break
        const item = ids[index]
        batchCurrent.current = item.id
        setBatchProgress({ index, total: ids.length, name: item.name, share: 0 })
        try {
          let st = await startRender(item.id, draft)
          while (st.state === 'running') {
            if (batchCancel.current) break
            setBatchProgress({ index, total: ids.length, name: item.name, share: (st.current - 1 + st.progress) / Math.max(1, st.total) })
            await new Promise((resolve) => setTimeout(resolve, 400))
            st = await getRender(item.id)
          }
          if (st.state === 'done') done++
          else if (st.state === 'error') failed.push(`${item.name}: ${st.error ?? 'failed'}`)
        } catch (e) {
          failed.push(`${item.name}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    } finally {
      setBatchRunning(false)
      setBatchProgress(null)
      setBatchNote(
        `${done} of ${ids.length} rendered${batchCancel.current ? ' (stopped)' : ''}${failed.length ? ` · ${failed.join(' · ')}` : ''}.`,
      )
    }
  }

  function doShuffle() {
    if (!footage.length || !lengths.length) return
    pushUndo(variations)
    const raw = shotsFor(footage, lengths)
    const shots = style?.seamless_loop && raw.length >= 2
      ? applySeamlessLoopTail(raw, lengths, clipDurations)
      : raw
    patchActive((item) => ({ ...item, shots }))
    setShuffleKey((k) => k + 1)
  }

  function beginShotEdit() {
    pushUndo(variations)
  }

  function applyShots(shots: ShotEdit[]) {
    patchActive((item) => ({ ...item, shots }))
  }

  function rebeatSync() {
    if (!current || !beatLengths.length) return
    const snapped = rebeatDurations(current.shots, beatLengths, footage)
    pushUndo()
    patchActive((item) => ({ ...item, shots: snapped }))
    setShot((s) => Math.max(0, Math.min(s, snapped.length - 1)))
    showToast('Re-synced durations to beat grid', true)
  }

  function splitCurrentShot() {
    if (!project || !trim || !current) return
    const atInTrim = Math.max(0, clock - trim.start)
    const next = splitShot(current.shots, safeShot, atInTrim, project.beats, trim.start, trim.end)
    if (next === current.shots) {
      showToast('Move playhead inside shot to split')
      return
    }
    pushUndo()
    patchActive((item) => ({ ...item, shots: next }))
    showToast(`Split Shot #${safeShot + 1}`, true)
  }

  function deleteCurrentShot() {
    if (!current || current.shots.length <= 1) return
    const next = deleteShot(current.shots, safeShot)
    if (next === current.shots) return
    pushUndo()
    patchActive((item) => ({ ...item, shots: next }))
    setShot(Math.max(0, Math.min(safeShot, next.length - 1)))
    showToast(`Removed Shot #${safeShot + 1}`, true)
  }

  useEffect(() => {
    if (!sheet && !isDesktop()) setClipView('closed')
  }, [sheet])

  function openClip() {
    setClipView('open')
    if (!isDesktop()) setSheet('Clip')
  }

  function closeClip() {
    setClipView('closed')
    setSheet((now) => (now === 'Clip' ? null : now))
  }

  function replaceFromMedia() {
    setClipView('replacing')
    if (!isDesktop()) setSheet('Media')
  }

  function duplicateCurrentShot() {
    if (!project || !trim || !current) return
    const next = duplicateShot(current.shots, safeShot, project.beats, trim.start, trim.end)
    if (next === current.shots) {
      showToast('Shot too short to duplicate')
      return
    }
    pushUndo()
    patchActive((item) => ({ ...item, shots: next }))
    showToast(`Duplicated Shot #${safeShot + 1}`, true)
  }

  // Keep latest handlers in a ref so the window keydown listener attaches ONCE (no 60fps churn)
  shortcutRef.current.onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (renaming !== null) {
        setRenaming(null)
      } else if (projectMenuOpen || projectEditOpen || helpOpen) {
        setProjectMenuOpen(false)
        setProjectEditOpen(false)
        setHelpOpen(false)
      } else if (batchOpen && !batchRunning) {
        setBatchOpen(false)
      } else if (exportsOpen) {
        setExportsOpen(false)
      } else if (sheet) {
        setSheet(null)
      } else if (clipView === 'replacing') {
        setClipView('open')
      } else if (clipView === 'open') {
        closeClip()
      }
      return
    }

    if (!project || !trim || !current) return
    const target = e.target as HTMLElement | null
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
    if (target?.isContentEditable) return

    const mod = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()

    if (mod && ((key === 'z' && e.shiftKey) || key === 'y')) {
      e.preventDefault()
      handleRedo()
      return
    }
    if (mod && key === 'z' && !e.shiftKey) {
      e.preventDefault()
      handleUndo()
      return
    }
    if (mod) return

    if (e.code === 'Space') {
      e.preventDefault()
      player.toggle()
    } else if (key === 's') {
      e.preventDefault()
      doShuffle()
    } else if (key === 'b') {
      e.preventDefault()
      splitCurrentShot()
    } else if (key === 'd') {
      e.preventDefault()
      duplicateCurrentShot()
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault()
      deleteCurrentShot()
    } else if (key === 'm') {
      setMuted((on) => !on)
    } else if (e.key === 'ArrowLeft' && e.shiftKey) {
      e.preventDefault()
      seekAndSync(clock - 1)
    } else if (e.key === 'ArrowRight' && e.shiftKey) {
      e.preventDefault()
      seekAndSync(clock + 1)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      jumpToShot(safeShot - 1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      jumpToShot(safeShot + 1)
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault()
      setTimelineZoom((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100))
    } else if (e.key === '=' || e.key === '+') {
      e.preventDefault()
      setTimelineZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))
    } else if (e.key === '0') {
      e.preventDefault()
      setTimelineZoom(1)
    }
  }

  useEffect(() => {
    const handler = (e: KeyboardEvent) => shortcutRef.current.onKeyDown(e)
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  async function upload(file: File) {
    setUploading(true)
    setError(null)
    try {
      const created = await uploadSong(file)
      await flushAllPendingSaves(false)
      const token = ++loadTokenRef.current
      setProjects((list) => [{ id: created.id, name: created.name }, ...list])
      open(created, token)
    } catch (e) {
      fail(e)
    } finally {
      setUploading(false)
    }
  }

  async function generate(draft: boolean) {
    if (!project) return
    const targetId = project.id
    await flushAllPendingSaves(false)
    if (loadedProjectIdRef.current !== targetId) return
    setExportsOpen(true)
    await render.run((id) => startRender(id, draft))
  }

  function patchActive(change: (item: Variation) => Variation) {
    setVariations((list) => list.map((item, i) => (i === active ? carryUid(item, change(item)) : item)))
  }

  function replaceShotAt(index: number, clip: Clip) {
    if (!current || !lengths[index]) return
    pushUndo()
    const speed = current.shots[index]?.speed ?? 1
    const room = Math.max(0, clip.duration - lengths[index] * speed - 0.1)
    patchActive((item) => ({
      ...item,
      shots: item.shots.map((s, i) => (i === index ? { ...s, clip: clip.id, start: Math.round(Math.random() * room * 1000) / 1000 } : s)),
    }))
    showToast(`Replaced Shot #${index + 1}`, true)
  }

  function replaceShot(clip: Clip) {
    replaceShotAt(safeShot, clip)
  }

  function swapSingleShot(index: number) {
    if (!current || !footage.length || !lengths[index]) return
    const currentClip = current.shots[index]?.clip
    const candidates = footage.filter((c) => c.id !== currentClip)
    const pool = candidates.length ? candidates : footage
    const pick = pool[Math.floor(Math.random() * pool.length)]
    const speed = current.shots[index]?.speed ?? 1
    const room = Math.max(0, pick.duration - lengths[index] * speed - 0.1)
    pushUndo(variations)
    patchActive((item) => ({
      ...item,
      shots: item.shots.map((s, i) => (i === index ? { ...s, clip: pick.id, start: Math.round(Math.random() * room * 1000) / 1000 } : s)),
    }))
  }

  function commitRename() {
    if (!project || renaming === null) return
    const targetId = project.id
    const name = renaming.trim()
    setRenaming(null)
    setProjectEditOpen(false)
    if (!name || name === project.name) return
    renameProject(targetId, name).then(() => {
      setProjects((list) => list.map((p) => (p.id === targetId ? { ...p, name } : p)))
      setProject((now) => (now?.id === targetId ? { ...now, name } : now))
    }, fail)
  }

  async function removeCurrentProject() {
    if (!project) return
    const deletedId = project.id
    setProjectEditOpen(false)
    setProjectMenuOpen(false)
    if (!window.confirm(`Delete "${project.name}" and all its videos? Your footage stays.`)) return
    try {
      clearPendingSavesFor(deletedId)
      const token = ++loadTokenRef.current
      await deleteProject(deletedId)
      try {
        localStorage.removeItem(timelineZoomKey(deletedId))
        localStorage.removeItem(`beatcut.trimView.${deletedId}`)
      } catch {
        // Ignore storage errors.
      }
      const rest = projects.filter((p) => p.id !== deletedId)
      setProjects(rest)
      if (loadTokenRef.current !== token) return
      if (rest[0]) {
        const loaded = await getProject(rest[0].id)
        if (loadTokenRef.current === token) open(loaded, token)
      } else {
        loadedProjectIdRef.current = null
        committedTrimKeyRef.current = null
        lastSavedVariationsSigRef.current = null
        try {
          localStorage.removeItem(LAST_PROJECT)
        } catch {
          // Ignore storage errors.
        }
        setProject(null)
        setTrim(null)
        setStyle(null)
        setExcluded([])
        setVariations([])
        setActive(0)
        setShot(0)
        setUndoStack([])
        setRedoStack([])
        setClock(0)
      }
    } catch (e) {
      fail(e)
    }
  }

  const activeSavedPart = project && trim
    ? project.saved_parts?.find((p) => formatTrimKey(p.start, p.end) === trimKey(trim)) ?? null
    : null

  const section = project && trim
    ? project.sections.find((s) => trim.start >= s.start - 0.05 && trim.start < s.end) ?? project.sections[0]
    : null

  const activeNav: 'Studio' | 'Lyrics' | 'Presets' | 'Exports' = exportsOpen
    ? 'Exports'
    : sheet === 'Words'
      ? 'Lyrics'
      : sheet === 'More'
        ? 'Presets'
        : 'Studio'

  const projectCard = project && (
    <div ref={projectMenuRef} className="relative">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[9.5px] font-semibold tracking-[0.22em] text-white/45 uppercase">
          Project{projects.length > 1 ? ` · ${projects.length}` : ''}
        </span>
        <button
          type="button"
          onClick={() => {
            setProjectMenuOpen(false)
            setProjectEditOpen((openNow) => !openNow)
          }}
          className="inline-flex items-center gap-1 text-[9.5px] font-semibold tracking-[0.16em] text-white/50 uppercase transition hover:text-white"
        >
          <Pencil size={10} aria-hidden /> Edit
        </button>
      </div>

      <button
        type="button"
        aria-expanded={projectMenuOpen}
        disabled={switchingProjectId !== null}
        onClick={() => {
          setProjectEditOpen(false)
          setProjectMenuOpen((openNow) => !openNow)
        }}
        className="flex w-full items-center gap-2.5 rounded-2xl border border-white/[0.12] bg-[#0d0d0d] p-2.5 text-left transition hover:border-white/[0.22] disabled:opacity-70"
      >
        <span className="flex size-[34px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/[0.08] bg-[#161618]">
          {project.cover ? (
            <img src={coverUrl(project.id, project.cover)} alt="" className="size-full object-cover" />
          ) : (
            <AudioWaveform size={15} className="text-white/75" aria-hidden />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold tracking-[0.02em] text-white uppercase">
            {switchingProjectId ? 'Switching…' : project.name}
          </span>
          <span className="block truncate text-[10.5px] text-white/45 tabular-nums">
            {project.bpm} BPM · {project.sections.length} {project.sections.length === 1 ? 'section' : 'sections'}
          </span>
        </span>
        <ChevronDown
          size={14}
          className={`shrink-0 text-white/45 transition-transform ${projectMenuOpen ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>

      {/* Custom Obsidian Project Switcher Dropdown */}
      {projectMenuOpen && (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-white/[0.12] bg-[#111113] p-1 shadow-[0_18px_40px_rgba(0,0,0,0.85)]">
          <div className="max-h-52 overflow-y-auto">
            {projects.map((p) => {
              const selected = p.id === project.id
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void switchProject(p.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[11.5px] transition ${
                    selected ? 'bg-white/[0.08] font-semibold text-white' : 'text-white/70 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <span className="truncate">{p.name}</span>
                  {selected && <Check size={12} className="shrink-0 text-white" aria-hidden />}
                </button>
              )
            })}
          </div>
          <div className="mt-1 border-t border-white/[0.07] pt-1">
            <button
              type="button"
              onClick={() => {
                setProjectMenuOpen(false)
                songInputRef.current?.click()
              }}
              className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-medium text-white/75 transition hover:bg-white/[0.06] hover:text-white"
            >
              <Plus size={12} aria-hidden /> New project from song
            </button>
          </div>
        </div>
      )}

      {/* Inline Edit Popover (Rename / Delete) */}
      {projectEditOpen && (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 rounded-xl border border-white/[0.12] bg-[#111113] p-2 shadow-[0_18px_40px_rgba(0,0,0,0.85)]">
          {renaming !== null ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                commitRename()
              }}
              className="flex gap-1.5"
            >
              <input
                autoFocus
                value={renaming}
                onChange={(e) => setRenaming(e.target.value)}
                placeholder="Project name"
                className="min-w-0 flex-1 rounded-lg border border-white/[0.14] bg-[#0a0a0b] px-2.5 py-1.5 text-[11.5px] text-white outline-none focus:border-white/35"
              />
              <button
                type="submit"
                className="rounded-lg bg-white px-2.5 text-[10px] font-semibold tracking-[0.08em] text-black uppercase"
              >
                Save
              </button>
            </form>
          ) : (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => setRenaming(project.name)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-white/80 transition hover:bg-white/[0.06] hover:text-white"
              >
                <Pencil size={12} aria-hidden /> Rename project
              </button>
              <button
                type="button"
                onClick={removeCurrentProject}
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-red-300/85 transition hover:bg-red-500/15 hover:text-red-200"
              >
                <Trash2 size={12} aria-hidden /> Delete project
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )

  const lookColumn = project && style && current && (
    <div className="relative flex min-h-full flex-col gap-4 pb-20">
      {projectCard}

      {/* SECTION card + MANAGE link */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[9.5px] font-semibold tracking-[0.22em] text-white/45 uppercase">Section</span>
          <button
            type="button"
            onClick={() => setSheet('Song')}
            className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold tracking-[0.16em] text-white/50 uppercase transition hover:text-white"
          >
            Manage <ArrowUpRight size={10} aria-hidden />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setSheet('Song')}
          className="flex w-full items-center gap-3 rounded-xl border border-white/[0.08] bg-[#1b1b1b] px-3 py-2.5 text-left transition hover:border-white/[0.18]"
        >
          <span className={`h-5 w-[3px] shrink-0 rounded-full ${activeSavedPart ? 'bg-[#00c884]' : 'bg-white'}`} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-semibold text-white">
              {activeSavedPart?.name ?? section?.label ?? 'section 1'}
            </span>
            <span className="block text-[10.5px] text-white/45 tabular-nums">
              {trim ? `${formatTime(trim.start)}–${formatTime(trim.end)}` : '—'}
            </span>
          </span>
        </button>
      </div>

      <div className="h-px bg-white/[0.07]" />

      <LookPanel
        style={style}
        variation={current}
        onStyle={(next) => changeStyle(project.id, next)}
        onPatch={(changes) => patchActive((item) => ({ ...item, ...changes }))}
        onAutoDirect={applyAutoDirect}
        autoDirectSummary={autoDirectSummary}
        selectedShotIndex={safeShot}
        selectedShotFilter={current.shots[safeShot]?.filter}
        onClearShotFilter={clearSelectedShotFilter}
      />

      {/* Secondary studio links */}
      <div className="flex flex-wrap gap-1.5 border-t border-white/[0.07] pt-3">
        <button
          type="button"
          onClick={() => setSheet('Words')}
          className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[10px] font-medium text-white/65 transition hover:border-white/20 hover:text-white"
        >
          <Mic size={11} aria-hidden /> Edit lyrics
        </button>
      </div>

      {/* Floating centered MORE SETTINGS pill (exact Viryl left-rail footer) */}
      <div className="pointer-events-none sticky bottom-0 -mx-4 -mb-4 mt-auto flex justify-center bg-gradient-to-t from-[#09090b] via-[#09090b]/80 to-transparent pt-4 pb-3">
        <button
          type="button"
          onClick={() => setSheet('More')}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/[0.18] bg-[#18181b]/95 px-4 py-2 text-[10px] font-semibold tracking-[0.16em] text-white/90 uppercase shadow-[0_12px_28px_rgba(0,0,0,0.85)] backdrop-blur-md transition hover:border-white/35 hover:text-white"
        >
          More settings <ChevronDown size={12} aria-hidden />
        </button>
      </div>
    </div>
  )

  const songColumn = (
    <div className="space-y-4">
      {project && trim && (
        <TrimEditor
          key={project.id}
          project={project}
          trim={trim}
          player={player}
          onTrim={(next) => changeTrim(project.id, next)}
          onSaveParts={(parts) => changeParts(project.id, parts)}
          onJumpPart={jumpToPart}
          onMakeMore={(part) => void makeMoreFromPart(part)}
          busyPart={busyPart}
          onTempo={async (factor) => {
            const targetId = project.id
            const token = loadTokenRef.current
            try {
              const next = await saveTempo(targetId, factor)
              if (loadedProjectIdRef.current !== targetId || loadTokenRef.current !== token) return
              setProject(next)
              changeTrim(next.id, windowAt(next, trim.start, trim.end - trim.start))
            } catch (e) {
              if (loadedProjectIdRef.current === targetId) fail(e)
            }
          }}
        />
      )}
      <FileDrop
        accept=".mp3,.wav,.m4a"
        label={project ? 'Drop another song' : 'Drop a song or click to browse'}
        hint="MP3, WAV or M4A"
        busy={uploading ? 'Finding the beat…' : null}
        compact={project !== null}
        onFiles={([file]) => upload(file)}
      />
      {IN_BROWSER && (
        <p className="text-xs text-white/40">
          Everything stays in this browser. Songs and clips are never uploaded.{' '}
          <a href="licenses.txt" target="_blank" className="underline hover:text-white/70">Open-source credits</a>
        </p>
      )}
    </div>
  )

  const media = (
    <MediaPanel
      excluded={excluded}
      playingClip={playingClip}
      activeShotClipId={playingClip}
      usedClipIds={usedClipIds}
      selectedShotNumber={safeShot + 1}
      onExcluded={(ids) => project && changeExcluded(project.id, ids)}
      onPick={(clip) => {
        replaceShot(clip)
        if (clipView !== 'replacing') return
        setClipView('open')
        if (sheet === 'Media') setSheet('Clip')
      }}
      onClips={setClips}
      onManage={() => setSheet('More')}
    />
  )

  const selectedShot = clipView !== 'closed' ? current?.shots[safeShot] : undefined
  const clipPanel = (compact: boolean) =>
    selectedShot &&
    current && (
      <ClipPanel
        shot={selectedShot}
        index={safeShot}
        count={current.shots.length}
        clip={clips.find((c) => c.id === selectedShot.clip)}
        at={lengths.slice(0, safeShot).reduce((sum, n) => sum + n, 0)}
        duration={lengths[safeShot] ?? 0}
        lookFilter={resolveVideoFilter(current.filter ?? style?.video_filter)}
        onBeginEdit={beginShotEdit}
        onPatch={(patch) => applyShots(patchShot(current.shots, safeShot, patch))}
        onPrev={() => jumpToShot(safeShot - 1)}
        onNext={() => jumpToShot(safeShot + 1)}
        onSwap={() => swapSingleShot(safeShot)}
        onReplace={replaceFromMedia}
        onRemove={deleteCurrentShot}
        onDone={compact ? undefined : closeClip}
      />
    )

  const canRender = Boolean(project && !render.running && footage.length)
  const renderCount = Math.max(variations.length, 1)
  const doneCount = render.status?.videos.length ?? 0
  const renderShare = render.running && render.status
    ? Math.min(100, Math.round(((render.status.current - 1 + render.status.progress) / Math.max(1, render.status.total)) * 100))
    : 0

  /** Horizontal Variations row: floating lower-left side on md+ desktop, inline strip on mobile (zero clipping). */
  const variationCards = (compact: boolean) => (
    <div className={`flex flex-col gap-1.5 ${compact ? 'w-full' : ''}`}>
      <div className="flex items-center gap-1.5 pl-0.5">
        <span className="flex items-baseline gap-1">
          <span className="text-[9.5px] font-semibold tracking-[0.2em] text-white/50 uppercase">Variations</span>
          <span className="text-[9px] font-semibold tabular-nums text-white/65">
            {variations.length}
            <span className="text-white/30">/50</span>
          </span>
        </span>
        <button
          type="button"
          onClick={() => duplicateVariation(active)}
          disabled={!current || variations.length >= 50}
          title="Duplicate active variation"
          aria-label="Duplicate active variation"
          className="inline-flex size-[20px] items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] text-white/60 transition hover:border-white/35 hover:text-white disabled:opacity-30"
        >
          <Copy size={9.5} aria-hidden />
        </button>
        <button
          type="button"
          onClick={iterateWinner}
          disabled={!footage.length || variations.length >= 50}
          title="Keep this version's look and roll 5 fresh cuts"
          className="inline-flex h-[20px] items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.04] px-2 text-[8.5px] font-semibold tracking-[0.08em] text-white/70 uppercase transition hover:border-white/35 hover:text-white disabled:opacity-35"
        >
          <Repeat2 size={9} aria-hidden /> ×5
        </button>
      </div>

      <div
        className={`flex flex-row items-center gap-2 overflow-x-auto pb-1 scrollbar-hide ${
          compact ? 'max-w-full' : 'max-w-[190px] lg:max-w-[235px] xl:max-w-[275px] 2xl:max-w-[300px]'
        }`}
      >
        {variations.map((v, i) => {
          const isActive = i === active
          const thumb = v.shots[0]?.clip
          const vLook = resolveLook(v.look)
          const cfg = captions[vLook]
          const mode = v.show ?? style?.show ?? 'lyrics'
          const color = v.invert ? '#ffffff' : (v.color ?? style?.text_color ?? '#ffffff')
          const hasFilter = Boolean(v.filter && v.filter !== 'none')
          return (
            <button
              key={getVarKey(v)}
              type="button"
              aria-pressed={isActive}
              aria-label={`Variation ${i + 1}`}
              onClick={() => {
                if (i !== active) {
                  setActive(i)
                  triggerBezelGlow()
                }
              }}
              className={`group relative block shrink-0 transition-all duration-200 active:scale-95 ${
                compact ? 'h-[78px] w-[46px]' : 'h-[88px] w-[52px]'
              } rounded-[10px] ${
                isActive
                  ? 'border-2 border-white p-[2px] shadow-[0_10px_28px_-10px_rgba(0,0,0,0.95)]'
                  : 'border border-white/[0.12] opacity-60 hover:opacity-95'
              }`}
            >
              <span className="relative block size-full overflow-hidden rounded-[7px] bg-[#141416]">
                {thumb && <img src={thumbUrl(thumb)} alt="" className="absolute inset-0 size-full object-cover" />}
                <span className="absolute inset-0 bg-black/25" />
                {mode !== 'none' && (
                  <span
                    className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-[11px] leading-none"
                    style={{
                      fontFamily: `"${cfg.cssFont}", sans-serif`,
                      fontWeight: cfg.weight,
                      fontStyle: cfg.italic ? 'italic' : 'normal',
                      color,
                      textShadow: '0 1px 6px rgba(0,0,0,0.9)',
                    }}
                  >
                    {(cfg.sample?.[0] ?? 'Aa').slice(0, 4).toUpperCase()}
                  </span>
                )}
                <span className="absolute inset-x-0 bottom-1 flex items-center justify-center gap-1 text-[9.5px] font-bold tabular-nums text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                  {hasFilter && <span className="size-1.5 rounded-full bg-[#00c884]" title={`Filter: ${v.filter}`} />}
                  {String(i + 1).padStart(2, '0')}
                </span>
                {variations.length > 1 && (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Delete variation ${i + 1}`}
                    title={`Delete variation ${i + 1}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      deleteVariation(i)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.stopPropagation()
                        deleteVariation(i)
                      }
                    }}
                    className={`absolute top-1 left-1 flex size-[16px] items-center justify-center rounded-full bg-black/70 text-white/80 backdrop-blur-xs transition hover:bg-red-500/85 hover:text-white focus-visible:opacity-100 ${
                      isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                    }`}
                  >
                    <X size={10} aria-hidden />
                  </span>
                )}
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={v.starred ? `Unstar variation ${i + 1}` : `Star variation ${i + 1}`}
                  aria-pressed={Boolean(v.starred)}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleStar(i)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      toggleStar(i)
                    }
                  }}
                  className={`absolute top-1 right-1 flex size-[16px] items-center justify-center rounded-full bg-black/60 backdrop-blur-xs transition ${
                    v.starred ? 'text-[#ffd15f]' : 'text-white/55 hover:text-white'
                  }`}
                >
                  <Star size={10} fill={v.starred ? 'currentColor' : 'none'} aria-hidden />
                </span>
              </span>
            </button>
          )
        })}
        <button
          type="button"
          aria-label="Add variation"
          disabled={!style || variations.length >= 50 || !footage.length}
          onClick={addVariation}
          className={`flex shrink-0 items-center justify-center rounded-[10px] border border-dotted border-white/25 bg-white/[0.015] text-white/45 transition hover:border-white/50 hover:text-white disabled:opacity-30 ${
            compact ? 'h-[78px] w-[46px]' : 'h-[88px] w-[52px]'
          }`}
        >
          <Plus size={15} aria-hidden />
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#09090b] text-ink">
      {/* Hidden audio upload input triggered by header + NEW PROJECT */}
      <input
        ref={songInputRef}
        type="file"
        accept=".mp3,.wav,.m4a"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void upload(file)
        }}
      />

      {/* SVG organic ink bleed filter for INKED style chips */}
      <svg aria-hidden width="0" height="0" className="absolute">
        <filter id="la2-ink-chip" x="-20%" y="-30%" width="140%" height="160%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="0.5" result="spread" />
          <feComponentTransfer in="spread" result="ink">
            <feFuncA type="table" tableValues="0 0 0.57 1 1 1 1 1 1" />
          </feComponentTransfer>
          <feTurbulence type="turbulence" baseFrequency="0.5 0.7" numOctaves="2" seed="4" result="tooth" />
          <feDisplacementMap in="ink" in2="tooth" scale="0.99" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>

      {/* Viryl 56px Top Bar */}
      <header className="relative z-20 flex h-[56px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.09] bg-[#0a0a0c] px-3 md:gap-3 md:px-4 lg:px-5">
        {/* Left: pure-white horizontal wireframe globe mark + bold lowercase wordmark */}
        <button
          type="button"
          onClick={() => {
            setSheet(null)
            setExportsOpen(false)
          }}
          className="flex shrink-0 items-center gap-2 text-white transition hover:opacity-85 lg:gap-2.5"
        >
          <BrandMark />
          <span className="text-[19px] leading-none font-bold tracking-[-0.03em] text-white lowercase">
            beatcut
          </span>
        </button>

        {/* Center: Floating capsule nav */}
        <nav
          aria-label="Workspace"
          className="hidden min-w-0 shrink items-center gap-0.5 rounded-full border border-white/[0.09] bg-[#0b0b0d] p-1 md:flex"
        >
          {(
            [
              { id: 'Studio', label: 'Studio', onClick: () => { setSheet(null); setExportsOpen(false) } },
              { id: 'Lyrics', label: 'Lyrics', onClick: () => { setExportsOpen(false); setSheet('Words') } },
              { id: 'Presets', label: 'Presets', onClick: () => { setExportsOpen(false); setSheet('More') } },
              { id: 'Exports', label: 'Exports', onClick: () => { setExportsOpen(true) } },
            ] as const
          ).map((item) => {
            const isActive = activeNav === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-medium transition lg:px-4 lg:text-[12.5px] ${
                  isActive
                    ? 'border border-white/[0.12] bg-[#232323] text-white'
                    : 'border border-transparent text-[#88888e] hover:text-white/80'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </nav>

        {/* Right: + NEW PROJECT dot-textured pill, ? help circle, Tasks status pill */}
        <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
          <button
            type="button"
            disabled={uploading}
            aria-label="New project"
            onClick={() => songInputRef.current?.click()}
            className="relative inline-flex h-[34px] shrink-0 items-center gap-1.5 overflow-hidden rounded-full border border-white/[0.22] bg-[#0c0c0e] px-2.5 text-[10.5px] font-semibold tracking-[0.12em] whitespace-nowrap text-white uppercase transition hover:border-white/40 hover:bg-white/[0.05] disabled:opacity-50 lg:px-3.5"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-45"
              style={{
                backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.22) 0.9px, transparent 1px)',
                backgroundSize: '4.5px 4.5px',
                maskImage: 'radial-gradient(ellipse 75% 85% at 50% 50%, #000, transparent 90%)',
                WebkitMaskImage: 'radial-gradient(ellipse 75% 85% at 50% 50%, #000, transparent 90%)',
              }}
            />
            <Plus size={12} className="relative z-[1]" aria-hidden />
            <span className="relative z-[1] hidden lg:inline">{uploading ? 'Analyzing…' : 'New project'}</span>
          </button>

          <div ref={helpRef} className="relative hidden sm:block">
            <button
              type="button"
              aria-label="Keyboard shortcuts"
              aria-expanded={helpOpen}
              onClick={() => setHelpOpen((o) => !o)}
              className="flex size-[34px] items-center justify-center rounded-full border border-white/[0.12] bg-[#141416] text-white/70 transition hover:border-white/25 hover:text-white"
            >
              <HelpCircle size={15} aria-hidden />
            </button>
            {helpOpen && (
              <div className="viryl-popover absolute right-0 top-full z-30 mt-2 w-64 rounded-xl p-3.5 text-[11px] text-white/70">
                <p className="mb-2 text-[9.5px] font-semibold tracking-[0.2em] text-white/45 uppercase">Shortcuts</p>
                <div className="space-y-1.5">
                  {[
                    ['Space', 'Play / Pause'],
                    ['S', 'Shuffle shots'],
                    ['B', 'Split shot at playhead'],
                    ['D', 'Duplicate shot'],
                    ['⌫ / Del', 'Remove selected shot'],
                    ['M', 'Mute / Unmute'],
                    ['← / →', 'Prev / Next shot'],
                    ['⇧ + ← / →', 'Jump ±1s'],
                    ['− / = / 0', 'Timeline zoom / Fit'],
                    ['⌘ / Ctrl + Z', 'Undo'],
                    ['⌘⇧Z / Ctrl+Y', 'Redo'],
                    ['Esc', 'Close overlay'],
                  ].map(([k, desc]) => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <span className="text-white/55">{desc}</span>
                      <kbd className="viryl-kbd whitespace-nowrap">{k}</kbd>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setBatchIds(projects.map((p) => p.id))
              setBatchNote(null)
              setBatchOpen(true)
            }}
            disabled={projects.length < 1}
            className="hidden h-[34px] items-center gap-1.5 rounded-full border border-white/[0.10] bg-[#141416] px-3 text-[10.5px] font-semibold tracking-[0.12em] text-white/80 uppercase transition hover:border-white/25 hover:text-white disabled:opacity-40 lg:inline-flex"
          >
            <Layers size={12} aria-hidden /> Batch
          </button>

          <button
            type="button"
            onClick={() => {
              setExportsOpen(true)
            }}
            className="relative inline-flex h-[34px] items-center gap-2 overflow-hidden rounded-full border border-white/[0.10] bg-[#141416] px-3.5 text-[12px] font-medium text-white/90 transition hover:border-white/25"
          >
            {render.running && (
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 left-0 bg-[#00c884]/15 transition-[width] duration-300"
                style={{ width: `${renderShare}%` }}
              />
            )}
            <span className="relative z-[1] flex items-center gap-1.5">
              {render.running && <span className="size-1.5 animate-pulse rounded-full bg-[#00c884]" aria-hidden />}
              <span>Tasks</span>
            </span>
            <span className="relative z-[1] text-[11px] text-white/50 tabular-nums">
              {project ? (render.running ? `${renderShare}%` : doneCount > 0 ? `${doneCount} done` : `${renderCount} ready`) : 'idle'}
            </span>
            <ChevronDown size={12} className="relative z-[1] text-white/45" aria-hidden />
          </button>
        </div>
      </header>

      {(error || setup) && (
        <div role="alert" className="flex shrink-0 items-center justify-between border-b border-red-500/20 bg-red-500/10 px-4 py-2 text-xs text-red-300">
          <span>{error ?? setup}</span>
          {error && (
            <button type="button" onClick={() => setError(null)} className="ml-3 text-red-300/70 hover:text-red-200">
              <X size={14} aria-hidden />
            </button>
          )}
        </div>
      )}

      {/* 3-Panel Studio Workspace */}
      <div className="flex min-h-0 flex-1">
        {/* Left Control Panel (250px exact Viryl width) */}
        <aside className="hidden w-[250px] shrink-0 overflow-y-auto border-r border-white/[0.12] bg-[#09090b] p-4 md:block">
          {lookColumn ?? (projectCard ? (
            <div className="flex flex-col gap-4">
              {projectCard}
              <div className="rounded-xl border border-dashed border-white/[0.10] bg-white/[0.02] p-4 text-center">
                <Film size={18} className="mx-auto mb-2 text-white/25" aria-hidden />
                <p className="text-xs font-medium text-white/60">No footage yet</p>
                <p className="mt-1 text-[11px] text-white/35">Add MP4 or MOV clips on the right to preview and style.</p>
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col justify-center text-center">
              <Music size={20} className="mx-auto mb-2 text-white/25" aria-hidden />
              <p className="text-xs font-medium text-white/60">No song loaded</p>
              <p className="mt-1 text-[11px] text-white/35">Drop a track to unlock filters, styles, and beat cuts.</p>
            </div>
          ))}
        </aside>

        {/* Center Stage */}
        <main className="flex min-w-0 flex-1 flex-col bg-[#09090b]">
          {project && style && trim && current ? (
            <>
              {/* Upper Preview Area: Lower-left Horizontal Variations + Centered Titanium Device Bezel */}
              <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-3 py-3 md:px-5">
                <div aria-hidden className="pointer-events-none absolute inset-0 viryl-dot-ground viryl-dots-fade-top opacity-[0.14]" />

                {/* Desktop Horizontal Variations Row (lower-left corner, clear of phone bezel) */}
                <div className="hidden md:block absolute bottom-4 left-4 z-[2]">{variationCards(false)}</div>

                {/* Viryl Titanium Phone Bezel + Filter-Switch 45° Halftone Glow Pulse */}
                <div className="relative z-[1] flex h-full max-h-[min(600px,74dvh)] shrink-0 items-center justify-center">
                  <div className="relative h-full aspect-[9/17.3]">
                    {/* Outward 45° diagonal halftone-dot halo pulse on filter/variation switch */}
                    <div
                      ref={glowElRef}
                      aria-hidden
                      className="pointer-events-none absolute -inset-[20px] rounded-[46px] opacity-0"
                      style={{
                        backgroundImage:
                          'radial-gradient(circle, rgba(255,255,255,0.78) 1.25px, transparent 1.55px)',
                        backgroundSize: '5px 5px',
                        transformOrigin: 'center',
                        maskImage: 'radial-gradient(ellipse 68% 60% at 50% 50%, #000 68%, transparent 100%)',
                        WebkitMaskImage: 'radial-gradient(ellipse 68% 60% at 50% 50%, #000 68%, transparent 100%)',
                      }}
                    />
                    {/* Luminous crisp white bezel rim glow */}
                    <div
                      ref={rimElRef}
                      aria-hidden
                      className="pointer-events-none absolute -inset-[2px] rounded-[30px] opacity-0"
                      style={{
                        boxShadow:
                          '0 0 0 1.5px rgba(255,255,255,0.92), 0 0 26px 3px rgba(255,255,255,0.34), 0 0 58px 8px rgba(255,255,255,0.12)',
                      }}
                    />

                    {/* Phone Chassis */}
                    <div
                      className="relative flex size-full flex-col p-[9px] pb-0"
                      style={{
                        borderRadius: 28,
                        background: 'linear-gradient(180deg, #171719 0%, #0e0e10 55%, #0a0a0c 100%)',
                        boxShadow:
                          '0 0 0 1px rgba(255,255,255,0.10), 0 0 0 2px rgba(0,0,0,0.9), inset 0 1px 0 rgba(255,255,255,0.10), 0 40px 90px -28px rgba(0,0,0,0.95)',
                      }}
                    >
                      <div className="relative min-h-0 flex-1">
                        <LivePreview
                          project={project}
                          style={style}
                          variation={current}
                          trim={trim}
                          playing={player.playing}
                          muted={muted}
                          onToggleMute={() => setMuted((on) => !on)}
                          onFilterSwitch={triggerBezelGlow}
                          time={player.position}
                        />
                      </div>
                      <div className="relative flex h-[54px] shrink-0 items-center justify-center">
                        <button
                          type="button"
                          disabled={!canRender}
                          onClick={() => generate(false)}
                          className="group/cta relative inline-flex items-center justify-center overflow-hidden rounded-full border border-white/[0.18] bg-[#0d0d0d] px-6 py-[8px] transition hover:border-white/38 hover:bg-[#141416] disabled:opacity-40"
                          style={{
                            boxShadow:
                              'inset 0 1px 0 rgba(255,255,255,0.06), inset 0 -1px 0 rgba(255,255,255,0.16), 0 8px 22px -12px rgba(0,0,0,0.9)',
                          }}
                        >
                          <span
                            aria-hidden
                            className="pointer-events-none absolute inset-0 opacity-60 transition-opacity group-hover/cta:opacity-90"
                            style={{
                              backgroundImage:
                                'radial-gradient(circle, rgba(255,255,255,0.22) 0.9px, transparent 1px)',
                              backgroundSize: '4.4px 4.4px',
                              maskImage:
                                'radial-gradient(ellipse 70% 100% at 50% 50%, rgba(0,0,0,0.15) 35%, #000 100%)',
                              WebkitMaskImage:
                                'radial-gradient(ellipse 70% 100% at 50% 50%, rgba(0,0,0,0.15) 35%, #000 100%)',
                            }}
                          />
                          <span className="relative z-[1] text-[10px] font-semibold tracking-[0.22em] whitespace-nowrap text-white/95 uppercase">
                            {render.running
                              ? `Rendering ${renderShare}%`
                              : renderCount === 1
                                ? 'Render video'
                                : `Render ${renderCount}`}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Compact Horizontal Variation Strip (mobile only) */}
                <div className="relative z-[1] w-full max-w-md md:hidden">{variationCards(true)}</div>

                {/* Floating non-blocking Undo / Status Toast (anchored cleanly inside preview stage) */}
                {toast && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="viryl-toast absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-full px-3.5 py-2 text-[11px] font-medium text-white/90"
                  >
                    <span className="whitespace-nowrap">{toast.message}</span>
                    {toast.undo && undoStack.length > 0 && (
                      <button
                        type="button"
                        onClick={handleUndo}
                        className="rounded-full bg-[#00c884]/15 px-2 py-0.5 text-[10px] font-semibold text-[#00c884] uppercase transition hover:bg-[#00c884]/25"
                      >
                        Undo
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Dismiss notice"
                      onClick={() => setToast(null)}
                      className="text-white/45 transition hover:text-white"
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </div>
                )}
              </div>

              {/* Viryl Bottom Docked Transport + Bordered Timeline */}
              <div className="shrink-0 select-none border-t border-white/[0.10] bg-[#0c0c0c] px-3 pt-2 pb-2.5 md:px-4">
                <div className="mb-2 flex min-h-9 flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                  {/* Left transport controls */}
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={player.playing ? 'Pause' : 'Play'}
                      onClick={player.toggle}
                      className="flex size-8 shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[#18181b] text-white transition hover:bg-white/[0.14] active:scale-95"
                    >
                      {player.playing ? <Pause size={13} /> : <Play size={13} className="translate-x-px" />}
                    </button>
                    <button
                      type="button"
                      aria-label="Back to the start"
                      onClick={() => seekAndSync(trim.start)}
                      className="flex size-8 shrink-0 items-center justify-center rounded-full text-white/50 transition hover:bg-white/[0.08] hover:text-white active:scale-95"
                    >
                      <RotateCcw size={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={muted ? 'Unmute' : 'Mute'}
                      onClick={() => setMuted((on) => !on)}
                      className="flex size-8 shrink-0 items-center justify-center rounded-full text-white/50 transition hover:bg-white/[0.08] hover:text-white active:scale-95"
                    >
                      {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    </button>

                    <span className="mx-0.5 hidden h-4 w-px shrink-0 bg-white/[0.10] sm:inline-block" aria-hidden />

                    <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
                      <ZoomIn size={14} className="shrink-0 text-white/40" aria-hidden />
                      <input
                        type="range"
                        aria-label="Timeline zoom"
                        min={1}
                        max={3}
                        step={0.1}
                        value={timelineZoom}
                        onChange={(e) => setTimelineZoom(Number(e.target.value))}
                        className="viryl-range w-16 cursor-pointer xl:w-20"
                      />
                      {timelineZoom > 1.01 && (
                        <button
                          type="button"
                          onClick={() => setTimelineZoom(1)}
                          title="Fit timeline (0)"
                          className="rounded border border-white/[0.12] bg-white/[0.05] px-1.5 py-0.5 text-[9px] font-semibold text-white/70 tabular-nums transition hover:border-white/30 hover:text-white"
                        >
                          1×
                        </button>
                      )}
                    </div>

                    <span className="ml-1 hidden shrink-0 whitespace-nowrap text-[10.5px] font-medium tabular-nums text-white/45 sm:inline">
                      {formatTime(Math.max(0, clock - trim.start))}
                      <span className="text-white/25"> / {formatTime(totalDuration)}</span>
                    </span>
                  </div>

                  {/* Right Viryl transport action pills (single clean row — Frame lives in shot bar below) */}
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={undoStack.length === 0}
                      onClick={handleUndo}
                      title="Undo (⌘Z)"
                      className="inline-flex h-[28px] shrink-0 items-center gap-1 rounded-lg border border-white/[0.09] bg-[#141416] px-2 text-[9.5px] font-semibold tracking-[0.09em] whitespace-nowrap text-white/70 uppercase transition hover:border-white/25 hover:text-white disabled:opacity-35"
                    >
                      <Undo2 size={11} aria-hidden />
                      <span className="hidden sm:inline">Undo</span>
                    </button>

                    <button
                      type="button"
                      disabled={redoStack.length === 0}
                      onClick={handleRedo}
                      title="Redo (⌘⇧Z)"
                      aria-label="Redo"
                      className="inline-flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-lg border border-white/[0.09] bg-[#141416] text-white/70 transition hover:border-white/25 hover:text-white disabled:opacity-35"
                    >
                      <Redo2 size={11} aria-hidden />
                    </button>

                    <button
                      type="button"
                      onClick={doShuffle}
                      title="Shuffle shots (S)"
                      className="inline-flex h-[28px] shrink-0 items-center gap-1 rounded-lg border border-white/[0.12] bg-[#141416] px-2.5 text-[9.5px] font-semibold tracking-[0.09em] whitespace-nowrap text-white/85 uppercase transition hover:bg-white/[0.07] active:scale-95"
                    >
                      <Shuffle size={11} aria-hidden />
                      Shuffle
                    </button>

                    {/* Honest Beat Synced / Custom · Rebeat pill with Prev / Next shot steppers */}
                    <div
                      className={`inline-flex h-[28px] shrink-0 items-center overflow-hidden rounded-lg border ${
                        timelineEdited
                          ? 'border-amber-400/35 bg-amber-400/[0.10] text-amber-200'
                          : 'border-[#00c884]/35 bg-[#00c884]/[0.10] text-[#00c884]'
                      }`}
                    >
                      {timelineEdited ? (
                        <button
                          type="button"
                          onClick={rebeatSync}
                          title="Re-snap durations to beat grid while keeping your chosen clips"
                          className="inline-flex h-full items-center gap-1 px-2 text-[10px] font-semibold tracking-[0.02em] whitespace-nowrap transition hover:bg-amber-400/15"
                        >
                          <RotateCcw size={10} aria-hidden />
                          <span>Custom · Rebeat</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 text-[10px] font-semibold tracking-[0.02em] whitespace-nowrap">
                          <Check size={11} aria-hidden />
                          <span className="hidden sm:inline">Beat Synced</span>
                          <span className="sm:hidden">Synced</span>
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label="Previous shot"
                        onClick={() => jumpToShot(safeShot - 1)}
                        className={`flex h-full w-5 items-center justify-center border-l transition ${
                          timelineEdited
                            ? 'border-amber-400/25 text-amber-200/80 hover:bg-amber-400/15 hover:text-amber-100'
                            : 'border-[#00c884]/25 text-[#00c884]/80 hover:bg-[#00c884]/15 hover:text-[#00c884]'
                        }`}
                      >
                        <ChevronLeft size={11} aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label="Next shot"
                        onClick={() => jumpToShot(safeShot + 1)}
                        className={`flex h-full w-5 items-center justify-center border-l transition ${
                          timelineEdited
                            ? 'border-amber-400/25 text-amber-200/80 hover:bg-amber-400/15 hover:text-amber-100'
                            : 'border-[#00c884]/25 text-[#00c884]/80 hover:bg-[#00c884]/15 hover:text-[#00c884]'
                        }`}
                      >
                        <ChevronRight size={11} aria-hidden />
                      </button>
                    </div>

                    {/* 0.5× | 1× | 2× Pacing speed pill */}
                    <div className="hidden h-[28px] shrink-0 items-center rounded-lg border border-white/[0.09] bg-[#141416] p-[2px] md:flex">
                      {PACING_OPTIONS.map((opt) => {
                        const activeRate = style.cut_density === opt.value
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              void changeStyle(project.id, { ...style, cut_density: opt.value })
                              if (timelineEdited) {
                                showToast('Custom cuts kept — click Custom · Rebeat to re-snap pacing')
                              }
                            }}
                            className={`h-full rounded-[6px] px-1.5 text-[10px] font-medium whitespace-nowrap tabular-nums transition ${
                              activeRate ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/75'
                            }`}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>

                    {/* Beat zoom pulse quick toggle */}
                    <button
                      type="button"
                      aria-pressed={Boolean(style.beat_zoom)}
                      title="Toggle subtle zoom pulse on beats"
                      onClick={() => changeStyle(project.id, { ...style, beat_zoom: !style.beat_zoom })}
                      className={`hidden h-[28px] shrink-0 items-center rounded-lg border px-2 text-[9.5px] font-semibold tracking-[0.06em] whitespace-nowrap uppercase transition lg:inline-flex ${
                        style.beat_zoom
                          ? 'border-white/[0.16] bg-white/[0.07] text-white'
                          : 'border-white/[0.07] bg-transparent text-white/40 hover:text-white/70'
                      }`}
                    >
                      Beat Zoom
                    </button>
                  </div>
                </div>

                <ShotTimeline
                  shots={current.shots}
                  lengths={lengths}
                  clips={clips}
                  footage={footage}
                  beats={project.beats}
                  trim={trim}
                  zoom={timelineZoom}
                  playProgress={playProgress}
                  playheadSec={Math.max(0, clock - trim.start)}
                  playing={player.playing}
                  globalFilter={current.filter ?? style.video_filter}
                  showRebeat={false}
                  selected={safeShot}
                  secondMarkers={secondMarkers}
                  beatTicks={beatTicks}
                  shuffleKey={shuffleKey}
                  edited={timelineEdited}
                  onSelect={(index) => jumpToShot(index)}
                  onSelectOnly={(index) => setShot(Math.max(0, Math.min(index, current.shots.length - 1)))}
                  onOpen={openClip}
                  onSeekShare={(share) => seekAndSync(trim.start + share * totalDuration)}
                  onBeginEdit={beginShotEdit}
                  onChange={applyShots}
                  onDropClip={replaceShotAt}
                  onSwap={swapSingleShot}
                  onRebeat={rebeatSync}
                />
              </div>
            </>
          ) : (
            <div className="flex w-full max-w-lg flex-1 flex-col items-center justify-center gap-6 self-center px-6 py-8">
              <div className="text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00c884]/35 bg-[#00c884]/[0.10] px-3 py-1 text-[10px] font-semibold tracking-[0.14em] text-[#00c884] uppercase">
                  <Check size={11} aria-hidden />
                  Beat synced · Local only
                </span>
                <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white">
                  {project ? 'Add footage to preview' : 'Turn a song into endless videos'}
                </h1>
                <p className="mt-2 text-sm text-white/45">
                  {project
                    ? 'Upload MP4 or MOV clips to build your beat-synced cuts.'
                    : 'Upload a track, pick your 30-second section, style it, and render up to 50 variations.'}
                </p>
                {project && !footage.length && (
                  <button
                    type="button"
                    onClick={() => setSheet('Media')}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[11px] font-semibold tracking-[0.1em] text-black uppercase transition hover:bg-zinc-200 md:hidden"
                  >
                    <Film size={13} aria-hidden /> Add footage
                  </button>
                )}
              </div>
              {!project && (
                <div className="viryl-card w-full rounded-2xl bg-[#0d0d0d]/90 p-5">
                  {songColumn}
                  <div className="mt-5 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-4 text-center text-[11px] text-white/40">
                    <div>
                      <span className="block font-semibold text-white">1. Drop song</span>
                      Auto BPM & sections
                    </div>
                    <div>
                      <span className="block font-semibold text-white">2. Filter & style</span>
                      Real WebGL2 looks
                    </div>
                    <div>
                      <span className="block font-semibold text-white">3. Render batch</span>
                      Up to 50 variations
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Right Panel: Media (273.5px exact Viryl width) */}
        <aside className="hidden min-h-0 w-[273px] shrink-0 flex-col border-l border-white/[0.12] bg-[#0a0a0c] md:flex">
          {clipView === 'open' && selectedShot && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">{clipPanel(false)}</div>
          )}
          <div className={`min-h-0 flex-1 flex-col p-4 ${clipView === 'open' && selectedShot ? 'hidden' : 'flex'}`}>
            {clipView === 'replacing' && (
              <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#00c884]/35 bg-[#00c884]/[0.08] px-3 py-2">
                <span className="min-w-0 flex-1 text-[10.5px] leading-snug text-white/80">
                  Pick footage for <span className="font-semibold text-white">shot {safeShot + 1}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setClipView('open')}
                  className="shrink-0 text-[9.5px] font-semibold tracking-[0.16em] text-white/55 uppercase transition hover:text-white"
                >
                  Cancel
                </button>
              </div>
            )}
            {media}
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="flex h-[64px] shrink-0 border-t border-white/[0.08] bg-[#0a0a0c] pb-[env(safe-area-inset-bottom)] md:hidden">
        {SHEETS.map(({ id, label, icon: Icon }) => {
          const isOpen = sheet === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSheet(isOpen ? null : id)}
              className={`flex flex-1 flex-col items-center justify-center gap-[6px] text-[8.5px] font-semibold tracking-[0.1em] uppercase whitespace-nowrap transition ${
                isOpen ? 'text-white' : 'text-white/45'
              }`}
            >
              <Icon size={18} strokeWidth={isOpen ? 1.9 : 1.5} aria-hidden />
              {label}
            </button>
          )
        })}
      </nav>

      {/* Slide-over / Bottom Sheet */}
      {sheet && (
        <div
          className="fixed inset-0 z-30 flex items-end bg-black/70 backdrop-blur-xs md:items-stretch md:justify-end"
          onClick={() => setSheet(null)}
        >
          <div
            className="flex max-h-[82dvh] w-full flex-col rounded-t-3xl border border-white/[0.09] bg-[#0a0a0c] md:h-full md:max-h-none md:w-[420px] md:rounded-none md:border-y-0 md:border-r-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
              <h2 className="text-xs font-semibold tracking-[0.16em] text-white uppercase">
                {SHEETS.find((s) => s.id === sheet)?.label ?? sheet}
              </h2>
              <button
                type="button"
                aria-label="Close panel"
                onClick={() => setSheet(null)}
                className="flex size-7 items-center justify-center rounded-full border border-white/[0.1] text-white/50 transition hover:text-white"
              >
                <X size={14} aria-hidden />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {sheet === 'Look' && (lookColumn ?? (projectCard ? (
                <div className="space-y-4">
                  {projectCard}
                  <p className="text-sm text-white/45">Add footage to preview and style.</p>
                </div>
              ) : <p className="text-sm text-white/45">Add a song first.</p>))}
              {sheet === 'Clip' && (clipPanel(true) || <p className="text-sm text-white/45">Tap a clip on the timeline.</p>)}
              {sheet === 'Song' && songColumn}
              {sheet === 'Media' && <div className="h-[60dvh]">{media}</div>}
              {sheet === 'Words' &&
                (project && trim ? (
                  <LyricsTab
                    key={project.id}
                    project={project}
                    trim={trim}
                    buffer={player.buffer}
                    onEdit={() => player.playing && player.toggle()}
                    onChange={(lyrics) => {
                      const targetId = project.id
                      setProject((now) => (now?.id === targetId ? { ...now, lyrics } : now))
                    }}
                  />
                ) : (
                  <p className="text-sm text-white/45">Add a song first.</p>
                ))}
              {sheet === 'More' && (
                <div className="space-y-6">
                  {project && style && (
                    <StyleTab
                      cover={project.cover ? coverUrl(project.id, project.cover) : null}
                      onCover={(file) =>
                        uploadCover(project.id, file).then(
                          ({ cover }) => setProject((now) => (now?.id === project.id ? { ...now, cover } : now)),
                          fail,
                        )
                      }
                      style={style}
                      onHookShown={() => {}}
                      onLookShown={(look) => {
                        pushUndo()
                        patchActive((item) => ({ ...item, look: resolveLook(look) }))
                      }}
                      onChange={(next) => changeStyle(project.id, next)}
                    />
                  )}
                  <FootageTab active excluded={project && excluded} onExcluded={(ids) => project && changeExcluded(project.id, ids)} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Multi-song album batch render */}
      {batchOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => !batchRunning && setBatchOpen(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0d0d0d] shadow-[0_30px_80px_rgba(0,0,0,0.9)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
              <h2 className="text-xs font-semibold tracking-[0.16em] text-white uppercase">Batch render</h2>
              <button
                type="button"
                aria-label="Close"
                disabled={batchRunning}
                onClick={() => setBatchOpen(false)}
                className="flex size-7 items-center justify-center rounded-full border border-white/[0.1] text-white/50 transition hover:text-white disabled:opacity-40"
              >
                <X size={14} aria-hidden />
              </button>
            </div>
            <div className="max-h-[50dvh] space-y-1 overflow-y-auto p-3">
              <p className="px-2 pb-2 text-[11px] text-white/45">
                Render every saved version of each song, one project after another.
              </p>
              {projects.map((p) => {
                const checked = batchIds.includes(p.id)
                return (
                  <label
                    key={p.id}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12px] text-white/80 transition hover:bg-white/[0.05]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={batchRunning}
                      onChange={() =>
                        setBatchIds((ids) => (checked ? ids.filter((id) => id !== p.id) : [...ids, p.id]))
                      }
                      className="size-3.5 accent-white"
                    />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    {batchProgress?.name === p.name && (
                      <span className="text-[10px] tabular-nums text-[#00c884]">
                        {Math.round(batchProgress.share * 100)}%
                      </span>
                    )}
                  </label>
                )
              })}
            </div>
            {batchProgress && (
              <div className="px-5 pb-2">
                <div className="mb-1 flex justify-between text-[10px] text-white/50 tabular-nums">
                  <span className="truncate">{batchProgress.name}</span>
                  <span>
                    {batchProgress.index + 1} / {batchProgress.total}
                  </span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-white/[0.10]">
                  <div
                    className="h-full rounded-full bg-white transition-[width] duration-300"
                    style={{ width: `${Math.round(batchProgress.share * 100)}%` }}
                  />
                </div>
              </div>
            )}
            {batchNote && <p className="px-5 pb-2 text-[11px] text-[#00c884]">{batchNote}</p>}
            <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] px-4 py-3">
              {batchRunning ? (
                <button
                  type="button"
                  onClick={() => {
                    batchCancel.current = true
                    if (batchCurrent.current) void cancelRender(batchCurrent.current).catch(() => {})
                  }}
                  className="rounded-full border border-white/[0.14] px-3.5 py-1.5 text-[10px] font-semibold tracking-[0.1em] text-white/80 uppercase transition hover:border-white/30 hover:text-white"
                >
                  Stop
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!batchIds.length}
                    onClick={() => void runBatch(true)}
                    className="rounded-full border border-white/[0.14] px-3.5 py-1.5 text-[10px] font-semibold tracking-[0.1em] text-white/80 uppercase transition hover:border-white/30 hover:text-white disabled:opacity-35"
                  >
                    Draft
                  </button>
                  <button
                    type="button"
                    disabled={!batchIds.length}
                    onClick={() => void runBatch(false)}
                    className="rounded-full bg-white px-4 py-1.5 text-[10px] font-semibold tracking-[0.12em] text-black uppercase transition hover:bg-zinc-200 disabled:opacity-35"
                  >
                    Render {batchIds.length} {batchIds.length === 1 ? 'project' : 'projects'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Exports / Render Modal */}
      {exportsOpen && project && style && (
        <div className="fixed inset-0 z-40 flex flex-col bg-[#09090b]">
          <div className="flex h-12 items-center justify-between border-b border-white/[0.08] bg-[#0a0a0c] px-5">
            <h2 className="text-xs font-semibold tracking-[0.16em] text-white uppercase">Rendered videos</h2>
            <button
              type="button"
              onClick={() => setExportsOpen(false)}
              className="rounded-full border border-white/[0.12] bg-white/[0.04] px-3.5 py-1.5 text-[10px] font-semibold tracking-[0.1em] text-white/85 uppercase transition hover:border-white/25 hover:text-white"
            >
              Back to studio
            </button>
          </div>
          <div className="min-h-0 flex-1 p-4">
            <VideoStage
              key={project.id}
              status={render.status}
              running={render.running}
              error={render.error}
              count={variations.length || style.variant_count}
              projectName={project.name}
              projectId={project.id}
              onGenerate={() => generate(false)}
              onPreview={() => generate(true)}
              onExport={(numbers) => render.run((id) => exportPreviews(id, numbers))}
              onSwap={(number, index, clip) => render.run((id) => swapShot(id, number, index, clip))}
              onCancel={render.cancel}
              onReveal={(number) => revealRender(project.id, number).catch(fail)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
