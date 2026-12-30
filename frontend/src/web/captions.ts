// Draws all 13 text styles, hooks, invert blend mode, and ending cards on a 1080x1920 canvas.
import styles from '../captions.json'
import type { CaptionStyle, Style, Word } from '../api'
import { CINEMATIC_BAR_SHARE } from './filters'

export const WIDTH = 1080
export const HEIGHT = 1920
const SIDE_MARGIN = 96
const ROOM = WIDTH - 2 * SIDE_MARGIN
const COVER_SIZE = 800
const COVER_TOP = 440
export const BAR_SHARE = CINEMATIC_BAR_SHARE

// Safe-zone geometry aligned with TikTok / Reels overlays (top 7%, bottom 20%, right 11% from 40–80%)
// plus Viryl's exact optical center (51.3% video height when full-frame).
const SAFE_TOP = 0.095
const SAFE_BOTTOM = 0.215
const SAFE_RIGHT_PAD = 124
const BAR_PAD = 0.028
const OPTICAL_CENTER_Y = 0.513
const CINEMATIC_BAR_THRESHOLD = 0.26

const HEADING = '"Inter", "Avenir Next", "Segoe UI", Roboto, sans-serif'
const FALLBACK: Record<string, string> = {
  'Arial Narrow': '"Barlow Condensed", "Arial", sans-serif',
  'Helvetica Neue': '"Inter", Helvetica, Arial, sans-serif',
  'Libre Baskerville': '"Times New Roman", serif',
  'Playfair Display': 'Georgia, "Times New Roman", serif',
  'Indie Flower': '"Marker Felt", cursive',
  'Pirata One': 'Georgia, serif',
  'Archivo Black': '"Arial Black", sans-serif',
  'Barlow Condensed': '"Arial Narrow", Impact, sans-serif',
  'Plus Jakarta Sans': '"Inter", sans-serif',
  Inter: '"Helvetica Neue", -apple-system, BlinkMacSystemFont, sans-serif',
}

type Context = CanvasRenderingContext2D
type Look = (typeof styles)[keyof typeof styles] & {
  defaultColor?: string
  defaultInvert?: boolean
  letterSpacing?: string
  lower?: boolean
  scaleY?: number
}
type Group = { words: Word[]; labels: string[]; end: number }

export type StageZones = {
  barShare: number
  safeTop: number
  safeBottom: number
  lyricMinY: number
  lyricMaxY: number
  lyricCenterY: number
  lyricRoom: number
  subtitleBottomOffset: number
  lyricPosition: 'top' | 'center' | 'bottom'
}

const ease = (from: number, to: number, share: number) => from + (to - from) * Math.max(0, Math.min(1, share))

function hexWithAlpha(color: string, alpha: number): string {
  const clean = color.trim()
  const match = clean.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!match) return color
  const hex = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1]
  const r = parseInt(hex.slice(0, 2), 16)
  const g = parseInt(hex.slice(2, 4), 16)
  const b = parseInt(hex.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

/**
 * Compute pixel-accurate vertical/horizontal safe zones for lyrics, subtitles, and hooks
 * across full-frame, subtle bars, and cinematic 16:9 letterbox bars.
 */
export function getStageZones(
  barShare: number,
  safeZone: boolean,
  subtitleUnclampedBottom = 0.07,
  lyricPosition: 'top' | 'center' | 'bottom' = 'center',
): StageZones {
  const safeTop = safeZone ? SAFE_TOP : 0.045
  const safeBottom = safeZone ? 1 - SAFE_BOTTOM : 0.93
  const minFrac = barShare > 0 ? Math.max(safeTop, barShare + BAR_PAD) : safeTop
  const maxFrac = barShare > 0 ? Math.min(safeBottom, 1 - barShare - BAR_PAD) : safeBottom
  const lyricMinY = HEIGHT * Math.min(minFrac, maxFrac)
  const lyricMaxY = HEIGHT * Math.max(minFrac, maxFrac)
  const bandH = Math.max(0, lyricMaxY - lyricMinY)
  const targetCenter =
    lyricPosition === 'top'
      ? lyricMinY + bandH * 0.16
      : lyricPosition === 'bottom'
        ? lyricMinY + bandH * 0.84
        : HEIGHT * (barShare > 0 ? 0.5 : OPTICAL_CENTER_Y)
  const lyricCenterY = Math.max(lyricMinY, Math.min(lyricMaxY, targetCenter))
  const lyricRoom = safeZone ? Math.min(ROOM, WIDTH - 2 * SAFE_RIGHT_PAD) : ROOM
  const barFloor = barShare > 0 ? barShare + 0.035 : 0
  const subtitleBottomOffset = Math.max(barFloor, safeZone ? SAFE_BOTTOM : subtitleUnclampedBottom)

  return {
    barShare,
    safeTop: HEIGHT * safeTop,
    safeBottom: HEIGHT * safeBottom,
    lyricMinY,
    lyricMaxY,
    lyricCenterY,
    lyricRoom,
    subtitleBottomOffset,
    lyricPosition,
  }
}

function getHookBand(
  barShare: number,
  isBoth: boolean,
  hookPosition: Style['hook_position'],
  zones: StageZones,
): { minY: number; maxY: number; centerY: number } {
  if (isBoth || hookPosition === 'top') {
    if (barShare >= CINEMATIC_BAR_THRESHOLD) {
      // Cinematic 16:9 bars: sit cleanly inside the top black bar, clear of TikTok top chrome & bar seam.
      const minY = zones.safeTop
      const maxY = Math.max(minY + 48, HEIGHT * (barShare - BAR_PAD))
      return { minY, maxY, centerY: (minY + maxY) / 2 }
    }
    if (barShare > 0) {
      // Subtle bars (~13.5%): never straddle or cram into the thin top bar; sit cleanly below it.
      const minY = Math.max(zones.safeTop, HEIGHT * (barShare + BAR_PAD))
      const maxY = Math.max(minY + 64, HEIGHT * 0.34)
      return { minY, maxY, centerY: (minY + maxY) / 2 }
    }
    // Full frame: clear top TikTok/Reels bar while leaving the center wide open for lyrics.
    const minY = zones.safeTop
    const maxY = Math.max(minY + 64, HEIGHT * (isBoth ? 0.34 : 0.36))
    const target = HEIGHT * (isBoth ? 0.215 : 0.21)
    return { minY, maxY, centerY: Math.max(minY, Math.min(maxY, target)) }
  }

  if (hookPosition === 'upper-mid') {
    if (barShare >= CINEMATIC_BAR_THRESHOLD) {
      // Never land on the 0.34 bar seam: sit cleanly inside the upper portion of the 16:9 viewport.
      const minY = zones.lyricMinY
      const maxY = zones.lyricMaxY
      const target = Math.min(maxY, Math.max(minY, HEIGHT * (barShare + 0.085)))
      return { minY, maxY, centerY: target }
    }
    const minY = Math.max(zones.safeTop, barShare > 0 ? HEIGHT * (barShare + BAR_PAD) : zones.safeTop)
    const maxY = Math.min(zones.safeBottom, barShare > 0 ? HEIGHT * (1 - barShare - BAR_PAD) : zones.safeBottom)
    return { minY, maxY, centerY: Math.max(minY, Math.min(maxY, HEIGHT * 0.34)) }
  }

  // `center`
  return {
    minY: zones.lyricMinY,
    maxY: zones.lyricMaxY,
    centerY: zones.lyricCenterY,
  }
}

/** Resolve legacy caption style IDs cleanly to the current 13 styles. */
export function resolveLook(name: string): CaptionStyle {
  if (name in styles) return name as CaptionStyle
  const legacy: Record<string, CaptionStyle> = {
    minimal: 'simple',
    karaoke: 'tiktok',
    neon: 'glitch',
    label: 'subtitle',
    poster: 'bold',
    film: 'elegant',
    marker: 'handwritten',
    signal: 'glitch',
    wire: 'hollow',
    typed: 'simple',
  }
  return legacy[name] ?? 'blur'
}

/** Split words into short caption phrases, breaking at pauses and sentences. */
export function groupWords(words: Word[], look: Pick<Look, 'size' | 'char' | 'maxWords' | 'effect'>): Word[][] {
  if (look.effect === 'single' || look.effect === 'blur' || look.effect === 'ink' || look.effect === 'hollow') {
    return words.map((w) => [w])
  }
  const maxChars = look.effect === 'block' ? 28 : ROOM / (look.size * look.char)
  const groups: Word[][] = []
  for (const word of words) {
    const group = groups.at(-1)
    const last = group?.at(-1)
    if (
      group &&
      last &&
      !word.break_before &&
      group.length < look.maxWords &&
      [...group, word].map((w) => w.word).join(' ').length <= maxChars &&
      word.start - last.end < 0.7 &&
      !/[.!?]$/.test(last.word)
    ) {
      group.push(word)
    } else {
      groups.push([word])
    }
  }
  return groups
}

function formatLabel(raw: string, look: Look) {
  let label = raw.replace(/[.,;:]+$/, '') || raw
  if (look.upper) label = label.toUpperCase()
  else if (look.lower) label = label.toLowerCase()
  return label
}

function setLookFont(ctx: Context, look: Look, size: number) {
  const family = `"${look.cssFont}", ${FALLBACK[look.cssFont] ?? HEADING}`
  ctx.font = `${look.italic ? 'italic ' : ''}${look.weight} ${size}px ${family}`
  if ('letterSpacing' in ctx) {
    ;(ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = look.letterSpacing ?? '0px'
  }
}

/** Break text into balanced lines fitting inside `width`. */
function wrap(ctx: Context, text: string, width: number): string[] {
  const fill = (limit: number) =>
    text
      .trim()
      .split(/\s*\n\s*/)
      .flatMap((paragraph) => {
        const lines: string[] = []
        for (const word of paragraph.split(/\s+/)) {
          const longer = lines.length ? `${lines.at(-1)} ${word}` : word
          if (lines.length && ctx.measureText(longer).width <= limit) lines[lines.length - 1] = longer
          else lines.push(word)
        }
        return lines
      })
  const lines = fill(width).length
  let low = 0
  let high = width
  while (high - low > 4) {
    const middle = (low + high) / 2
    if (fill(middle).length > lines) low = middle
    else high = middle
  }
  return fill(high)
}

function drawGlowingText(ctx: Context, text: string, x: number, y: number, color: string, boost = 1, invert = false) {
  if (invert) {
    // Difference blend mode cancels overlapping multi-pass fills — keep a single crisp glyph.
    ctx.shadowBlur = 0
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
    return
  }
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 0
  ctx.fillStyle = color

  // Pass 1: wide atmospheric bloom
  ctx.shadowColor = hexWithAlpha(color, 0.5)
  ctx.shadowBlur = 52 * boost
  ctx.fillText(text, x, y)

  // Pass 2: soft mid luminous halo
  ctx.shadowColor = hexWithAlpha(color, 0.8)
  ctx.shadowBlur = 24 * boost
  ctx.fillText(text, x, y)

  // Pass 3: tight optical edge glow (matches Viryl POGO halation without blurring the core)
  ctx.shadowColor = color
  ctx.shadowBlur = 10 * boost
  ctx.fillText(text, x, y)

  // Pass 4: tack-sharp core fill
  ctx.shadowBlur = 0
  ctx.shadowColor = 'transparent'
  ctx.fillText(text, x, y)
}

function drawHookText(
  ctx: Context,
  text: string,
  size: number,
  band: { minY: number; maxY: number; centerY: number },
  maxWidth: number,
  look: Look,
  color: string,
  simpleStyle: boolean,
  invert: boolean,
) {
  const useLook: Look = simpleStyle ? (styles.simple as Look) : look
  const formatted = useLook.upper ? text.toUpperCase() : useLook.lower ? text.toLowerCase() : text
  const availableH = Math.max(48, band.maxY - band.minY)
  ctx.save()

  let fontSize = size
  let lines: string[] = []
  let lineH = fontSize * 1.24
  let totalH = lineH

  // Fit both horizontally inside `maxWidth` and vertically inside `[minY, maxY]`.
  for (let pass = 0; pass < 4; pass++) {
    setLookFont(ctx, useLook, fontSize)
    const words = formatted.trim().split(/\s+/)
    const longest = Math.max(...words.map((w) => ctx.measureText(w).width), 1)
    if (longest > maxWidth) {
      fontSize = Math.max(22, (fontSize * maxWidth) / longest)
      setLookFont(ctx, useLook, fontSize)
    }
    lines = wrap(ctx, formatted, maxWidth)
    lineH = fontSize * 1.22
    totalH = lines.length * lineH
    if (totalH <= availableH || fontSize <= 22) break
    fontSize = Math.max(22, fontSize * (availableH / totalH) * 0.96)
  }

  const clampedCenter = Math.max(
    band.minY + totalH / 2,
    Math.min(band.maxY - totalH / 2, band.centerY),
  )

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.miterLimit = 2

  const startY = clampedCenter - totalH / 2 + lineH / 2
  lines.forEach((line, i) => {
    const y = startY + i * lineH
    if (useLook.outline && useLook.effect === 'hollow') {
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(2, useLook.outline * 0.8)
      ctx.strokeText(line, WIDTH / 2, y)
    } else if (useLook.outline) {
      ctx.strokeStyle = '#000000'
      ctx.lineWidth = useLook.outline * 2
      ctx.strokeText(line, WIDTH / 2, y)
      ctx.fillStyle = color
      ctx.fillText(line, WIDTH / 2, y)
    } else if (useLook.effect === 'blur') {
      drawGlowingText(ctx, line, WIDTH / 2, y, color, 0.85, invert)
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.82)'
      ctx.shadowBlur = 22
      ctx.shadowOffsetY = 3
      ctx.fillStyle = color
      ctx.fillText(line, WIDTH / 2, y)
    }
  })
  ctx.restore()
}

type Options = {
  words: Word[]
  hook: string
  look: CaptionStyle
  style: Style
  ending: number | null
  /** Optional per-variation overrides */
  color?: string
  invert?: boolean
  bars?: boolean
  barShare?: number
  show?: Style['show']
  lyricScale?: number
}

/** Returns a function that draws hook + lyrics + ending card for one moment `t` (seconds). */
export function captionPainter(opts: Options) {
  const lookName = resolveLook(opts.look)
  const look = styles[lookName] as Look
  const { style, ending } = opts
  const show = opts.show ?? style.show
  const bars = opts.bars ?? style.bars
  const barShare = opts.barShare ?? (bars ? BAR_SHARE : 0)
  const safeZone = style.safe_zone ?? true
  const invert = opts.invert ?? style.invert ?? false
  const textColor = invert ? '#ffffff' : (opts.color ?? style.text_color ?? '#ffffff')
  const scale = Math.max(0.65, Math.min(1.45, opts.lyricScale ?? style.lyric_scale ?? 1))
  const last = ending ?? Infinity
  const zones = getStageZones(barShare, safeZone, look.bottom[1], style.lyric_position ?? 'center')

  const shown =
    show === 'both' || show === 'lyrics'
      ? opts.words.filter((w) => w.start < last - 0.05).map((w) => ({ ...w, end: Math.min(w.end, last) }))
      : []
  const grouped = groupWords(shown, look)
  const groups: Group[] = grouped.map((group, g) => ({
    words: group,
    labels: group.map((w) => formatLabel(w.word, look)),
    end: Math.min(group.at(-1)!.end + 0.45, grouped[g + 1]?.[0].start ?? Infinity, last),
  }))

  const hasHook = (show === 'both' || show === 'hook') && Boolean(opts.hook.trim())
  const isBoth = show === 'both' && hasHook
  const hookBand = getHookBand(barShare, isBoth, style.hook_position, zones)
  const hookInBlackBar = barShare >= CINEMATIC_BAR_THRESHOLD && (isBoth || style.hook_position === 'top')
  const hookMaxWidth = hookBand.minY >= HEIGHT * 0.36 ? zones.lyricRoom : WIDTH * 0.82
  const useSubtleShadow = Boolean(style.text_shadow) && !invert
  const shadowAmount = Math.max(0, Math.min(1, style.text_shadow_amount ?? 0.35))
  let shadowCanvas: HTMLCanvasElement | OffscreenCanvas | null = null
  let shadowCtx: Context | null = null
  const getShadowCtx = (): Context | null => {
    if (!useSubtleShadow) return null
    if (!shadowCanvas) {
      shadowCanvas =
        typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(WIDTH, HEIGHT)
          : Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT })
      shadowCtx = shadowCanvas.getContext('2d') as Context | null
    }
    if (shadowCtx) shadowCtx.clearRect(0, 0, WIDTH, HEIGHT)
    return shadowCtx
  }

  return (ctx: Context, t: number) => {
    if (ending !== null && t >= ending) {
      if (style.ending_text.trim()) {
        const endBand = {
          minY: COVER_TOP + COVER_SIZE + 36,
          maxY: Math.max(COVER_TOP + COVER_SIZE + 120, zones.safeBottom),
          centerY: Math.min(zones.safeBottom - 44, COVER_TOP + COVER_SIZE + 96),
        }
        drawHookText(ctx, style.ending_text, 64, endBand, zones.lyricRoom, styles.simple as Look, '#ffffff', true, false)
      }
      return
    }

    const renderTextLayer = (target: Context) => {
      // Draw lyrics group (composited AFTER the video filter pass so text stays tack-sharp)
      const group = groups.find((g) => t >= g.words[0].start && t < g.end)
      if (group) {
        target.save()
        if (invert) target.globalCompositeOperation = 'difference'
        drawGroup(target, group, look, textColor, zones, scale, invert, t)
        target.restore()
      }

      // Draw hook (optionally hides after `style.hook_duration` seconds with a smooth fade-out)
      const hookDuration = style.hook_duration && style.hook_duration > 0 ? style.hook_duration : Infinity
      if (hasHook && t < hookDuration) {
        target.save()
        const hookFade = Number.isFinite(hookDuration) ? ease(0, 1, (hookDuration - t) / 0.25) : 1
        target.globalAlpha = hookFade
        if (isBoth) {
          drawHookText(
            target,
            opts.hook.trim(),
            Math.round(style.hook_size * 0.72),
            hookBand,
            hookMaxWidth,
            look,
            '#ffffff',
            true,
            false,
          )
        } else {
          const useInvert = invert && !hookInBlackBar
          if (useInvert) target.globalCompositeOperation = 'difference'
          drawHookText(
            target,
            opts.hook.trim(),
            Math.round(style.hook_size * 0.9),
            hookBand,
            hookMaxWidth,
            look,
            hookInBlackBar ? '#ffffff' : textColor,
            false,
            useInvert,
          )
        }
        target.restore()
      }
    }

    const layerCtx = getShadowCtx()
    if (layerCtx && shadowCanvas) {
      renderTextLayer(layerCtx)
      ctx.save()
      const alpha = (0.16 + shadowAmount * 0.42).toFixed(3)
      ctx.shadowColor = `rgba(0,0,0,${alpha})`
      ctx.shadowBlur = 6 + shadowAmount * 22
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = 2 + shadowAmount * 6
      ctx.drawImage(shadowCanvas as CanvasImageSource, 0, 0)
      ctx.restore()
    } else {
      renderTextLayer(ctx)
    }
  }
}

function drawGroup(
  ctx: Context,
  group: Group,
  look: Look,
  color: string,
  zones: StageZones,
  scaleFactor: number,
  invert: boolean,
  t: number,
) {
  const { labels, words } = group
  const { effect, outline } = look
  const now = Math.max(0, words.findLastIndex((w) => t >= w.start))
  const since = Math.max(0, t - words[now].start)
  const fullText = labels.join(' ')
  const baseSize = look.size * scaleFactor
  const { lyricRoom, lyricCenterY, lyricMinY, lyricMaxY, barShare, subtitleBottomOffset } = zones
  const availH = Math.max(80, lyricMaxY - lyricMinY)

  ctx.lineJoin = 'round'
  ctx.miterLimit = 2
  ctx.textBaseline = 'middle'

  const dropShadow = (blur = 28) => {
    ctx.shadowColor = 'rgba(0,0,0,0.82)'
    ctx.shadowBlur = blur
    ctx.shadowOffsetY = 4
  }

  // Fit a single string cleanly inside `lyricRoom` (and optional vertical cap)
  const fitSize = (text: string, startSize: number, maxW = lyricRoom, maxH = availH) => {
    let sz = startSize
    setLookFont(ctx, look, sz)
    const w = ctx.measureText(text).width
    if (w > maxW) sz = Math.max(24, (sz * maxW) / Math.max(1, w))
    const visualH = sz * (look.scaleY ?? 1) * 1.15
    if (visualH > maxH) sz = Math.max(24, sz * (maxH / visualH))
    setLookFont(ctx, look, sz)
    return sz
  }

  // 1. SINGLE / BLUR (Viryl POGO glow!) / INK / HOLLOW
  if (effect === 'single' || effect === 'blur' || effect === 'ink' || effect === 'hollow') {
    const word = effect === 'blur' || effect === 'hollow' ? labels[now].replace(/,/g, '') : labels[now]
    const fitted = fitSize(word, baseSize, lyricRoom, availH * 0.88)
    ctx.textAlign = 'center'

    if (effect === 'blur') {
      // Exact Viryl `POGO` style: crisp bold geometric sans + soft luminous outer glow/bloom,
      // subtle focus-scale settle and halo flare on word onset.
      const enter = ease(0, 1, since / 0.14)
      const pop = 1 + (1 - enter) * 0.045
      const glowBoost = (fitted / 188) * (1 + (1 - enter) * 0.35)
      ctx.globalAlpha = ease(0.68, 1, since / 0.07)
      ctx.translate(WIDTH / 2, lyricCenterY)
      ctx.scale(pop, pop * (look.scaleY ?? 1))
      drawGlowingText(ctx, word, 0, 0, color, Math.max(0.45, glowBoost), invert)
      return
    }

    const popScale =
      effect === 'ink'
        ? ease(1.14, 1, since / 0.16)
        : effect === 'single'
          ? ease(1.06, 1, since / 0.09)
          : ease(1.04, 1, since / 0.1)
    ctx.translate(WIDTH / 2, lyricCenterY)
    ctx.scale(popScale, popScale * (look.scaleY ?? 1))

    if (effect === 'hollow') {
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(3, outline * 1.1)
      ctx.strokeText(word, 0, 0)
      return
    }
    if (effect === 'ink') {
      if (invert) {
        ctx.fillStyle = color
        ctx.fillText(word, 0, 0)
        return
      }
      ctx.filter = 'blur(1.2px) contrast(1.15)'
      ctx.fillStyle = color
      ctx.fillText(word, 0, 0)
      ctx.filter = 'none'
      ctx.fillText(word, 0, 0)
      return
    }
    ctx.globalAlpha = ease(0.7, 1, since / 0.07)
    dropShadow(28)
    ctx.fillStyle = color
    ctx.fillText(word, 0, 0)
    return
  }

  // 2. BLOCK (brat — justified multi-row lowercase, clamped inside cinema bars & safe zone)
  if (effect === 'block') {
    const rows: string[][] = []
    for (let i = 0; i < labels.length; i += 3) rows.push(labels.slice(i, i + 3))
    let sz = baseSize * (barShare > 0 && labels.length >= 6 ? 0.76 : 1)
    const maxBlockH = availH * 0.92
    if (rows.length * sz * 1.18 > maxBlockH) {
      sz = Math.max(34, (maxBlockH / rows.length / 1.18))
    }
    setLookFont(ctx, look, sz)
    if (!invert) ctx.filter = 'blur(0.8px) contrast(1.14) saturate(1.08)'
    const boxW = Math.min(WIDTH * 0.68, lyricRoom)
    const lineH = sz * 1.18
    const startY = lyricCenterY - ((rows.length - 1) * lineH) / 2
    ctx.textAlign = 'left'
    ctx.fillStyle = color

    let idx = 0
    rows.forEach((row, r) => {
      const y = startY + r * lineH
      ctx.save()
      ctx.translate(WIDTH / 2, y)
      ctx.scale(1, look.scaleY ?? 0.95)
      if (row.length === 1) {
        if (idx <= now) {
          ctx.textAlign = 'center'
          ctx.fillText(row[0], 0, 0)
        }
        idx++
      } else {
        const widths = row.map((w) => ctx.measureText(w).width)
        const totalW = widths.reduce((a, b) => a + b, 0)
        const gap = Math.max(16, (boxW - totalW) / (row.length - 1))
        const rowW = totalW + gap * (row.length - 1)
        const scaleX = rowW > lyricRoom ? lyricRoom / rowW : 1
        ctx.scale(scaleX, 1)
        let x = -rowW / 2
        row.forEach((w, k) => {
          if (idx <= now) ctx.fillText(w, x, 0)
          x += widths[k] + gap
          idx++
        })
      }
      ctx.restore()
    })
    return
  }

  // 3. SUBTITLE (yellow lowercase with thick black stroke, clears both bottom bar & TikTok 20% UI)
  if (effect === 'subtitle') {
    const fitted = fitSize(fullText, baseSize, lyricRoom, availH)
    const lineH = fitted * 1.18
    const lines = ctx.measureText(fullText).width > lyricRoom ? wrap(ctx, fullText, lyricRoom) : [fullText]
    ctx.textAlign = 'center'
    const bottomEdgeY = HEIGHT * (1 - subtitleBottomOffset)
    const startY =
      zones.lyricPosition === 'top'
        ? lyricMinY + lineH * 0.65
        : zones.lyricPosition === 'center'
          ? Math.max(lyricMinY + lineH / 2, lyricCenterY - ((lines.length - 1) * lineH) / 2)
          : Math.max(lyricMinY + lineH / 2, bottomEdgeY - (lines.length - 0.5) * lineH)
    ctx.strokeStyle = '#000000'
    ctx.lineWidth = Math.max(8, outline * 2)
    lines.forEach((line, i) => {
      const y = startY + i * lineH
      if (!invert) dropShadow(16)
      ctx.strokeText(line, WIDTH / 2, y)
      ctx.shadowBlur = 0
      ctx.shadowOffsetY = 0
      ctx.fillStyle = color
      ctx.fillText(line, WIDTH / 2, y)
    })
    return
  }

  // 4. FLASH (GLITCH — glowing horizontal smear reveal with brief RGB split flash)
  if (effect === 'flash') {
    const sung = labels.slice(0, now + 1)
    fitSize(fullText, baseSize, lyricRoom, availH)
    const gap = ctx.measureText(' ').width
    const totalW = sung.reduce((s, w, i) => s + ctx.measureText(w).width + (i ? gap : 0), 0)
    let x = WIDTH / 2 - totalW / 2
    ctx.textAlign = 'left'
    sung.forEach((w, i) => {
      const ww = ctx.measureText(w).width
      const smear = i === now ? ease(2.1, 1, since / 0.11) : 1
      ctx.save()
      ctx.translate(x + ww / 2, lyricCenterY)
      ctx.scale(smear, 1)
      if (i === now) ctx.globalAlpha = ease(0.45, 1, since / 0.11)
      if (i === now && since < 0.09 && !invert) {
        const split = ease(12, 0, since / 0.09)
        ctx.fillStyle = 'rgba(255, 56, 96, 0.72)'
        ctx.fillText(w, -ww / 2 - split, 0)
        ctx.fillStyle = 'rgba(64, 224, 255, 0.72)'
        ctx.fillText(w, -ww / 2 + split, 0)
      }
      if (!invert) {
        ctx.shadowColor = color
        ctx.shadowBlur = 28
      }
      ctx.fillStyle = color
      ctx.fillText(w, -ww / 2, 0)
      if (!invert) {
        ctx.shadowBlur = 0
        ctx.fillText(w, -ww / 2, 0)
      }
      ctx.restore()
      x += ww + gap
    })
    return
  }

  // 5. SCRIPT (Handwritten — tilted words wiped on left-to-right)
  if (effect === 'script') {
    const sung = labels.slice(0, now + 1)
    fitSize(fullText, baseSize, lyricRoom, availH)
    const gap = ctx.measureText(' ').width
    const totalW = sung.reduce((s, w, i) => s + ctx.measureText(w).width + (i ? gap : 0), 0)
    let x = WIDTH / 2 - totalW / 2
    ctx.textAlign = 'left'
    if (!invert) dropShadow(22)
    ctx.fillStyle = color
    sung.forEach((w, i) => {
      const ww = ctx.measureText(w).width
      const angle = (((i * 37) % 7) - 3) * (Math.PI / 180)
      const reveal = i === now ? ease(0, 1, since / 0.35) : 1
      ctx.save()
      ctx.translate(x + ww / 2, lyricCenterY)
      ctx.rotate(angle)
      ctx.beginPath()
      ctx.rect(-ww / 2 - 12, -baseSize, (ww + 24) * reveal, baseSize * 2)
      ctx.clip()
      ctx.fillText(w, -ww / 2, 0)
      ctx.restore()
      x += ww + gap
    })
    return
  }

  // 6. SPREAD (Cursive — justified italic words unblurring smoothly into focus)
  if (effect === 'spread') {
    fitSize(fullText, baseSize, lyricRoom, availH)
    const boxW = Math.min(lyricRoom, WIDTH * 0.84)
    const widths = labels.map((w) => ctx.measureText(w).width)
    const totalW = widths.reduce((a, b) => a + b, 0)
    const gap = labels.length > 1 ? Math.max(18, (boxW - totalW) / (labels.length - 1)) : 0
    const spanW = totalW + gap * Math.max(0, labels.length - 1)
    let x = WIDTH / 2 - spanW / 2
    ctx.textAlign = 'left'
    if (!invert) dropShadow(20)
    ctx.fillStyle = color
    labels.forEach((w, i) => {
      if (i <= now) {
        const p = i === now ? ease(0, 1, since / 0.36) : 1
        ctx.save()
        ctx.globalAlpha = p
        const blur = (1 - p) * 14
        if (!invert) ctx.filter = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : 'none'
        ctx.fillText(w, x, lyricCenterY)
        ctx.restore()
      }
      x += widths[i] + gap
    })
    return
  }

  // 7. POSTER (Elegant — tall condensed serif revealing word by word)
  if (effect === 'poster') {
    fitSize(fullText, baseSize, lyricRoom, availH)
    const sung = labels.slice(0, now + 1).join(' ')
    ctx.textAlign = 'center'
    ctx.globalAlpha = 0.96
    ctx.translate(WIDTH / 2, lyricCenterY)
    ctx.scale(1, look.scaleY ?? 1.18)
    ctx.fillStyle = color
    ctx.fillText(sung, 0, 0)
    return
  }

  // 8. BURST (Edgy — 2-word gothic glow bursts with wavy letters)
  if (effect === 'burst') {
    const startIdx = Math.floor(now / 2) * 2
    const chunk = labels.slice(startIdx, now + 1)
    const widest = chunk.reduce((best, word) => (word.length > best.length ? word : best), chunk[0] ?? '')
    const fitted = fitSize(widest, baseSize, lyricRoom, (availH * 0.88) / Math.max(1, chunk.length))
    ctx.textAlign = 'center'
    if (!invert) {
      ctx.shadowColor = color
      ctx.shadowBlur = 28
    }
    ctx.fillStyle = color
    const lineH = fitted * 1.08
    const startY = lyricCenterY - ((chunk.length - 1) * lineH) / 2
    chunk.forEach((word, rowIdx) => {
      const chars = [...word]
      const widths = chars.map((ch) => ctx.measureText(ch).width)
      const totalW = widths.reduce((a, b) => a + b, 0)
      let x = WIDTH / 2 - totalW / 2
      chars.forEach((ch, ci) => {
        const wave = Math.sin(t * 4.8 + (ci + rowIdx * 3) * 0.65) * 8
        ctx.fillText(ch, x + widths[ci] / 2, startY + rowIdx * lineH + wave)
        x += widths[ci]
      })
    })
    return
  }

  // 9. LINE (Simple & TikTok — crisp centered line fade-scale-lift)
  const enter = ease(0, 1, (t - words[0].start) / 0.14)
  const scalePop = outline ? ease(0.92, 1, enter) : ease(0.97, 1, enter)
  const yLift = ease(10, 0, enter)
  ctx.globalAlpha = enter
  fitSize(fullText, baseSize, lyricRoom, availH)
  ctx.textAlign = 'center'
  ctx.translate(WIDTH / 2, lyricCenterY + yLift)
  ctx.scale(scalePop, scalePop)
  if (outline) {
    ctx.strokeStyle = '#000000'
    ctx.lineWidth = outline * 2
    ctx.strokeText(fullText, 0, 0)
    ctx.fillStyle = color
    ctx.fillText(fullText, 0, 0)
  } else {
    if (!invert) dropShadow(26)
    ctx.fillStyle = color
    ctx.fillText(fullText, 0, 0)
  }
}

/** Full-frame ending card: the cover art over a dark, blurred copy of itself. */
export function makeEndingCard(cover: ImageBitmap): HTMLCanvasElement {
  const fit = (ctx: Context, w: number, h: number, cx: number, cy: number, pick: typeof Math.max) => {
    const scale = pick(w / cover.width, h / cover.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(cover, cx - (cover.width * scale) / 2, cy - (cover.height * scale) / 2, cover.width * scale, cover.height * scale)
  }
  const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h })
  let back = canvas(WIDTH / 4, HEIGHT / 4)
  fit(back.getContext('2d')!, back.width, back.height, back.width / 2, back.height / 2, Math.max)
  const resize = (w: number, h: number) => {
    const next = canvas(w, h)
    const ctx = next.getContext('2d')!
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
