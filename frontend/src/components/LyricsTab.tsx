import {
  AlignLeft,
  Download,
  FileUp,
  LoaderCircle,
  Mic,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  audioUrl,
  IN_BROWSER,
  saveLyrics,
  transcribe,
  type Lyrics,
  type Project,
  type WhisperModel,
  type Word,
} from '../api'
import { alignKnownLyrics, alignPlainLyrics, exportLrc, exportSrt, importLyrics, spreadWords } from '../lyrics'
import WordTimeline from './WordTimeline'
import { formatTime, type Trim } from '../trim'
import { cancelTranscription, type BrowserWhisperModel, type LyricsProgress } from '../web/lyrics'

const SECONDARY_BTN =
  'flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-2 text-[10px] font-semibold tracking-[0.10em] text-white/75 uppercase transition hover:border-white/[0.16] hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40'

const MICRO_BTN =
  'flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[9.5px] font-semibold tracking-[0.08em] text-white/60 uppercase transition hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-white disabled:cursor-not-allowed disabled:opacity-35'

const NUDGE = 0.05
const NUDGE_FAST = 0.2
const MIN_WORD = 0.05
const MAX_UNDO = 20

const PHASE_LABELS: Record<LyricsProgress['phase'], string> = {
  decode: 'Decoding',
  download: 'Downloading',
  init: 'Initializing',
  detect: 'Language',
  transcribe: 'Transcribing',
  done: 'Finalizing',
}

function Switch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean
  disabled?: boolean
  label: string
  onChange: (checked: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-[15px] w-[28px] shrink-0 rounded-full transition-colors disabled:opacity-40 ${
        checked ? 'bg-white/60' : 'bg-white/[0.14]'
      }`}
    >
      <span
        className={`absolute top-[2.5px] size-[10px] rounded-full transition-all ${
          checked ? 'left-[15px] bg-[#111]' : 'left-[2.5px] bg-white/45'
        }`}
      />
    </button>
  )
}

type NudgeProps = { label: string; value: number; onNudge: (by: number) => void }

function Nudge({ label, value, onNudge }: NudgeProps) {
  const button =
    'flex size-5 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-[11px] text-white/75 transition hover:border-white/[0.18] hover:bg-white/[0.08] hover:text-white'
  return (
    <span className="flex items-center gap-1.5 text-[11px]">
      <span className="w-8 text-[10px] tracking-[0.06em] text-white/40 uppercase">{label}</span>
      <button
        type="button"
        aria-label={`${label} earlier`}
        title="Click −0.05s · Shift+click −0.20s"
        className={button}
        onClick={(e) => onNudge(e.shiftKey ? -NUDGE_FAST : -NUDGE)}
      >
        −
      </button>
      <span className="w-12 text-center font-mono text-[11px] text-white/85 tabular-nums">
        {value.toFixed(2)}s
      </span>
      <button
        type="button"
        aria-label={`${label} later`}
        title="Click +0.05s · Shift+click +0.20s"
        className={button}
        onClick={(e) => onNudge(e.shiftKey ? NUDGE_FAST : NUDGE)}
      >
        +
      </button>
    </span>
  )
}

type RowProps = {
  word: Word
  open: boolean
  inputRef: (el: HTMLInputElement | null) => void
  onOpen: () => void
  onCommit: (text: string) => void
  onTime: (start: number, end: number) => void
  onPlay: () => void
  onNavigate: (delta: number) => void
}

function WordRow({
  word,
  open,
  inputRef,
  onOpen,
  onCommit,
  onTime,
  onPlay,
  onNavigate,
}: RowProps) {
  const [text, setText] = useState(word.word)
  const [focused, setFocused] = useState(false)
  const handledByKey = useRef(false)

  useEffect(() => {
    if (!focused) setText(word.word)
  }, [word.word, focused])

  return (
    <li
      className={`rounded-lg px-2 transition ${
        open
          ? 'bg-white/[0.06] ring-1 ring-white/[0.10]'
          : 'focus-within:bg-white/[0.05] hover:bg-white/[0.04]'
      }`}
    >
      <div className="group flex items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Change timing of "${word.word}"`}
          title="Adjust timing"
          onClick={onOpen}
          className={`w-11 shrink-0 text-left font-mono text-[10px] tabular-nums transition hover:text-white ${
            open ? 'text-white' : 'text-white/35'
          }`}
        >
          {formatTime(word.start)}
        </button>
        <input
          ref={inputRef}
          aria-label={`Word at ${formatTime(word.start)}`}
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[13px] text-white/90 outline-none placeholder:text-white/25"
          value={text}
          spellCheck
          onFocus={() => {
            handledByKey.current = false
            setFocused(true)
          }}
          onChange={(e) => {
            handledByKey.current = false
            setText(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handledByKey.current = true
              if (text.trim() !== word.word) onCommit(text)
              onNavigate(e.shiftKey ? -1 : 1)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              handledByKey.current = true
              setText(word.word)
              e.currentTarget.blur()
            }
          }}
          onBlur={() => {
            setFocused(false)
            if (!handledByKey.current && text.trim() !== word.word) onCommit(text)
            handledByKey.current = false
          }}
        />
        <button
          type="button"
          aria-label={`Delete "${word.word}"`}
          title="Delete word"
          className="rounded p-1 text-white/40 opacity-0 transition group-hover:opacity-100 hover:bg-white/[0.06] hover:text-white focus-visible:opacity-100"
          onClick={() => onCommit('')}
        >
          <X size={13} aria-hidden />
        </button>
      </div>
      {open && (
        <div className="flex items-center gap-3 pb-2.5 pl-0.5 pt-1 text-xs">
          <button
            type="button"
            aria-label={`Play "${word.word}"`}
            title="Preview word"
            onClick={onPlay}
            className="flex size-7 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-white/80 transition hover:border-white/[0.20] hover:bg-white/[0.10] hover:text-white"
          >
            <Play size={11} aria-hidden />
          </button>
          <div className="space-y-1">
            <Nudge label="Start" value={word.start} onNudge={(by) => onTime(word.start + by, word.end)} />
            <Nudge label="End" value={word.end} onNudge={(by) => onTime(word.start, word.end + by)} />
          </div>
          <span className="ml-auto font-mono text-[9.5px] text-white/30 tabular-nums">
            {(word.end - word.start).toFixed(2)}s
          </span>
        </div>
      )}
    </li>
  )
}

function downloadFile(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

type Props = { project: Project; trim: Trim; onChange?: (lyrics: Lyrics) => void }

export default function LyricsTab({ project, trim, onChange }: Props) {
  const [lyrics, setLyrics] = useState<Lyrics | null>(project.lyrics ?? null)
  const [undoStack, setUndoStack] = useState<(Lyrics | null)[]>([])
  const [model, setModel] = useState<BrowserWhisperModel | 'medium'>('small')
  const [wholeSong, setWholeSong] = useState(true)
  const [openWord, setOpenWord] = useState<number | null>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [pasteWholeSong, setPasteWholeSong] = useState(false)
  const [timelineOpen, setTimelineOpen] = useState(false)
  const audio = useRef<HTMLAudioElement | null>(null)
  const stopTimer = useRef(0)
  const pendingMeta = useRef<(() => void) | null>(null)
  const rowInputs = useRef<Map<number, HTMLInputElement>>(new Map())
  const [busy, setBusy] = useState(false)
  const [progressInfo, setProgressInfo] = useState<LyricsProgress>({
    phase: 'decode',
    progress: 0,
    step: 'Starting…',
  })
  const [error, setError] = useState<string | null>(null)

  const fail = (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg === 'Transcription cancelled.') return
    setError(msg)
  }

  const stale =
    lyrics !== null &&
    lyrics.words.length > 0 &&
    (lyrics.trim_start > trim.start + 0.01 || lyrics.trim_end < trim.end - 0.01)

  /** Seconds from the start of the section to where the lyrics' own times begin. */
  const shift = lyrics ? lyrics.trim_start - trim.start : 0
  const sectionLen = trim.end - trim.start
  const visible = (lyrics?.words ?? [])
    .map((word, index) => ({
      word: { ...word, start: word.start + shift, end: word.end + shift },
      index,
    }))
    .filter(({ word }) => word.end > 0.01 && word.start < sectionLen - 0.01)

  // Reset local editor state cleanly when switching projects.
  useEffect(() => {
    setLyrics(project.lyrics ?? null)
    setUndoStack([])
    setOpenWord(null)
    setError(null)
    clearTimeout(stopTimer.current)
    if (pendingMeta.current && audio.current) {
      audio.current.removeEventListener('loadedmetadata', pendingMeta.current)
      pendingMeta.current = null
    }
    audio.current?.pause()
    audio.current = null
  }, [project.id])

  useEffect(
    () => () => {
      clearTimeout(stopTimer.current)
      if (pendingMeta.current && audio.current) {
        audio.current.removeEventListener('loadedmetadata', pendingMeta.current)
        pendingMeta.current = null
      }
      audio.current?.pause()
    },
    [],
  )

  // Listen to both legacy string step events and structured progress events.
  useEffect(() => {
    const onLegacy = (event: Event) => {
      const step = (event as CustomEvent<string>).detail
      setProgressInfo((prev) => ({ ...prev, step }))
    }
    const onStructured = (event: Event) => {
      setProgressInfo((event as CustomEvent<LyricsProgress>).detail)
    }
    window.addEventListener('beatcut:lyrics', onLegacy)
    window.addEventListener('beatcut:lyrics-progress', onStructured)
    return () => {
      window.removeEventListener('beatcut:lyrics', onLegacy)
      window.removeEventListener('beatcut:lyrics-progress', onStructured)
    }
  }, [])

  // Keyboard undo (Cmd/Ctrl+Z) when focus isn't inside an editable text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        const tag = (e.target as HTMLElement | null)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA') return
        if (undoStack.length === 0 || busy) return
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /** Play one word from the song, with its times counted from the section start. */
  function play(word: Word) {
    const player = (audio.current ??= new Audio(audioUrl(project.id)))
    clearTimeout(stopTimer.current)
    if (pendingMeta.current) {
      player.removeEventListener('loadedmetadata', pendingMeta.current)
      pendingMeta.current = null
    }
    const startAt = Math.max(0, trim.start + word.start)
    const durationMs = Math.max(80, (word.end - word.start) * 1000)
    const startPlayback = () => {
      pendingMeta.current = null
      player.currentTime = startAt
      player.play().then(() => {
        stopTimer.current = window.setTimeout(() => player.pause(), durationMs)
      }, fail)
    }
    if (player.readyState >= 1) {
      startPlayback()
    } else {
      pendingMeta.current = startPlayback
      player.addEventListener('loadedmetadata', startPlayback, { once: true })
      player.load()
    }
  }

  function commitLyrics(next: Lyrics, pushUndo = true) {
    if (pushUndo) {
      setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), lyrics])
    }
    setLyrics(next)
    onChange?.(next)
    saveLyrics(project.id, next).then(() => setError(null), fail)
  }

  function undo() {
    if (!undoStack.length) return
    const previous = undoStack.at(-1)!
    setUndoStack((stack) => stack.slice(0, -1))
    const target: Lyrics = previous ?? {
      words: [],
      trim_start: trim.start,
      trim_end: trim.end,
      edited: true,
    }
    setOpenWord(null)
    commitLyrics(target, false)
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
      i === index
        ? { ...w, start: round(from), end: round(to) }
        : i === index - 1
          ? { ...w, end: Math.max(round(w.start + 0.001), Math.min(w.end, round(from))) }
          : w,
    )
    commitLyrics({ ...lyrics, words: next, edited: true })
  }

  function replaceWord(index: number, text: string) {
    if (!lyrics) return
    const old = lyrics.words[index]
    if (!old) return
    // Typing several words splits the original word's time between them smoothly.
    const words = lyrics.words.toSpliced(index, 1, ...spreadWords(text, old.start, old.end))
    if (!text.trim() && openWord === index) setOpenWord(null)
    commitLyrics({ ...lyrics, words, edited: true })
  }

  function navigateFrom(visiblePos: number, delta: number) {
    const nextItem = visible[visiblePos + delta]
    if (!nextItem) {
      rowInputs.current.get(visible[visiblePos]?.index ?? -1)?.blur()
      return
    }
    const el = rowInputs.current.get(nextItem.index)
    el?.focus()
    el?.select()
  }

  const confirmReplace = () =>
    !lyrics?.edited || lyrics.words.length === 0 || window.confirm('This replaces your edited lyrics. Continue?')

  async function run() {
    if (!confirmReplace()) return
    setBusy(true)
    setError(null)
    setProgressInfo({ phase: IN_BROWSER ? 'decode' : 'transcribe', progress: 0, step: IN_BROWSER ? 'Decoding audio…' : 'Transcribing…' })
    try {
      const selected = (IN_BROWSER ? model : model === 'tiny' ? 'small' : model) as WhisperModel
      const next = await transcribe(project.id, selected, wholeSong)
      setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), lyrics])
      setLyrics(next)
      onChange?.(next)
      setOpenWord(null)
      if (next.words.length) setTimelineOpen(true)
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
      setOpenWord(null)
      commitLyrics(imported)
    } catch (e) {
      fail(e)
    }
  }

  async function applyPastedLyrics() {
    const start = pasteWholeSong ? 0 : trim.start
    const end = pasteWholeSong ? project.duration_sec : trim.end
    if (!pasteText.trim()) {
      setError('Paste at least one line of lyrics first.')
      return
    }
    if (!confirmReplace()) return
    setBusy(true)
    setError(null)
    setProgressInfo({
      phase: IN_BROWSER ? 'decode' : 'transcribe',
      progress: 0,
      step: IN_BROWSER ? 'Decoding audio…' : 'Listening for the pasted words…',
    })
    try {
      const selected = (IN_BROWSER ? model : model === 'tiny' ? 'small' : model) as WhisperModel
      const heard = await transcribe(project.id, selected, pasteWholeSong)
      const length = end - start
      const heardWords =
        heard.trim_start === start
          ? heard.words
          : heard.words
              .map((word) => ({
                ...word,
                start: word.start + heard.trim_start - start,
                end: word.end + heard.trim_start - start,
              }))
              .filter((word) => word.end > 0 && word.start < length)
      const words = alignKnownLyrics(heardWords, pasteText, length)
      if (!words.length) {
        setError('Those lyrics could not be timed to this song.')
        return
      }
      setOpenWord(null)
      setPasteOpen(false)
      commitLyrics({ words, trim_start: start, trim_end: end, edited: true })
      setTimelineOpen(true)
    } catch (e) {
      const fallback = alignPlainLyrics(pasteText, start, end)
      if (!fallback.length) {
        fail(e)
        return
      }
      setOpenWord(null)
      setPasteOpen(false)
      commitLyrics({ words: fallback, trim_start: start, trim_end: end, edited: true })
      setError('The song could not be heard clearly, so the pasted words were spread across the section. Open the timeline to place them.')
      setTimelineOpen(true)
    } finally {
      setBusy(false)
    }
  }

  function clearLyrics() {
    if (!lyrics || lyrics.words.length === 0) return
    if (!window.confirm('Clear all lyrics for this song?')) return
    setOpenWord(null)
    commitLyrics({ words: [], trim_start: trim.start, trim_end: trim.end, edited: true })
  }

  function handleExport(kind: 'srt' | 'lrc') {
    if (!lyrics || lyrics.words.length === 0) return
    const safeName = project.name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'lyrics'
    const offset = lyrics.trim_start
    if (kind === 'srt') {
      downloadFile(`${safeName}.srt`, exportSrt(lyrics, offset), 'application/x-subrip;charset=utf-8')
    } else {
      downloadFile(`${safeName}.lrc`, exportLrc(lyrics, project.name, offset), 'text/plain;charset=utf-8')
    }
  }

  const pasteWordCount = pasteText
    .split('\n')
    .filter((l) => l.trim() && !/^\s*\[[^\]]*\]\s*$/.test(l))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length

  return (
    <div className="space-y-3.5">
      {/* Primary transcribe action + model selector */}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={run}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-3 py-2 text-[10.5px] font-semibold tracking-[0.12em] text-black uppercase transition hover:bg-zinc-200 disabled:opacity-60"
        >
          {busy ? (
            <LoaderCircle size={13} className="animate-spin" aria-hidden />
          ) : (
            <Mic size={13} aria-hidden />
          )}
          {busy ? PHASE_LABELS[progressInfo.phase] : lyrics?.words.length ? 'Re-transcribe' : 'Transcribe'}
        </button>
        <select
          aria-label="Transcription quality"
          className="rounded-lg border border-white/[0.08] bg-[#0a0a0b] px-2.5 text-[11px] text-white/85 transition focus:border-white/30 focus:outline-none disabled:opacity-40"
          value={IN_BROWSER ? model : model === 'tiny' ? 'small' : model}
          disabled={busy}
          onChange={(e) => setModel(e.target.value as BrowserWhisperModel | 'medium')}
        >
          {IN_BROWSER && (
            <option value="tiny" className="bg-[#0a0a0b] text-white">
              Tiny · Fastest
            </option>
          )}
          <option value="base" className="bg-[#0a0a0b] text-white">
            Base · Balanced
          </option>
          <option value="small" className="bg-[#0a0a0b] text-white">
            Small · Accurate
          </option>
          {!IN_BROWSER && (
            <option value="medium" className="bg-[#0a0a0b] text-white">
              Medium · Most accurate
            </option>
          )}
        </select>
      </div>

      {/* Live progress panel during transcription */}
      {busy && (
        <div
          role="status"
          aria-live="polite"
          className="space-y-2 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.22em] text-white/70 uppercase">
              <span className="size-1.5 animate-pulse rounded-full bg-white" aria-hidden />
              {PHASE_LABELS[progressInfo.phase]}
              {progressInfo.device && (
                <span className="rounded border border-white/[0.10] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[8px] tracking-[0.08em] text-white/50">
                  {progressInfo.device === 'webgpu' ? 'WebGPU' : 'CPU'}
                </span>
              )}
            </span>
            <span className="font-mono text-[10px] text-white/60 tabular-nums">
              {IN_BROWSER ? `${Math.round(progressInfo.progress)}%` : '…'}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className={`h-full rounded-full bg-white transition-all duration-300 ${
                !IN_BROWSER ? 'w-1/2 animate-pulse' : ''
              }`}
              style={IN_BROWSER ? { width: `${Math.max(4, Math.min(100, progressInfo.progress))}%` } : undefined}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11px] text-white/50">{progressInfo.step}</span>
            {IN_BROWSER && (
              <button
                type="button"
                onClick={cancelTranscription}
                className="shrink-0 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[9.5px] font-semibold tracking-[0.1em] text-white/65 uppercase transition hover:border-white/[0.20] hover:bg-white/[0.08] hover:text-white"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {/* Whole song Viryl pill switch */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
        <div className="min-w-0">
          <span className="block text-[11px] font-medium text-white/85">Whole song</span>
          <span className="block text-[10px] text-white/40">
            Covers any section you pick later.
          </span>
        </div>
        <Switch
          checked={wholeSong}
          disabled={busy}
          label="Transcribe whole song"
          onChange={setWholeSong}
        />
      </div>

      {/* Import + Paste row */}
      <div className="grid grid-cols-2 gap-2">
        <label
          className={`${SECONDARY_BTN} focus-within:outline-2 focus-within:outline-white/60 ${
            busy ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
          }`}
        >
          <FileUp size={12} aria-hidden />
          Import
          <input
            type="file"
            accept=".srt,.lrc,.vtt"
            disabled={busy}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void importFile(file)
            }}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          aria-expanded={pasteOpen}
          onClick={() => setPasteOpen((v) => !v)}
          className={`${SECONDARY_BTN} ${
            pasteOpen ? 'border-white/30 bg-white/[0.08] text-white' : ''
          }`}
        >
          <AlignLeft size={12} aria-hidden />
          Paste lyrics
        </button>
      </div>

      {/* Paste plain-text lyrics quick-sync drawer */}
      {pasteOpen && (
        <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-semibold tracking-[0.24em] text-white/55 uppercase">
              Quick sync
            </span>
            <span className="font-mono text-[9.5px] text-white/35 tabular-nums">
              {pasteWordCount} {pasteWordCount === 1 ? 'word' : 'words'}
            </span>
          </div>
          <textarea
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'Paste plain lyrics here...\nLine breaks add natural pauses.\n[Chorus] labels are skipped.'}
            className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#0a0a0b] px-2.5 py-2 text-[12px] leading-relaxed text-white/90 placeholder:text-white/25 focus:border-white/30 focus:outline-none"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex rounded-lg border border-white/[0.08] bg-white/[0.04] p-[2px]">
              <button
                type="button"
                onClick={() => setPasteWholeSong(false)}
                className={`rounded-[6px] px-2 py-1 text-[9px] font-semibold tracking-[0.10em] uppercase transition ${
                  !pasteWholeSong ? 'bg-white/10 text-white' : 'text-white/45 hover:text-white/65'
                }`}
              >
                Section
              </button>
              <button
                type="button"
                onClick={() => setPasteWholeSong(true)}
                className={`rounded-[6px] px-2 py-1 text-[9px] font-semibold tracking-[0.10em] uppercase transition ${
                  pasteWholeSong ? 'bg-white/10 text-white' : 'text-white/45 hover:text-white/65'
                }`}
              >
                Whole song
              </button>
            </div>
            <button
              type="button"
              onClick={() => void applyPastedLyrics()}
              disabled={!pasteText.trim() || busy}
              className="rounded-full bg-white px-3 py-1.5 text-[10px] font-semibold tracking-[0.12em] text-black uppercase transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Align
            </button>
          </div>
        </div>
      )}

      {/* Alerts */}
      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-200"
        >
          <span>{error}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
            className="shrink-0 text-red-200/70 transition hover:text-red-100"
          >
            <X size={13} aria-hidden />
          </button>
        </div>
      )}
      {stale && !busy && (
        <p
          role="status"
          className="rounded-lg border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200"
        >
          These lyrics cover a different part of the song. Re-transcribe to match your selection.
        </p>
      )}

      {/* Export / Undo / Clear toolbar */}
      {(lyrics?.words.length || undoStack.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.08] pt-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[9px] font-semibold tracking-[0.22em] text-white/45 uppercase tabular-nums">
              {visible.length} {visible.length === 1 ? 'word' : 'words'}
            </span>
            {lyrics?.edited && (
              <span className="rounded border border-white/[0.10] bg-white/[0.04] px-1.5 py-0.5 text-[8px] font-semibold tracking-[0.12em] text-white/50 uppercase">
                Edited
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {undoStack.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={undo}
                title="Undo last lyric edit (Cmd/Ctrl+Z)"
                className={MICRO_BTN}
              >
                <RotateCcw size={10} aria-hidden />
                Undo
              </button>
            )}
            {lyrics && lyrics.words.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExport('srt')}
                  title="Download .srt captions"
                  className={MICRO_BTN}
                >
                  <Download size={10} aria-hidden />
                  SRT
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExport('lrc')}
                  title="Download .lrc lyrics"
                  className={MICRO_BTN}
                >
                  <Download size={10} aria-hidden />
                  LRC
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={clearLyrics}
                  title="Clear all lyrics"
                  aria-label="Clear all lyrics"
                  className="rounded-md border border-white/[0.08] bg-white/[0.03] p-1 text-white/45 transition hover:border-red-400/30 hover:bg-red-500/10 hover:text-red-200 disabled:opacity-35"
                >
                  <Trash2 size={10} aria-hidden />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {visible.length > 0 && lyrics && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setTimelineOpen(true)}
          className="flex w-full items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] px-3 py-2 text-[10.5px] font-semibold tracking-[0.12em] text-white uppercase transition hover:border-white/25 hover:bg-white/[0.08] disabled:opacity-40"
        >
          Open word timeline
        </button>
      )}

      {/* Editable word list */}
      {visible.length > 0 && (
        <fieldset disabled={busy} className="space-y-1 disabled:opacity-40">
          <ol className="-mx-2 space-y-0.5">
            {visible.map(({ word, index }, visiblePos) => (
              <WordRow
                key={index}
                word={word}
                open={openWord === index}
                inputRef={(el) => {
                  if (el) rowInputs.current.set(index, el)
                  else rowInputs.current.delete(index)
                }}
                onOpen={() => setOpenWord(openWord === index ? null : index)}
                onCommit={(text) => replaceWord(index, text)}
                onTime={(start, end) => retime(index, start - shift, end - shift)}
                onPlay={() => play(word)}
                onNavigate={(delta) => navigateFrom(visiblePos, delta)}
              />
            ))}
          </ol>
          <p className="pt-1 text-center text-[9.5px] tracking-[0.06em] text-white/30">
            Click timestamp to nudge · Enter moves to next word · Space splits words
          </p>
        </fieldset>
      )}

      {/* Empty state */}
      {!busy && visible.length === 0 && (
        <div className="rounded-xl border border-dashed border-white/[0.10] bg-white/[0.02] px-4 py-7 text-center">
          <p className="text-[12px] font-medium text-white/65">
            {lyrics?.words.length
              ? 'No words in this section'
              : 'No lyrics yet'}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-white/40">
            {lyrics?.words.length
              ? 'Move the trim range or re-transcribe to capture this part of the song.'
              : 'Transcribe locally, import an .srt / .lrc / .vtt file, or paste plain lyrics to quick-sync.'}
          </p>
        </div>
      )}
      {timelineOpen && lyrics && (
        <WordTimeline
          projectId={project.id}
          lyrics={lyrics}
          onClose={() => setTimelineOpen(false)}
          onSave={(next) => {
            commitLyrics(next)
            setTimelineOpen(false)
          }}
        />
      )}
    </div>
  )
}
