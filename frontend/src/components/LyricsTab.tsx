import { FileUp, LoaderCircle, Mic, Play, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { audioUrl, saveLyrics, transcribe, type Lyrics, type Project, type WhisperModel, type Word } from '../api'
import { importLyrics, spreadWords } from '../lyrics'
import { formatTime, type Trim } from '../trim'

const BUTTON =
  'flex items-center justify-center gap-1.5 rounded-md border border-line px-3 py-2 text-sm hover:bg-white/5'

const NUDGE = 0.05
const MIN_WORD = 0.05

type NudgeProps = { label: string; value: number; onNudge: (by: number) => void }

function Nudge({ label, value, onNudge }: NudgeProps) {
  const button = 'rounded border border-line px-2 py-0.5 hover:bg-white/5'
  return (
    <span className="flex items-center gap-1.5">
      <span className="w-8 text-zinc-400">{label}</span>
      <button aria-label={`${label} earlier`} className={button} onClick={() => onNudge(-NUDGE)}>
        −
      </button>
      <span className="w-12 text-center tabular-nums">{value.toFixed(2)}</span>
      <button aria-label={`${label} later`} className={button} onClick={() => onNudge(NUDGE)}>
        +
      </button>
    </span>
  )
}

type RowProps = {
  word: Word
  open: boolean
  onOpen: () => void
  onCommit: (text: string) => void
  onTime: (start: number, end: number) => void
  onPlay: () => void
}

function WordRow({ word, open, onOpen, onCommit, onTime, onPlay }: RowProps) {
  const [text, setText] = useState(word.word)
  return (
    <li className="rounded-md px-2 focus-within:bg-white/5 hover:bg-white/5">
    <div className="group flex items-center gap-2">
      <button
        aria-expanded={open}
        aria-label={`Change timing of "${word.word}"`}
        title="Change timing"
        onClick={onOpen}
        className={`w-12 shrink-0 text-left text-xs tabular-nums hover:text-ink ${open ? 'text-accent' : 'text-zinc-400'}`}
      >
        {formatTime(word.start)}
      </button>
      <input
        aria-label={`Word at ${formatTime(word.start)}`}
        className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none"
        value={text}
        spellCheck
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={() => {
          if (text.trim() !== word.word) onCommit(text)
        }}
      />
      <button
        aria-label={`Delete "${word.word}"`}
        className="rounded p-1 text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
        onClick={() => onCommit('')}
      >
        <X size={14} aria-hidden />
      </button>
    </div>
    {open && (
      <div className="flex items-center gap-3 pb-2 text-xs">
        <button aria-label={`Play "${word.word}"`} onClick={onPlay} className="rounded border border-line p-1.5 hover:bg-white/5">
          <Play size={12} aria-hidden />
        </button>
        <div className="space-y-1">
          <Nudge label="Start" value={word.start} onNudge={(by) => onTime(word.start + by, word.end)} />
          <Nudge label="End" value={word.end} onNudge={(by) => onTime(word.start, word.end + by)} />
        </div>
      </div>
    )}
    </li>
  )
}

type Props = { project: Project; trim: Trim }

export default function LyricsTab({ project, trim }: Props) {
  const [lyrics, setLyrics] = useState<Lyrics | null>(project.lyrics ?? null)
  const [model, setModel] = useState<WhisperModel>('base')
  const [wholeSong, setWholeSong] = useState(true)
  const [openWord, setOpenWord] = useState<number | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const stopTimer = useRef(0)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState('Transcribing…')
  const [error, setError] = useState<string | null>(null)

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  const stale =
    lyrics !== null && (lyrics.trim_start > trim.start + 0.01 || lyrics.trim_end < trim.end - 0.01)

  /** Seconds from the start of the section to where the lyrics' own times begin. */
  const shift = lyrics ? lyrics.trim_start - trim.start : 0
  const visible = (lyrics?.words ?? [])
    .map((word, index) => ({ word: { ...word, start: word.start + shift, end: word.end + shift }, index }))
    .filter(({ word }) => word.end > 0.01 && word.start < trim.end - trim.start - 0.01)

  useEffect(
    () => () => {
      clearTimeout(stopTimer.current)
      audio.current?.pause()
    },
    [],
  )

  // The browser version downloads its lyrics model the first time, which takes a while.
  useEffect(() => {
    const show = (event: Event) => setStep((event as CustomEvent<string>).detail)
    window.addEventListener('beatcut:lyrics', show)
    return () => window.removeEventListener('beatcut:lyrics', show)
  }, [])

  /** Play one word from the song, with its times counted from the section start. */
  function play(word: Word) {
    const player = (audio.current ??= new Audio(audioUrl(project.id)))
    clearTimeout(stopTimer.current)
    player.currentTime = Math.max(0, trim.start + word.start)
    player.play().then(() => {
      stopTimer.current = window.setTimeout(() => player.pause(), (word.end - word.start) * 1000)
    }, fail)
  }

  function retime(index: number, start: number, end: number) {
    if (!lyrics) return
    const { words } = lyrics
    const earliest = index > 0 ? words[index - 1].start + MIN_WORD : 0
    const latest = words[index + 1]?.start ?? lyrics.trim_end - lyrics.trim_start
    const round = (n: number) => Math.round(n * 1000) / 1000
    const from = Math.max(earliest, Math.min(start, latest - MIN_WORD))
    const to = Math.min(latest, Math.max(end, from + MIN_WORD))
    if (to - from < MIN_WORD / 2) return
    // A word can't still be on when the next one starts.
    const next = words.map((w, i) =>
      i === index ? { ...w, start: round(from), end: round(to) } : i === index - 1 ? { ...w, end: Math.min(w.end, round(from)) } : w,
    )
    save({ ...lyrics, words: next, edited: true })
  }

  function save(next: Lyrics) {
    setLyrics(next)
    saveLyrics(project.id, next).then(() => setError(null), fail)
  }

  function replaceWord(index: number, text: string) {
    if (!lyrics) return
    const old = lyrics.words[index]
    // Typing several words splits the original word's time between them.
    const words = lyrics.words.toSpliced(index, 1, ...spreadWords(text, old.start, old.end))
    save({ ...lyrics, words, edited: true })
  }

  const confirmReplace = () =>
    !lyrics?.edited || window.confirm('This replaces your edited lyrics. Continue?')

  async function run() {
    if (!confirmReplace()) return
    setBusy(true)
    setError(null)
    try {
      setLyrics(await transcribe(project.id, model, wholeSong))
      setOpenWord(null)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function importFile(file: File) {
    try {
      const imported = importLyrics(file.name, await file.text(), trim, project.duration_sec)
      if (!confirmReplace()) return
      save(imported)
    } catch (e) {
      fail(e)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <button
          disabled={busy}
          onClick={run}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-ink px-3 py-2 text-sm font-medium text-bg hover:bg-white disabled:opacity-60"
        >
          {busy ? (
            <LoaderCircle size={16} className="animate-spin" aria-hidden />
          ) : (
            <Mic size={16} aria-hidden />
          )}
          {busy ? step : lyrics ? 'Re-transcribe' : 'Transcribe'}
        </button>
        <select
          aria-label="Transcription quality"
          className="rounded-md border border-line bg-bg px-2 text-sm"
          value={model}
          disabled={busy}
          onChange={(e) => setModel(e.target.value as WhisperModel)}
        >
          <option value="base">Faster</option>
          <option value="small">More accurate</option>
        </select>
      </div>
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={wholeSong}
          disabled={busy}
          onChange={(e) => setWholeSong(e.target.checked)}
          className="mt-0.5 size-4 accent-accent"
        />
        <span>
          Whole song
          <span className="block text-xs text-zinc-400">Takes longer, but works for any section you pick later.</span>
        </span>
      </label>

      <label
        className={`${BUTTON} focus-within:outline-2 focus-within:outline-accent ${
          busy ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
        }`}
      >
        <FileUp size={16} aria-hidden />
        Import .srt / .lrc
        <input
          type="file"
          accept=".srt,.lrc"
          disabled={busy}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void importFile(file)
          }}
        />
      </label>

      {error && (
        <p role="alert" className="rounded-md bg-red-500/15 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}
      {stale && !busy && (
        <p role="status" className="rounded-md bg-amber-500/15 px-3 py-2 text-sm text-amber-200">
          These lyrics are from a different part of the song. Re-transcribe to match your new selection.
        </p>
      )}

      {visible.length > 0 && (
        <fieldset disabled={busy} className="disabled:opacity-40">
          <ol className="-mx-2">
          {visible.map(({ word, index }) => (
            <WordRow
              key={`${index}-${word.word}`}
              word={word}
              open={openWord === index}
              onOpen={() => setOpenWord(openWord === index ? null : index)}
              onCommit={(text) => replaceWord(index, text)}
              onTime={(start, end) => retime(index, start - shift, end - shift)}
              onPlay={() => play(word)}
            />
          ))}
          </ol>
        </fieldset>
      )}
      {!busy && visible.length === 0 && (
        <p className="py-6 text-center text-sm text-zinc-400">
          {lyrics
            ? 'No words found in this part of the song.'
            : 'Transcribe the song to get word-by-word lyrics you can edit.'}
        </p>
      )}
    </div>
  )
}
