import { Pause, Play, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { audioUrl, type Lyrics, type Word } from '../api'
import {
  applyLyricCase,
  censorLyricWords,
  groupLyricPhrases,
  spreadWords,
  stripLyricPunctuation,
} from '../lyrics'
import { formatTime } from '../trim'

const MIN_WORD = 0.05
const PHRASE_COLORS = ['#8aa4c8', '#c4a574', '#7eae8a', '#b58aa8', '#7aa8b0', '#c4927a']

type Props = {
  projectId: string
  lyrics: Lyrics
  onSave: (lyrics: Lyrics) => void
  onClose: () => void
}

const round = (n: number) => Math.round(n * 1000) / 1000

function clampWords(words: Word[], length: number): Word[] {
  const next = words
    .map((word) => ({
      word: word.word.trim(),
      start: Math.max(0, word.start),
      end: Math.min(length, Math.max(word.end, word.start + MIN_WORD)),
    }))
    .filter((word) => word.word && word.start < length)
    .sort((a, b) => a.start - b.start)
  for (let i = 1; i < next.length; i++) {
    if (next[i].start < next[i - 1].end) next[i - 1].end = Math.max(next[i - 1].start + MIN_WORD, next[i].start)
    if (next[i].end <= next[i].start) next[i].end = Math.min(length, next[i].start + MIN_WORD)
  }
  return next.map((word) => ({ ...word, start: round(word.start), end: round(word.end) }))
}

export default function WordTimeline({ projectId, lyrics, onSave, onClose }: Props) {
  const length = Math.max(0.1, lyrics.trim_end - lyrics.trim_start)
  const shift = lyrics.trim_start
  const [words, setWords] = useState<Word[]>(() => lyrics.words.map((word) => ({ ...word })))
  const [selected, setSelected] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [zoom, setZoom] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [now, setNow] = useState(0)
  const [tapSync, setTapSync] = useState(false)
  const [copied, setCopied] = useState<Word[]>([])
  const audio = useRef<HTMLAudioElement | null>(null)
  const track = useRef<HTMLDivElement | null>(null)
  const drag = useRef<{ index: number; edge: 'start' | 'end' | 'move'; originX: number; start: number; end: number } | null>(
    null,
  )

  const phrases = useMemo(() => groupLyricPhrases(words), [words])
  const phraseOf = useMemo(() => {
    const map = new Map<number, number>()
    let index = 0
    phrases.forEach((phrase, phraseIndex) => {
      phrase.forEach(() => {
        map.set(index, phraseIndex)
        index++
      })
    })
    return map
  }, [phrases])

  const active = words.findIndex((word) => now >= word.start && now < word.end)
  const current = selected ?? (active >= 0 ? active : null)
  const currentWord = current !== null ? words[current] : null

  useEffect(() => {
    const player = new Audio(audioUrl(projectId))
    audio.current = player
    const onTime = () => setNow(Math.max(0, player.currentTime - shift))
    const onEnd = () => setPlaying(false)
    player.addEventListener('timeupdate', onTime)
    player.addEventListener('ended', onEnd)
    return () => {
      player.pause()
      player.removeEventListener('timeupdate', onTime)
      player.removeEventListener('ended', onEnd)
    }
  }, [projectId, shift])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === ' ') {
        event.preventDefault()
        if (tapSync) stampTap()
        else togglePlay()
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c' && selected !== null) {
        event.preventDefault()
        copySelected()
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') {
        event.preventDefault()
        pasteCopied()
      } else if ((event.key === 'Backspace' || event.key === 'Delete') && selected !== null) {
        event.preventDefault()
        removeSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function seek(time: number) {
    const player = audio.current
    if (!player) return
    player.currentTime = shift + Math.max(0, Math.min(length, time))
    setNow(Math.max(0, Math.min(length, time)))
  }

  function togglePlay() {
    const player = audio.current
    if (!player) return
    if (playing) {
      player.pause()
      setPlaying(false)
      return
    }
    if (player.currentTime < shift || player.currentTime > shift + length) player.currentTime = shift
    void player.play().then(() => setPlaying(true), () => setPlaying(false))
  }

  function commit(next: Word[]) {
    setWords(clampWords(next, length))
  }

  function selectWord(index: number) {
    setSelected(index)
    setEditing(false)
    const word = words[index]
    if (word) seek(word.start)
  }

  function saveEdit() {
    if (selected === null) return
    const text = draft.trim()
    if (!text) {
      removeSelected()
      return
    }
    const old = words[selected]
    commit(words.toSpliced(selected, 1, ...spreadWords(text, old.start, old.end)))
    setEditing(false)
  }

  function splitSelected() {
    if (selected === null) return
    const word = words[selected]
    const mid = round((word.start + word.end) / 2)
    if (mid - word.start < MIN_WORD || word.end - mid < MIN_WORD) return
    const parts = word.word.split(/\s+/).filter(Boolean)
    const left = parts.length > 1 ? parts[0] : word.word
    const right = parts.length > 1 ? parts.slice(1).join(' ') : word.word
    commit(words.toSpliced(selected, 1, { word: left, start: word.start, end: mid }, { word: right, start: mid, end: word.end }))
    setSelected(selected + 1)
  }

  function addWord() {
    const at = currentWord ? currentWord.end : now
    let nextStart = Math.min(length - MIN_WORD, Math.max(0, at))
    const followingIndex = words.findIndex((word) => word.start >= nextStart - 0.001)
    const following = followingIndex >= 0 ? words[followingIndex] : null
    let source = words
    let nextEnd = Math.min(length, following ? following.start : nextStart + 0.35)
    if (nextEnd - nextStart < MIN_WORD) {
      if (following && following.end - following.start >= MIN_WORD * 2) {
        nextEnd = round(following.start + MIN_WORD)
        source = words.map((word, index) => (index === followingIndex ? { ...word, start: nextEnd } : word))
      } else if (currentWord && currentWord.end - currentWord.start >= MIN_WORD * 2) {
        nextStart = round(currentWord.end - MIN_WORD)
        nextEnd = currentWord.end
        source = words.map((word, index) => (index === current ? { ...word, end: nextStart } : word))
      } else {
        return
      }
    }
    const added = { word: 'word', start: round(nextStart), end: round(nextEnd) }
    const next = clampWords([...source, added], length)
    const index = next.findIndex((word) => word.word === added.word && word.start === added.start)
    setWords(next)
    setSelected(index >= 0 ? index : Math.max(0, next.length - 1))
    setDraft('word')
    setEditing(true)
  }

  function removeSelected() {
    if (selected === null) return
    commit(words.filter((_, index) => index !== selected))
    setSelected(null)
    setEditing(false)
  }

  function copySelected() {
    if (selected === null) return
    const word = words[selected]
    setCopied([{ ...word, start: 0, end: word.end - word.start }])
  }

  function pasteCopied() {
    if (!copied.length) return
    const at = now
    const pasted = copied.map((word) => ({
      ...word,
      start: at + word.start,
      end: at + word.end,
    }))
    const next = clampWords([...words, ...pasted], length)
    setWords(next)
    const first = pasted[0]
    const index = next.findIndex((word) => word.word === first.word && word.start === round(first.start))
    if (index >= 0) setSelected(index)
  }

  function stampTap() {
    const index = selected ?? words.findIndex((word) => word.start >= now - 0.02)
    const target = index >= 0 ? index : 0
    if (!words[target]) return
    const start = round(now)
    const prev = words[target - 1]
    const next = words.map((word, i) => {
      if (i === target) return { ...word, start, end: Math.max(word.end, start + MIN_WORD) }
      if (i === target - 1 && prev) return { ...word, end: Math.max(prev.start + MIN_WORD, start) }
      return word
    })
    commit(next)
    setSelected(Math.min(words.length - 1, target + 1))
  }

  function timeFromEvent(clientX: number) {
    const el = track.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    const width = el.scrollWidth || rect.width
    return Math.max(0, Math.min(length, ((clientX - rect.left + el.scrollLeft) / width) * length))
  }

  function onTrackPointer(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('[data-word]')) return
    seek(timeFromEvent(event.clientX))
  }

  function beginDrag(event: React.PointerEvent, index: number, edge: 'start' | 'end' | 'move') {
    event.stopPropagation()
    const word = words[index]
    drag.current = { index, edge, originX: event.clientX, start: word.start, end: word.end }
    setSelected(index)
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  function onDrag(event: React.PointerEvent) {
    const job = drag.current
    const el = track.current
    if (!job || !el) return
    const dt = ((event.clientX - job.originX) / Math.max(1, el.scrollWidth)) * length
    const word = words[job.index]
    if (!word) return
    const prevEnd = words[job.index - 1]?.start ?? 0
    const nextStart = words[job.index + 1]?.end ?? length
    let start = job.start
    let end = job.end
    if (job.edge === 'move') {
      const span = job.end - job.start
      start = Math.max(prevEnd, Math.min(job.start + dt, nextStart - span))
      end = start + span
    } else if (job.edge === 'start') {
      start = Math.max(prevEnd, Math.min(job.start + dt, job.end - MIN_WORD))
    } else {
      end = Math.min(nextStart, Math.max(job.end + dt, job.start + MIN_WORD))
    }
    setWords((prev) => prev.map((item, i) => (i === job.index ? { ...item, start: round(start), end: round(end) } : item)))
  }

  function endDrag() {
    if (!drag.current) return
    drag.current = null
    setWords((prev) => clampWords(prev, length))
  }

  const timelineWidth = `${Math.max(1, length) * 110 * zoom}px`

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="word-timeline-title"
        className="flex h-[min(92dvh,860px)] w-[min(1180px,100%)] flex-col overflow-hidden rounded-2xl border border-white/[0.10] bg-[#101012] shadow-[0_24px_80px_-24px_rgba(0,0,0,0.85)]"
      >
        <header className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] px-4 py-3">
          <div className="mr-auto min-w-0">
            <h2 id="word-timeline-title" className="text-[13px] font-semibold text-white">
              Word timeline
            </h2>
            <p className="font-mono text-[11px] text-white/45 tabular-nums">
              {formatTime(now)} / {formatTime(length)}
            </p>
          </div>
          <button type="button" onClick={splitSelected} disabled={selected === null} className={toolBtn}>
            Split
          </button>
          <button type="button" onClick={addWord} className={toolBtn}>
            Add
          </button>
          <button type="button" onClick={removeSelected} disabled={selected === null} className={toolBtn}>
            Delete
          </button>
          <button type="button" onClick={copySelected} disabled={selected === null} className={toolBtn}>
            Copy
          </button>
          <button type="button" onClick={pasteCopied} disabled={!copied.length} className={toolBtn}>
            Paste
          </button>
          <label className="flex items-center gap-2 text-[10px] tracking-[0.08em] text-white/50 uppercase">
            Zoom
            <input
              type="range"
              min={1}
              max={6}
              step={0.25}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="viryl-range w-24"
              style={{ ['--range-pct' as string]: `${((zoom - 1) / 5) * 100}%` }}
            />
          </label>
          <button type="button" onClick={() => commit(applyLyricCase(words, 'lower', selected === null ? undefined : [selected]))} className={toolBtn}>
            aa
          </button>
          <button type="button" onClick={() => commit(applyLyricCase(words, 'title', selected === null ? undefined : [selected]))} className={toolBtn}>
            Aa
          </button>
          <button type="button" onClick={() => commit(applyLyricCase(words, 'upper', selected === null ? undefined : [selected]))} className={toolBtn}>
            AA
          </button>
          <button type="button" onClick={() => commit(censorLyricWords(words))} className={toolBtn}>
            Censor
          </button>
          <button type="button" onClick={() => commit(stripLyricPunctuation(words))} className={toolBtn}>
            Remove punctuation
          </button>
          <button type="button" aria-label="Close timeline" onClick={onClose} className="rounded-full p-1.5 text-white/50 hover:text-white">
            <X size={16} />
          </button>
        </header>

        <div className="border-b border-white/[0.08] px-4 py-3">
          <div className="flex items-stretch gap-3">
            <button
              type="button"
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={togglePlay}
              className="flex size-10 shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] text-white"
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <div
              ref={track}
              onPointerDown={onTrackPointer}
              onPointerMove={onDrag}
              onPointerUp={endDrag}
              className="relative h-[88px] min-w-0 flex-1 overflow-x-auto overflow-y-hidden rounded-xl border border-white/[0.08] bg-[#0a0a0b]"
            >
              <div className="relative h-full min-w-full" style={{ width: timelineWidth }}>
                {phrases.map((phrase, phraseIndex) => {
                  const start = phrase[0]?.start ?? 0
                  const end = phrase.at(-1)?.end ?? start
                  return (
                    <div
                      key={`${phraseIndex}-${start}`}
                      className="absolute top-3 flex h-12 overflow-hidden rounded-md"
                      style={{
                        left: `${(start / length) * 100}%`,
                        width: `${Math.max(1.2, ((end - start) / length) * 100)}%`,
                        background: `${PHRASE_COLORS[phraseIndex % PHRASE_COLORS.length]}33`,
                      }}
                    >
                      {phrase.map((word) => {
                        const index = words.findIndex((item) => item === word || (item.start === word.start && item.word === word.word))
                        const activeWord = index === current
                        return (
                          <button
                            key={`${index}-${word.start}`}
                            type="button"
                            data-word
                            onPointerDown={(event) => beginDrag(event, index, 'move')}
                            className={`relative min-w-0 flex-1 truncate px-1 text-[10px] ${
                              activeWord ? 'bg-white text-black' : 'text-white/90'
                            }`}
                            style={{ flexGrow: Math.max(0.4, word.end - word.start) }}
                          >
                            <span
                              className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize"
                              onPointerDown={(event) => beginDrag(event, index, 'start')}
                            />
                            {word.word}
                            <span
                              className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize"
                              onPointerDown={(event) => beginDrag(event, index, 'end')}
                            />
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
                <div
                  className="pointer-events-none absolute inset-y-0 w-px bg-white"
                  style={{ left: `${(now / length) * 100}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <div className="min-h-0 overflow-y-auto border-b border-white/[0.08] p-4 md:border-r md:border-b-0">
            <div className="flex flex-wrap gap-1.5">
              {words.map((word, index) => {
                const phrase = phraseOf.get(index) ?? 0
                const on = index === current
                return (
                  <button
                    key={`${index}-${word.start}`}
                    type="button"
                    onClick={() => selectWord(index)}
                    className={`rounded-md px-2 py-1 text-[12px] transition ${
                      on ? 'bg-white text-black' : 'text-white/90 hover:brightness-110'
                    }`}
                    style={on ? undefined : { background: `${PHRASE_COLORS[phrase % PHRASE_COLORS.length]}40` }}
                  >
                    {word.word}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="flex min-h-[180px] flex-col items-center justify-center p-6 text-center">
            <p className="text-[11px] text-white/40">Current word (click to edit)</p>
            {currentWord ? (
              editing ? (
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={saveEdit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveEdit()
                    if (e.key === 'Escape') setEditing(false)
                  }}
                  className="mt-4 w-full max-w-sm rounded-lg border border-white/[0.16] bg-[#0a0a0b] px-3 py-2 text-center text-3xl text-white outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(currentWord.word)
                    setEditing(true)
                  }}
                  className="mt-4 text-4xl font-semibold tracking-tight text-white"
                >
                  {currentWord.word}
                </button>
              )
            ) : (
              <p className="mt-6 text-sm text-white/35">No active word</p>
            )}
            {currentWord && (
              <p className="mt-3 font-mono text-[11px] text-white/40 tabular-nums">
                {currentWord.start.toFixed(2)}s – {currentWord.end.toFixed(2)}s
              </p>
            )}
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] px-4 py-3">
          <button
            type="button"
            onClick={() => setTapSync((value) => !value)}
            className={`rounded-full border px-3 py-1.5 text-[11px] ${
              tapSync ? 'border-white bg-white text-black' : 'border-white/[0.12] text-white/70'
            }`}
          >
            {tapSync ? 'Tap to sync · Space stamps the next word' : 'Tap to sync (optional)'}
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-full px-3 py-1.5 text-[12px] text-white/60 hover:text-white">
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                onSave({
                  words: clampWords(words, length),
                  trim_start: lyrics.trim_start,
                  trim_end: lyrics.trim_end,
                  edited: true,
                })
              }
              className="rounded-full bg-white px-4 py-1.5 text-[12px] font-semibold text-black"
            >
              Save and continue
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

const toolBtn =
  'rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[10px] font-semibold tracking-[0.06em] text-white/70 uppercase transition hover:border-white/[0.18] hover:text-white disabled:opacity-35'
