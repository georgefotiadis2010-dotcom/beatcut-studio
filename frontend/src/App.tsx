import { CircleCheck, CircleX, Scissors } from 'lucide-react'
import { useEffect, useState } from 'react'

type Health = {
  ffmpeg_ok: boolean
  ffmpeg_version: string | null
  ffprobe_ok: boolean
  ffprobe_version: string | null
  captions_ok: boolean
}

function Check({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  const Icon = ok ? CircleCheck : CircleX
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Icon size={18} className={ok ? 'text-emerald-400' : 'text-red-400'} aria-hidden />
      <span>{label}</span>
      <span className="ml-auto text-sm text-zinc-400">{detail}</span>
    </li>
  )
}

export default function App() {
  const [health, setHealth] = useState<Health | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    fetch('/api/health')
      .then((res) => {
        if (!res.ok) throw new Error(`Health check returned ${res.status}`)
        return res.json()
      })
      .then(setHealth)
      .catch(() => setFailed(true))
  }, [])

  return (
    <div className="min-h-screen">
      <header className="flex h-14 items-center gap-2 border-b border-line bg-panel px-4 font-semibold">
        <Scissors size={18} aria-hidden />
        BeatCut Studio
      </header>
      <main className="mx-auto max-w-md px-4 py-16">
        <h1 className="mb-4 text-lg font-semibold">Environment check</h1>
        {failed && (
          <p className="text-red-400">Can't reach the backend. Start it with ./dev.sh, then reload.</p>
        )}
        {!failed && !health && <p className="text-zinc-400">Checking…</p>}
        {health && (
          <ul className="divide-y divide-line rounded-lg border border-line bg-panel">
            <Check label="FFmpeg" ok={health.ffmpeg_ok} detail={health.ffmpeg_version ?? 'Not found'} />
            <Check label="FFprobe" ok={health.ffprobe_ok} detail={health.ffprobe_version ?? 'Not found'} />
            <Check
              label="Caption burn-in"
              ok={health.captions_ok}
              detail={health.captions_ok ? 'Available' : 'Needs ffmpeg-full'}
            />
          </ul>
        )}
      </main>
    </div>
  )
}
