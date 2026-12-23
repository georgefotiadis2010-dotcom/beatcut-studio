import { FileUp, LoaderCircle, Mic, X } from 'lucide-react'
import { useState } from 'react'
import { saveLyrics, transcribe, type Lyrics, type Project, type WhisperModel, type Word } from '../api'
import { importLyrics, spreadWords } from '../lyrics'
import { formatTime, type Trim } from '../trim'

const BUTTON =
  'flex items-center justify-center gap-1.5 rounded-md border border-line px-3 py-2 text-sm hover:bg-white/5'

type RowProps = { word: Word; onCommit: (text: string) => void }

function WordRow({ word, onCommit }: RowProps) {
  const [text, setText] = useState(word.word)
  return (
    <li className="group flex items-center gap-2 rounded-md px-2 focus-within:bg-white/5 hover:bg-white/5">
      <span className="w-12 shrink-0 text-xs text-zinc-400 tabular-nums">{formatTime(word.start)}</span>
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
    </li>
  )
}

type Props = { project: Project; trim: Trim }

export default function LyricsTab({ project, trim }: Props) {
  const [lyrics, setLyrics] = useState<Lyrics | null>(project.lyrics ?? null)
  const [model, setModel] = useState<WhisperModel>('base')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))
  const stale =
    lyrics !== null && (lyrics.trim_start !== trim.start || lyrics.trim_end !== trim.end)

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
      const words = await transcribe(project.id, model)
      setLyrics({ words, trim_start: trim.start, trim_end: trim.end, edited: false })
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function importFile(file: File) {
    try {
      const words = importLyrics(file.name, await file.text(), trim)
      if (!confirmReplace()) return
      save({ words, trim_start: trim.start, trim_end: trim.end, edited: true })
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
          {busy ? 'Transcribing…' : lyrics ? 'Re-transcribe' : 'Transcribe'}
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

      {lyrics && lyrics.words.length > 0 && (
        <fieldset disabled={busy} className="disabled:opacity-40">
          <ol className="-mx-2">
          {lyrics.words.map((word, i) => (
            <WordRow
              key={`${word.start}-${word.word}`}
              word={word}
              onCommit={(text) => replaceWord(i, text)}
            />
          ))}
          </ol>
        </fieldset>
      )}
      {!busy && (!lyrics || lyrics.words.length === 0) && (
        <p className="py-6 text-center text-sm text-zinc-400">
          {lyrics
            ? 'No words found in this part of the song.'
            : 'Transcribe your selection to get word-by-word lyrics you can edit.'}
        </p>
      )}
    </div>
  )
}
