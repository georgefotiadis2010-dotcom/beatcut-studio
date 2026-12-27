import { CircleAlert, Hand, Minus, Pause, Play, Plus, RemoveFormatting, Undo2, X } from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Lyrics, Word } from '../api'
import { formatTime, type Trim } from '../trim'
import {
  addWord, censor, copyWords, dragWord, mapText, pasteWords, recase, retext, settle, splitWord, stripPunctuation,
  tapWord, withIds, withoutIds, type DragEdge, type TimedWord,
} from '../wordEdits'
import { WordPlayer } from '../wordPlayer'

/** Six quiet colors, taken in turn, so neighbouring words are easy to tell apart. */
const TONES = [
  { background: '#333641', borderColor: '#666d89' },
  { background: '#332e3b', borderColor: '#6b5f80' },
  { background: '#313833', borderColor: '#5f7064' },
  { background: '#403931', borderColor: '#857260' },
  { background: '#3f3234', borderColor: '#816369' },
  { background: '#313a3e', borderColor: '#5d727d' },
]
const MIN_SCALE = 60
const MAX_SCALE = 560
const DEFAULT_SCALE = 137 // pixels per second
const DRAG_SLOP = 3
const NUDGE = 0.02
const NUDGE_FAST = 0.1
const MAX_UNDO = 100
/** Below this the finder was mostly guessing, so the word is marked for a check. */
const UNSURE = 0.5
const RATES = [1, 0.75, 0.5]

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
      className={`h-[29px] max-w-full truncate rounded-[9px] border px-2.5 text-[14px] leading-none outline-none select-none ${
        on
          ? 'relative z-10 scale-105 border-white bg-[#262626] font-semibold text-white ring-1 ring-white'
          : 'text-[#dcdce0] hover:brightness-125'
      } ${unsure ? 'underline decoration-[#ffc857] decoration-dotted decoration-2 underline-offset-4' : ''}`}
    >
      {word.word}
    </button>
  )
})

/** The strip you drag to change where a word starts or ends, with a small mark on hover. */
const GRIP =
  'absolute inset-y-0 cursor-ew-resize after:pointer-events-none after:absolute after:inset-x-0 after:top-1/2 after:mx-auto after:h-4 after:w-0.5 after:-translate-y-1/2 after:rounded-full after:bg-white/70 after:opacity-0 group-hover/block:after:opacity-100'

const Block = memo(function Block({
  word, tone, on, left, width,
}: { word: TimedWord; tone: number; on: boolean; left: number; width: number }) {
  // Handles stay outside the middle, so even a very short word can still be picked up and moved.
  const grip = Math.max(4, Math.min(10, width * 0.25))
  return (
    <div
      data-id={word.id}
      style={{ ...(on ? undefined : TONES[tone]), left, width: Math.max(3, width) }}
      className={`group/block absolute top-[27px] flex h-[51px] cursor-grab items-center justify-center overflow-hidden rounded-[7px] border text-[12px] font-medium select-none active:cursor-grabbing ${
        on
          ? 'z-10 touch-none border-white bg-[#4a4a4a] text-white ring-1 ring-white'
          : 'touch-pan-x text-[#dcdce0] hover:brightness-125'
      }`}
    >
      <span data-edge="start" style={{ width: grip }} className={`${GRIP} left-0`} />
      <span className="pointer-events-none truncate px-1">{word.word}</span>
      <span data-edge="end" style={{ width: grip }} className={`${GRIP} right-0`} />
    </div>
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
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [whole, setWhole] = useState(false)
  const [past, setPast] = useState<TimedWord[][]>([])
  const [future, setFuture] = useState<TimedWord[][]>([])
  const [draft, setDraft] = useState<string | null>(null)
  const [copied, setCopied] = useState<Word[]>([])
  const [scale, setScale] = useState(DEFAULT_SCALE)
  const [rate, setRate] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [sung, setSung] = useState<number | null>(null)
  const [tap, setTap] = useState<Tap | null>(null)
  const [seen, setSeen] = useState({ left: 0, width: 1400 })

  const view = whole ? { from: 0, to: length } : section
  const live = useRef(words)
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
  const clock = useRef<HTMLSpanElement>(null)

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
      if (follow && box && (x < box.scrollLeft || x > box.scrollLeft + box.clientWidth * 0.82))
        box.scrollLeft = x - box.clientWidth * 0.18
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
      box.scrollLeft = middle * scale - keep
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
      // Stop on a wrong word and it is ready to fix.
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

  // Keep the word in focus on screen in the list.
  useEffect(() => {
    if (focus === null) return
    chips.current?.querySelector(`[data-id="${focus}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [focus])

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
    setDraft(word.word)
  }

  function saveDraft(): void {
    // A box that is closing also loses focus, which must not end the edit that replaced it.
    if (draft === null || typing.current === null || typing.current !== single) return
    typing.current = null
    setDraft(null)
    const at = live.current.findIndex((word) => word.id === single)
    const isFresh = fresh.current === single
    fresh.current = null
    if (at < 0) return
    if (isFresh) {
      // Adding and typing count as one step to undo.
      if (draft.trim()) put(retext(live.current, at, draft))
      else dropFresh()
      return
    }
    const next = retext(live.current, at, draft)
    change(next)
    if (!draft.trim()) select(next[at] ? [next[at].id] : [])
  }

  function dropFresh() {
    const before = past.at(-1)
    if (before) put(before)
    setPast((stack) => stack.slice(0, -1))
    select([])
  }

  function cancelDraft() {
    if (fresh.current !== null) dropFresh()
    fresh.current = null
    typing.current = null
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

  function split() {
    if (!canSplit) return
    const next = splitWord(live.current, index, now.current)
    change(next)
    select([next[index].id])
  }
  function add() {
    if (playing) pause()
    saveDraft()
    // A selected word gets the new one right behind it, wherever the playhead is.
    const beside = live.current.find((word) => word.id === single)
    const added = addWord(live.current, beside ? (beside.start + beside.end) / 2 : now.current, length)
    if (!added) return
    change(added.words)
    fresh.current = added.id
    typing.current = added.id
    select([added.id])
    paint(added.words.find((word) => word.id === added.id)!.start, true)
    setDraft('')
  }
  function remove() {
    if (!picked.size) return
    const next = live.current.filter((word) => !picked.has(word.id))
    change(next)
    // Land on the following word, so a run of wrong words can be cleared quickly.
    const after = next.find((word) => word.start >= now.current - 0.001)
    select(after ? [after.id] : [])
  }
  const copy = () => picked.size && setCopied(copyWords(live.current, picked))
  function paste() {
    const done = pasteWords(live.current, copied, now.current, length)
    if (!done) return
    change(done.words)
    select(done.ids)
  }
  // One selected word is just where you are, so these change the whole song unless several are picked.
  const some = selected.size > 1 ? selected : undefined
  const restyle = (rule: (text: string) => string) => change(mapText(live.current, rule, some))
  const scope = some ? `the ${some.size} selected words` : 'every word'

  function nudge(edge: DragEdge, by: number) {
    if (index < 0) return
    change(dragWord(live.current, index, edge, by, length))
  }
  function nextUnsure() {
    const later = unsure.find(({ word }) => word.start > now.current + 0.001) ?? unsure[0]
    if (later) pick(later.word.id)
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
    if (tap) select([words[Math.min(tap.index, words.length - 1)].id])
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

  // ---- Keyboard -------------------------------------------------------------

  const close = () => {
    if (past.length && !window.confirm('Close without saving your changes to the lyrics?')) return
    onClose()
  }

  useEffect(() => {
    // Listens first and stops there, so the studio behind doesn't also play, shuffle or undo.
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      // The word box handles its own keys, and the studio already ignores typing.
      if (target?.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range') return
      event.stopPropagation()
      const command = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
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

  // Open on the word that was clicked, or at the start of the section.
  useEffect(() => {
    dialog.current?.focus()
    const word = openAt === null || openAt === undefined ? null : live.current[openAt]
    if (!word) return
    if (word.end <= section.from || word.start >= section.to) setWhole(true)
    select([word.id])
    now.current = word.start
    requestAnimationFrame(() => paint(word.start, true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
    // On touch, dragging the empty track scrolls it, so only a tap there moves the playhead.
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
    // A finger scrolls the timeline unless it lands on the word already selected.
    const held = event.pointerType !== 'mouse' && !selected.has(id)
    if (!held) event.currentTarget.setPointerCapture(event.pointerId)
    const edge = (target.dataset.edge as DragEdge | undefined) ?? 'move'
    drag.current = { id, edge, x: event.clientX, before: live.current, moved: false, held }
  }

  function onPointerMove(event: React.PointerEvent) {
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

  function endPointer(event: React.PointerEvent) {
    const job = drag.current
    scrubbing.current = false
    drag.current = null
    if (job && !job.moved && event.type === 'pointerup') pick(job.id)
  }

  const measure = useCallback(() => {
    const box = track.current
    if (!box) return
    // In coarse steps, so scrolling only redraws now and then.
    const left = Math.floor(box.scrollLeft / 200) * 200
    const width = box.clientWidth
    setSeen((old) => (old.left === left && old.width === width ? old : { left, width }))
  }, [])
  useEffect(() => {
    measure()
    const observer = new ResizeObserver(measure)
    if (track.current) observer.observe(track.current)
    return () => observer.disconnect()
  }, [measure])

  const width = (view.to - view.from) * scale
  const inSight = (left: number, right: number) => right > seen.left - 300 && left < seen.left + seen.width + 500
  const gap = scale >= 90 ? 1 : 2
  const ticks: number[] = []
  for (let t = 0; t <= view.to - view.from; t += gap / 2) if (inSight(t * scale, t * scale)) ticks.push(t)

  const tool = (active: boolean) =>
    `h-8 shrink-0 rounded-md px-3 text-[13px] font-semibold transition-colors ${
      active ? 'bg-[#282828] text-white hover:bg-[#363636]' : 'cursor-default text-white/25'
    }`
  const plain =
    'flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-[13px] font-medium text-white/75 transition-colors hover:bg-white/[0.07] hover:text-white'
  const divider = <span className="mx-1 h-5 w-px shrink-0 bg-white/[0.12]" aria-hidden />

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 sm:p-6">
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="word-timeline-title"
        onClick={(event) => {
          // After a mouse click, keys go back to the timeline, so Enter doesn't press the button again.
          if (event.detail && (event.target as HTMLElement).closest('[data-tool]') && typing.current === null)
            dialog.current?.focus()
        }}
        className="flex h-dvh w-full max-w-[1280px] flex-col overflow-hidden border-white/[0.13] bg-[#101010] text-white outline-none sm:h-[min(90dvh,740px)] sm:rounded-2xl sm:border [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-1 [&_button:focus-visible]:outline-white/70"
      >
        <header className="flex shrink-0 items-center border-b border-white/[0.09]">
          <div className="scrollbar-hide flex h-[55px] min-w-0 flex-1 items-center gap-1 overflow-x-auto pl-4">
            <h2 id="word-timeline-title" className="shrink-0 text-[15px] font-semibold">
              Word timeline
            </h2>
            {hasMore ? (
              <button
                type="button"
                data-tool
                disabled={tap !== null}
                onClick={() => setWhole((on) => !on)}
                title={whole ? 'Show only the section in use' : 'Show the whole song'}
                className="ml-1 h-7 shrink-0 rounded-md px-1.5 text-[13px] text-white/50 underline decoration-white/25 underline-offset-4 hover:text-white"
              >
                {whole ? 'whole song' : 'section'}
              </button>
            ) : (
              <span className="ml-2.5 shrink-0 text-[13px] text-white/50">section</span>
            )}
            <span className="ml-1.5 shrink-0 text-[14px] text-white/65 tabular-nums">
              <span ref={clock}>0:00.0</span> / {formatTime(view.to - view.from)}
            </span>
            {divider}
            <button type="button" data-tool title="Split at the playhead (S)" disabled={!canSplit || !!tap} onClick={split} className={tool(canSplit && !tap)}>
              Split
            </button>
            <button type="button" data-tool title="Add a word (A)" disabled={!!tap} onClick={add} className={tool(!tap)}>
              Add
            </button>
            <button type="button" data-tool title="Delete (Backspace)" disabled={!picked.size || !!tap} onClick={remove} className={tool(picked.size > 0 && !tap)}>
              Delete
            </button>
            <button type="button" data-tool title="Copy (⌘C). Shift-click to pick a whole phrase." disabled={!picked.size || !!tap} onClick={copy} className={tool(picked.size > 0 && !tap)}>
              Copy
            </button>
            <button type="button" data-tool title="Paste at the playhead (⌘V). A phrase replaces the words it lands on." disabled={!copied.length || !!tap} onClick={paste} className={tool(copied.length > 0 && !tap)}>
              Paste
            </button>
            {divider}
            <label className="flex shrink-0 items-center gap-2 text-[13px] text-white/65">
              Zoom
              <input
                type="range"
                min={MIN_SCALE}
                max={MAX_SCALE}
                value={scale}
                onChange={(e) => setScale(Number(e.target.value))}
                className="viryl-range w-[90px]"
                style={{ ['--range-pct' as string]: `${((scale - MIN_SCALE) / (MAX_SCALE - MIN_SCALE)) * 100}%` }}
              />
            </label>
            {divider}
            <button
              type="button"
              data-tool
              aria-label="Undo"
              title="Undo (⌘Z)"
              disabled={!past.length || !!tap}
              onClick={undo}
              className="flex size-8 shrink-0 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/[0.07] disabled:text-white/20 disabled:hover:bg-transparent"
            >
              <Undo2 size={16} aria-hidden />
            </button>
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
            <button type="button" data-tool disabled={!!tap} title={`Star out swearing in ${scope}`} onClick={() => restyle(censor)} className={plain}>
              <CircleAlert size={15} aria-hidden /> Censor
            </button>
            <button type="button" data-tool disabled={!!tap} title={`Remove punctuation from ${scope}`} onClick={() => restyle(stripPunctuation)} className={`${plain} mr-2`}>
              <RemoveFormatting size={15} aria-hidden /> Remove punctuation
            </button>
          </div>
          <button type="button" data-tool aria-label="Close" onClick={close} className="mx-2.5 flex size-9 shrink-0 items-center justify-center rounded-md text-white/65 transition-colors hover:bg-white/[0.07] hover:text-white">
            <X size={17} aria-hidden />
          </button>
        </header>

        <div className="flex h-[104px] shrink-0 border-b border-white/[0.09]">
          <div className="flex w-[52px] shrink-0 items-center justify-center border-r border-white/[0.09] sm:w-[66px]">
            <button
              type="button"
              data-tool
              aria-label={playing ? 'Pause' : 'Play'}
              title={buffer ? 'Space' : 'Loading the song…'}
              disabled={!buffer}
              onClick={tap ? stopTap : togglePlay}
              className="flex size-9 items-center justify-center rounded-lg bg-[#232323] transition-colors hover:bg-[#333] disabled:opacity-40"
            >
              {playing ? <Pause size={16} aria-hidden /> : <Play size={16} className="translate-x-px" aria-hidden />}
            </button>
          </div>
          <div
            ref={track}
            onScroll={measure}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onDoubleClick={(event) => {
              const id = Number((event.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id)
              if (id) edit(id)
            }}
            className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
          >
            <div className="relative h-[92px]" style={{ width: width + 40 }}>
              {ticks.map((t) => (
                <span key={t} aria-hidden className="pointer-events-none absolute top-0 text-[10px] text-white/45 tabular-nums" style={{ left: t * scale }}>
                  <span className={`absolute left-0 w-px bg-white/25 ${t % gap ? 'top-[18px] h-1' : 'top-[16px] h-1.5'}`} />
                  {t % gap === 0 && t > 0 && <span className="absolute top-0.5 -translate-x-1/2">{formatTime(t)}</span>}
                </span>
              ))}
              {shown.map(({ word, index: at }) => {
                const left = (word.start - view.from) * scale
                const size = (word.end - word.start) * scale
                return inSight(left, left + size) ? (
                  <Block key={word.id} word={word} tone={at % TONES.length} on={word.id === focus || (!playing && selected.has(word.id))} left={left} width={size} />
                ) : null
              })}
              <div ref={playhead} aria-hidden className="pointer-events-none absolute top-[18px] left-0 z-20 h-[62px] w-0">
                <span className="absolute inset-y-0 -left-px w-[1.5px] bg-white" />
                <span className="absolute top-[7px] -left-[5px] size-[10px] rounded-full bg-white" />
              </div>
            </div>
          </div>
        </div>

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
            className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3.5 md:flex-none md:basis-1/2 md:border-r md:border-white/[0.09]"
          >
            {shown.length ? (
              <div className="flex flex-wrap gap-x-[7px] gap-y-[7px]">
                {shown.map(({ word, index: at }) => (
                  <Chip key={word.id} word={word} tone={at % TONES.length} on={word.id === focus || (!playing && !tap && selected.has(word.id))} />
                ))}
              </div>
            ) : (
              <p className="px-1 py-2 text-[14px] text-white/55">
                No words here yet. Move the playhead to where one is sung, then press Add.
              </p>
            )}
          </div>

          <div className="flex h-[188px] shrink-0 flex-col border-b border-white/[0.09] px-5 pt-4 pb-4 md:h-auto md:min-w-0 md:flex-1 md:shrink md:border-b-0">
            <p className="text-[14px] text-white/55">
              {tap
                ? 'Tap as each word starts'
                : selected.size > 1
                  ? `${selected.size} words selected`
                  : draft !== null
                    ? 'Enter saves. Tab saves and goes to the next word.'
                    : 'Current word (click to edit!)'}
            </p>
            <div className="flex min-h-0 flex-1 items-center justify-center">
              {tap ? (
                <button type="button" onPointerDown={(e) => { e.preventDefault(); stamp() }} className="flex h-full w-full touch-none flex-col items-center justify-center gap-2 rounded-xl select-none active:bg-white/[0.05]">
                  <span className="max-w-full truncate text-[34px] font-semibold md:text-[52px]">{current?.word}</span>
                  <span className="max-w-full truncate text-[16px] text-white/50">
                    {words.slice(tap.index + 1, tap.index + 6).map((word) => word.word).join(' ') || 'Last word'}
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
                  onChange={(e) => setDraft(e.target.value)}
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
                <p className="text-[16px] text-white/40 italic">No active word</p>
              )}
            </div>
            <div className="flex h-8 shrink-0 items-center justify-center gap-5">
              {tap ? (
                <div className="flex items-center gap-1 text-[13px] text-white/65" role="group" aria-label="Song speed">
                  <span className="mr-1">Speed</span>
                  {RATES.map((value) => (
                    <button key={value} type="button" data-tool aria-pressed={rate === value} onClick={() => changeRate(value)} className={`h-8 rounded-md px-2.5 tabular-nums ${rate === value ? 'bg-[#333] text-white' : 'hover:text-white'}`}>
                      {value}×
                    </button>
                  ))}
                </div>
              ) : (
                index >= 0 && !playing && (
                  <>
                    <Nudge label="Starts" value={words[index].start - view.from} onNudge={(by) => nudge('start', by)} />
                    <button type="button" data-tool aria-label="Hear this word" title="Hear this word" disabled={!buffer} onClick={() => hear(words[index])} className="flex size-8 items-center justify-center rounded-md bg-[#282828] transition-colors hover:bg-[#363636] disabled:opacity-40">
                      <Play size={13} className="translate-x-px" aria-hidden />
                    </button>
                    <Nudge label="Ends" value={words[index].end - view.from} onNudge={(by) => nudge('end', by)} />
                  </>
                )
              )}
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 items-center gap-2 border-t border-white/[0.09] px-3 py-3.5 sm:gap-3 sm:px-[22px]">
          <button
            type="button"
            data-tool
            disabled={!buffer || !shown.length}
            onClick={tap ? stopTap : startTap}
            className={`flex h-[39px] shrink-0 items-center gap-2 rounded-[10px] border px-3.5 text-[14px] font-medium transition-colors disabled:opacity-40 ${
              tap ? 'border-white bg-white text-black' : 'border-white/[0.14] bg-[#171717] text-white/80 hover:border-white/30 hover:text-white'
            }`}
          >
            <Hand size={16} aria-hidden />
            {tap ? 'Stop tapping' : 'Tap to sync'}
            {!tap && <span className="hidden sm:inline">(optional)</span>}
          </button>
          {tap ? (
            <p className="hidden min-w-0 truncate text-[13px] text-white/55 md:block">
              Space on each word. Backspace goes back one.
            </p>
          ) : (
            unsure.length > 0 && (
              <button type="button" data-tool onClick={nextUnsure} title="Go to the next word the finder wasn't sure about" className="hidden h-[39px] min-w-0 truncate rounded-[10px] px-2.5 text-[13px] text-white/65 underline decoration-[#ffc857] decoration-dotted decoration-2 underline-offset-4 hover:text-white sm:block">
                {unsure.length === 1 ? '1 word to check' : `${unsure.length} words to check`}
              </button>
            )
          )}
          <button type="button" data-tool onClick={close} className="ml-auto h-[39px] rounded-[10px] px-3 text-[14px] text-white/65 transition-colors hover:text-white sm:px-5">
            Cancel
          </button>
          <button
            type="button"
            data-tool
            onClick={() => {
              // Anything still being typed was saved when the box lost focus to this button.
              onSave({ ...lyrics, words: withoutIds(settle(live.current, length)), edited: true })
            }}
            className="h-[39px] shrink-0 rounded-[10px] bg-[#ececec] px-4 text-[14px] font-semibold text-black transition-colors hover:bg-white sm:px-6"
          >
            Save<span className="hidden sm:inline"> and continue</span>
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

function Nudge({ label, value, onNudge }: { label: string; value: number; onNudge: (by: number) => void }) {
  const button = 'flex size-7 items-center justify-center rounded-md bg-[#282828] text-white/85 transition-colors hover:bg-[#363636]'
  const by = (event: React.MouseEvent) => (event.shiftKey ? NUDGE_FAST : NUDGE)
  return (
    <span className="flex items-center gap-1.5 text-[13px] text-white/65">
      <span className="hidden sm:inline">{label}</span>
      <button type="button" data-tool aria-label={`${label} earlier`} title="Earlier. Hold Shift for a bigger step." className={button} onClick={(e) => onNudge(-by(e))}>
        <Minus size={13} aria-hidden />
      </button>
      <span className="w-[50px] text-center text-white tabular-nums">{value.toFixed(2)}s</span>
      <button type="button" data-tool aria-label={`${label} later`} title="Later. Hold Shift for a bigger step." className={button} onClick={(e) => onNudge(by(e))}>
        <Plus size={13} aria-hidden />
      </button>
    </span>
  )
}
