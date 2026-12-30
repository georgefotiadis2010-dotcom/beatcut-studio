import {
  AlignLeft,
  CornerDownLeft,
  Download,
  FileUp,
  LoaderCircle,
  Mic,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  IN_BROWSER,
  saveLyrics,
  transcribe,
  type Lyrics,
  type Project,
  type WhisperModel,
} from '../api'
import { alignKnownLyrics, alignPlainLyrics, exportLrc, exportSrt, groupLyricPhrases, importLyrics } from '../lyrics'
import { toggleBreak } from '../wordEdits'
import WordTimeline from './WordTimeline'
import { formatTime, type Trim } from '../trim'
import { cancelTranscription, type LyricsProgress } from '../web/lyrics'

const SECONDARY_BTN =
  'flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-2 text-[10px] font-semibold tracking-[0.10em] text-white/75 uppercase transition hover:border-white/[0.16] hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-40'

const MICRO_BTN =
  'flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[9.5px] font-semibold tracking-[0.08em] text-white/60 uppercase transition hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-white disabled:cursor-not-allowed disabled:opacity-35'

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

type Props = {
  project: Project
  trim: Trim
  /** The decoded song, shared with the studio's own player. */
  buffer: AudioBuffer | null
  /** Called as the word timeline opens, so the studio can stop playing. */
  onEdit?: () => void
  onChange?: (lyrics: Lyrics) => void
}

export default function LyricsTab({ project, trim, buffer, onEdit, onChange }: Props) {
  const [lyrics, setLyrics] = useState<Lyrics | null>(project.lyrics ?? null)
  const [undoStack, setUndoStack] = useState<(Lyrics | null)[]>([])
  const [model, setModel] = useState<WhisperModel>('accurate')
  const [wholeSong, setWholeSong] = useState(true)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [pasteWholeSong, setPasteWholeSong] = useState(false)
  /** The word timeline when open, and the word it opens on. */
  const [timeline, setTimeline] = useState<{ word: number | null } | null>(null)
  const [selectedWord, setSelectedWord] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [progressInfo, setProgressInfo] = useState<LyricsProgress>({
    phase: 'decode',
    progress: 0,
    step: 'Starting…',
  })
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const projectIdRef = useRef(project.id)
  projectIdRef.current = project.id
  const lastLocalLyricsRef = useRef<Lyrics | null>(project.lyrics ?? null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const fail = (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg === 'Transcription cancelled.') return
    setError(msg)
  }

  const stale =
    lyrics !== null &&
    lyrics.words.length > 0 &&
    (lyrics.trim_start > trim.start + 0.01 || lyrics.trim_end < trim.end - 0.01)

  const editing = timeline !== null
  useEffect(() => {
    if (editing) onEdit?.()
    // Only the moment it opens matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  // The words in this section, kept in lines (always starting a new line at explicit break_before words).
  const lines = useMemo(() => {
    if (!lyrics) return []
    const from = trim.start - lyrics.trim_start
    const to = trim.end - lyrics.trim_start
    let index = 0
    const broken: { word: Lyrics['words'][number]; index: number }[][] = []
    for (const phrase of groupLyricPhrases(lyrics.words)) {
      let current: { word: Lyrics['words'][number]; index: number }[] = []
      for (const word of phrase) {
        const idx = index++
        if (current.length > 0 && idx > 0 && word.break_before) {
          broken.push(current)
          current = []
        }
        current.push({ word, index: idx })
      }
      if (current.length) broken.push(current)
    }
    return broken
      .map((line) => line.filter(({ word }) => word.end > from + 0.01 && word.start < to - 0.01))
      .filter((line) => line.length)
  }, [lyrics, trim.start, trim.end])
  const count = lines.reduce((sum, line) => sum + line.length, 0)

  // Reset local editor state cleanly when switching projects.
  useEffect(() => {
    lastLocalLyricsRef.current = project.lyrics ?? null
    setLyrics(project.lyrics ?? null)
    setUndoStack([])
    setTimeline(null)
    setSelectedWord(null)
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id])

  // Sync external lyrics updates for the same project (e.g. restored from a trim snapshot).
  useEffect(() => {
    if (project.lyrics === undefined && lastLocalLyricsRef.current === null) return
    if (project.lyrics === lastLocalLyricsRef.current) return
    lastLocalLyricsRef.current = project.lyrics ?? null
    setLyrics(project.lyrics ?? null)
    setTimeline(null)
  }, [project.lyrics])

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

  // Keyboard shortcuts: Cmd/Ctrl+Z undo, B / Shift+Enter toggle line break before selected word.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (timeline !== null || busy) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const key = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && key === 'z') {
        if (undoStack.length === 0) return
        e.preventDefault()
        undo()
        return
      }
      if (!e.metaKey && !e.ctrlKey && (key === 'b' || (key === 'enter' && e.shiftKey))) {
        if (selectedWord !== null && selectedWord > 0 && lyrics && selectedWord < lyrics.words.length) {
          e.preventDefault()
          toggleWordBreak(selectedWord)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function toggleWordBreak(index: number) {
    if (!lyrics || index <= 0 || index >= lyrics.words.length) return
    commitLyrics({ ...lyrics, words: toggleBreak(lyrics.words, index), edited: true })
  }

  function commitLyrics(next: Lyrics, pushUndo = true) {
    const targetId = project.id
    if (pushUndo) {
      setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), lyrics])
    }
    lastLocalLyricsRef.current = next
    setLyrics(next)
    onChange?.(next)
    saveLyrics(targetId, next).then(
      () => {
        if (mountedRef.current && projectIdRef.current === targetId) setError(null)
      },
      (e) => {
        if (mountedRef.current && projectIdRef.current === targetId) fail(e)
      },
    )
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
    commitLyrics(target, false)
  }

  const confirmReplace = () =>
    !lyrics?.edited || lyrics.words.length === 0 || window.confirm('This replaces your edited lyrics. Continue?')

  async function run() {
    if (!confirmReplace()) return
    const targetId = project.id
    setBusy(true)
    setError(null)
    setProgressInfo({ phase: IN_BROWSER ? 'decode' : 'transcribe', progress: 0, step: IN_BROWSER ? 'Decoding audio…' : 'Transcribing…' })
    try {
      const next = await transcribe(targetId, model, wholeSong)
      if (!mountedRef.current || projectIdRef.current !== targetId) return
      setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), lyrics])
      lastLocalLyricsRef.current = next
      setLyrics(next)
      onChange?.(next)
      if (next.words.length) setTimeline({ word: null })
    } catch (e) {
      if (mountedRef.current && projectIdRef.current === targetId) fail(e)
    } finally {
      if (mountedRef.current && projectIdRef.current === targetId) setBusy(false)
    }
  }

  async function importFile(file: File) {
    try {
      const imported = importLyrics(file.name, await file.text(), trim, project.duration_sec)
      if (!confirmReplace()) return
      commitLyrics(imported)
    } catch (e) {
      fail(e)
    }
  }

  async function applyPastedLyrics() {
    const targetId = project.id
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
      const heard = await transcribe(targetId, model, pasteWholeSong)
      if (!mountedRef.current || projectIdRef.current !== targetId) return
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
      setPasteOpen(false)
      commitLyrics({ words, trim_start: start, trim_end: end, edited: true })
      setTimeline({ word: null })
    } catch (e) {
      if (!mountedRef.current || projectIdRef.current !== targetId) return
      const fallback = alignPlainLyrics(pasteText, start, end)
      if (!fallback.length) {
        fail(e)
        return
      }
      setPasteOpen(false)
      commitLyrics({ words: fallback, trim_start: start, trim_end: end, edited: true })
      setError('The song could not be heard clearly, so the pasted words were spread across the section. Open the timeline to place them.')
      setTimeline({ word: null })
    } finally {
      if (mountedRef.current && projectIdRef.current === targetId) setBusy(false)
    }
  }

  function clearLyrics() {
    if (!lyrics || lyrics.words.length === 0) return
    if (!window.confirm('Clear all lyrics for this song?')) return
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
          value={model}
          disabled={busy}
          onChange={(e) => setModel(e.target.value as WhisperModel)}
        >
          <option value="accurate" className="bg-[#0a0a0b] text-white">
            Most accurate
          </option>
          <option value="fast" className="bg-[#0a0a0b] text-white">
            Faster
          </option>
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
              {Math.round(progressInfo.progress)}%
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-white transition-all duration-300"
              style={{ width: `${Math.max(4, Math.min(100, progressInfo.progress))}%` }}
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
              {count} {count === 1 ? 'word' : 'words'}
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

      {count > 0 && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => setTimeline({ word: selectedWord })}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#ececec] text-[14px] font-semibold text-black transition-colors hover:bg-white disabled:opacity-40"
          >
            <Pencil size={14} aria-hidden /> Edit words and timing
          </button>

          {/* Lyric Break toolbar */}
          <div className="space-y-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-white/55">
                {selectedWord !== null && lyrics?.words[selectedWord]
                  ? `Selected: “${lyrics.words[selectedWord].word}”`
                  : 'Click a word to add a line break'}
              </span>
              <button
                type="button"
                disabled={busy || selectedWord === null || selectedWord <= 0}
                aria-pressed={Boolean(selectedWord !== null && selectedWord > 0 && lyrics?.words[selectedWord]?.break_before)}
                title={
                  selectedWord === 0
                    ? 'A line break goes before a word (not the first word)'
                    : 'Force a new line before the selected word (B / Shift+Enter)'
                }
                onClick={() => selectedWord !== null && toggleWordBreak(selectedWord)}
                className={`inline-flex h-[24px] shrink-0 items-center gap-1 rounded-md border px-2 text-[9.5px] font-semibold tracking-[0.06em] uppercase transition disabled:opacity-35 ${
                  selectedWord !== null && selectedWord > 0 && lyrics?.words[selectedWord]?.break_before
                    ? 'border-[#00c884]/55 bg-[#00c884]/15 text-[#00c884] hover:bg-[#00c884]/22'
                    : 'border-white/[0.12] bg-white/[0.04] text-white/75 hover:border-white/25 hover:text-white'
                }`}
              >
                <CornerDownLeft size={10.5} aria-hidden />
                Break
              </button>
            </div>
            <p className="text-[10px] leading-snug text-white/35">
              Breaks force a new caption line (press <kbd className="font-mono text-white/55">B</kbd> or{' '}
              <kbd className="font-mono text-white/55">Shift+Enter</kbd>). Words after a break only appear at their own timing.
            </p>
          </div>

          <div className={busy ? 'pointer-events-none opacity-40' : ''}>
            {lines.map((line) => {
              const first = line[0]
              const hasBreak = Boolean(first.index > 0 && first.word.break_before)
              return (
                <div key={first.index}>
                  {hasBreak && (
                    <div className="my-1.5 flex items-center gap-2 pl-14">
                      <span className="h-px flex-1 border-t border-dashed border-[#00c884]/40" aria-hidden />
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#00c884]/40 bg-[#00c884]/10 px-1.5 py-[1px] text-[8.5px] font-semibold tracking-[0.08em] text-[#00c884] uppercase">
                        <CornerDownLeft size={8.5} aria-hidden />
                        Break
                        <button
                          type="button"
                          aria-label={`Remove break before ${first.word.word}`}
                          title="Remove line break"
                          onClick={() => toggleWordBreak(first.index)}
                          className="ml-0.5 rounded-full text-[#00c884]/80 transition hover:text-white"
                        >
                          <X size={9} aria-hidden />
                        </button>
                      </span>
                      <span className="h-px flex-1 border-t border-dashed border-[#00c884]/40" aria-hidden />
                    </div>
                  )}
                  <p className="flex gap-3 py-[3px] text-[15px] leading-snug">
                    <span className="w-11 shrink-0 pt-[3px] text-[11px] text-white/45 tabular-nums">
                      {formatTime(first.word.start + (lyrics?.trim_start ?? 0) - trim.start)}
                    </span>
                    <span className="flex min-w-0 flex-wrap gap-x-0.5 gap-y-0.5">
                      {line.map(({ word, index }) => {
                        const isSelected = selectedWord === index
                        return (
                          <button
                            key={index}
                            type="button"
                            aria-pressed={isSelected}
                            title="Click to select · Double-click to edit timing"
                            onClick={() => setSelectedWord(index)}
                            onDoubleClick={() => setTimeline({ word: index })}
                            className={`rounded px-[4px] transition-colors ${
                              isSelected
                                ? 'bg-[#00c884]/18 text-white ring-1 ring-[#00c884]/55'
                                : 'text-white/90 hover:bg-white/[0.14] hover:text-white'
                            }`}
                          >
                            {word.word}
                          </button>
                        )
                      })}
                    </span>
                  </p>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* Empty state */}
      {!busy && count === 0 && (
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
      {timeline && lyrics && (
        <WordTimeline
          buffer={buffer}
          lyrics={lyrics}
          range={trim}
          openAt={timeline.word}
          onClose={() => setTimeline(null)}
          onSave={(next) => {
            commitLyrics(next)
            setTimeline(null)
          }}
        />
      )}
    </div>
  )
}
