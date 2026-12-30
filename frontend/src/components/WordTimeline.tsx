import {
  CircleAlert,
  CornerDownLeft,
  Hand,
  Minus,
  Pause,
  Play,
  Plus,
  Redo2,
  RemoveFormatting,
  Undo2,
  X,
} from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Lyrics, Word } from '../api'
import { formatTime, type Trim } from '../trim'
import {
  addWord,
  censor,
  copyWords,
  deleteWord,
  dragWord,
  mapText,
  pasteWords,
  recase,
  retext,
  settle,
  splitWord,
  stripPunctuation,
  tapWord,
  toggleBreak,
  withIds,
  withoutIds,
  type DragEdge,
  type TimedWord,
} from '../wordEdits'
import { WordPlayer } from '../wordPlayer'

/** Six quiet obsidian-tinted tones, taken in turn, so neighbouring words stay distinct. */
const TONES = [
  { background: 'rgba(51, 54, 65, 0.88)', borderColor: '#666d89' },
  { background: 'rgba(51, 46, 59, 0.88)', borderColor: '#6b5f80' },
  { background: 'rgba(49, 56, 51, 0.88)', borderColor: '#5f7064' },
  { background: 'rgba(64, 57, 49, 0.88)', borderColor: '#857260' },
  { background: 'rgba(63, 50, 52, 0.88)', borderColor: '#816369' },
  { background: 'rgba(49, 58, 62, 0.88)', borderColor: '#5d727d' },
]
const MIN_SCALE = 50
const MAX_SCALE = 560
const DEFAULT_SCALE = 137 // pixels per second
const DRAG_SLOP = 3
const NUDGE = 0.02
const NUDGE_FAST = 0.1
const MAX_UNDO = 100
/** Below this the finder was mostly guessing, so the word is marked for a check. */
const UNSURE = 0.5
const RATES = [1, 0.75, 0.5]
const TRACK_HEIGHT = 108
const RULER_HEIGHT = 24
const BLOCK_TOP = 30
const BLOCK_HEIGHT = 66
const TAIL_PAD = 40
const WAVE_OVERSCAN = 320
const MAX_WAVE_CANVAS = 4096

type Props = {
  buffer: AudioBuffer | null
  lyrics: Lyrics
  /** The part of the song in use, in song seconds. */
  range: Trim
  /** Index of a word to open on. */
  openAt?: number | null
  onSave: (lyrics: Lyrics) => void
  onClose: () => void
}

type Tap = { index: number; before: TimedWord[] }
type Drag = { id: number; edge: DragEdge; x: number; before: TimedWord[]; moved: boolean; held: boolean }

const isUnsure = (word: Word) => word.confidence !== undefined && word.confidence < UNSURE

/** The word being sung at a time, or the last one if it only just ended. */
function wordAt(words: TimedWord[], time: number): TimedWord | null {
  let low = 0
  let high = words.length - 1
  let found = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (words[middle].start <= time + 0.001) {
      found = middle
      low = middle + 1
    } else high = middle - 1
  }
  const word = words[found]
  return word && time < word.end + 0.6 ? word : null
}

const Chip = memo(function Chip({ word, tone, on }: { word: TimedWord; tone: number; on: boolean }) {
  const unsure = isUnsure(word)
  return (
    <button
      type="button"
      data-id={word.id}
      tabIndex={on ? 0 : -1}
      aria-pressed={on}
      title={unsure ? 'Not sure about this one. Worth a listen.' : undefined}
      style={on ? undefined : TONES[tone]}
      className={`h-[29px] max-w-full truncate rounded-[8px] border px-2.5 text-[13px] leading-none transition-[filter,transform] outline-none select-none ${
        on
          ? 'relative z-10 scale-[1.03] border-white bg-[#26262a] font-semibold text-white ring-1 ring-white/80'
          : 'text-[#e2e2e6] hover:brightness-125'
      } ${unsure ? 'underline decoration-[#ffc857] decoration-dotted decoration-2 underline-offset-4' : ''}`}
    >
      {word.word}
    </button>
  )
})

/** The strip you drag to change where a word starts or ends, with a small mark on hover. */
const GRIP =
  'absolute inset-y-0 cursor-ew-resize after:pointer-events-none after:absolute after:inset-x-0 after:top-1/2 after:mx-auto after:h-5 after:w-0.5 after:-translate-y-1/2 after:rounded-full after:bg-white/75 after:opacity-0 transition-opacity group-hover/block:after:opacity-100'

const Block = memo(function Block({
  word,
  tone,
  on,
  left,
  width,
}: {
  word: TimedWord
  tone: number
  on: boolean
  left: number
  width: number
}) {
  // Handles stay outside the middle, so even a very short word can still be picked up and moved.
  const grip = Math.max(4, Math.min(10, width * 0.25))
  const unsure = isUnsure(word)
  const style = on
    ? { left, top: BLOCK_TOP, height: BLOCK_HEIGHT, width: Math.max(4, width) }
    : {
        ...TONES[tone],
        ...(unsure ? { borderColor: 'rgba(255, 200, 87, 0.85)' } : null),
        left,
        top: BLOCK_TOP,
        height: BLOCK_HEIGHT,
        width: Math.max(4, width),
      }
  return (
    <div
      data-id={word.id}
      title={unsure ? `${word.word} — low confidence, worth a listen` : word.word}
      style={style}
      className={`group/block absolute flex cursor-grab items-center justify-center overflow-hidden rounded-[7px] border text-[12px] font-medium backdrop-blur-[1px] select-none active:cursor-grabbing ${
        on
          ? 'z-10 touch-none border-white bg-[#3a3a40]/95 text-white ring-1 ring-white/90'
          : 'touch-pan-x text-[#e4e4e8] hover:brightness-125'
      } ${unsure ? 'border-dashed' : ''}`}
      // Exact vertical alignment inside the 108px track below the 24px ruler
      data-block
    >
      <span data-edge="start" style={{ width: grip }} className={`${GRIP} left-0`} />
      <span className="pointer-events-none truncate px-1">{word.word}</span>
      {unsure && (
        <span
          aria-label="Low confidence"
          className="pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-[#ffc857] shadow-[0_0_6px_rgba(255,200,87,0.85)]"
        />
      )}
      <span data-edge="end" style={{ width: grip }} className={`${GRIP} right-0`} />
    </div>
  )
})

const WaveformBackdrop = memo(function WaveformBackdrop({
  buffer,
  trimStart,
  viewFrom,
  viewTo,
  scale,
  seenLeft,
  seenWidth,
}: {
  buffer: AudioBuffer | null
  trimStart: number
  viewFrom: number
  viewTo: number
  scale: number
  seenLeft: number
  seenWidth: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const totalWidth = Math.max(1, (viewTo - viewFrom) * scale)
  const drawLeft = Math.max(0, Math.min(totalWidth - 1, seenLeft - WAVE_OVERSCAN))
  const drawWidth = Math.max(1, Math.min(MAX_WAVE_CANVAS, totalWidth - drawLeft, seenWidth + WAVE_OVERSCAN * 2))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.max(1, Math.round(drawWidth))
    const h = BLOCK_HEIGHT
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (!buffer || buffer.length === 0) return

    const sr = buffer.sampleRate
    const ch0 = buffer.getChannelData(0)
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null
    const barStep = 3
    const barW = 1.75
    const midY = h / 2
    const maxAmp = h * 0.44
    const startSec = trimStart + viewFrom + drawLeft / scale

    // First pass: quick local peak max so quiet vocals still remain legible.
    const bins = Math.ceil(w / barStep)
    const peaks = new Float32Array(bins)
    let highest = 0.08
    for (let b = 0; b < bins; b++) {
      const t0 = startSec + (b * barStep) / scale
      const t1 = startSec + ((b + 1) * barStep) / scale
      const s0 = Math.max(0, Math.min(ch0.length - 1, Math.floor(t0 * sr)))
      const s1 = Math.max(s0 + 1, Math.min(ch0.length, Math.ceil(t1 * sr)))
      const stride = Math.max(1, Math.floor((s1 - s0) / 48))
      let peak = 0
      for (let i = s0; i < s1; i += stride) {
        const sample = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i]
        const abs = Math.abs(sample)
        if (abs > peak) peak = abs
      }
      peaks[b] = peak
      if (peak > highest) highest = peak
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)'
    const norm = Math.min(1.6, 1 / highest)
    for (let b = 0; b < bins; b++) {
      const amp = Math.max(1, Math.min(1, peaks[b] * norm) * maxAmp)
      ctx.fillRect(b * barStep, midY - amp, barW, amp * 2)
    }
  }, [buffer, trimStart, viewFrom, scale, drawLeft, drawWidth])

  if (!buffer) return null
  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      style={{ left: drawLeft, top: BLOCK_TOP, width: drawWidth, height: BLOCK_HEIGHT }}
      className="pointer-events-none absolute"
    />
  )
})

export default function WordTimeline({ buffer, lyrics, range, openAt, onSave, onClose }: Props) {
  // All times here count from where the lyrics begin, as they are saved.
  const length = Math.max(0.1, lyrics.trim_end - lyrics.trim_start)
  const section = useMemo(() => {
    const from = Math.max(0, range.start - lyrics.trim_start)
    const to = Math.min(length, range.end - lyrics.trim_start)
    return to - from > 0.5 ? { from, to } : { from: 0, to: length }
  }, [range.start, range.end, lyrics.trim_start, length])
  const hasMore = section.to - section.from < length - 0.5

  const [words, setWords] = useState(() => withIds(lyrics.words))
  const [selected, setSelected] = useState<Set<number>>(() => new Set())
  const [whole, setWhole] = useState(() => {
    if (openAt === null || openAt === undefined) return false
    const w = lyrics.words[openAt]
    return Boolean(w && (w.end <= section.from || w.start >= section.to))
  })
  const [past, setPast] = useState<TimedWord[][]>([])
  const [future, setFuture] = useState<TimedWord[][]>([])
  const [draft, setDraft] = useState<string | null>(null)
  const [copied, setCopied] = useState<Word[]>([])
  const [scale, setScale] = useState(DEFAULT_SCALE)
  const [rate, setRate] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [sung, setSung] = useState<number | null>(null)
  const [tap, setTap] = useState<Tap | null>(null)
  const [seen, setSeen] = useState({ left: 0, width: 1200 })

  const view = whole ? { from: 0, to: length } : section
  const live = useRef(words)
  const draftRef = useRef<string | null>(draft)
  draftRef.current = draft
  const now = useRef(section.from)
  const fresh = useRef<number | null>(null) // a word just added and not yet typed
  const typing = useRef<number | null>(null) // the word in the text box
  const anchor = useRef<number | null>(null)
  const drag = useRef<Drag | null>(null)
  const scrubbing = useRef(false)
  const player = useRef<WordPlayer | null>(null)
  const stopAt = useRef<number | null>(null) // set while a single word is being played
  const dialog = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  const playhead = useRef<HTMLDivElement>(null)
  const hoverLine = useRef<HTMLDivElement>(null)
  const hoverTime = useRef<HTMLSpanElement>(null)
  const clock = useRef<HTMLSpanElement>(null)
  const pastRef = useRef(past)
  pastRef.current = past
  const scaleRef = useRef(scale)
  scaleRef.current = scale

  // Sync initial selected id to the actual word list id (avoid double withIds mismatch)
  useEffect(() => {
    if (openAt === null || openAt === undefined) return
    const word = live.current[openAt]
    if (!word) return
    anchor.current = word.id
    setSelected(new Set([word.id]))
    now.current = word.start
    requestAnimationFrame(() => paint(word.start, true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const shown = useMemo(
    () =>
      words
        .map((word, index) => ({ word, index }))
        .filter(({ word }) => word.end > view.from + 0.01 && word.start < view.to - 0.01),
    [words, view.from, view.to],
  )
  // While the song plays, the word being sung is the one the tools work on.
  const picked = useMemo(() => (playing ? new Set(sung === null ? [] : [sung]) : selected), [playing, sung, selected])
  const single = picked.size === 1 ? [...picked][0] : null
  const index = single === null ? -1 : words.findIndex((word) => word.id === single)
  const focus = tap ? (words[tap.index]?.id ?? null) : playing ? sung : single
  const current = focus === null ? null : (words.find((word) => word.id === focus) ?? null)
  const unsure = useMemo(() => shown.filter(({ word }) => isUnsure(word)), [shown])

  // ---- Changing words -------------------------------------------------------

  const put = (next: TimedWord[]) => {
    live.current = next
    setWords(next)
  }
  const remember = (before: TimedWord[]) => {
    setPast((stack) => [...stack.slice(1 - MAX_UNDO), before])
    setFuture([])
  }
  const change = (next: TimedWord[]) => {
    if (next === live.current) return
    remember(live.current)
    put(next)
  }
  const select = (ids: Iterable<number>) => {
    const next = new Set(ids)
    anchor.current = [...next].at(-1) ?? null
    setSelected(next)
  }

  function step(from: TimedWord[][], setFrom: typeof setPast, setTo: typeof setPast) {
    const next = from.at(-1)
    if (!next || tap) return
    const here = live.current
    setFrom((stack) => stack.slice(0, -1))
    setTo((stack) => [...stack, here])
    put(next)
    draftRef.current = null
    setDraft(null)
    fresh.current = null
    typing.current = null
    setSelected((ids) => new Set([...ids].filter((id) => next.some((word) => word.id === id))))
  }
  const undo = () => step(past, setPast, setFuture)
  const redo = () => step(future, setFuture, setPast)

  // ---- Playing --------------------------------------------------------------

  /** Draw the playhead and clock directly, so playback doesn't redraw every word 60 times a second. */
  const paint = useCallback(
    (time: number, follow: boolean) => {
      now.current = time
      const x = (time - view.from) * scale
      if (playhead.current) playhead.current.style.transform = `translateX(${x}px)`
      if (clock.current) clock.current.textContent = formatTime(Math.max(0, time - view.from))
      const box = track.current
      if (follow && box && (x < box.scrollLeft || x > box.scrollLeft + box.clientWidth * 0.82)) {
        box.scrollLeft = Math.max(0, x - box.clientWidth * 0.18)
      }
    },
    [view.from, scale],
  )

  // Zooming keeps the playhead where it is on screen.
  const lastScale = useRef(scale)
  useLayoutEffect(() => {
    const box = track.current
    if (box && lastScale.current !== scale) {
      const seconds = now.current - view.from
      const onScreen = seconds * lastScale.current - box.scrollLeft
      const keep = onScreen >= 0 && onScreen <= box.clientWidth ? onScreen : box.clientWidth / 2
      const middle = onScreen === keep ? seconds : (box.scrollLeft + keep) / lastScale.current
      box.scrollLeft = Math.max(0, middle * scale - keep)
      lastScale.current = scale
    }
    paint(now.current, false)
  }, [paint, scale, view.from])

  // Switching between the section and the whole song keeps your place.
  useLayoutEffect(() => {
    paint(Math.max(view.from, Math.min(view.to, now.current)), true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.from, view.to])

  useEffect(() => {
    if (!buffer) return
    const made = new WordPlayer(buffer)
    player.current = made
    return () => {
      made.close()
      player.current = null
      setPlaying(false)
    }
  }, [buffer])

  const songTime = (time: number) => time + lyrics.trim_start
  const startPlaying = (from: number, speed = 1) => {
    if (!player.current) return
    stopAt.current = null
    player.current.play(songTime(from), speed)
    setSung(wordAt(live.current, from)?.id ?? null)
    setPlaying(true)
  }
  const pause = () => {
    player.current?.stop()
    setPlaying(false)
  }
  function togglePlay() {
    if (!player.current) return
    if (playing) {
      pause()
      const heard = wordAt(live.current, now.current)
      if (heard) select([heard.id])
      return
    }
    saveDraft()
    startPlaying(now.current >= view.to - 0.05 ? view.from : now.current)
  }
  function seek(time: number, follow = true) {
    const to = Math.max(view.from, Math.min(view.to, time))
    paint(to, follow)
    if (playing) startPlaying(to, tap ? rate : 1)
  }

  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = () => {
      const time = (player.current?.time() ?? 0) - lyrics.trim_start
      const end = stopAt.current ?? view.to
      if (time >= end) {
        paint(end, false)
        pause()
        setTap(null)
        return
      }
      paint(time, true)
      setSung(wordAt(live.current, time)?.id ?? null)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, paint, view.to])

  function hear(word: TimedWord) {
    startPlaying(word.start)
    stopAt.current = word.end
  }

  // Keep the word in focus on screen in the chip list (skip while typing or scrubbing).
  useEffect(() => {
    if (focus === null || draft !== null || scrubbing.current) return
    chips.current?.querySelector(`[data-id="${focus}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [focus, draft])

  // Clear stuck drag/scrub refs if the window loses focus mid-gesture.
  useEffect(() => {
    const onBlur = () => {
      drag.current = null
      scrubbing.current = false
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [])

  // Vertical mouse wheel scrolls horizontally; Ctrl/Cmd + wheel zooms smoothly.
  useEffect(() => {
    const box = track.current
    if (!box) return
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12
        setScale((prev) => Math.round(Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev * factor))))
        return
      }
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && box.scrollWidth > box.clientWidth) {
        event.preventDefault()
        box.scrollLeft += event.deltaY
      }
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
  }, [])

  // ---- Selecting and typing -------------------------------------------------

  function pick(id: number, how: { range?: boolean; add?: boolean } = {}) {
    const word = live.current.find((item) => item.id === id)
    if (!word) return
    if (how.range && anchor.current !== null) {
      const a = live.current.findIndex((item) => item.id === anchor.current)
      const b = live.current.indexOf(word)
      if (a >= 0) {
        setSelected(new Set(live.current.slice(Math.min(a, b), Math.max(a, b) + 1).map((item) => item.id)))
        return
      }
    }
    if (how.add) {
      const next = new Set(selected)
      if (!next.delete(id)) next.add(id)
      anchor.current = id
      setSelected(next)
      return
    }
    select([id])
    seek(word.start)
  }

  function edit(id: number | null = single) {
    const word = live.current.find((item) => item.id === id)
    if (!word || tap) return
    if (playing) pause()
    select([word.id])
    typing.current = word.id
    draftRef.current = word.word
    setDraft(word.word)
  }

  /** Synchronously flush the active word input against refs so toolbar/Save clicks never lose typed edits. */
  function saveDraft(): void {
    const id = typing.current
    const text = draftRef.current
    if (text === null || id === null) return
    typing.current = null
    draftRef.current = null
    setDraft(null)
    const at = live.current.findIndex((word) => word.id === id)
    const isFresh = fresh.current === id
    fresh.current = null
    if (at < 0) return
    if (isFresh) {
      if (text.trim()) put(retext(live.current, at, text))
      else dropFresh()
      return
    }
    const next = retext(live.current, at, text)
    change(next)
    if (!text.trim()) select(next[at] ? [next[at].id] : [])
  }

  function dropFresh() {
    const before = pastRef.current.at(-1)
    if (before) put(before)
    setPast((stack) => stack.slice(0, -1))
    select([])
  }

  function cancelDraft() {
    if (fresh.current !== null) dropFresh()
    fresh.current = null
    typing.current = null
    draftRef.current = null
    setDraft(null)
  }

  function move(by: number, extend = false, thenEdit = false) {
    const list = live.current
    const from = list.findIndex((word) => word.id === (anchor.current ?? single))
    const target = from < 0 ? shown[by > 0 ? 0 : shown.length - 1]?.word : list[from + by]
    if (!target) return
    if (extend) {
      setSelected((ids) => new Set([...ids, target.id]))
      anchor.current = target.id
      return
    }
    pick(target.id)
    if (thenEdit) edit(target.id)
  }

  /** Up and down go to the nearest word in the next row of the list. */
  function moveRow(down: boolean) {
    const here = chips.current?.querySelector<HTMLElement>(`[data-id="${single}"]`)
    if (!here) return move(down ? 1 : -1)
    const middle = here.offsetLeft + here.offsetWidth / 2
    const rows = [...chips.current!.querySelectorAll<HTMLElement>('[data-id]')].filter((chip) =>
      down ? chip.offsetTop > here.offsetTop + 4 : chip.offsetTop < here.offsetTop - 4,
    )
    const row = rows.at(down ? 0 : -1)?.offsetTop
    const best = rows
      .filter((chip) => chip.offsetTop === row)
      .sort(
        (a, b) =>
          Math.abs(a.offsetLeft + a.offsetWidth / 2 - middle) - Math.abs(b.offsetLeft + b.offsetWidth / 2 - middle),
      )[0]
    if (best) pick(Number(best.dataset.id))
  }

  // ---- Toolbar --------------------------------------------------------------

  const canSplit = index >= 0 && words[index].end - words[index].start >= 0.1
  const canBreak = index > 0 && !tap
  const isBroken = index > 0 && Boolean(words[index]?.break_before)

  function toggleWordBreak() {
    if (!canBreak) return
    saveDraft()
    change(toggleBreak(live.current, index))
  }

  function split() {
    if (!canSplit) return
    saveDraft()
    const next = splitWord(live.current, index, now.current)
    change(next)
    if (next[index]) select([next[index].id])
  }
  function add() {
    if (playing) pause()
    saveDraft()
    const beside = live.current.find((word) => word.id === single)
    const added = addWord(live.current, beside ? (beside.start + beside.end) / 2 : now.current, length)
    if (!added) return
    change(added.words)
    fresh.current = added.id
    typing.current = added.id
    draftRef.current = ''
    select([added.id])
    paint(added.words.find((word) => word.id === added.id)!.start, true)
    setDraft('')
  }
  function remove() {
    if (!picked.size) return
    saveDraft()
    let next = live.current
    for (let i = next.length - 1; i >= 0; i--) {
      if (picked.has(next[i].id)) next = deleteWord(next, i)
    }
    change(next)
    const after = next.find((word) => word.start >= now.current - 0.001)
    select(after ? [after.id] : [])
  }
  const copy = () => {
    saveDraft()
    if (picked.size) setCopied(copyWords(live.current, picked))
  }
  function paste() {
    saveDraft()
    const done = pasteWords(live.current, copied, now.current, length)
    if (!done) return
    change(done.words)
    select(done.ids)
  }
  // One selected word is just where you are, so these change the whole song unless several are picked.
  const some = selected.size > 1 ? selected : undefined
  const restyle = (rule: (text: string) => string) => {
    saveDraft()
    change(mapText(live.current, rule, some))
  }
  const scope = some ? `the ${some.size} selected words` : 'every word'

  function nudge(edge: DragEdge, by: number) {
    if (index < 0) return
    change(dragWord(live.current, index, edge, by, length))
  }
  function nextUnsure() {
    const later = unsure.find(({ word }) => word.start > now.current + 0.001) ?? unsure[0]
    if (later) pick(later.word.id)
  }
  function fitZoom() {
    const box = track.current
    const span = Math.max(0.5, view.to - view.from)
    const targetW = Math.max(200, (box?.clientWidth ?? 900) - TAIL_PAD)
    setScale(Math.round(Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetW / span))))
    if (box) box.scrollLeft = 0
  }
  function stepZoom(factor: number) {
    setScale((prev) => Math.round(Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev * factor))))
  }

  // ---- Tap to sync ----------------------------------------------------------

  function startTap() {
    if (!player.current) return
    saveDraft()
    const from = index >= 0 ? index : (shown.find(({ word }) => word.start >= now.current - 0.01) ?? shown[0])?.index
    if (from === undefined) return
    remember(live.current)
    setTap({ index: from, before: live.current })
    const lead = Math.max(view.from, live.current[from].start - 2)
    paint(lead, true)
    startPlaying(lead, rate)
  }
  function stopTap() {
    pause()
    if (tap && live.current === tap.before) setPast((stack) => stack.slice(0, -1))
    if (tap && live.current.length > 0) {
      const target = live.current[Math.min(tap.index, live.current.length - 1)]
      if (target) select([target.id])
    }
    setTap(null)
  }
  function stamp() {
    if (!tap) return
    if (!playing) return startPlaying(now.current, rate)
    const time = (player.current?.time() ?? 0) - lyrics.trim_start
    put(tapWord(live.current, tap.before, tap.index, time, length))
    const next = live.current[tap.index + 1]
    if (next && next.start < view.to) setTap({ ...tap, index: tap.index + 1 })
    else stopTap()
  }
  function untap() {
    if (!tap) return
    const back = Math.max(0, tap.index - 1)
    setTap({ ...tap, index: back })
    const from = Math.max(view.from, live.current[back].start - 1.5)
    paint(from, true)
    startPlaying(from, rate)
  }
  function changeRate(next: number) {
    setRate(next)
    if (tap && playing) startPlaying(now.current, next)
  }

  // ---- Save & Close ---------------------------------------------------------

  function handleSave() {
    if (tap) stopTap()
    else pause()
    saveDraft()
    onSave({ ...lyrics, words: withoutIds(settle(live.current, length)), edited: true })
  }

  const close = () => {
    if (tap) stopTap()
    saveDraft()
    if (pastRef.current.length && !window.confirm('Close without saving your changes to the lyrics?')) return
    onClose()
  }

  // ---- Keyboard -------------------------------------------------------------

  useEffect(() => {
    // Listens first and stops there, so the studio behind doesn't also play, shuffle or undo.
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const command = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      if (command && (key === 's' || key === 'enter')) {
        event.stopPropagation()
        event.preventDefault()
        handleSave()
        return
      }
      if (target?.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range') return
      event.stopPropagation()
      const run = (action: () => void) => {
        event.preventDefault()
        action()
      }
      if (event.key === 'Tab') return trapFocus(event)
      if (tap) {
        if (event.repeat) return event.preventDefault()
        if (key === ' ' || key === 'enter') run(stamp)
        else if (key === 'backspace') run(untap)
        else if (key === 'escape') run(stopTap)
        return
      }
      if (command && key === 'z') run(event.shiftKey ? redo : undo)
      else if (command && key === 'c') run(copy)
      else if (command && key === 'v') run(paste)
      else if (command && key === 'a') run(() => setSelected(new Set(shown.map(({ word }) => word.id))))
      else if (command) return
      else if (key === ' ') run(togglePlay)
      else if (key === 'enter' && target?.closest('[data-tool]')) return
      else if (key === 'enter' && event.shiftKey) run(toggleWordBreak)
      else if (key === 'enter') run(() => edit())
      else if (key === 'backspace' || key === 'delete') run(remove)
      else if (key === 'escape') run(() => (selected.size ? select([]) : close()))
      else if (key === 'arrowleft' || key === 'arrowright') {
        if (target?.tagName === 'INPUT') return
        const by = key === 'arrowleft' ? -1 : 1
        run(() => (event.altKey ? nudge('move', by * (event.shiftKey ? NUDGE_FAST : NUDGE)) : move(by, event.shiftKey)))
      } else if (key === 'arrowup' || key === 'arrowdown') {
        if (target?.tagName !== 'INPUT') run(() => moveRow(key === 'arrowdown'))
      } else if (key === 's') run(split)
      else if (key === 'a') run(add)
      else if (key === 'b') run(toggleWordBreak)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  function trapFocus(event: KeyboardEvent) {
    const stops = [...(dialog.current?.querySelectorAll<HTMLElement>('button, input') ?? [])].filter(
      (item) => item.tabIndex >= 0 && !(item as HTMLButtonElement).disabled && item.offsetParent,
    )
    const at = stops.indexOf(document.activeElement as HTMLElement)
    const next = event.shiftKey ? at - 1 : at + 1
    if (at >= 0 && next >= 0 && next < stops.length) return
    event.preventDefault()
    stops.at(event.shiftKey ? -1 : 0)?.focus()
  }

  // ---- Timeline pointer -----------------------------------------------------

  const timeAt = (clientX: number) => {
    const box = track.current!
    return view.from + (clientX - box.getBoundingClientRect().left + box.scrollLeft) / scale
  }

  /** Move the playhead by hand. The word it lands on becomes the active one. */
  function scrub(clientX: number) {
    const time = Math.max(view.from, Math.min(view.to, timeAt(clientX)))
    seek(time, false)
    const under = live.current.find((word) => word.start <= time && time < word.end)
    if (!under) {
      if (selected.size) select([])
    } else if (single !== under.id) select([under.id])
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || tap) return
    saveDraft()
    const target = event.target as HTMLElement
    const id = Number(target.closest<HTMLElement>('[data-id]')?.dataset.id)
    if (!id) {
      if (event.pointerType === 'mouse') {
        scrubbing.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      scrub(event.clientX)
      return
    }
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      pick(id, { range: event.shiftKey, add: !event.shiftKey })
      return
    }
    const held = event.pointerType !== 'mouse' && !selected.has(id)
    if (!held) event.currentTarget.setPointerCapture(event.pointerId)
    const edge = (target.dataset.edge as DragEdge | undefined) ?? 'move'
    drag.current = { id, edge, x: event.clientX, before: live.current, moved: false, held }
  }

  function onPointerMove(event: React.PointerEvent) {
    const box = track.current
    if (box && hoverLine.current && hoverTime.current && event.pointerType === 'mouse') {
      const t = Math.max(view.from, Math.min(view.to, timeAt(event.clientX)))
      const x = (t - view.from) * scaleRef.current
      hoverLine.current.style.opacity = '1'
      hoverLine.current.style.transform = `translateX(${x}px)`
      hoverTime.current.textContent = formatTime(t - view.from)
    }
    if (scrubbing.current) return scrub(event.clientX)
    const job = drag.current
    if (!job || job.held) return
    if (!job.moved) {
      if (Math.abs(event.clientX - job.x) < DRAG_SLOP) return
      job.moved = true
      if (playing) pause()
      remember(job.before)
      select([job.id])
    }
    const at = job.before.findIndex((word) => word.id === job.id)
    const next = dragWord(job.before, at, job.edge, (event.clientX - job.x) / scale, length)
    put(next)
    paint(job.edge === 'end' ? next[at].end : next[at].start, false)
  }

  function onPointerLeaveTrack() {
    if (hoverLine.current) hoverLine.current.style.opacity = '0'
  }

  function endPointer(event: React.PointerEvent) {
    const job = drag.current
    scrubbing.current = false
    drag.current = null
    if (job && !job.moved && event.type === 'pointerup') pick(job.id)
  }

  const measure = useCallback(() => {
    const box = track.current
    if (!box) return
    const left = Math.floor(box.scrollLeft / 180) * 180
    const width = box.clientWidth
    setSeen((old) => (old.left === left && old.width === width ? old : { left, width }))
  }, [])
  useEffect(() => {
    dialog.current?.focus()
    measure()
    const observer = new ResizeObserver(measure)
    if (track.current) observer.observe(track.current)
    return () => observer.disconnect()
  }, [measure])

  const width = (view.to - view.from) * scale
  const inSight = (left: number, right: number) => right > seen.left - 300 && left < seen.left + seen.width + 500
  const gap = scale >= 180 ? 0.5 : scale >= 85 ? 1 : 2
  const ticks: number[] = []
  for (let t = 0; t <= view.to - view.from + 0.001; t += gap / 2) {
    const rounded = Math.round(t * 100) / 100
    if (inSight(rounded * scale, rounded * scale)) ticks.push(rounded)
  }

  const tool = (active: boolean) =>
    `h-7 shrink-0 rounded-md border px-2.5 text-[12px] font-medium transition-colors ${
      active
        ? 'border-white/[0.1] bg-[#1c1c20] text-white hover:bg-[#2a2a30]'
        : 'cursor-default border-transparent text-white/25'
    }`
  const plain =
    'flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium text-white/70 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-35 disabled:hover:bg-transparent'
  const divider = <span className="mx-1 h-4 w-px shrink-0 bg-white/[0.10]" aria-hidden />
  const activeDuration = index >= 0 ? Math.max(0, words[index].end - words[index].start) : null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 backdrop-blur-[2px] sm:p-5">
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="word-timeline-title"
        onClick={(event) => {
          if (event.detail && (event.target as HTMLElement).closest('[data-tool]') && typing.current === null)
            dialog.current?.focus()
        }}
        className="flex h-dvh w-full max-w-[1280px] flex-col overflow-hidden border-white/[0.10] bg-[#0e0e10] text-white shadow-[0_30px_100px_rgba(0,0,0,0.85)] outline-none sm:h-[min(90dvh,760px)] sm:rounded-2xl sm:border [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-1 [&_button:focus-visible]:outline-white/70"
      >
        {/* Row 1: Clean header with title, scope toggle, live clock, undo/redo, close */}
        <header className="flex h-[50px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0a0a0c] px-3.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <h2 id="word-timeline-title" className="shrink-0 text-[14px] font-semibold tracking-[-0.01em]">
              Word timeline
            </h2>
            {hasMore ? (
              <button
                type="button"
                data-tool
                disabled={tap !== null}
                onClick={() => setWhole((on) => !on)}
                title={whole ? 'Show only the section in use' : 'Show the whole song'}
                className="h-6 shrink-0 rounded-full border border-white/[0.12] bg-[#161618] px-2.5 text-[10px] font-semibold tracking-[0.08em] text-white/70 uppercase transition-colors hover:border-white/25 hover:text-white disabled:opacity-40"
              >
                {whole ? 'Whole song' : 'Section'}
              </button>
            ) : (
              <span className="hidden h-6 shrink-0 items-center rounded-full border border-white/[0.08] bg-[#141416] px-2.5 text-[10px] font-medium tracking-[0.08em] text-white/45 uppercase sm:inline-flex">
                Section
              </span>
            )}
            <span className="ml-1 shrink-0 font-mono text-[12px] text-white/65 tabular-nums">
              <span ref={clock}>0:00.0</span>
              <span className="text-white/30"> / {formatTime(view.to - view.from)}</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-tool
              aria-label="Undo"
              title="Undo (⌘Z)"
              disabled={!past.length || !!tap}
              onClick={undo}
              className="flex size-8 items-center justify-center rounded-md text-white/75 transition-colors hover:bg-white/[0.08] hover:text-white disabled:text-white/20 disabled:hover:bg-transparent"
            >
              <Undo2 size={15} aria-hidden />
            </button>
            <button
              type="button"
              data-tool
              aria-label="Redo"
              title="Redo (⌘⇧Z)"
              disabled={!future.length || !!tap}
              onClick={redo}
              className="flex size-8 items-center justify-center rounded-md text-white/75 transition-colors hover:bg-white/[0.08] hover:text-white disabled:text-white/20 disabled:hover:bg-transparent"
            >
              <Redo2 size={15} aria-hidden />
            </button>
            <span className="mx-1 h-4 w-px bg-white/[0.10]" aria-hidden />
            <button
              type="button"
              data-tool
              aria-label="Close"
              title="Close (Esc)"
              onClick={close}
              className="flex size-8 items-center justify-center rounded-md text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        </header>

        {/* Row 2: Slim compact toolbar — zero clipping at 1280px, clean scroll at 390px */}
        <div className="scrollbar-hide flex h-[42px] shrink-0 items-center gap-1 overflow-x-auto border-b border-white/[0.08] bg-[#101012] px-3 sm:px-4">
          <button
            type="button"
            data-tool
            title="Split at the playhead (S)"
            disabled={!canSplit || !!tap}
            onClick={split}
            className={tool(canSplit && !tap)}
          >
            Split
          </button>
          <button
            type="button"
            data-tool
            aria-pressed={isBroken}
            title={
              index === 0
                ? 'A line break goes before a word (not the first word)'
                : 'Force a new caption line before this word (B / Shift+Enter)'
            }
            disabled={!canBreak}
            onClick={toggleWordBreak}
            className={`flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[12px] font-medium transition-colors ${
              isBroken
                ? 'border-[#00c884]/55 bg-[#00c884]/15 text-[#00c884] hover:bg-[#00c884]/22'
                : canBreak
                  ? 'border-white/[0.1] bg-[#1c1c20] text-white hover:bg-[#2a2a30]'
                  : 'cursor-default border-transparent text-white/25'
            }`}
          >
            <CornerDownLeft size={12} aria-hidden />
            Break
          </button>
          <button
            type="button"
            data-tool
            title="Add a word (A)"
            disabled={!!tap}
            onClick={add}
            className={tool(!tap)}
          >
            Add
          </button>
          <button
            type="button"
            data-tool
            title="Delete (Backspace)"
            disabled={!picked.size || !!tap}
            onClick={remove}
            className={tool(picked.size > 0 && !tap)}
          >
            Delete
          </button>
          <button
            type="button"
            data-tool
            title="Copy (⌘C). Shift-click to pick a phrase."
            disabled={!picked.size || !!tap}
            onClick={copy}
            className={tool(picked.size > 0 && !tap)}
          >
            Copy
          </button>
          <button
            type="button"
            data-tool
            title="Paste at the playhead (⌘V)"
            disabled={!copied.length || !!tap}
            onClick={paste}
            className={tool(copied.length > 0 && !tap)}
          >
            Paste
          </button>
          {divider}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-tool
              aria-label="Zoom out"
              title="Zoom out"
              onClick={() => stepZoom(1 / 1.25)}
              className="flex size-7 items-center justify-center rounded-md text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <Minus size={13} aria-hidden />
            </button>
            <input
              type="range"
              aria-label="Timeline zoom"
              min={MIN_SCALE}
              max={MAX_SCALE}
              value={scale}
              onChange={(e) => setScale(Number(e.target.value))}
              className="viryl-range w-[78px]"
              style={{ ['--range-pct' as string]: `${((scale - MIN_SCALE) / (MAX_SCALE - MIN_SCALE)) * 100}%` }}
            />
            <button
              type="button"
              data-tool
              aria-label="Zoom in"
              title="Zoom in"
              onClick={() => stepZoom(1.25)}
              className="flex size-7 items-center justify-center rounded-md text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <Plus size={13} aria-hidden />
            </button>
            <button
              type="button"
              data-tool
              title="Fit section to window"
              onClick={fitZoom}
              className="h-7 rounded-md border border-white/[0.08] bg-[#161618] px-2 text-[11px] font-medium text-white/65 transition-colors hover:border-white/20 hover:text-white"
            >
              Fit
            </button>
          </div>
          {divider}
          {(['lower', 'title', 'upper'] as const).map((mode, i) => (
            <button
              key={mode}
              type="button"
              data-tool
              disabled={!!tap}
              title={`Make ${scope} ${['lower case', 'start with a capital', 'upper case'][i]}`}
              onClick={() => restyle(recase(mode))}
              className={plain}
            >
              {['aa', 'Aa', 'AA'][i]}
            </button>
          ))}
          <button
            type="button"
            data-tool
            disabled={!!tap}
            title={`Star out swearing in ${scope}`}
            onClick={() => restyle(censor)}
            className={plain}
          >
            <CircleAlert size={14} aria-hidden /> Censor
          </button>
          <button
            type="button"
            data-tool
            disabled={!!tap}
            title={`Remove punctuation from ${scope}`}
            onClick={() => restyle(stripPunctuation)}
            className={`${plain} mr-1`}
          >
            <RemoveFormatting size={14} aria-hidden /> Strip punct.
          </button>
        </div>

        {/* Track row: fixed 108px height matching inner canvas & ruler */}
        <div className="flex shrink-0 border-b border-white/[0.08] bg-[#09090b]" style={{ height: TRACK_HEIGHT }}>
          <div className="flex w-[52px] shrink-0 items-center justify-center border-r border-white/[0.08] bg-[#0a0a0c] sm:w-[64px]">
            <button
              type="button"
              data-tool
              aria-label={playing ? 'Pause' : 'Play'}
              title={buffer ? 'Play / Pause (Space)' : 'Loading the song…'}
              disabled={!buffer}
              onClick={tap ? stopTap : togglePlay}
              className="flex size-9 items-center justify-center rounded-full border border-white/[0.12] bg-[#18181b] text-white transition-colors hover:bg-[#26262a] disabled:opacity-40"
            >
              {playing ? <Pause size={15} aria-hidden /> : <Play size={15} className="translate-x-px" aria-hidden />}
            </button>
          </div>
          <div
            ref={track}
            onScroll={measure}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onPointerLeave={onPointerLeaveTrack}
            onDoubleClick={(event) => {
              const id = Number((event.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id)
              if (id) edit(id)
            }}
            className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
          >
            <div className="relative" style={{ width: width + TAIL_PAD, height: TRACK_HEIGHT }}>
              {/* Ruler band (matches ShotTimeline.tsx) */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 border-b border-white/[0.06]"
                style={{ height: RULER_HEIGHT }}
              >
                {ticks.map((t) => {
                  const isMajor = Math.abs(Math.round(t / gap) * gap - t) < 0.001
                  return (
                    <span
                      key={t}
                      className="absolute top-0 bottom-0 flex flex-col justify-between"
                      style={{ left: t * scale }}
                    >
                      {isMajor && t > 0 ? (
                        <span className="pt-[3px] pl-1 font-mono text-[9px] leading-none text-white/40 tabular-nums">
                          {formatTime(t)}
                        </span>
                      ) : (
                        <span />
                      )}
                      <span className={`w-px ${isMajor ? 'h-2 bg-white/30' : 'h-1 bg-white/[0.12]'}`} />
                    </span>
                  )
                })}
              </div>

              {/* Vocal waveform rendered cleanly behind word blocks */}
              <WaveformBackdrop
                buffer={buffer}
                trimStart={lyrics.trim_start}
                viewFrom={view.from}
                viewTo={view.to}
                scale={scale}
                seenLeft={seen.left}
                seenWidth={seen.width}
              />

              {/* Word blocks + crisp vertical line-break markers */}
              {shown.map(({ word, index: at }) => {
                const left = (word.start - view.from) * scale
                const size = (word.end - word.start) * scale
                if (!inSight(left, left + size)) return null
                const broken = at > 0 && Boolean(word.break_before)
                return (
                  <div key={word.id}>
                    {broken && (
                      <div
                        aria-hidden
                        style={{ left: left - 1, top: BLOCK_TOP - 10, height: BLOCK_HEIGHT + 10 }}
                        className="pointer-events-none absolute z-[15] border-l-2 border-dashed border-[#00c884]/90"
                      >
                        <span className="absolute -top-0.5 left-0.5 inline-flex items-center gap-0.5 rounded bg-[#00c884] px-1 py-[1px] text-[7.5px] font-bold tracking-[0.04em] text-[#05140e] uppercase shadow-sm">
                          <CornerDownLeft size={7} aria-hidden />
                          Brk
                        </span>
                      </div>
                    )}
                    <Block
                      word={word}
                      tone={at % TONES.length}
                      on={word.id === focus || (!playing && selected.has(word.id))}
                      left={left}
                      width={size}
                    />
                  </div>
                )
              })}

              {/* Hover scrub preview line + timecode */}
              <div
                ref={hoverLine}
                aria-hidden
                className="pointer-events-none absolute top-0 bottom-0 left-0 z-10 w-px bg-white/25 opacity-0 transition-opacity duration-75"
              >
                <span
                  ref={hoverTime}
                  className="absolute top-[2px] left-1.5 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] leading-none text-white/80 tabular-nums"
                >
                  0:00.0
                </span>
              </div>

              {/* Full-height glowing playhead with inverted triangle caret (1:1 with ShotTimeline.tsx) */}
              <div
                ref={playhead}
                aria-hidden
                className="pointer-events-none absolute top-0 bottom-0 left-0 z-20 w-px bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]"
              >
                <span
                  className="absolute top-0 left-1/2 -translate-x-1/2"
                  style={{
                    width: 0,
                    height: 0,
                    borderLeft: '4.5px solid transparent',
                    borderRight: '4.5px solid transparent',
                    borderTop: '6px solid #ffffff',
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Main split area: chip bank + focused word inspector */}
        <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
          <div
            ref={chips}
            onClick={(event) => {
              if (tap) return
              const id = Number((event.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id)
              if (id) pick(id, { range: event.shiftKey, add: event.metaKey || event.ctrlKey })
              else select([])
            }}
            onDoubleClick={(event) => {
              const id = Number((event.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id)
              if (id) edit(id)
            }}
            className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#0c0c0e] px-3.5 py-3.5 md:flex-none md:basis-1/2 md:border-r md:border-white/[0.08]"
          >
            {shown.length ? (
              <div className="flex flex-wrap items-center gap-x-[7px] gap-y-[7px]">
                {shown.map(({ word, index: at }) => {
                  const broken = at > 0 && Boolean(word.break_before)
                  return (
                    <span key={word.id} className="contents">
                      {broken && (
                        <span className="my-0.5 flex w-full items-center gap-1.5" aria-label="Line break">
                          <span className="h-px flex-1 border-t border-dashed border-[#00c884]/40" aria-hidden />
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#00c884]/40 bg-[#00c884]/10 px-1.5 py-[1px] text-[8.5px] font-semibold tracking-[0.08em] text-[#00c884] uppercase">
                            <CornerDownLeft size={8.5} aria-hidden />
                            Break
                            <button
                              type="button"
                              data-tool
                              aria-label={`Remove break before ${word.word}`}
                              title="Remove line break"
                              onClick={(e) => {
                                e.stopPropagation()
                                saveDraft()
                                change(toggleBreak(live.current, at))
                              }}
                              className="ml-0.5 text-[#00c884]/80 transition hover:text-white"
                            >
                              <X size={9} aria-hidden />
                            </button>
                          </span>
                          <span className="h-px flex-1 border-t border-dashed border-[#00c884]/40" aria-hidden />
                        </span>
                      )}
                      <Chip
                        word={word}
                        tone={at % TONES.length}
                        on={word.id === focus || (!playing && !tap && selected.has(word.id))}
                      />
                    </span>
                  )
                })}
              </div>
            ) : (
              <p className="px-1 py-2 text-[13px] text-white/50">
                No words here yet. Move the playhead to where a word is sung, then press Add.
              </p>
            )}
          </div>

          <div className="flex h-[184px] shrink-0 flex-col border-b border-white/[0.08] bg-[#0e0e10] px-5 pt-3.5 pb-4 md:h-auto md:min-w-0 md:flex-1 md:shrink md:border-b-0">
            <p className="text-[12px] tracking-[0.02em] text-white/50">
              {tap
                ? 'Tap Space on each word · Backspace steps back'
                : selected.size > 1
                  ? `${selected.size} words selected · ⌘C copy · Backspace delete`
                  : draft !== null
                    ? 'Enter saves · Tab next · Esc cancels'
                    : 'Click to edit · Drag edges to re-time'}
            </p>
            <div className="flex min-h-0 flex-1 items-center justify-center">
              {tap ? (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault()
                    stamp()
                  }}
                  className="flex h-full w-full touch-none flex-col items-center justify-center gap-2 rounded-xl border border-[#00c884]/25 bg-[#00c884]/[0.04] select-none active:bg-[#00c884]/[0.10]"
                >
                  <span className="max-w-full truncate text-[34px] font-semibold md:text-[52px]">{current?.word}</span>
                  <span className="max-w-full truncate text-[15px] text-white/50">
                    {words
                      .slice(tap.index + 1, tap.index + 6)
                      .map((word) => word.word)
                      .join(' ') || 'Last word'}
                  </span>
                </button>
              ) : draft !== null ? (
                <input
                  key={single}
                  autoFocus
                  aria-label="Word"
                  value={draft}
                  placeholder="new word"
                  spellCheck={false}
                  autoCapitalize="off"
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    draftRef.current = e.target.value
                    setDraft(e.target.value)
                  }}
                  onBlur={saveDraft}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      saveDraft()
                      dialog.current?.focus()
                    } else if (e.key === 'Tab') {
                      e.preventDefault()
                      saveDraft()
                      move(e.shiftKey ? -1 : 1, false, true)
                    } else if (e.key === 'Escape') {
                      cancelDraft()
                      dialog.current?.focus()
                    }
                  }}
                  className="w-full border-b-2 border-white/30 bg-transparent pb-1 text-center text-[34px] font-semibold caret-white outline-none placeholder:text-white/25 focus:border-white md:text-[52px]"
                />
              ) : current ? (
                <button
                  type="button"
                  data-tool
                  onClick={() => edit(current.id)}
                  className="max-w-full cursor-text truncate rounded-lg px-4 py-1 text-[34px] font-semibold transition-colors hover:bg-white/[0.06] md:text-[52px]"
                >
                  {current.word}
                </button>
              ) : (
                <p className="text-[14px] text-white/40 italic">No active word</p>
              )}
            </div>
            <div className="flex min-h-8 shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-2">
              {tap ? (
                <div className="flex items-center gap-1 text-[12px] text-white/65" role="group" aria-label="Song speed">
                  <span className="mr-1">Speed</span>
                  {RATES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      data-tool
                      aria-pressed={rate === value}
                      onClick={() => changeRate(value)}
                      className={`h-7 rounded-md border px-2.5 tabular-nums transition-colors ${
                        rate === value
                          ? 'border-[#00c884]/40 bg-[#00c884]/15 text-[#00c884]'
                          : 'border-white/[0.08] bg-[#161618] text-white/65 hover:text-white'
                      }`}
                    >
                      {value}×
                    </button>
                  ))}
                </div>
              ) : (
                index >= 0 &&
                !playing && (
                  <>
                    <Nudge label="Starts" value={words[index].start - view.from} onNudge={(by) => nudge('start', by)} />
                    <button
                      type="button"
                      data-tool
                      aria-label="Hear this word"
                      title="Hear this word"
                      disabled={!buffer}
                      onClick={() => hear(words[index])}
                      className="flex size-7 items-center justify-center rounded-md border border-white/[0.1] bg-[#1c1c20] text-white/90 transition-colors hover:bg-[#2a2a30] disabled:opacity-40"
                    >
                      <Play size={12} className="translate-x-px" aria-hidden />
                    </button>
                    {activeDuration !== null && (
                      <span
                        title="Word duration"
                        className="inline-flex h-7 items-center rounded-md border border-white/[0.08] bg-[#141416] px-2 font-mono text-[11px] text-white/65 tabular-nums"
                      >
                        {activeDuration.toFixed(2)}s
                      </span>
                    )}
                    <Nudge label="Ends" value={words[index].end - view.from} onNudge={(by) => nudge('end', by)} />
                  </>
                )
              )}
            </div>
          </div>
        </div>

        {/* Footer: Tap to sync, always-accessible mobile unsure jump, Cancel, emerald Save */}
        <footer className="flex shrink-0 items-center gap-2 border-t border-white/[0.08] bg-[#0a0a0c] px-3 py-3 sm:gap-3 sm:px-5">
          <button
            type="button"
            data-tool
            disabled={!buffer || !shown.length}
            onClick={tap ? stopTap : startTap}
            className={`flex h-[36px] shrink-0 items-center gap-2 rounded-[10px] border px-3 text-[13px] font-medium transition-colors disabled:opacity-40 ${
              tap
                ? 'border-[#00c884]/60 bg-[#00c884]/15 text-[#00c884]'
                : 'border-white/[0.12] bg-[#141416] text-white/80 hover:border-white/25 hover:text-white'
            }`}
          >
            <Hand size={15} aria-hidden />
            {tap ? 'Stop tapping' : 'Tap to sync'}
          </button>
          {!tap && unsure.length > 0 && (
            <button
              type="button"
              data-tool
              onClick={nextUnsure}
              title="Go to the next word the finder wasn't sure about"
              className="flex h-[36px] min-w-0 items-center gap-1.5 rounded-[10px] border border-[#ffc857]/30 bg-[#ffc857]/[0.08] px-2.5 text-[12px] font-medium text-[#ffc857] transition-colors hover:bg-[#ffc857]/[0.14]"
            >
              <span className="size-1.5 shrink-0 rounded-full bg-[#ffc857]" aria-hidden />
              <span className="truncate sm:hidden">{unsure.length} to check</span>
              <span className="hidden truncate sm:inline">
                {unsure.length === 1 ? '1 word to check' : `${unsure.length} words to check`}
              </span>
            </button>
          )}
          <button
            type="button"
            data-tool
            onClick={close}
            className="ml-auto h-[36px] shrink-0 rounded-[10px] px-3 text-[13px] text-white/60 transition-colors hover:text-white sm:px-4"
          >
            Cancel
          </button>
          <button
            type="button"
            data-tool
            title="Save changes (⌘S)"
            onClick={handleSave}
            className="h-[36px] shrink-0 rounded-[10px] bg-[#00c884] px-4 text-[13px] font-semibold text-[#04140c] transition-colors hover:bg-[#19d996] sm:px-5"
          >
            Save<span className="hidden sm:inline"> changes</span>
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

function Nudge({ label, value, onNudge }: { label: string; value: number; onNudge: (by: number) => void }) {
  const button =
    'flex size-7 items-center justify-center rounded-md border border-white/[0.08] bg-[#18181b] text-white/80 transition-colors hover:border-white/20 hover:bg-[#242429] hover:text-white'
  const by = (event: React.MouseEvent) => (event.shiftKey ? NUDGE_FAST : NUDGE)
  return (
    <span className="flex items-center gap-1.5 text-[12px] text-white/55">
      <span className="hidden sm:inline">{label}</span>
      <button
        type="button"
        data-tool
        aria-label={`${label} earlier`}
        title="Earlier. Hold Shift for a bigger step."
        className={button}
        onClick={(e) => onNudge(-by(e))}
      >
        <Minus size={12} aria-hidden />
      </button>
      <span className="w-[48px] text-center font-mono text-[11px] text-white tabular-nums">{value.toFixed(2)}s</span>
      <button
        type="button"
        data-tool
        aria-label={`${label} later`}
        title="Later. Hold Shift for a bigger step."
        className={button}
        onClick={(e) => onNudge(by(e))}
      >
        <Plus size={12} aria-hidden />
      </button>
    </span>
  )
}
