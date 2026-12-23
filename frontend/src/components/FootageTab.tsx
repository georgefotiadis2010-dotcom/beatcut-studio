import { Bookmark, Check, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  addBoard,
  deleteBoard,
  deleteClip,
  listBoards,
  listClips,
  saveBoard,
  thumbUrl,
  uploadClips,
  type Board,
  type Clip,
  type ClipColor,
} from '../api'
import { formatTime } from '../trim'
import FileDrop from './FileDrop'

const COLORS: Record<ClipColor, string> = {
  red: '#e5484d',
  orange: '#f2873a',
  yellow: '#f5d13d',
  green: '#46a758',
  teal: '#2fb5ab',
  blue: '#3e7bfa',
  purple: '#8e5cf0',
  pink: '#ec5fa5',
  mono: 'linear-gradient(135deg, #fff 50%, #222 50%)',
}

type Props = {
  active: boolean
  /** Clips left out of this song's videos, or null when no song is open. */
  excluded: string[] | null
  onExcluded: (ids: string[]) => void
}

export default function FootageTab({ active, excluded, onExcluded }: Props) {
  const [clips, setClips] = useState<Clip[] | null>(null)
  const [filter, setFilter] = useState<string | null>(null)
  const [color, setColor] = useState<ClipColor | null>(null)
  const [boards, setBoards] = useState<Board[]>([])
  /** The board being viewed and saved to. */
  const [boardId, setBoardId] = useState<string | null>(null)
  const [viewingBoard, setViewingBoard] = useState(false)
  const [newBoard, setNewBoard] = useState('')
  const [tag, setTag] = useState('my-footage')
  const [busy, setBusy] = useState<string | null>(null)
  const [errors, setErrors] = useState<string[]>([])

  const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

  // Reload whenever the tab opens, to pick up files added to pack folders.
  useEffect(() => {
    if (!active) return
    let current = true
    listClips().then(
      (list) => current && setClips(list),
      (e) => current && setErrors([message(e)]),
    )
    listBoards().then(
      (list) => current && setBoards(list),
      (e) => current && setErrors([message(e)]),
    )
    return () => {
      current = false
    }
  }, [active])

  const tags = [...new Set((clips ?? []).map((c) => c.pack_tag))].sort()
  // The filtered pack disappears when its last clip is deleted.
  const activeFilter = filter && tags.includes(filter) ? filter : null
  const board = boards.find((b) => b.id === boardId) ?? null
  const inView = (clips ?? []).filter(
    (c) => (!activeFilter || c.pack_tag === activeFilter) && (!viewingBoard || !board || board.clips.includes(c.id)),
  )
  const colors = (Object.keys(COLORS) as ClipColor[]).filter((name) => inView.some((c) => c.color === name))
  const activeColor = color && colors.includes(color) ? color : null
  const shown = inView.filter((c) => !activeColor || c.color === activeColor)
  const narrowed = shown.length < (clips?.length ?? 0)

  const left = new Set(excluded ?? [])
  const usedCount = (clips ?? []).filter((c) => !left.has(c.id)).length

  function setUsed(targets: Clip[], used: boolean) {
    const next = new Set(left)
    targets.forEach((c) => (used ? next.delete(c.id) : next.add(c.id)))
    onExcluded([...next])
  }

  function useOnly(targets: Clip[]) {
    const keep = new Set(targets.map((c) => c.id))
    onExcluded((clips ?? []).filter((c) => !keep.has(c.id)).map((c) => c.id))
  }

  function updateBoard(next: Board) {
    setBoards((list) => list.map((b) => (b.id === next.id ? next : b)))
    saveBoard(next).catch((e) => setErrors([message(e)]))
  }

  async function createBoard() {
    const name = newBoard.trim()
    if (!name) return
    try {
      const created = await addBoard(name, [])
      setBoards((list) => [...list, created])
      setBoardId(created.id)
      setViewingBoard(false)
      setNewBoard('')
    } catch (e) {
      setErrors([message(e)])
    }
  }

  async function removeBoard(target: Board) {
    if (!window.confirm(`Delete the board "${target.name}"? Its clips stay in your library.`)) return
    try {
      await deleteBoard(target.id)
      setBoards((list) => list.filter((b) => b.id !== target.id))
      setBoardId(null)
      setViewingBoard(false)
    } catch (e) {
      setErrors([message(e)])
    }
  }

  async function upload(files: File[]) {
    const failed: string[] = []
    setErrors([])
    // One at a time, so there's real progress and one bad file can't sink the rest.
    for (const [i, file] of files.entries()) {
      setBusy(files.length > 1 ? `Adding ${i + 1} of ${files.length}…` : 'Adding clip…')
      try {
        const result = await uploadClips([file], tag)
        setClips((list) => [...result.clips, ...(list ?? [])])
        failed.push(...result.errors.map((e) => `${e.name}: ${e.detail}`))
      } catch (e) {
        failed.push(`${file.name}: ${message(e)}`)
      }
    }
    setErrors(failed)
    setBusy(null)
  }

  async function remove(clip: Clip) {
    const warning =
      clip.source === 'pack'
        ? `Delete "${clip.name}"? This permanently deletes the file from your packs folder.`
        : `Delete "${clip.name}" from BeatCut Studio? Your original file isn't affected.`
    if (!window.confirm(warning)) return
    try {
      await deleteClip(clip.id)
      setClips((list) => (list ?? []).filter((c) => c.id !== clip.id))
    } catch (e) {
      setErrors([message(e)])
    }
  }

  return (
    <div className="space-y-4">
      <label className="flex items-center gap-3 text-sm">
        <span className="whitespace-nowrap text-zinc-400">Add to pack</span>
        <input
          list="packs"
          value={tag}
          disabled={busy !== null}
          onChange={(e) => setTag(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1.5"
        />
        <datalist id="packs">
          {[...new Set([...tags, 'my-footage', 'studio', 'b-roll'])].map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </label>

      <FileDrop
        accept=".mp4,.mov"
        multiple
        label={clips?.length ? 'Drop more clips' : 'Drop clips or click to browse'}
        hint="MP4 or MOV"
        busy={busy}
        compact={Boolean(clips?.length)}
        onFiles={upload}
      />

      {errors.length > 0 && (
        <ul role="alert" className="space-y-1 rounded-md bg-red-500/15 px-3 py-2 text-sm break-words text-red-300">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}

      {tags.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by pack">
          {[null, ...tags].map((t) => (
            <button
              key={t ?? ''}
              aria-pressed={activeFilter === t}
              onClick={() => setFilter(t)}
              className={`max-w-full truncate rounded-full border px-3 py-1 text-xs ${
                activeFilter === t ? 'border-accent text-accent' : 'border-line text-zinc-400 hover:text-ink'
              }`}
            >
              {t ?? 'All'} {t ? clips!.filter((c) => c.pack_tag === t).length : clips!.length}
            </button>
          ))}
        </div>
      )}

      {excluded && tags.length > 1 && (
        <ul className="space-y-1.5 text-sm" aria-label="Packs used for this song">
          {tags.map((t) => {
            const pack = clips!.filter((c) => c.pack_tag === t)
            const used = pack.filter((c) => !left.has(c.id)).length
            return (
              <li key={t}>
                <label className="flex cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={used > 0}
                    ref={(box) => {
                      if (box) box.indeterminate = used > 0 && used < pack.length
                    }}
                    onChange={() => setUsed(pack, used < pack.length)}
                    className="size-4 accent-accent"
                  />
                  <span className="min-w-0 flex-1 truncate">{t}</span>
                  <span className="text-xs text-zinc-400 tabular-nums">
                    {used} of {pack.length}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      )}

      {Boolean(clips?.length) && (
        <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
          <div className="flex items-center gap-2">
            <select
              aria-label="Board"
              value={board?.id ?? ''}
              onChange={(e) => {
                setBoardId(e.target.value || null)
                setViewingBoard(Boolean(e.target.value))
              }}
              className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1.5"
            >
              <option value="">No board open</option>
              {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {board && (
              <button
                aria-label={`Delete board ${board.name}`}
                onClick={() => removeBoard(board)}
                className="rounded p-1.5 text-zinc-400 hover:text-red-300"
              >
                <Trash2 size={14} aria-hidden />
              </button>
            )}
          </div>
          {board ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
              <input
                type="checkbox"
                checked={viewingBoard}
                onChange={(e) => setViewingBoard(e.target.checked)}
                className="size-4 accent-accent"
              />
              Show only this board. Untick to add more clips with the bookmark button.
            </label>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                createBoard()
              }}
            >
              <input
                aria-label="New board name"
                placeholder="New board, like night drive"
                maxLength={40}
                value={newBoard}
                onChange={(e) => setNewBoard(e.target.value)}
                className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1.5 placeholder:text-zinc-400"
              />
              <button className="rounded-md border border-line px-3 hover:bg-white/5">Create</button>
            </form>
          )}
        </div>
      )}

      {(colors.length > 1 || activeColor) && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by color">
          {colors.map((name) => (
            <button
              key={name}
              aria-label={name === 'mono' ? 'Black and white' : name}
              title={name === 'mono' ? 'black and white' : name}
              aria-pressed={activeColor === name}
              onClick={() => setColor(activeColor === name ? null : name)}
              style={{ background: COLORS[name] }}
              className={`size-6 rounded-full border border-white/20 ${
                activeColor === name ? 'outline-2 outline-offset-2 outline-ink' : ''
              }`}
            />
          ))}
        </div>
      )}

      {excluded && narrowed && shown.length > 0 && (
        <button
          onClick={() => useOnly(shown)}
          className="w-full rounded-md border border-accent px-3 py-2 text-sm text-accent hover:bg-accent/10"
        >
          Use only {shown.length === 1 ? 'this clip' : `these ${shown.length} clips`}
        </button>
      )}
      {viewingBoard && board && board.clips.length === 0 && (
        <p className="text-center text-sm text-zinc-400">This board is empty.</p>
      )}

      {excluded && shown.length > 0 && (
        <div className="flex items-center gap-3 text-xs text-zinc-400">
          <span className="flex-1">
            Using {usedCount} of {clips!.length} clips. Click a clip to include or skip it.
          </span>
          <button className="underline hover:text-ink" onClick={() => setUsed(shown, true)}>
            All
          </button>
          <button className="underline hover:text-ink" onClick={() => setUsed(shown, false)}>
            None
          </button>
        </div>
      )}

      <ul className="grid grid-cols-3 gap-2">
        {shown.map((clip) => (
          <li key={clip.id} className="group min-w-0">
            <div className="relative aspect-[9/16] overflow-hidden rounded-md bg-black">
              <img
                src={thumbUrl(clip.id)}
                alt=""
                loading="lazy"
                className={`size-full object-cover ${left.has(clip.id) ? 'opacity-30' : ''}`}
              />
              {excluded && (
                <button
                  role="checkbox"
                  aria-checked={!left.has(clip.id)}
                  aria-label={`Use ${clip.name}`}
                  onClick={() => setUsed([clip], left.has(clip.id))}
                  className="absolute inset-0 rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <span
                    className={`absolute top-1 left-1 flex size-5 items-center justify-center rounded-full border ${
                      left.has(clip.id) ? 'border-white/70 bg-black/50' : 'border-accent bg-accent text-bg'
                    }`}
                  >
                    {!left.has(clip.id) && <Check size={13} strokeWidth={3} aria-hidden />}
                  </span>
                </button>
              )}
              {board && (
                <button
                  aria-label={`Save ${clip.name} to ${board.name}`}
                  aria-pressed={board.clips.includes(clip.id)}
                  onClick={() =>
                    updateBoard({
                      ...board,
                      clips: board.clips.includes(clip.id)
                        ? board.clips.filter((id) => id !== clip.id)
                        : [...board.clips, clip.id],
                    })
                  }
                  className="absolute right-1 bottom-1 rounded bg-black/70 p-1.5 hover:text-accent"
                >
                  <Bookmark
                    size={14}
                    aria-hidden
                    className={board.clips.includes(clip.id) ? 'fill-accent text-accent' : ''}
                  />
                </button>
              )}
              <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/70 px-1 text-xs tabular-nums">
                {formatTime(clip.duration)}
              </span>
              <button
                aria-label={`Delete ${clip.name}`}
                onClick={() => remove(clip)}
                className="absolute top-1 right-1 rounded bg-black/70 p-1.5 opacity-0 group-hover:opacity-100 hover:text-red-300 focus-visible:opacity-100"
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </div>
            <p
              className="mt-1 truncate text-xs text-zinc-400"
              title={`${clip.name} · ${clip.width}×${clip.height} · ${clip.fps} fps · ${clip.pack_tag}`}
            >
              {clip.name}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}
