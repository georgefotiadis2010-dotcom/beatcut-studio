import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { listClips, listShots, thumbUrl, type Clip, type Shot, type Video } from '../api'
import { formatTime } from '../trim'

type Props = {
  projectId: string
  video: Video
  disabled: boolean
  /** Jump the player to a time in the video. */
  onSeek: (at: number) => void
  onSwap: (shot: number, clip: string) => void
  onClose: () => void
}

/** Lists a video's shots, then the clips that could replace the chosen one. */
export default function ShotSwapper({ projectId, video, disabled, onSeek, onSwap, onClose }: Props) {
  const [shots, setShots] = useState<Shot[]>([])
  const [clips, setClips] = useState<Clip[]>([])
  const [chosen, setChosen] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    Promise.all([listShots(projectId, video.number), listClips()]).then(
      ([nextShots, nextClips]) => {
        if (!current) return
        setShots(nextShots)
        setClips(nextClips)
      },
      (e: Error) => current && setError(e.message),
    )
    return () => {
      current = false
    }
  }, [projectId, video.number])

  const nameOf = (id: string) => clips.find((c) => c.id === id)?.name ?? 'Deleted clip'

  return (
    <aside className="flex w-full shrink-0 md:w-64 flex-col gap-3 overflow-y-auto rounded-xl border border-line bg-panel p-3 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Shots in v{video.number}</h2>
        <button aria-label="Close" onClick={onClose} className="rounded p-1 text-zinc-400 hover:text-ink">
          <X size={16} aria-hidden />
        </button>
      </div>
      {error && <p role="alert" className="text-red-300">{error}</p>}
      <ol className="grid grid-cols-4 gap-1.5">
        {shots.map((shot, i) => (
          <li key={i}>
            <button
              aria-label={`Shot ${i + 1} at ${formatTime(shot.at)}, ${nameOf(shot.clip)}`}
              aria-pressed={chosen === i}
              onClick={() => {
                setChosen(i)
                onSeek(shot.at)
              }}
              className={`relative block aspect-[9/16] w-full overflow-hidden rounded border-2 bg-black ${
                chosen === i ? 'border-accent' : 'border-transparent hover:border-zinc-500'
              }`}
            >
              <img src={thumbUrl(shot.clip)} alt="" loading="lazy" className="size-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[10px] tabular-nums">
                {formatTime(shot.at)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {chosen === null ? (
        <p className="text-xs text-zinc-400">Click the shot you want to change.</p>
      ) : (
        <>
          <p className="text-xs text-zinc-400">
            Replace shot {chosen + 1} with one of these. Pick the same clip again to use another moment from it.
          </p>
          <ul className="grid grid-cols-3 gap-1.5">
            {clips.map((clip) => (
              <li key={clip.id}>
                <button
                  disabled={disabled}
                  aria-label={`Use ${clip.name}`}
                  title={clip.name}
                  onClick={() => onSwap(chosen, clip.id)}
                  className={`block aspect-[9/16] w-full overflow-hidden rounded border-2 bg-black disabled:opacity-40 ${
                    shots[chosen]?.clip === clip.id ? 'border-accent' : 'border-transparent hover:border-zinc-500'
                  }`}
                >
                  <img src={thumbUrl(clip.id)} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </aside>
  )
}
