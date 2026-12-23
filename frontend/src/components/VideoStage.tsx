import { Clapperboard, Download, FolderOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { RenderStatus } from '../api'

/** Areas the TikTok and Reels interface covers, as a share of the frame. */
function SafeZones() {
  const zone = 'absolute bg-red-500/30'
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <div className={`${zone} inset-x-0 top-0 h-[7%]`} />
      <div className={`${zone} inset-x-0 bottom-0 h-[20%]`} />
      <div className={`${zone} top-[40%] right-0 bottom-[20%] w-[11%]`} />
    </div>
  )
}

type Props = {
  status: RenderStatus | null
  running: boolean
  error: string | null
  count: number
  projectName: string
  onGenerate: () => void
  onCancel: () => void
  onReveal: (number: number) => void
}

export default function VideoStage({ status, running, error, count, projectName, onGenerate, onCancel, onReveal }: Props) {
  const [selected, setSelected] = useState(1)
  const [showZones, setShowZones] = useState(false)
  const videos = status?.videos ?? []
  const video = videos.find((v) => v.number === selected) ?? videos[0]
  const percent = status ? Math.round(((status.current - 1 + status.progress) / status.total) * 100) : 0

  // Show the first video of a new batch as soon as it's ready.
  useEffect(() => {
    if (running) setSelected(1)
  }, [running])

  return (
    <div className="flex h-full w-full flex-col items-center gap-3">
      <div className="relative aspect-[9/16] min-h-0 max-h-[720px] flex-1 overflow-hidden rounded-xl border border-line bg-black">
        {video ? (
          <>
            <video key={video.url} src={video.url} controls loop playsInline className="size-full" />
            {showZones && <SafeZones />}
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center text-sm text-zinc-400">
            {running ? (
              <p>Your first video will appear here when it's ready.</p>
            ) : (
              <>
                <p>Ready when you are. Your song section, lyrics, clips and style will be combined into finished videos.</p>
                <button
                  onClick={onGenerate}
                  className="flex items-center gap-2 rounded-md bg-accent px-4 py-2.5 font-medium text-bg hover:brightness-110"
                >
                  <Clapperboard size={16} aria-hidden />
                  Generate {count === 1 ? 'video' : `${count} videos`}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {running && status && (
        <div className="w-full max-w-sm" role="status">
          <div className="flex justify-between text-sm">
            <span>
              Making video {status.current} of {status.total}…
            </span>
            <span className="tabular-nums">{percent}%</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <button onClick={onCancel} className="mt-2 text-sm text-zinc-400 underline hover:text-ink">
            Stop and keep the finished ones
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="max-w-sm rounded-md bg-red-500/15 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}
      {!running && (status?.state === 'done' || status?.state === 'cancelled') && status.note && (
        <p className="max-w-sm text-center text-sm text-amber-200">{status.note}</p>
      )}

      {video && (
        <div className="flex w-full items-center justify-center gap-4">
          <div className="flex min-w-0 gap-2 overflow-x-auto pb-1">
          {videos.map((v) => (
            <button
              key={v.number}
              aria-pressed={v === video}
              aria-label={`Show version ${v.number}`}
              onClick={() => setSelected(v.number)}
              className={`relative h-20 w-[45px] shrink-0 overflow-hidden rounded-md border-2 ${
                v === video ? 'border-accent' : 'border-line'
              }`}
            >
              <img src={v.thumb} alt="" loading="lazy" className="size-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 bg-black/70 text-xs">v{v.number}</span>
            </button>
          ))}
          </div>
          <div className="shrink-0 space-y-2">
            <a
              href={video.url}
              download={`${projectName} v${video.number}.mp4`}
              className="flex items-center justify-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-medium text-bg hover:bg-white"
            >
              <Download size={16} aria-hidden />
              Download v{video.number} ({Math.round(video.size / 1e6)} MB)
            </a>
            <button
              onClick={() => onReveal(video.number)}
              className="flex items-center gap-2 text-sm text-zinc-400 hover:text-ink"
            >
              <FolderOpen size={16} aria-hidden />
              Show in Finder
            </button>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-400">
              <input
                type="checkbox"
                checked={showZones}
                onChange={(e) => setShowZones(e.target.checked)}
                className="size-4 accent-accent"
              />
              Show TikTok/Reels safe zones
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
