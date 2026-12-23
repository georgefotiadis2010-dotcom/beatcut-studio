import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { deleteClip, listClips, thumbUrl, uploadClips, type Clip } from '../api'
import { formatTime } from '../trim'
import FileDrop from './FileDrop'

export default function FootageTab({ active }: { active: boolean }) {
  const [clips, setClips] = useState<Clip[] | null>(null)
  const [filter, setFilter] = useState<string | null>(null)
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
    return () => {
      current = false
    }
  }, [active])

  const tags = [...new Set((clips ?? []).map((c) => c.pack_tag))].sort()
  // The filtered pack disappears when its last clip is deleted.
  const activeFilter = filter && tags.includes(filter) ? filter : null
  const shown = (clips ?? []).filter((c) => !activeFilter || c.pack_tag === activeFilter)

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

      <ul className="grid grid-cols-3 gap-2">
        {shown.map((clip) => (
          <li key={clip.id} className="group min-w-0">
            <div className="relative aspect-[9/16] overflow-hidden rounded-md bg-black">
              <img src={thumbUrl(clip.id)} alt="" loading="lazy" className="size-full object-cover" />
              <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-xs tabular-nums">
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
