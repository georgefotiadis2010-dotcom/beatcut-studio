// Draws captions, the hook and the ending card on a canvas, matching backend/engine.py.
import styles from '../captions.json'
import type { Style, Word } from '../api'

export const WIDTH = 1080
export const HEIGHT = 1920
const SIDE_MARGIN = 120 // clears the TikTok and Reels button column
const ROOM = WIDTH - 2 * SIDE_MARGIN
const HOOK_SEC = 3
const HOOK_LINE_HEIGHT = 1.366
const HOOK_TOP = { top: 0.13, 'upper-mid': 0.27, center: 0.43 }
const COVER_SIZE = 800
const COVER_TOP = 440
const HEADING = '"Avenir Next", "Segoe UI", Roboto, sans-serif'
// For devices that don't have the Mac and iPhone fonts.
const FALLBACK: Record<string, string> = {
  Georgia: 'serif',
  'American Typewriter': '"Courier New", monospace',
  'Marker Felt': '"Comic Sans MS", cursive',
  Impact: '"Arial Narrow", sans-serif-condensed, sans-serif',
}

type Context = CanvasRenderingContext2D
type Look = (typeof styles)[keyof typeof styles]
type Group = { words: Word[]; labels: string[]; end: number }

const ease = (from: number, to: number, share: number) => from + (to - from) * Math.max(0, Math.min(1, share))

function opposite(hex: string) {
  return `#${(0xffffff - parseInt(hex.slice(1), 16)).toString(16).padStart(6, '0')}`
}

/** Black or white, whichever reads better on the color. */
function contrast(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return 0.3 * r + 0.59 * g + 0.11 * b > 140 ? '#000000' : '#ffffff'
}

/** Split words into short single-line captions, breaking at pauses and sentences. */
export function groupWords(words: Word[], look: Pick<Look, 'size' | 'char' | 'maxWords'>): Word[][] {
  const maxChars = ROOM / (look.size * look.char)
  const groups: Word[][] = []
  for (const word of words) {
    const group = groups.at(-1), last = group?.at(-1)
    if (
      group && last && group.length < look.maxWords &&
      [...group, word].map((w) => w.word).join(' ').length <= maxChars &&
      word.start - last.end < 0.6 && !/[.!?]$/.test(last.word)
    ) group.push(word)
    else groups.push([word])
  }
  return groups
}

/** Break text into lines of similar length that fit the width. */
function wrap(ctx: Context, text: string, width: number): string[] {
  const fill = (limit: number) =>
    text.trim().split(/\s*\n\s*/).flatMap((paragraph) => {
      const lines: string[] = []
      for (const word of paragraph.split(/\s+/)) {
        const longer = lines.length ? `${lines.at(-1)} ${word}` : word
        if (lines.length && ctx.measureText(longer).width <= limit) lines[lines.length - 1] = longer
        else lines.push(word)
      }
      return lines
    })
  const lines = fill(width).length
  let low = 0, high = width
  while (high - low > 4) {
    const middle = (low + high) / 2
    if (fill(middle).length > lines) low = middle
    else high = middle
  }
  return fill(high)
}

/** Lines of heading text, centered and stacked down from `top`, on white boxes if `boxed`. */
function drawHeading(ctx: Context, text: string, size: number, top: number, boxed: boolean) {
  ctx.font = `700 ${size}px ${HEADING}`
  const longest = Math.max(...text.trim().split(/\s+/).map((word) => ctx.measureText(word).width))
  if (longest > ROOM) {
    size *= ROOM / longest
    ctx.font = `700 ${size}px ${HEADING}`
  }
  ctx.textAlign = 'center'
  const lines = wrap(ctx, text, ROOM), height = size * HOOK_LINE_HEIGHT
  if (boxed) {
    ctx.fillStyle = '#ffffff'
    lines.forEach((line, i) => {
      const width = ctx.measureText(line).width
      ctx.fillRect((WIDTH - width) / 2 - 14, top + i * height - 14, width + 28, height + 28)
    })
  }
  ctx.fillStyle = boxed ? '#000000' : '#ffffff'
  lines.forEach((line, i) => {
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText(line)
    ctx.fillText(line, WIDTH / 2, top + i * height + (height + up - down) / 2)
  })
  ctx.textAlign = 'left'
}

type Options = { words: Word[]; hook: string; look: Style['caption_styles'][number]; style: Style; ending: number | null }

/** Returns a function that draws the text for one moment of the video. */
export function captionPainter({ words, hook, look: name, style, ending }: Options) {
  const look: Look = styles[name]
  const last = ending ?? Infinity
  // Nothing else is shown over the cover art.
  const shown = words.filter((w) => w.start < last - 0.05).map((w) => ({ ...w, end: Math.min(w.end, last) }))
  const grouped = groupWords(shown, look)
  const groups: Group[] = grouped.map((group, g) => ({
    words: group,
    labels: group.map((w) => {
      const label = w.word.replace(/[.,;:]+$/, '') || w.word
      return look.upper ? label.toUpperCase() : label
    }),
    end: Math.min(group.at(-1)!.end + 0.35, grouped[g + 1]?.[0].start ?? Infinity, last),
  }))
  const bottom = HEIGHT * (1 - look.bottom[style.safe_zone ? 0 : 1])

  return (ctx: Context, t: number) => {
    if (ending !== null && t >= ending) {
      if (style.ending_text.trim()) drawHeading(ctx, style.ending_text, 76, COVER_TOP + COVER_SIZE + 60, false)
      return
    }
    const group = groups.find((g) => t >= g.words[0].start && t < g.end)
    if (group) {
      ctx.save()
      drawGroup(ctx, group, look, style, bottom, t)
      ctx.restore()
    }
    if (hook.trim() && t < HOOK_SEC) {
      ctx.save()
      ctx.globalAlpha = ease(0, 1, (HOOK_SEC - t) / 0.15)
      drawHeading(ctx, hook, style.hook_size, HEIGHT * HOOK_TOP[style.hook_position], true)
      ctx.restore()
    }
  }
}

function drawGroup(ctx: Context, group: Group, look: Look, style: Style, bottom: number, t: number) {
  const { labels, words } = group, { effect, outline, shadow } = look
  const accent = style.accent, plain = style.text_color
  const text = labels.join(' ')
  const setFont = (size: number) => {
    const stretch = look.assFont.includes('Condensed') ? 'condensed ' : ''
    ctx.font = `${look.italic ? 'italic ' : ''}${look.weight} ${stretch}${size}px "${look.cssFont}", ${FALLBACK[look.cssFont] ?? HEADING}`
  }
  setFont(look.size)
  const natural = ctx.measureText(text).width
  if (natural > ROOM) setFont((look.size * ROOM) / natural)
  const { width, fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = ctx.measureText(text)
  const left = (WIDTH - width) / 2, base = bottom - descent
  const xs = labels.map((_, i) => left + ctx.measureText(labels.slice(0, i).join(' ') + (i ? ' ' : '')).width)
  const now = Math.max(0, words.findLastIndex((w) => t >= w.start))
  const since = t - words[now].start
  const sung = labels.slice(0, now + 1).join(' ')
  ctx.lineJoin = 'round'

  /** Text with its outline and soft shadow behind it. */
  const solid = (label: string, x: number, color: string, edge = outline, drop = shadow, dropColor = 'rgb(0 0 0 / 0.5)') => {
    const pass = (dx: number, line: string, fill: string) => {
      if (edge) {
        ctx.strokeStyle = line
        ctx.lineWidth = edge * 2
        ctx.strokeText(label, x + dx, base + dx)
      }
      ctx.fillStyle = fill
      if (dx === 0 || !edge) ctx.fillText(label, x + dx, base + dx)
    }
    if (drop) pass(drop, dropColor, dropColor)
    pass(0, '#000000', color)
  }

  switch (effect) {
    case 'phrase':
      ctx.globalAlpha = Math.min(ease(0, 1, (t - words[0].start) / 0.18), ease(0, 1, (group.end - t) / 0.12))
      return solid(text, left, plain)
    case 'single': {
      const scale = ease(0.82, 1, (t - words[0].start) / 0.09)
      ctx.translate(WIDTH / 2, bottom)
      ctx.scale(scale, scale)
      ctx.translate(-WIDTH / 2, -bottom)
      return solid(text, left, plain, outline, shadow, accent)
    }
    case 'type': {
      const gap = Math.min(0.06, (words[now].end - words[now].start) / labels[now].length)
      const letters = Math.min(labels[now].length, Math.floor(since / gap) + 1)
      const before = labels.slice(0, now).join(' ')
      return solid(`${before}${now ? ' ' : ''}${labels[now].slice(0, letters)}`, left, plain)
    }
    case 'fill': {
      solid(text, left, plain)
      const share = Math.min(1, since / (words[now].end - words[now].start))
      ctx.beginPath()
      ctx.rect(0, base - 2 * ascent, xs[now] + ctx.measureText(labels[now]).width * share, 4 * ascent)
      ctx.clip()
      ctx.fillStyle = accent
      return ctx.fillText(text, left, base)
    }
    case 'split': {
      // Two colored copies jump apart on each word, then settle behind the text.
      const side = now % 2 ? 1 : -1, distance = ease(26, 7, since / 0.11)
      ctx.fillStyle = accent
      ctx.fillText(sung, left + side * distance, base)
      ctx.fillStyle = opposite(accent)
      ctx.fillText(sung, left - side * distance, base)
      ctx.fillStyle = plain
      return ctx.fillText(sung, left, base)
    }
    case 'box':
      ctx.fillStyle = accent
      ctx.fillRect(left - outline, base - ascent - outline, ctx.measureText(sung).width + 2 * outline, ascent + descent + 2 * outline)
      ctx.fillStyle = contrast(accent)
      return ctx.fillText(sung, left, base)
    case 'tilt':
      ctx.translate(WIDTH / 2, bottom)
      ctx.rotate((-3 * Math.PI) / 180)
      ctx.translate(-WIDTH / 2, -bottom)
  }

  labels.forEach((label, i) => {
    const current = i === now
    if ((effect === 'reveal' || effect === 'tilt') && i > now) return
    if (effect === 'glow') {
      // Drawn off to the side, so only its blurred shadow lands in the picture.
      const scale = ctx.getTransform().a
      ctx.save()
      ctx.globalAlpha = current ? 1 : 0.31
      ctx.shadowColor = accent
      ctx.shadowBlur = 18 * scale
      ctx.shadowOffsetX = 2 * WIDTH * scale
      ctx.strokeStyle = accent
      ctx.lineWidth = outline * 2
      ctx.strokeText(label, xs[i] - 2 * WIDTH, base)
      ctx.restore()
      ctx.save()
      ctx.globalAlpha = current ? 1 : 0.69
      ctx.fillStyle = plain
      ctx.fillText(label, xs[i], base)
      ctx.restore()
    } else if (effect === 'stroke') {
      ctx.strokeStyle = current ? accent : plain
      ctx.lineWidth = outline
      ctx.strokeText(label, xs[i], base)
      if (current) {
        ctx.fillStyle = accent
        ctx.fillText(label, xs[i], base)
      }
    } else if (!(effect === 'pop' && current)) solid(label, xs[i], current ? accent : plain)
  })
  if (effect === 'pop') {
    // Last, so the growing word sits on top of its neighbors.
    const scale = since < 0.06 ? ease(1, 1.1, since / 0.06) : ease(1.1, 1, (since - 0.06) / 0.1)
    const middle = xs[now] + ctx.measureText(labels[now]).width / 2
    ctx.translate(middle, base)
    ctx.scale(scale, scale)
    ctx.translate(-middle, -base)
    solid(labels[now], xs[now], accent)
  }
}

/** A full-frame card: the cover art over a dark, blurred copy of itself. */
export function makeEndingCard(cover: ImageBitmap): HTMLCanvasElement {
  const fit = (ctx: Context, w: number, h: number, cx: number, cy: number, pick: typeof Math.max) => {
    const scale = pick(w / cover.width, h / cover.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(cover, cx - (cover.width * scale) / 2, cy - (cover.height * scale) / 2, cover.width * scale, cover.height * scale)
  }
  const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h })
  // Shrinking in steps then enlarging blurs smoothly in every browser.
  let back = canvas(WIDTH / 4, HEIGHT / 4)
  fit(back.getContext('2d')!, back.width, back.height, back.width / 2, back.height / 2, Math.max)
  const resize = (w: number, h: number) => {
    const next = canvas(w, h), ctx = next.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(back, 0, 0, w, h)
    back = next
  }
  for (const w of [135, 68, 34, 17, 9, 17, 34, 68, 135, 270, 540, WIDTH]) resize(w, Math.round((w * 16) / 9))
  const ctx = back.getContext('2d')!
  ctx.fillStyle = 'rgb(0 0 0 / 0.45)'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  fit(ctx, COVER_SIZE, COVER_SIZE, WIDTH / 2, COVER_TOP + COVER_SIZE / 2, Math.min)
  return back
}
