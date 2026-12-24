import { ArrowLeftRight, Clapperboard, Download, FolderOpen, Share } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { IN_BROWSER, type RenderStatus } from '../api'
import ShotSwapper from './ShotSwapper'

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

/** Opens the phone's share sheet, which can save to Photos or send straight to an app. */
async function share(url: string, name: string) {
  const file = new File([await (await fetch(url)).blob()], name, { type: 'video/mp4' })
  // Closing the sheet without choosing anything counts as an error, so ignore those.
  await navigator.share({ files: [file] }).catch(() => {})
}

type Props = {
  status: RenderStatus | null
  running: boolean
  error: string | null
  count: number
  projectName: string
  projectId: string
  onGenerate: () => void
  onPreview: () => void
  /** Export these previews, or all of them. */
  onExport: (numbers: number[] | null) => void
  onSwap: (number: number, shot: number, clip: string) => void
  onCancel: () => void
  onReveal: (number: number) => void
}

export default function VideoStage({ status, running, error, count, projectName, ...props }: Props) {
  const [selected, setSelected] = useState(1)
  const { projectId, onGenerate, onPreview, onExport, onSwap, onCancel, onReveal } = props
  const [swapping, setSwapping] = useState(false)
  const player = useRef<HTMLVideoElement>(null)
  const batch = useRef(false)
  const [showZones, setShowZones] = useState(false)
  const videos = status?.videos ?? []
  const drafts = videos.filter((v) => v.draft).length
  const video = videos.find((v) => v.number === selected) ?? videos[0]
  const percent = status ? Math.round(((status.current - 1 + status.progress) / status.total) * 100) : 0

  // Show the first video of a new batch as soon as it's ready.
  useEffect(() => {
    // Swapping and exporting one video keep it on screen.
    if (running && batch.current) setSelected(1)
    if (!running) batch.current = true
  }, [running])

  return (
    <div className="flex h-full w-full flex-col gap-6 overflow-y-auto md:flex-row md:overflow-visible">
    <div className="flex h-full min-w-0 shrink-0 flex-col items-center gap-3 md:flex-1 md:shrink">
      <div className="relative aspect-[9/16] min-h-0 max-h-[720px] flex-1 overflow-hidden rounded-[20px] border border-[#26262a] bg-black shadow-[0_30px_70px_-24px_rgba(0,0,0,0.95)]">
        {video ? (
          <>
            <video ref={player} key={video.url} src={video.url} controls loop playsInline className="size-full" />
            {video.draft && (
              <span className="pointer-events-none absolute top-3 left-3 rounded-full border border-white/[0.10] bg-[#0b0b0c]/85 px-2.5 py-0.5 text-[9.5px] font-semibold tracking-[0.1em] text-white/75 uppercase">
                Preview
              </span>
            )}
            {showZones && <SafeZones />}
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center text-sm text-white/45">
            {running ? (
              <p>Your first video will appear here when it's ready.</p>
            ) : (
              <>
                <p>Ready when you are. Your song section, lyrics, clips and style will be combined into finished videos.</p>
                <button
                  onClick={onGenerate}
                  className="flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[10px] font-semibold tracking-[0.14em] text-black uppercase transition hover:bg-zinc-200"
                >
                  <Clapperboard size={14} aria-hidden />
                  Generate {count === 1 ? 'video' : `${count} videos`}
                </button>
                <button onClick={onPreview} className="text-xs text-white/45 underline transition hover:text-white">
                  See quick previews first
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {running && status && (
        <div className="w-full max-w-sm" role="status">
          <div className="flex justify-between text-xs text-white/85">
            <span>
              Making video {status.current} of {status.total}…
            </span>
            <span className="tabular-nums">{percent}%</span>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.10]">
            <div className="h-full rounded-full bg-white transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <button onClick={onCancel} className="mt-2 text-xs text-white/45 underline transition hover:text-white">
            Stop and keep the finished ones
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="max-w-sm rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      )}
      {!running && (status?.state === 'done' || status?.state === 'cancelled') && status.note && (
        <p className="max-w-sm text-center text-xs text-amber-200">{status.note}</p>
      )}

      {video && (
        <div className="flex w-full flex-col items-center justify-center gap-3 md:flex-row md:gap-4">
          <div className="flex max-w-full min-w-0 gap-2 overflow-x-auto pb-1">
          {videos.map((v) => (
            <button
              key={v.number}
              aria-pressed={v === video}
              aria-label={`Show version ${v.number}`}
              onClick={() => setSelected(v.number)}
              className={`relative h-[68px] w-[40px] shrink-0 overflow-hidden rounded-[10px] transition-[box-shadow,opacity] duration-150 ${
                v === video ? '' : 'opacity-55 hover:opacity-90'
              }`}
              style={{
                boxShadow:
                  v === video
                    ? '0 0 0 2px rgba(255,255,255,0.92), 0 10px 24px -10px rgba(0,0,0,0.9)'
                    : '0 0 0 1px rgba(255,255,255,0.12)',
              }}
            >
              <img src={v.thumb} alt="" loading="lazy" className="size-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 bg-black/65 py-0.5 text-[8px] font-bold tracking-[0.06em] text-white/90 tabular-nums">
                v{v.number}
              </span>
            </button>
          ))}
          </div>
          <div className="shrink-0 space-y-2">
            {video.draft ? (
              <div className="flex gap-2">
                <button
                  disabled={running}
                  onClick={() => {
                    batch.current = false
                    onExport([video.number])
                  }}
                  className="rounded-full bg-white px-4 py-2 text-[10px] font-semibold tracking-[0.14em] text-black uppercase transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  Export v{video.number}
                </button>
                {drafts > 1 && (
                  <button
                    disabled={running}
                    onClick={() => onExport(null)}
                    className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-[10px] font-semibold tracking-[0.1em] text-white/75 uppercase transition hover:border-white/[0.18] hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                  >
                    Export all {drafts}
                  </button>
                )}
              </div>
            ) : (
            <a
              href={video.url}
              download={`${projectName} v${video.number}.mp4`}
              className="flex items-center justify-center gap-2 rounded-full bg-white px-4 py-2 text-[10px] font-semibold tracking-[0.14em] text-black uppercase transition hover:bg-zinc-200"
            >
              <Download size={14} aria-hidden />
              Download v{video.number} ({Math.round(video.size / 1e6)} MB)
            </a>
            )}
            {video.swappable && (
              <button
                aria-expanded={swapping}
                onClick={() => setSwapping(!swapping)}
                className="flex items-center gap-2 text-xs text-white/45 transition hover:text-white"
              >
                <ArrowLeftRight size={14} aria-hidden />
                Swap a clip
              </button>
            )}
            {!IN_BROWSER && <button
              onClick={() => onReveal(video.number)}
              className="hidden items-center gap-2 text-xs text-white/45 transition hover:text-white md:flex"
            >
              <FolderOpen size={14} aria-hidden />
              Show in Finder
            </button>}
            {IN_BROWSER && !video.draft && 'share' in navigator && (
              <button
                onClick={() => share(video.url, `${projectName} v${video.number}.mp4`)}
                className="flex items-center gap-2 text-xs text-white/45 transition hover:text-white md:hidden"
              >
                <Share size={14} aria-hidden />
                Share or save to Photos
              </button>
            )}
            <label className="flex cursor-pointer items-center gap-2 text-xs text-white/45">
              <input
                type="checkbox"
                checked={showZones}
                onChange={(e) => setShowZones(e.target.checked)}
                className="size-4 accent-white"
              />
              Show TikTok/Reels safe zones
            </label>
          </div>
        </div>
      )}
    </div>
    {swapping && video?.swappable && (
      <ShotSwapper
        key={video.url}
        projectId={projectId}
        video={video}
        disabled={running}
        onSeek={(at) => {
          if (!player.current) return
          player.current.pause()
          player.current.currentTime = at + 0.05
        }}
        onSwap={(shot, clip) => {
          batch.current = false
          onSwap(video.number, shot, clip)
        }}
        onClose={() => setSwapping(false)}
      />
    )}
    </div>
  )
}
