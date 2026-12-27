import {
  Check,
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  FolderOpen,
  Layers,
  LoaderCircle,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  clipUrl,
  deleteClip,
  listBoards,
  listClips,
  thumbUrl,
  uploadClips,
  type Board,
  type Clip,
  type ClipColor,
} from '../api'
import { formatTime } from '../trim'
import {
  COLOR_GLOW,
  COLOR_LABEL,
  COLOR_ORDER,
  COLOR_SWATCH,
  addLocalColorSortMeta,
  enrichLocalClipsColorMeta,
  sortClipsByColor,
} from '../web/packs'

type Props = {
  excluded: string[]
  playingClip: string | null
  selectedShotNumber: number
  onExcluded: (ids: string[]) => void
  onPick: (clip: Clip) => void
  onClips: (clips: Clip[]) => void
  onManage?: () => void
  /** Bump to force a reload of clips/boards from storage. */
  refreshKey?: number
  /** Optional clip IDs currently placed in the active variation's timeline (repeats show count). */
  usedClipIds?: string[]
  /** Optional clip ID backing the currently selected timeline shot (bright active ring). */
  activeShotClipId?: string | null
}

function aspectLabel(width: number, height: number): string {
  if (!width || !height) return ''
  const r = width / height
  if (r < 0.7) return '9:16'
  if (r > 1.35) return '16:9'
  if (r >= 0.9 && r <= 1.1) return '1:1'
  return r < 1 ? '4:5' : '4:3'
}

/** Right studio panel: source filter, search, color sorting, hover preview, upload, and drag/tap clip grid. */
export default function MediaPanel({
  excluded,
  playingClip,
  selectedShotNumber,
  onExcluded,
  onPick,
  onClips,
  onManage,
  refreshKey = 0,
  usedClipIds,
  activeShotClipId,
}: Props) {
  const [clips, setClips] = useState<Clip[]>([])
  const [boards, setBoards] = useState<Board[]>([])
  const [loading, setLoading] = useState(true)
  const [source, setSource] = useState('all')
  const [search, setSearch] = useState('')
  const [color, setColor] = useState<ClipColor | null>(null)
  const [usage, setUsage] = useState<'all' | 'in-use' | 'unused'>('all')
  const [sortMode, setSortMode] = useState<'recent' | 'color'>('recent')
  const [colorMetaVersion, setColorMetaVersion] = useState(0)
  const [colorMenuOpen, setColorMenuOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deletedNotice, setDeletedNotice] = useState<string | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [hoveredPreviewId, setHoveredPreviewId] = useState<string | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const mountedRef = useRef(true)
  const hoverTimerRef = useRef<number | null>(null)
  const noticeTimerRef = useRef<number | null>(null)

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
  }

  const showDeletedNotice = (name: string) => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    setDeletedNotice(name)
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null
      if (mountedRef.current) setDeletedNotice(null)
    }, 4000)
  }

  const reload = () =>
    Promise.all([listClips(), listBoards()]).then(
      ([next, saved]) => {
        if (!mountedRef.current) return
        setClips(next)
        setBoards(saved)
        setLoading(false)
        onClips(next)
      },
      (e: Error) => {
        if (!mountedRef.current) return
        setLoading(false)
        setError(e.message)
      },
    )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearHoverTimer()
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [refreshKey])

  useEffect(() => {
    if (sortMode !== 'color' || !clips.length) return
    let active = true
    void enrichLocalClipsColorMeta(clips).then(() => {
      if (active && mountedRef.current) setColorMetaVersion((v) => v + 1)
    })
    return () => {
      active = false
    }
  }, [sortMode, clips])

  const packs = [...new Set(clips.map((c) => c.pack_tag))].sort()
  const board = boards.find((b) => `board:${b.id}` === source)
  const inSource = clips.filter((c) => {
    if (source === 'all') return true
    if (source.startsWith('pack:')) return c.pack_tag === source.slice(5)
    if (board) return board.clips.includes(c.id)
    return true
  })
  const left = useMemo(() => new Set(excluded), [excluded])
  const usedCounts = useMemo(() => {
    const map = new Map<string, number>()
    if (!usedClipIds) return map
    for (const id of usedClipIds) map.set(id, (map.get(id) ?? 0) + 1)
    return map
  }, [usedClipIds])

  const inUseCount = inSource.filter((c) => !left.has(c.id)).length
  const unusedCount = inSource.length - inUseCount
  const query = search.trim().toLowerCase()

  const filtered = inSource.filter((c) => {
    if (color && c.color !== color) return false
    if (usage === 'in-use' && left.has(c.id)) return false
    if (usage === 'unused' && !left.has(c.id)) return false
    if (query && !`${c.name} ${c.pack_tag}`.toLowerCase().includes(query)) return false
    return true
  })

  const shown = useMemo(
    () => (sortMode === 'color' ? sortClipsByColor(addLocalColorSortMeta(filtered)) : filtered),
    [sortMode, filtered, colorMetaVersion],
  )
  const availableColors = COLOR_ORDER.filter((name) => inSource.some((c) => c.color === name))
  const sourceLabel =
    source === 'all'
      ? 'all footage'
      : source.startsWith('pack:')
        ? source.slice(5)
        : board
          ? board.name
          : 'all footage'
  const sourceRestricted = source !== 'all'
  const mosaic = inSource.slice(0, 4)

  const groups: Array<[string, Clip[]]> = useMemo(() => {
    if (sortMode === 'color') return [['color spectrum', shown]]
    const groupMap = new Map<string, Clip[]>()
    for (const clip of shown) {
      const key = clip.pack_tag || 'clips'
      const list = groupMap.get(key)
      if (list) list.push(clip)
      else groupMap.set(key, [clip])
    }
    return [...groupMap.entries()]
  }, [sortMode, shown])

  function useSource(next: string) {
    setSource(next)
    setColor(null)
    setUsage('all')
    setColorMenuOpen(false)
    const boardNow = boards.find((b) => `board:${b.id}` === next)
    const keep = clips.filter((c) => {
      if (next === 'all') return true
      if (next.startsWith('pack:')) return c.pack_tag === next.slice(5)
      return boardNow ? boardNow.clips.includes(c.id) : true
    })
    onExcluded(clips.filter((c) => !keep.includes(c)).map((c) => c.id))
  }

  function toggleExcluded(clipId: string) {
    if (left.has(clipId)) {
      onExcluded(excluded.filter((id) => id !== clipId))
    } else {
      onExcluded([...excluded, clipId])
    }
  }

  async function removeClip(clip: Clip) {
    clearHoverTimer()
    setHoveredPreviewId((cur) => (cur === clip.id ? null : cur))
    try {
      await deleteClip(clip.id)
      if (left.has(clip.id)) onExcluded(excluded.filter((id) => id !== clip.id))
      showDeletedNotice(clip.name)
      await reload()
    } catch (err) {
      if (mountedRef.current) setError(err instanceof Error ? err.message : String(err))
    }
  }

  async function add(files: File[]) {
    if (!files.length) return
    setBusy(true)
    setError(null)
    try {
      const result = await uploadClips(files, 'my-footage')
      if (result.errors.length && mountedRef.current) {
        setError(result.errors.map((e) => `${e.name}: ${e.detail}`).join(' '))
      }
      await reload()
    } catch (e) {
      if (mountedRef.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const hasFilters = color !== null || usage !== 'all' || query.length > 0

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold tracking-[0.22em] text-white/60 uppercase">Media</span>
          <span className="text-[10.5px] text-white/35 tabular-nums">
            {inSource.length} {inSource.length === 1 ? 'clip' : 'clips'}
          </span>
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setSearch('')
              setColor(null)
              setUsage('all')
              setColorMenuOpen(false)
            }}
            className="text-[9.5px] font-medium text-[#00c884] transition hover:text-[#4be6af]"
          >
            Reset
          </button>
        )}
      </div>

      {/* Collection / Source Selector */}
      <div className="relative flex items-center gap-2.5 rounded-2xl border border-white/[0.12] bg-[#0d0d0d] p-2.5 transition focus-within:border-white/30 hover:border-white/[0.20]">
        <div className="grid size-[36px] shrink-0 grid-cols-2 grid-rows-2 gap-px overflow-hidden rounded-[8px] bg-[#141416]">
          {mosaic.map((clip) => (
            <img key={clip.id} src={thumbUrl(clip.id)} alt="" loading="lazy" className="size-full object-cover" />
          ))}
          {Array.from({ length: 4 - mosaic.length }).map((_, i) => (
            <div key={i} className="bg-white/[0.04]" aria-hidden />
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-semibold text-white/95 lowercase">{sourceLabel}</p>
          <p className={`truncate text-[9.5px] ${sourceRestricted ? 'text-[#00c884]/85' : 'text-white/40'}`}>
            {sourceRestricted ? 'shuffle restricted' : 'shuffle draws from here'}
          </p>
        </div>
        <ChevronDown size={14} className="shrink-0 text-white/45" aria-hidden />
        <select
          aria-label="Media source"
          className="absolute inset-0 cursor-pointer opacity-0"
          value={source}
          onChange={(e) => useSource(e.target.value)}
        >
          <option value="all" className="bg-[#0a0a0b] text-white">
            All footage ({clips.length})
          </option>
          {packs.map((pack) => (
            <option key={pack} value={`pack:${pack}`} className="bg-[#0a0a0b] text-white">
              Pack: {pack}
            </option>
          ))}
          {boards.map((b) => (
            <option key={b.id} value={`board:${b.id}`} className="bg-[#0a0a0b] text-white">
              Board: {b.name}
            </option>
          ))}
        </select>
      </div>

      {/* Primary Action Row (+ ADD CLIPS & Manage/Upload button) */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="flex h-[34px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-3 text-[10.5px] font-bold tracking-[0.12em] text-[#09090b] uppercase transition hover:bg-zinc-200 disabled:opacity-50"
        >
          {busy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Plus size={14} strokeWidth={2.5} aria-hidden />}
          <span className="truncate">{busy ? 'Adding…' : 'Add clips'}</span>
        </button>
        <button
          type="button"
          onClick={onManage ?? (() => inputRef.current?.click())}
          title={onManage ? 'Manage folders & boards' : 'Upload clips'}
          aria-label={onManage ? 'Manage folders & boards' : 'Upload clips'}
          className="flex size-[34px] shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-[#141416] text-white/75 transition hover:border-white/[0.26] hover:bg-white/[0.08] hover:text-white"
        >
          {onManage ? <FolderOpen size={14} aria-hidden /> : <Upload size={14} aria-hidden />}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".mp4,.mov,.webm"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            void add(files)
          }}
        />
      </div>

      {/* Compact Search + Color Spectrum Sort Row */}
      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <Search
            size={12}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-white/35"
            aria-hidden
          />
          <input
            type="search"
            aria-label="Search clips"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clips…"
            className="h-[29px] w-full rounded-full border border-white/[0.09] bg-[#0e0e10] pr-6 pl-7 text-[11px] text-white/90 placeholder:text-white/30 focus:border-white/25 focus:outline-none"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear clip search"
              onClick={() => setSearch('')}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full p-0.5 text-white/40 transition hover:text-white"
            >
              <X size={11} aria-hidden />
            </button>
          )}
        </div>
        <button
          type="button"
          aria-pressed={sortMode === 'color'}
          title={sortMode === 'color' ? 'Sorted by color spectrum (click for Recent)' : 'Sort by color spectrum'}
          onClick={() => setSortMode((cur) => (cur === 'color' ? 'recent' : 'color'))}
          className={`inline-flex h-[29px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[9.5px] font-semibold tracking-[0.06em] uppercase transition ${
            sortMode === 'color'
              ? 'border-white/30 bg-[#292929] text-white'
              : 'border-white/[0.09] bg-[#0f0f0f] text-white/50 hover:border-white/[0.2] hover:text-white/85'
          }`}
        >
          <span
            aria-hidden
            className="size-2.5 rounded-full border border-white/20"
            style={{
              background:
                'conic-gradient(#f5484d, #f2853a, #e8c33d, #3ecf74, #38c5bb, #4f8dff, #a05ce8, #f06bb4, #f5484d)',
            }}
          />
          {sortMode === 'color' ? 'Color' : 'Sort'}
        </button>
      </div>

      {/* Usage & Color Filter Bar (all ⌄ does NOT reset usage filter!) */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10.5px]">
        <button
          type="button"
          aria-expanded={availableColors.length > 1 || color !== null ? colorMenuOpen : undefined}
          onClick={() => {
            if (availableColors.length > 1 || color !== null) setColorMenuOpen((v) => !v)
          }}
          className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium transition ${
            color !== null || colorMenuOpen
              ? 'border-white/[0.22] bg-[#1d1d20] text-white'
              : 'border-white/[0.09] bg-white/[0.03] text-white/60 hover:border-white/[0.18] hover:text-white'
          }`}
        >
          {color ? (
            <span className="size-2.5 rounded-full border border-white/25" style={{ background: COLOR_SWATCH[color] }} />
          ) : (
            <Layers size={11} className="text-white/65" aria-hidden />
          )}
          <span className="lowercase">{color ? COLOR_LABEL[color] : 'color'}</span>
          <ChevronDown
            size={11}
            className={`text-white/45 transition-transform ${colorMenuOpen ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </button>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-pressed={usage === 'in-use'}
            onClick={() => setUsage(usage === 'in-use' ? 'all' : 'in-use')}
            className={`flex items-center gap-1 transition ${
              usage === 'in-use' ? 'font-semibold text-[#00c884]' : 'text-white/45 hover:text-white/80'
            }`}
          >
            <Check size={11} aria-hidden />
            <span>in use</span>
            <span className={`tabular-nums ${usage === 'in-use' ? 'text-[#00c884]/75' : 'text-white/30'}`}>
              {inUseCount}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={usage === 'unused'}
            onClick={() => setUsage(usage === 'unused' ? 'all' : 'unused')}
            className={`flex items-center gap-1 transition ${
              usage === 'unused' ? 'font-semibold text-white' : 'text-white/45 hover:text-white/80'
            }`}
          >
            <Clock size={11} aria-hidden />
            <span>unused</span>
            <span className="text-white/30 tabular-nums">{unusedCount}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Color Swatch Filter Tray */}
      {colorMenuOpen && (availableColors.length > 1 || color !== null) && (
        <div
          className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#121214] p-2"
          role="group"
          aria-label="Filter by color"
        >
          <button
            type="button"
            onClick={() => {
              setColor(null)
              setColorMenuOpen(false)
            }}
            className={`rounded-full border px-2 py-0.5 text-[9px] font-semibold tracking-[0.12em] uppercase transition ${
              color === null
                ? 'border-white bg-white text-[#09090b]'
                : 'border-white/[0.08] bg-white/[0.03] text-white/45 hover:border-white/[0.2] hover:text-white'
            }`}
          >
            All
          </button>
          {availableColors.map((name) => (
            <button
              key={name}
              type="button"
              aria-label={`Filter by ${COLOR_LABEL[name]}`}
              title={COLOR_LABEL[name]}
              aria-pressed={color === name}
              onClick={() => {
                setColor(color === name ? null : name)
                setColorMenuOpen(false)
              }}
              className={`size-[18px] rounded-full border transition ${
                color === name ? 'scale-110 border-white' : 'border-white/15 hover:scale-105'
              }`}
              style={
                color === name
                  ? { background: COLOR_SWATCH[name], boxShadow: `0 0 10px -1px ${COLOR_GLOW[name]}` }
                  : { background: COLOR_SWATCH[name] }
              }
            />
          ))}
        </div>
      )}

      {/* Dismissible error & non-blocking delete confirmation notice */}
      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-lg border border-red-500/25 bg-red-500/12 px-2.5 py-1.5 text-[11px] text-red-200"
        >
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
            className="shrink-0 rounded p-0.5 text-red-200/70 transition hover:bg-white/10 hover:text-white"
          >
            <X size={12} aria-hidden />
          </button>
        </div>
      )}
      {deletedNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.10] bg-[#141416] px-2.5 py-1.5 text-[10.5px] text-white/75"
        >
          <span className="min-w-0 flex-1 truncate">
            Deleted <span className="font-medium text-white">{deletedNotice}</span>
          </span>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setDeletedNotice(null)}
            className="shrink-0 rounded p-0.5 text-white/45 transition hover:text-white"
          >
            <X size={11} aria-hidden />
          </button>
        </div>
      )}

      {/* Loading skeleton / Grouped 2-Column Clip Grid / Empty states */}
      {loading ? (
        <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-2 overflow-hidden pr-0.5" aria-busy="true">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="aspect-[9/15] animate-pulse rounded-[10px] bg-white/[0.04]" />
          ))}
        </div>
      ) : shown.length > 0 ? (
        <div
          className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-0.5 pb-6"
          style={{
            maskImage: 'linear-gradient(to bottom, black 88%, transparent)',
            WebkitMaskImage: 'linear-gradient(to bottom, black 88%, transparent)',
          }}
        >
          {groups.map(([groupName, items]) => (
            <section key={groupName}>
              <div className="mb-2 flex items-center gap-2">
                {sortMode === 'color' ? (
                  <span
                    aria-hidden
                    className="h-[5px] w-7 shrink-0 rounded-full"
                    style={{
                      background:
                        'linear-gradient(90deg, #f5484d, #f2853a, #e8c33d, #3ecf74, #38c5bb, #4f8dff, #a05ce8, #f06bb4, #f2f2f2)',
                    }}
                  />
                ) : (
                  <img
                    src={thumbUrl(items[0].id)}
                    alt=""
                    loading="lazy"
                    className="size-[18px] shrink-0 rounded-full object-cover ring-1 ring-white/10"
                  />
                )}
                <span className="truncate text-[11.5px] font-medium text-white/85">{groupName}</span>
                <span className="text-[10.5px] text-white/35 tabular-nums">{items.length}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {items.map((clip) => {
                  const isActiveShot = activeShotClipId
                    ? clip.id === activeShotClipId
                    : clip.id === playingClip
                  const isPlaying = clip.id === playingClip
                  const isExcluded = left.has(clip.id)
                  const isDragging = draggingId === clip.id
                  const showVideoPreview = hoveredPreviewId === clip.id && !isDragging
                  const usedCount = usedCounts.get(clip.id) ?? 0
                  const ratio = aspectLabel(clip.width, clip.height)
                  const revealActions = isActiveShot || isPlaying || isExcluded
                  const detailedTitle = `${clip.name} · ${clip.width}×${clip.height} · ${Math.round(clip.fps)} fps · ${COLOR_LABEL[clip.color]} · ${formatTime(clip.duration)}`

                  return (
                    <div
                      key={clip.id}
                      onPointerEnter={(e) => {
                        if (e.pointerType !== 'mouse') return
                        clearHoverTimer()
                        hoverTimerRef.current = window.setTimeout(() => {
                          if (mountedRef.current) setHoveredPreviewId(clip.id)
                        }, 180)
                      }}
                      onPointerLeave={() => {
                        clearHoverTimer()
                        setHoveredPreviewId((cur) => (cur === clip.id ? null : cur))
                      }}
                      className={`group relative aspect-[9/15] overflow-hidden rounded-[10px] bg-[#141416] transition-[box-shadow,opacity,transform] duration-150 ${
                        isDragging
                          ? 'scale-[0.97] opacity-60 ring-2 ring-[#00c884]/80'
                          : isActiveShot
                            ? ''
                            : isExcluded
                              ? 'opacity-38 shadow-[0_0_0_1px_rgba(255,255,255,0.06)] hover:opacity-85 hover:shadow-[0_0_0_1px_rgba(255,255,255,0.38)]'
                              : 'shadow-[0_0_0_1px_rgba(255,255,255,0.08)] hover:shadow-[0_0_0_1px_rgba(255,255,255,0.38)]'
                      }`}
                      style={
                        !isDragging && isActiveShot
                          ? { boxShadow: '0 0 0 1.5px rgba(255,255,255,0.92), 0 8px 20px -10px rgba(0,0,0,0.85)' }
                          : undefined
                      }
                    >
                      {/* Primary pick/drag button (no nested interactive elements!) */}
                      <button
                        type="button"
                        draggable
                        aria-label={`Use ${clip.name} in shot ${selectedShotNumber}`}
                        title={detailedTitle}
                        onDragStart={(event) => {
                          clearHoverTimer()
                          setHoveredPreviewId(null)
                          setDraggingId(clip.id)
                          event.dataTransfer.setData('text/beatcut-clip', clip.id)
                          event.dataTransfer.setData('text/plain', clip.id)
                          event.dataTransfer.effectAllowed = 'copy'
                        }}
                        onDragEnd={() => setDraggingId(null)}
                        onClick={() => onPick(clip)}
                        className="block size-full cursor-grab text-left active:cursor-grabbing"
                      >
                        <img
                          src={thumbUrl(clip.id)}
                          alt=""
                          loading="lazy"
                          className="size-full object-cover transition duration-200 group-hover:scale-105"
                        />
                        {showVideoPreview && (
                          <video
                            src={clipUrl(clip.id)}
                            muted
                            loop
                            playsInline
                            autoPlay
                            preload="metadata"
                            className="pointer-events-none absolute inset-0 size-full object-cover"
                          />
                        )}

                        {/* Top-left status badges: In edit + aspect ratio */}
                        <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-1">
                          {usedCount > 0 && (
                            <span
                              title={`Used ${usedCount}× in this edit`}
                              className="inline-flex items-center gap-1 rounded bg-black/72 px-1 py-0.5 text-[8.5px] font-semibold text-[#00c884] backdrop-blur-[2px]"
                            >
                              <span className="size-1.5 rounded-full bg-[#00c884]" />
                              {usedCount > 1 ? `${usedCount}×` : 'In'}
                            </span>
                          )}
                          {ratio && usedCount === 0 && (
                            <span className="rounded bg-black/60 px-1 py-0.5 text-[8px] font-medium text-white/75 opacity-0 backdrop-blur-[2px] transition group-hover:opacity-100">
                              {ratio}
                            </span>
                          )}
                        </div>

                        {/* Bottom gradient with hover name, color dot, and duration */}
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-1.5 pt-5 pb-1.5">
                          <div className="flex items-end justify-between gap-1">
                            <span className="flex min-w-0 items-center gap-1">
                              {(sortMode === 'color' || color !== null) && (
                                <span
                                  aria-hidden
                                  className="mb-[2px] size-2 shrink-0 rounded-full border border-white/30"
                                  style={{
                                    background: COLOR_SWATCH[clip.color],
                                    boxShadow: `0 0 8px -1px ${COLOR_GLOW[clip.color]}`,
                                  }}
                                />
                              )}
                              <span className="truncate text-[9px] font-medium text-white/90 opacity-0 transition group-hover:opacity-100">
                                {clip.name}
                              </span>
                            </span>
                            <span className="shrink-0 rounded bg-black/65 px-1 py-0.5 text-[9.5px] font-semibold text-white/90 tabular-nums backdrop-blur-[2px]">
                              {Math.max(1, Math.round(clip.duration))}s
                            </span>
                          </div>
                        </div>
                      </button>

                      {/* Sibling quick actions: Include/Exclude from shuffle mix + Instant Delete */}
                      <div
                        className={`absolute top-1.5 right-1.5 flex items-center gap-1 transition-opacity ${
                          revealActions
                            ? 'opacity-100'
                            : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={!isExcluded}
                          aria-label={isExcluded ? `Include ${clip.name} in shuffle` : `Exclude ${clip.name} from shuffle`}
                          title={isExcluded ? 'Excluded from shuffle — click to include' : 'Included in shuffle — click to exclude'}
                          onClick={() => toggleExcluded(clip.id)}
                          className={`flex size-[22px] items-center justify-center rounded-full backdrop-blur-xs transition ${
                            isExcluded
                              ? 'bg-black/75 text-white/75 hover:bg-[#00c884] hover:text-[#04140c]'
                              : 'bg-black/65 text-white/80 hover:bg-white hover:text-[#09090b]'
                          }`}
                        >
                          {isExcluded ? <EyeOff size={11} aria-hidden /> : <Eye size={11} aria-hidden />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${clip.name}`}
                          title={`Delete ${clip.name}`}
                          onClick={() => void removeClip(clip)}
                          className="flex size-[22px] items-center justify-center rounded-full bg-black/65 text-white/75 backdrop-blur-xs transition hover:bg-red-500/85 hover:text-white"
                        >
                          <Trash2 size={11} aria-hidden />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      ) : inSource.length > 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.10] bg-white/[0.02] px-4 text-center">
          <p className="text-xs font-medium text-white/70">No matching clips</p>
          <p className="mt-1 text-[11px] text-white/40">Try clearing your search or active filter.</p>
          <button
            type="button"
            onClick={() => {
              setSearch('')
              setColor(null)
              setUsage('all')
              setColorMenuOpen(false)
            }}
            className="mt-3 rounded-full border border-white/[0.14] bg-[#1d1d20] px-3 py-1.5 text-[10px] font-semibold tracking-[0.12em] text-white uppercase transition hover:border-white/[0.26]"
          >
            Show all
          </button>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.10] bg-white/[0.02] px-4 text-center">
          <Upload size={20} className="mb-2 text-white/35" aria-hidden />
          <p className="text-xs font-medium text-white/70">No clips yet</p>
          <p className="mt-1 text-[11px] text-white/40">Upload MP4, MOV, or WebM footage to fill your beat cuts.</p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-3 rounded-full bg-white px-3 py-1.5 text-[10px] font-semibold tracking-[0.12em] text-[#09090b] uppercase transition hover:bg-zinc-200"
          >
            Upload clips
          </button>
        </div>
      )}

      {/* Selection hint */}
      <p className="truncate border-t border-white/[0.06] pt-2 text-center text-[9.5px] tracking-[0.04em] text-white/40">
        Tap to replace <span className="font-semibold text-white/80 tabular-nums">Shot #{selectedShotNumber}</span> · or drag to timeline
      </p>
    </div>
  )
}
