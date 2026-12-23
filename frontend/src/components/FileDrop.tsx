import { LoaderCircle, Upload } from 'lucide-react'
import { useState } from 'react'

type Props = {
  accept: string
  multiple?: boolean
  label: string
  hint?: string
  /** Shown instead of the label while files are being processed. */
  busy: string | null
  compact: boolean
  onFiles: (files: File[]) => void
}

export default function FileDrop({ accept, multiple, label, hint, busy, compact, onFiles }: Props) {
  const [over, setOver] = useState(false)
  const Icon = busy ? LoaderCircle : Upload

  function choose(list: FileList | null) {
    const files = [...(list ?? [])]
    if (files.length && !busy) onFiles(multiple ? files : files.slice(0, 1))
  }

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
        choose(e.dataTransfer.files)
      }}
      className={`relative flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-4 text-sm focus-within:outline-2 focus-within:outline-accent ${
        compact ? 'py-3' : 'flex-col py-12'
      } ${over ? 'border-accent bg-accent/10' : 'border-zinc-600 hover:border-zinc-400'}`}
    >
      <Icon size={compact ? 16 : 22} className={busy ? 'animate-spin' : ''} aria-hidden />
      <span>{busy ?? label}</span>
      {hint && !compact && !busy && <span className="text-xs text-zinc-400">{hint}</span>}
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={busy !== null}
        className="sr-only"
        onChange={(e) => {
          choose(e.target.files)
          e.target.value = ''
        }}
      />
    </label>
  )
}
