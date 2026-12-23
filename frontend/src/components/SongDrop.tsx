import { LoaderCircle, Upload } from 'lucide-react'
import { useState } from 'react'

type Props = { busy: boolean; compact: boolean; onFile: (file: File) => void }

export default function SongDrop({ busy, compact, onFile }: Props) {
  const [over, setOver] = useState(false)
  const Icon = busy ? LoaderCircle : Upload

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const file = e.dataTransfer.files[0]
        if (file && !busy) onFile(file)
      }}
      className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-4 text-sm focus-within:outline-2 focus-within:outline-accent ${
        compact ? 'py-3' : 'flex-col py-12'
      } ${over ? 'border-accent bg-accent/10' : 'border-zinc-600 hover:border-zinc-400'}`}
    >
      <Icon size={compact ? 16 : 22} className={busy ? 'animate-spin' : ''} aria-hidden />
      <span>{busy ? 'Finding the beat…' : compact ? 'Drop another song' : 'Drop a song or click to browse'}</span>
      {!compact && !busy && <span className="text-xs text-zinc-400">MP3, WAV or M4A</span>}
      <input
        type="file"
        accept=".mp3,.wav,.m4a"
        disabled={busy}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    </label>
  )
}
