import { Check, ChevronDown, Clock, FolderOpen, Layers, LoaderCircle, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { deleteClip, listBoards, listClips, thumbUrl, uploadClips, type Board, type Clip, type ClipColor } from '../api'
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
}

/** Right studio panel: source filter, color sorting, upload, and 9:16 clip grid for swapping shots. */
export default function MediaPanel({
  excluded,
  playingClip,
  selectedShotNumber,
  onExcluded,
  onPick,
  onClips,
  onManage,
  refreshKey = 0,
}: Props) {
  const [clips, setClips] = useState<Clip[]>([])
  const [boards, setBoards] = useState<Board[]>([])
  const [source, setSource] = useState('all')
  const [color, setColor] = useState<ClipColor | null>(null)
  const [usage, setUsage] = useState<'all' | 'in-use' | 'unused'>('all')
  const [sortMode, setSortMode] = useState<'recent' | 'color'>('recent')
  const [colorMetaVersion, setColorMetaVersion] = useState(0)
  const [colorMenuOpen, setColorMenuOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const reload = () =>
    Promise.all([listClips(), listBoards()]).then(
      ([next, saved]) => {
        setClips(next)
        setBoards(saved)
        onClips(next)
      },
      (e: Error) => setError(e.message),
    )

  useEffect(() => {
    void reload()
  }, [refreshKey])

  useEffect(() => {
    if (sortMode !== 'color' || !clips.length) return
    let active = true
    void enrichLocalClipsColorMeta(clips).then(() => {
      if (active) setColorMetaVersion((v) => v + 1)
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
  const left = new Set(excluded)
  const inUseCount = inSource.filter((c) => !left.has(c.id)).length
  const unusedCount = inSource.length - inUseCount
  const filtered = inSource.filter((c) => {
    if (color && c.color !== color) return false
    if (usage === 'in-use') return !left.has(c.id)
    if (usage === 'unused') return left.has(c.id)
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

  async function add(files: File[]) {
    if (!files.length) return
    setBusy(true)
    setError(null)
    try {
      const result = await uploadClips(files, 'my-footage')
      if (result.errors.length) setError(result.errors.map((e) => `${e.name}: ${e.detail}`).join(' '))
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold tracking-[0.22em] text-white/60 uppercase">Media</span>
          <span className="text-[10.5px] text-white/35 tabular-nums">
            {inSource.length} {inSource.length === 1 ? 'clip' : 'clips'}
          </span>
        </div>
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
          <p className="truncate text-[9.5px] text-white/40">shuffle draws from here</p>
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
          className="flex h-[36px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-3 text-[10.5px] font-bold tracking-[0.12em] text-[#09090b] uppercase transition hover:bg-zinc-200 disabled:opacity-50"
        >
          {busy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Plus size={14} strokeWidth={2.5} aria-hidden />}
          <span className="truncate">{busy ? 'Adding…' : 'Add clips'}</span>
        </button>
        <button
          type="button"
          onClick={onManage ?? (() => inputRef.current?.click())}
          title={onManage ? 'Manage packs & boards' : 'Upload clips'}
          aria-label={onManage ? 'Manage packs & boards' : 'Upload clips'}
          className="flex size-[36px] shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-[#141416] text-white/75 transition hover:border-white/[0.26] hover:bg-white/[0.08] hover:text-white"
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

      {/* Usage & Color Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-[10.5px]">
        <button
          type="button"
          aria-expanded={availableColors.length > 1 ? colorMenuOpen : undefined}
          onClick={() => {
            if (availableColors.length > 1) setColorMenuOpen((v) => !v)
            setUsage('all')
          }}
          className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition ${
            usage === 'all' || color !== null
              ? 'border-white/[0.16] bg-[#1d1d20] text-white'
              : 'border-white/[0.08] bg-white/[0.03] text-white/55 hover:border-white/[0.18] hover:text-white'
          }`}
        >
          {color ? (
            <span className="size-2.5 rounded-full border border-white/25" style={{ background: COLOR_SWATCH[color] }} />
          ) : (
            <Layers size={12} className="text-white/70" aria-hidden />
          )}
          <span className="lowercase">{color ? COLOR_LABEL[color] : 'all'}</span>
          <ChevronDown size={11} className="text-white/50" aria-hidden />
        </button>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-pressed={usage === 'in-use'}
            onClick={() => setUsage(usage === 'in-use' ? 'all' : 'in-use')}
            className={`flex items-center gap-1 transition ${
              usage === 'in-use' ? 'font-medium text-white' : 'text-white/45 hover:text-white/80'
            }`}
          >
            <Check size={11} aria-hidden />
            <span>in use</span>
            <span className="text-white/35 tabular-nums">{inUseCount}</span>
          </button>
          <button
            type="button"
            aria-pressed={usage === 'unused'}
            onClick={() => setUsage(usage === 'unused' ? 'all' : 'unused')}
            className={`flex items-center gap-1 transition ${
              usage === 'unused' ? 'font-medium text-white' : 'text-white/45 hover:text-white/80'
            }`}
          >
            <Clock size={11} aria-hidden />
            <span>unused</span>
            <span className="text-white/35 tabular-nums">{unusedCount}</span>
          </button>
        </div>
      </div>

      {/* Sort toggle */}
      <div
        role="group"
        aria-label="Sort clips"
        className="flex rounded-full border border-white/[0.08] bg-[#0f0f0f] p-[2px]"
      >
        {(
          [
            ['recent', 'Recent'],
            ['color', 'Color spectrum'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={sortMode === id}
            onClick={() => setSortMode(id)}
            className={`flex-1 rounded-full px-2 py-1 text-[9px] font-semibold tracking-[0.1em] uppercase transition ${
              sortMode === id ? 'bg-[#292929] text-white' : 'text-white/45 hover:text-white/75'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Collapsible Color Swatch Filter Tray */}
      {colorMenuOpen && availableColors.length > 1 && (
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
                ? 'border-white bg-white text-black'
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

      {error && (
        <p role="alert" className="rounded-lg bg-red-500/15 px-2.5 py-1.5 text-[11px] text-red-300">
          {error}
        </p>
      )}

      {/* Grouped 2-Column Clip Grid */}
      {shown.length > 0 ? (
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
                  const isPlaying = clip.id === playingClip
                  const isExcluded = left.has(clip.id)
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.setData('text/beatcut-clip', clip.id)
                        event.dataTransfer.effectAllowed = 'copy'
                      }}
                      onClick={() => onPick(clip)}
                      title={`${clip.name} · ${formatTime(clip.duration)}`}
                      className={`group relative aspect-[9/15] overflow-hidden rounded-[10px] bg-[#141416] transition-[box-shadow,opacity] duration-150 ${
                        isPlaying
                          ? ''
                          : isExcluded
                            ? 'opacity-35 hover:opacity-80 hover:shadow-[0_0_0_1px_rgba(255,255,255,0.38)]'
                            : 'shadow-[0_0_0_1px_rgba(255,255,255,0.08)] hover:shadow-[0_0_0_1px_rgba(255,255,255,0.38)]'
                      }`}
                      style={
                        isPlaying
                          ? { boxShadow: '0 0 0 1.5px rgba(255,255,255,0.92), 0 8px 20px -10px rgba(0,0,0,0.85)' }
                          : undefined
                      }
                    >
                      <img
                        src={thumbUrl(clip.id)}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover transition duration-200 group-hover:scale-105"
                      />
                      <span
                        role="button"
                        tabIndex={0}
                        aria-label={`Delete ${clip.name}`}
                        title={`Delete ${clip.name}`}
                        onClick={async (e) => {
                          e.stopPropagation()
                          try {
                            await deleteClip(clip.id)
                            if (left.has(clip.id)) onExcluded(excluded.filter((id) => id !== clip.id))
                            await reload()
                          } catch (err) {
                            setError(err instanceof Error ? err.message : String(err))
                          }
                        }}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            e.stopPropagation()
                            try {
                              await deleteClip(clip.id)
                              if (left.has(clip.id)) onExcluded(excluded.filter((id) => id !== clip.id))
                              await reload()
                            } catch (err) {
                              setError(err instanceof Error ? err.message : String(err))
                            }
                          }
                        }}
                        className="absolute top-1.5 right-1.5 flex size-[22px] items-center justify-center rounded-full bg-black/65 text-white/75 opacity-0 backdrop-blur-xs transition group-hover:opacity-100 hover:bg-red-500/85 hover:text-white focus-visible:opacity-100"
                      >
                        <Trash2 size={11} aria-hidden />
                      </span>
                      {sortMode === 'color' && (
                        <span
                          aria-hidden
                          className="pointer-events-none absolute bottom-2 left-1.5 size-2.5 rounded-full border border-white/30"
                          style={{
                            background: COLOR_SWATCH[clip.color],
                            boxShadow: `0 0 8px -1px ${COLOR_GLOW[clip.color]}`,
                          }}
                        />
                      )}
                      <span className="pointer-events-none absolute right-1.5 bottom-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[9.5px] font-semibold text-white/90 tabular-nums backdrop-blur-[2px]">
                        {Math.max(1, Math.round(clip.duration))}s
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      ) : inSource.length > 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.10] bg-white/[0.02] px-4 text-center">
          <p className="text-xs font-medium text-white/70">No matching clips</p>
          <p className="mt-1 text-[11px] text-white/40">Try resetting the active filter.</p>
          <button
            type="button"
            onClick={() => {
              setColor(null)
              setUsage('all')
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
      <p className="truncate border-t border-white/[0.06] pt-2 text-center text-[9.5px] tracking-[0.04em] text-white/35">
        Tap a timeline clip to swap this one in, or drag it there. Shot #{selectedShotNumber}
      </p>
    </div>
  )
}
