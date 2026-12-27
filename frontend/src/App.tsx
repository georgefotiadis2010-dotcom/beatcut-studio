import {
  ArrowUpRight,
  AudioWaveform,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
  RotateCcw,
  RotateCw,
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
  saveStyle,
  saveTempo,
  saveTrim,
  saveVariations,
  startRender,
  swapShot,
  thumbUrl,
  uploadCover,
  uploadSong,
  type Clip,
  type Project,
  type ProjectSummary,
  type Style,
  type Variation,
} from './api'
import captions from './captions.json'
import FileDrop from './components/FileDrop'
import FootageTab from './components/FootageTab'
import LivePreview from './components/LivePreview'
import LookPanel from './components/LookPanel'
import LyricsTab from './components/LyricsTab'
import MediaPanel from './components/MediaPanel'
import StyleTab from './components/StyleTab'
import TrimEditor from './components/TrimEditor'
import VideoStage from './components/VideoStage'
import { autoDirect, buildBeatPlan, FPS, iterateFromWinner, lookFor, shotsFor, toFrames } from './plan'
import { formatTime, windowAt, type Trim } from './trim'
import { useLoopPlayer } from './useLoopPlayer'
import { useRender } from './useRender'
import { resolveLook } from './web/captions'
import { DEFAULT_DOTS_COLOR, DEFAULT_DOTS_SIZE, DEFAULT_MONITOR_SCHEME } from './web/filters'

const LAST_PROJECT = 'beatcut.project'
const SHEETS = [
  { id: 'Look', label: 'Look', icon: Palette },
  { id: 'Song', label: 'Song', icon: Music },
  { id: 'Media', label: 'Media', icon: Film },
  { id: 'Words', label: 'Lyrics', icon: Mic },
  { id: 'More', label: 'More', icon: SlidersHorizontal },
] as const
type Sheet = (typeof SHEETS)[number]['id']

const PACING_OPTIONS: { value: Style['cut_density']; label: string }[] = [
  { value: '0.5', label: '0.5×' },
  { value: '1', label: '1×' },
  { value: '2', label: '2×' },
]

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
    filter_intensity: style.filter_intensity,
    show: preset && number <= 3 ? preset.show : style.show,
    shots: shotsFor(footage, lengths),
  }
}

function fitVariations(saved: Variation[], style: Style, footage: Clip[], lengths: number[]): Variation[] {
  const known = new Set(footage.map((c) => c.id))
  const count = Math.max(saved.length, style.variant_count, 1)
  return Array.from({ length: Math.min(50, count) }, (_, i) => {
    const prev = saved[i]
    const ok = prev && prev.shots.length === lengths.length && prev.shots.every((s) => known.has(s.clip))
    if (ok) return { ...prev, look: resolveLook(prev.look) }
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
          filter_intensity: prev.filter_intensity ?? made.filter_intensity,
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
  const [undoStack, setUndoStack] = useState<{ variations: Variation[]; excluded: string[] }[]>([])
  const [active, setActive] = useState(0)
  const [shot, setShot] = useState(0)
  const [shuffleKey, setShuffleKey] = useState(0)
  const [timelineZoom, setTimelineZoom] = useState(1)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [projectMenuOpen, setProjectMenuOpen] = useState(false)
  const [projectEditOpen, setProjectEditOpen] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [muted, setMuted] = useState(false)
  const [exportsOpen, setExportsOpen] = useState(false)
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

  const unsaved = useRef<{ id: string; style: Style } | null>(null)
  const saving = useRef(false)
  const songInputRef = useRef<HTMLInputElement>(null)
  const glowElRef = useRef<HTMLDivElement>(null)
  const rimElRef = useRef<HTMLDivElement>(null)
  const projectMenuRef = useRef<HTMLDivElement>(null)
  const helpRef = useRef<HTMLDivElement>(null)

  const render = useRender(project?.id ?? null)
  const player = useLoopPlayer(project ? audioUrl(project.id) : '', trim, muted)

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  const footage = useMemo(() => clips.filter((c) => !excluded.includes(c.id)), [clips, excluded])
  const lengths = project && trim && style ? lengthsOf(project, trim, style) : []
  const current = variations[active] ?? variations[0]
  const safeShot = Math.min(shot, Math.max(0, (current?.shots.length ?? 1) - 1))
  const playingClip = current?.shots[safeShot]?.clip ?? null
  const totalDuration = trim ? Math.max(0.1, trim.end - trim.start) : 0
  const playProgress = trim ? Math.min(100, Math.max(0, ((clock - trim.start) / totalDuration) * 100)) : 0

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

  // Dismiss popovers cleanly on outside click / Escape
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProjectMenuOpen(false)
        setProjectEditOpen(false)
        setHelpOpen(false)
        setRenaming(null)
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [projectMenuOpen, projectEditOpen, helpOpen])

  function pushUndo(snapshot: Variation[], excludedSnapshot = excluded) {
    setUndoStack((stack) => [...stack.slice(-24), { variations: snapshot, excluded: excludedSnapshot }])
  }

  function handleUndo() {
    setUndoStack((stack) => {
      if (!stack.length) return stack
      const previous = stack[stack.length - 1]
      setVariations(previous.variations)
      setActive((n) => Math.max(0, Math.min(n, previous.variations.length - 1)))
      if (project && previous.excluded.join(',') !== excluded.join(',')) {
        changeExcluded(project.id, previous.excluded)
      }
      return stack.slice(0, -1)
    })
  }

  function changeTrim(id: string, next: Trim) {
    setTrim(next)
    saveTrim(id, next).then(() => setError(null), fail)
  }

  async function changeStyle(id: string, next: Style) {
    setStyle(next)
    unsaved.current = { id, style: next }
    if (saving.current) return
    saving.current = true
    while (unsaved.current) {
      const save = unsaved.current
      unsaved.current = null
      await saveStyle(save.id, save.style).then(() => setError(null), fail)
    }
    saving.current = false
  }

  function changeExcluded(id: string, ids: string[]) {
    setExcluded(ids)
    saveExcludedClips(id, ids).then(() => setError(null), fail)
  }

  function open(next: Project) {
    localStorage.setItem(LAST_PROJECT, next.id)
    setProject(next)
    setStyle(next.style)
    setExcluded(next.excluded_clips ?? [])
    setVariations(next.variations ?? [])
    setUndoStack([])
    setActive(Math.max(0, Math.min(next.active_variation ?? 0, Math.max(0, (next.variations?.length ?? 1) - 1))))
    setShot(0)
    setProjectMenuOpen(false)
    setProjectEditOpen(false)
    setRenaming(null)
    if (next.trim_start !== null && next.trim_end !== null) setTrim({ start: next.trim_start, end: next.trim_end })
    else changeTrim(next.id, windowAt(next, next.suggested_start, 30))
  }

  useEffect(() => {
    getHealth().then((health) => {
      if (!health.ffmpeg_ok) setSetup("FFmpeg isn't installed, so clips and videos can't be made.")
      else if (!health.captions_ok) setSetup("This FFmpeg can't draw captions. Install a build that includes the subtitles filter.")
    }, fail)
    listProjects()
      .then(async (list) => {
        setProjects(list)
        const last = localStorage.getItem(LAST_PROJECT)
        const pick = list.find((p) => p.id === last) ?? list[0]
        if (pick) open(await getProject(pick.id))
      })
      .catch(fail)
    listClips().then(setClips, fail)
  }, [])

  useEffect(() => {
    if (!project || !trim || !style || !footage.length || !lengths.length) return
    setVariations((prev) => {
      const next = fitVariations(prev.length ? prev : project.variations ?? [], style, footage, lengths)
      setActive((n) => Math.max(0, Math.min(n, next.length - 1)))
      return next
    })
    setShot((n) => Math.max(0, Math.min(n, lengths.length - 1)))
  }, [project?.id, trim?.start, trim?.end, style?.cut_density, footage, lengths.join(',')])

  useEffect(() => {
    if (!project || !variations.length) return
    const timer = setTimeout(() => {
      saveVariations(project.id, variations, active).catch(fail)
    }, 250)
    return () => clearTimeout(timer)
  }, [project?.id, variations, active])

  useEffect(() => {
    if (!trim) return
    let frame = 0
    const tick = () => {
      setClock(player.position())
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [trim, player.position])

  useEffect(() => {
    if (!trim || !lengths.length) return
    const t = clock - trim.start
    let at = 0
    let index = 0
    while (index < lengths.length - 1 && t >= at + lengths[index]) {
      at += lengths[index]
      index++
    }
    setShot((now) => (player.playing ? index : now))
  }, [clock, trim, lengths, player.playing])

  function jumpToShot(index: number) {
    if (!trim || !current) return
    const clamped = Math.max(0, Math.min(index, current.shots.length - 1))
    setShot(clamped)
    const at = lengths.slice(0, clamped).reduce((sum, n) => sum + n, 0)
    player.seek(trim.start + at)
  }

  function toggleStar(index: number) {
    setVariations((list) => list.map((item, i) => (i === index ? { ...item, starred: !item.starred } : item)))
  }

  /** Keep the winner's look/filter/hook and roll fresh footage cuts for it. */
  function iterateWinner() {
    if (!current || !footage.length || !lengths.length) return
    const room = Math.max(0, 50 - variations.length)
    if (!room) return
    const fresh = iterateFromWinner(current, footage, lengths, Math.min(5, room))
    if (!fresh.length) return
    pushUndo(variations)
    setVariations((list) => [...list, ...fresh])
    setActive(variations.length)
    triggerBezelGlow()
  }

  function setShotFraming(panX: number) {
    patchActive((item) => ({
      ...item,
      shots: item.shots.map((s, i) => (i === safeShot ? { ...s, pan_x: panX } : s)),
    }))
  }

  function applyAutoDirect() {
    if (!project || !style) return
    void changeStyle(project.id, autoDirect(project, style))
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
      while (saving.current) await new Promise((resolve) => setTimeout(resolve, 50))
      if (project && variations.length) await saveVariations(project.id, variations, active)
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
    patchActive((item) => ({ ...item, shots: shotsFor(footage, lengths) }))
    setShuffleKey((k) => k + 1)
  }

  // Studio keyboard shortcuts (Space, S, M, Cmd/Ctrl+Z, ArrowLeft/Right)
  useEffect(() => {
    if (!project || !trim || !current) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (target?.isContentEditable) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        handleUndo()
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        player.toggle()
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        doShuffle()
      } else if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey) {
        setMuted((on) => !on)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        jumpToShot(safeShot - 1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        jumpToShot(safeShot + 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  async function upload(file: File) {
    setUploading(true)
    setError(null)
    try {
      const created = await uploadSong(file)
      setProjects((list) => [{ id: created.id, name: created.name }, ...list])
      open(created)
    } catch (e) {
      fail(e)
    } finally {
      setUploading(false)
    }
  }

  async function generate(draft: boolean) {
    if (!project) return
    while (saving.current) await new Promise((resolve) => setTimeout(resolve, 50))
    if (variations.length) await saveVariations(project.id, variations, active)
    setExportsOpen(true)
    await render.run((id) => startRender(id, draft))
  }

  function patchActive(change: (item: Variation) => Variation) {
    setVariations((list) => list.map((item, i) => (i === active ? change(item) : item)))
  }

  function replaceShot(clip: Clip) {
    if (!current || !lengths[safeShot]) return
    pushUndo(variations)
    const room = Math.max(0, clip.duration - lengths[safeShot] - 0.1)
    patchActive((item) => ({
      ...item,
      shots: item.shots.map((s, i) => (i === safeShot ? { clip: clip.id, start: Math.round(Math.random() * room * 1000) / 1000 } : s)),
    }))
  }

  function swapSingleShot(index: number) {
    if (!current || !footage.length || !lengths[index]) return
    const currentClip = current.shots[index]?.clip
    const candidates = footage.filter((c) => c.id !== currentClip)
    const pool = candidates.length ? candidates : footage
    const pick = pool[Math.floor(Math.random() * pool.length)]
    const room = Math.max(0, pick.duration - lengths[index] - 0.1)
    pushUndo(variations)
    patchActive((item) => ({
      ...item,
      shots: item.shots.map((s, i) => (i === index ? { clip: pick.id, start: Math.round(Math.random() * room * 1000) / 1000 } : s)),
    }))
  }

  function commitRename() {
    if (!project || renaming === null) return
    const name = renaming.trim()
    setRenaming(null)
    setProjectEditOpen(false)
    if (!name || name === project.name) return
    renameProject(project.id, name).then(() => {
      setProjects((list) => list.map((p) => (p.id === project.id ? { ...p, name } : p)))
      setProject((now) => (now?.id === project.id ? { ...now, name } : now))
    }, fail)
  }

  async function removeCurrentProject() {
    if (!project) return
    setProjectEditOpen(false)
    setProjectMenuOpen(false)
    if (!window.confirm(`Delete "${project.name}" and all its videos? Your footage stays.`)) return
    try {
      await deleteProject(project.id)
      const rest = projects.filter((p) => p.id !== project.id)
      setProjects(rest)
      if (rest[0]) open(await getProject(rest[0].id))
      else {
        setProject(null)
        setTrim(null)
        setStyle(null)
        setVariations([])
      }
    } catch (e) {
      fail(e)
    }
  }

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

  const lookColumn = project && style && current && (
    <div className="relative flex min-h-full flex-col gap-4 pb-14">
      {/* PROJECT selector + EDIT (moved from top bar into left panel, exact Viryl layout) */}
      <div ref={projectMenuRef} className="relative">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[9.5px] font-semibold tracking-[0.22em] text-white/45 uppercase">Project</span>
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
          onClick={() => {
            setProjectEditOpen(false)
            setProjectMenuOpen((openNow) => !openNow)
          }}
          className="flex w-full items-center gap-2.5 rounded-2xl border border-white/[0.12] bg-[#0d0d0d] p-2.5 text-left transition hover:border-white/[0.22]"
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
              {project.name}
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
                    onClick={() => getProject(p.id).then(open).catch(fail)}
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
          <span className="h-5 w-[3px] shrink-0 rounded-full bg-white" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-semibold text-white">
              {section?.label ?? 'section 1'}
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
      <div className="pointer-events-none sticky bottom-0 -mx-4 -mb-4 mt-auto flex justify-center bg-gradient-to-t from-[#09090b] via-[#09090b]/85 to-transparent pt-7 pb-3">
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
          onTempo={async (factor) => {
            try {
              const next = await saveTempo(project.id, factor)
              setProject(next)
              changeTrim(next.id, windowAt(next, trim.start, trim.end - trim.start))
            } catch (e) {
              fail(e)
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
      selectedShotNumber={safeShot + 1}
      onExcluded={(ids) => project && changeExcluded(project.id, ids)}
      onPick={replaceShot}
      onClips={setClips}
      onManage={() => setSheet('More')}
    />
  )

  const canRender = Boolean(project && !render.running && footage.length)
  const renderCount = Math.max(variations.length, 1)
  const doneCount = render.status?.videos.length ?? 0

  /** Horizontal Variations row matching real Viryl Studio (lower-left of center stage). */
  const variationCards = (compact: boolean) => (
    <div className="flex flex-col gap-2">
      <span className="flex items-baseline gap-1.5 pl-0.5">
        <span className="text-[9.5px] font-semibold tracking-[0.2em] text-white/50 uppercase">Variations</span>
        <span className="text-[9px] font-semibold tabular-nums text-white/65">
          {variations.length}
          <span className="text-white/30">/50</span>
        </span>
        <button
          type="button"
          onClick={iterateWinner}
          disabled={!footage.length || variations.length >= 50}
          title="Keep this version's look and roll 5 fresh cuts"
          className="ml-1 inline-flex items-center gap-1 rounded-full border border-white/[0.14] bg-white/[0.04] px-2 py-[3px] text-[8.5px] font-semibold tracking-[0.12em] text-white/70 uppercase transition hover:border-white/35 hover:text-white disabled:opacity-35"
        >
          <Repeat2 size={10} aria-hidden /> Iterate ×5
        </button>
      </span>
      <div className={`flex flex-row items-center gap-2 overflow-x-auto pb-1 ${compact ? 'max-w-full' : 'max-w-[190px] lg:max-w-[230px] xl:max-w-[265px] 2xl:max-w-[290px]'}`}>
        {variations.map((v, i) => {
          const isActive = i === active
          const thumb = v.shots[0]?.clip
          const vLook = resolveLook(v.look)
          const cfg = captions[vLook]
          const mode = v.show ?? style?.show ?? 'lyrics'
          const color = v.invert ? '#ffffff' : (v.color ?? style?.text_color ?? '#ffffff')
          return (
            <button
              key={i}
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
                compact ? 'h-[78px] w-[46px]' : 'h-[91.5px] w-[53.5px]'
              } rounded-[10px] ${
                isActive
                  ? 'border-2 border-white p-[2px] shadow-[0_10px_28px_-10px_rgba(0,0,0,0.95)]'
                  : 'border border-white/[0.12] opacity-55 hover:opacity-90'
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
                <span className="absolute inset-x-0 bottom-1 text-center text-[9.5px] font-bold tabular-nums text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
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
                      setVariations((list) => {
                        if (list.length <= 1) return list
                        const next = list.filter((_, idx) => idx !== i)
                        setActive((curr) => Math.max(0, Math.min(curr > i ? curr - 1 : curr, next.length - 1)))
                        return next
                      })
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.stopPropagation()
                        setVariations((list) => {
                          if (list.length <= 1) return list
                          const next = list.filter((_, idx) => idx !== i)
                          setActive((curr) => Math.max(0, Math.min(curr > i ? curr - 1 : curr, next.length - 1)))
                          return next
                        })
                      }
                    }}
                    className="absolute top-1 left-1 flex size-[16px] items-center justify-center rounded-full bg-black/65 text-white/75 opacity-0 backdrop-blur-xs transition group-hover:opacity-100 hover:bg-red-500/80 hover:text-white focus-visible:opacity-100"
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
                  className={`absolute top-1 right-1 flex size-[16px] items-center justify-center rounded-full bg-black/55 backdrop-blur-xs transition ${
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
          onClick={() => {
            if (!style) return
            const next = makeVariation(style, footage, lengths, variations.length + 1)
            setVariations((list) => [...list, next])
            setActive(variations.length)
            triggerBezelGlow()
          }}
          className={`flex shrink-0 items-center justify-center rounded-[10px] border border-dotted border-white/25 bg-white/[0.015] text-white/45 transition hover:border-white/50 hover:text-white disabled:opacity-30 ${
            compact ? 'h-[78px] w-[46px]' : 'h-[91.5px] w-[53.5px]'
          }`}
        >
          <Plus size={16} aria-hidden />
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
              <div className="absolute right-0 top-full z-30 mt-2 w-60 rounded-xl border border-white/[0.12] bg-[#111113] p-3.5 text-[11px] text-white/70 shadow-[0_20px_50px_rgba(0,0,0,0.9)]">
                <p className="mb-2 text-[9.5px] font-semibold tracking-[0.2em] text-white/45 uppercase">Shortcuts</p>
                <div className="space-y-1.5">
                  {[
                    ['Space', 'Play / Pause'],
                    ['S', 'Shuffle shots'],
                    ['M', 'Mute / Unmute'],
                    ['← / →', 'Prev / Next shot'],
                    ['⌘ / Ctrl + Z', 'Undo shot edit'],
                  ].map(([k, desc]) => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <span className="text-white/55">{desc}</span>
                      <kbd className="rounded border border-white/[0.12] bg-white/[0.05] px-1.5 py-0.5 font-mono text-[9.5px] text-white/85">
                        {k}
                      </kbd>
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
            className="inline-flex h-[34px] items-center gap-2 rounded-full border border-white/[0.10] bg-[#141416] px-3.5 text-[12px] font-medium text-white/90 transition hover:border-white/25"
          >
            <span>Tasks</span>
            <span className="text-[11px] text-white/45 tabular-nums">
              {project ? (render.running ? 'rendering…' : doneCount > 0 ? `${doneCount} done` : `${renderCount} ready`) : 'idle'}
            </span>
            <ChevronDown size={12} className="text-white/45" aria-hidden />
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
          {lookColumn ?? (
            <div className="flex h-full flex-col justify-center text-center">
              <Music size={20} className="mx-auto mb-2 text-white/25" aria-hidden />
              <p className="text-xs font-medium text-white/60">No song loaded</p>
              <p className="mt-1 text-[11px] text-white/35">Drop a track to unlock filters, styles, and beat cuts.</p>
            </div>
          )}
        </aside>

        {/* Center Stage */}
        <main className="flex min-w-0 flex-1 flex-col bg-[#09090b]">
          {project && style && trim && current ? (
            <>
              {/* Upper Preview Area: Horizontal Variations (lower-left) + Titanium Device Bezel */}
              <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-3 py-4 md:px-5">
                <div aria-hidden className="pointer-events-none absolute inset-0 viryl-dot-ground viryl-dots-fade-top opacity-[0.14]" />

                {/* Desktop Horizontal Variations Row (lower-left side, keeping full vertical space for preview) */}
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
                            Render video
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Mobile Horizontal Variation Strip */}
                <div className="relative z-[1] w-full max-w-sm md:hidden">{variationCards(true)}</div>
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
                      onClick={() => {
                        player.seek(trim.start)
                        setShot(0)
                      }}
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
                    </div>

                    <span className="ml-1 hidden shrink-0 whitespace-nowrap text-[10.5px] font-medium tabular-nums text-white/45 sm:inline">
                      {formatTime(Math.max(0, clock - trim.start))}
                      <span className="text-white/25"> / {formatTime(totalDuration)}</span>
                    </span>
                  </div>

                  {/* Right Viryl transport action pills (wraps cleanly on narrow viewports, zero clipping) */}
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {/* Per-shot framing (pan_x) for landscape clips */}
                    <div
                      className="hidden h-[28px] shrink-0 items-center gap-0.5 rounded-lg border border-white/[0.09] bg-[#141416] p-[2px] pl-2 md:flex"
                      title={`Framing for shot ${safeShot + 1}`}
                    >
                      <span className="pr-1 text-[9px] font-semibold tracking-[0.12em] whitespace-nowrap text-white/40 uppercase">Frame</span>
                      {(
                        [
                          ['L', 0],
                          ['C', 0.5],
                          ['R', 1],
                        ] as const
                      ).map(([label, value]) => {
                        const on = Math.abs((current.shots[safeShot]?.pan_x ?? 0.5) - value) < 0.01
                        return (
                          <button
                            key={label}
                            type="button"
                            aria-pressed={on}
                            aria-label={`Frame shot ${safeShot + 1} ${label === 'L' ? 'left' : label === 'C' ? 'center' : 'right'}`}
                            onClick={() => setShotFraming(value)}
                            className={`h-full w-6 rounded-[6px] text-[10px] font-semibold transition ${
                              on ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/75'
                            }`}
                          >
                            {label}
                          </button>
                        )
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={undoStack.length === 0}
                      onClick={handleUndo}
                      className="inline-flex h-[28px] shrink-0 items-center gap-1 rounded-lg border border-white/[0.09] bg-[#141416] px-2 text-[9.5px] font-semibold tracking-[0.09em] whitespace-nowrap text-white/70 uppercase transition hover:border-white/25 hover:text-white disabled:opacity-35"
                    >
                      <Undo2 size={11} aria-hidden />
                      <span className="hidden sm:inline">Undo</span>
                    </button>

                    <div className="inline-flex h-[28px] shrink-0 items-center overflow-hidden rounded-lg border border-white/[0.12] bg-[#141416]">
                      <button
                        type="button"
                        onClick={doShuffle}
                        className="inline-flex h-full items-center gap-1 px-2 text-[9.5px] font-semibold tracking-[0.09em] whitespace-nowrap text-white/85 uppercase transition hover:bg-white/[0.07] active:scale-95"
                      >
                        <Shuffle size={11} aria-hidden />
                        Shuffle
                      </button>
                      <button
                        type="button"
                        aria-label="Effects & presets"
                        onClick={() => setSheet('More')}
                        className="flex h-full w-6 items-center justify-center border-l border-white/[0.09] text-white/50 transition hover:bg-white/[0.07] hover:text-white"
                      >
                        <SlidersHorizontal size={11} aria-hidden />
                      </button>
                    </div>

                    {/* Emerald Beat Synced pill with Prev / Next shot steppers */}
                    <div className="inline-flex h-[28px] shrink-0 items-center overflow-hidden rounded-lg border border-[#00c884]/35 bg-[#00c884]/[0.10] text-[#00c884]">
                      <span className="inline-flex items-center gap-1 px-2 text-[10px] font-semibold tracking-[0.02em] whitespace-nowrap">
                        <Check size={11} aria-hidden />
                        <span className="hidden sm:inline">Beat Synced</span>
                        <span className="sm:hidden">Synced</span>
                      </span>
                      <button
                        type="button"
                        aria-label="Previous shot"
                        onClick={() => jumpToShot(safeShot - 1)}
                        className="flex h-full w-5 items-center justify-center border-l border-[#00c884]/25 text-[#00c884]/80 transition hover:bg-[#00c884]/15 hover:text-[#00c884]"
                      >
                        <ChevronLeft size={11} aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label="Next shot"
                        onClick={() => jumpToShot(safeShot + 1)}
                        className="flex h-full w-5 items-center justify-center border-l border-[#00c884]/25 text-[#00c884]/80 transition hover:bg-[#00c884]/15 hover:text-[#00c884]"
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
                            onClick={() => changeStyle(project.id, { ...style, cut_density: opt.value })}
                            className={`h-full rounded-[6px] px-1.5 text-[10px] font-medium whitespace-nowrap tabular-nums transition ${
                              activeRate ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/75'
                            }`}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>

                    {/* Beat zoom quick toggle */}
                    <button
                      type="button"
                      title="Toggle beat zoom pulse"
                      onClick={() => changeStyle(project.id, { ...style, beat_zoom: !style.beat_zoom })}
                      className={`hidden h-[28px] shrink-0 items-center rounded-lg px-2 text-[10px] font-medium whitespace-nowrap transition lg:inline-flex ${
                        style.beat_zoom ? 'text-white/85 hover:text-white' : 'text-white/35 hover:text-white/60'
                      }`}
                    >
                      {style.beat_zoom ? 'Zoom' : 'Off'}
                    </button>
                  </div>
                </div>

                {/* Bordered Scrubbable Timeline: Second Ruler + Beat Ticks + Flush 72.5px Shot Strip */}
                <div className="overflow-x-auto rounded-[6px] border border-white/[0.10] bg-[#09090b]">
                  <div
                    className="relative min-w-full cursor-pointer"
                    style={{ width: `${timelineZoom * 100}%` }}
                    onPointerDown={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect()
                      const share = Math.min(0.999, Math.max(0, (e.clientX - rect.left) / rect.width))
                      player.seek(trim.start + share * totalDuration)
                    }}
                  >
                    {/* Ruler with second numbers + beat half-ticks */}
                    <div className="relative h-[24px] border-b border-white/[0.06]" aria-hidden>
                      {secondMarkers.map((m) => (
                        <span
                          key={`sec-${m.sec}`}
                          className="absolute top-0 bottom-0 flex flex-col justify-between"
                          style={{ left: `${m.pct}%` }}
                        >
                          <span className="pl-1 font-mono text-[9px] leading-none text-white/40 tabular-nums pt-[3px]">
                            {Math.round(m.sec)}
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

                    {/* Flush edge-to-edge 72.5px shot strip (zero gaps) */}
                    <div className="relative flex h-[54px] gap-0 md:h-[72.5px]" aria-label="Shots">
                      {current.shots.map((item, i) => {
                        const isActive = i === safeShot
                        return (
                          <div
                            key={`${item.clip}-${i}`}
                            role="button"
                            tabIndex={0}
                            aria-pressed={isActive}
                            aria-label={`Shot ${i + 1}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              jumpToShot(i)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                jumpToShot(i)
                              }
                            }}
                            className="group relative min-w-0 overflow-hidden transition-[filter] duration-150"
                            style={{
                              flex: `${Math.max(0.25, lengths[i] ?? 1)} 1 0%`,
                              filter: isActive ? 'none' : 'brightness(0.72)',
                            }}
                          >
                            <img src={thumbUrl(item.clip)} alt="" className="size-full object-cover" />
                            <span
                              className="pointer-events-none absolute inset-0"
                              style={{
                                boxShadow: isActive
                                  ? 'inset 0 0 0 1.5px rgba(255,255,255,0.92)'
                                  : 'inset -1px 0 0 rgba(0,0,0,0.45)',
                              }}
                            />
                            {/* Hover Swap & Exclude controls (exact Viryl shot-hover layout) */}
                            <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/20 opacity-0 transition-opacity group-hover:opacity-100">
                              <button
                                type="button"
                                aria-label={`Swap shot ${i + 1}`}
                                title="Swap shot"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  swapSingleShot(i)
                                }}
                                className="pointer-events-auto flex size-6 items-center justify-center rounded-full bg-black/70 text-white/90 backdrop-blur-xs transition hover:scale-105 hover:bg-black"
                              >
                                <RotateCw size={11} aria-hidden />
                              </button>
                              <button
                                type="button"
                                aria-label={`Exclude clip from shot ${i + 1}`}
                                title="Replace & exclude clip"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (footage.length > 1) {
                                    pushUndo(variations, excluded)
                                    changeExcluded(project.id, [...excluded, item.clip])
                                  } else {
                                    swapSingleShot(i)
                                  }
                                }}
                                className="pointer-events-auto flex size-6 items-center justify-center rounded-full bg-black/70 text-white/80 backdrop-blur-xs transition hover:scale-105 hover:bg-red-500/80 hover:text-white"
                              >
                                <X size={11} aria-hidden />
                              </button>
                            </span>
                          </div>
                        )
                      })}

                      {/* White flash pulse on shuffle */}
                      {shuffleKey > 0 && (
                        <span
                          key={shuffleKey}
                          aria-hidden
                          className="pointer-events-none absolute inset-0 bg-white"
                          style={{ animation: 'shuffle-flash 450ms ease-out forwards' }}
                        />
                      )}
                    </div>

                    {/* Full-height white playhead + inverted triangle caret */}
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
                    ? 'Upload MP4 or MOV clips on the right to build your beat-synced cuts.'
                    : 'Upload a track, pick your 30-second section, style it, and render up to 50 variations.'}
                </p>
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
        <aside className="hidden min-h-0 w-[273px] shrink-0 flex-col border-l border-white/[0.12] bg-[#0a0a0c] p-4 md:flex">
          {media}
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
              {sheet === 'Look' && (lookColumn ?? <p className="text-sm text-white/45">Add a song first.</p>)}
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
                    onChange={(lyrics) => setProject((now) => (now ? { ...now, lyrics } : now))}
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
                      onLookShown={(look) => patchActive((item) => ({ ...item, look }))}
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
