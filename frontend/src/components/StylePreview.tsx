import { useEffect, useState, type CSSProperties } from 'react'
import captions from '../captions.json'
import { listClips, thumbUrl, type CaptionStyle, type Style } from '../api'

/** Convert pixels in the 1080-wide video to this preview's size. */
const px = (pixels: number) => `${(pixels / 1080) * 100}cqw`

const HOOK_TOP = { top: '13%', 'upper-mid': '27%', center: '43%' }

const GRAIN = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9"/><feColorMatrix type="saturate" values="0"/></filter><rect width="200" height="200" filter="url(#n)"/></svg>',
)}")`

const ACTIVE_WORD = 1
const HOOK_LINE_HEIGHT = 1.366 // Avenir Next's own, which the renderer uses

/** Black or white, whichever reads better on the color. Matches engine.py. */
function contrast(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return 0.3 * r + 0.59 * g + 0.11 * b > 140 ? '#000000' : '#ffffff'
}

const opposite = (hex: string) =>
  `#${(0xffffff - parseInt(hex.slice(1), 16)).toString(16).padStart(6, '0')}`

/** The caption line, drawn as close to the finished video as CSS allows. */
function lineLook(effect: string, outline: number, shadow: number, accent: string): CSSProperties {
  if (effect === 'glow' || effect === 'stroke' || effect === 'box') return {}
  if (effect === 'split')
    return { textShadow: `${px(-7)} 0 ${accent}, ${px(7)} 0 ${opposite(accent)}` }
  if (effect === 'single') return { textShadow: `${px(shadow)} ${px(shadow)} ${accent}` }
  return {
    WebkitTextStroke: `${px(outline * 2)} black`,
    paintOrder: 'stroke fill',
    transform: effect === 'tilt' ? 'rotate(-3deg)' : undefined,
  }
}

function wordLook(effect: string, outline: number, i: number, text: string, accent: string): CSSProperties {
  const current = i === ACTIVE_WORD
  const unsung = i > ACTIVE_WORD
  switch (effect) {
    case 'fill':
      return { color: unsung ? text : accent }
    case 'phrase':
    case 'single':
      return { color: text }
    case 'type':
      return { color: text, visibility: unsung ? 'hidden' : undefined }
    case 'split':
      return { color: text, visibility: unsung ? 'hidden' : undefined }
    case 'glow':
      return { color: text, opacity: current ? 1 : 0.6, textShadow: `0 0 ${px(14)} ${accent}, 0 0 ${px(26)} ${accent}` }
    case 'box':
      return {
        color: contrast(accent),
        background: accent,
        boxShadow: `0 0 0 ${px(outline)} ${accent}`,
        visibility: unsung ? 'hidden' : undefined,
      }
    case 'stroke':
      return {
        color: current ? accent : 'transparent',
        WebkitTextStroke: `${px(outline)} ${current ? accent : text}`,
      }
    case 'reveal':
    case 'tilt':
      return { color: current ? accent : text, visibility: unsung ? 'hidden' : undefined }
    default:
      return { color: current ? accent : text }
  }
}

type Props = { style: Style; look: CaptionStyle; hook: string; bpm: number }

export default function StylePreview({ style, look, hook, bpm }: Props) {
  const [thumb, setThumb] = useState<string | null>(null)
  const caption = captions[look]

  useEffect(() => {
    let current = true
    listClips().then(
      (clips) => current && clips[0] && setThumb(thumbUrl(clips[0].id)),
      () => {}, // the preview still works on a plain background
    )
    return () => {
      current = false
    }
  }, [])

  return (
    <figure className="flex h-full max-h-[720px] flex-col items-center gap-2">
      <div
        className="@container relative aspect-[9/16] min-h-0 flex-1 overflow-hidden rounded-xl border border-line bg-zinc-700 text-center text-white"
        style={{ lineHeight: HOOK_LINE_HEIGHT }}
      >
        {thumb && (
          <img
            src={thumb}
            alt=""
            className="absolute inset-0 size-full object-cover motion-reduce:!animate-none"
            style={style.beat_zoom ? { animation: `beat-zoom ${240 / bpm}s ease-out infinite` } : undefined}
          />
        )}
        <div className="absolute inset-0 bg-black" style={{ opacity: style.dark_overlay / 100 }} />
        {style.vignette && (
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgb(0_0_0/0.65))]" />
        )}
        {style.grain > 0 && (
          <div className="absolute inset-0 mix-blend-overlay" style={{ background: GRAIN, opacity: style.grain / 100 }} />
        )}
        {style.bars && (
          <>
            <div className="absolute inset-x-0 top-0 h-[11%] bg-black" />
            <div className="absolute inset-x-0 bottom-0 h-[11%] bg-black" />
          </>
        )}
        {(style.show === 'both' || style.show === 'hook') && hook.trim() && (
          <p
            className="absolute inset-x-[11%] font-bold text-balance break-words whitespace-pre-wrap text-black"
            style={{
              top: HOOK_TOP[style.hook_position],
              fontFamily: '"Avenir Next", sans-serif',
              fontSize: px(style.hook_size),
            }}
          >
            <span className="bg-white box-decoration-clone" style={{ padding: `0 ${px(14)}` }}>
              {hook.trim()}
            </span>
          </p>
        )}
        {(style.show === 'both' || style.show === 'lyrics') && <p
          className="absolute inset-x-0 whitespace-nowrap"
          style={{
            bottom: `${caption.bottom[style.safe_zone ? 0 : 1] * 100}%`,
            fontSize: px(caption.size),
            lineHeight: caption.lineHeight,
            fontFamily: `"${caption.cssFont}", sans-serif`,
            fontWeight: caption.weight,
            fontStyle: caption.italic ? 'italic' : undefined,
            fontStretch: look === 'poster' ? 'condensed' : undefined,
            textTransform: caption.upper ? 'uppercase' : undefined,
            ...lineLook(caption.effect, caption.outline, caption.shadow, style.accent),
          }}
        >
          {caption.sample.map((word, i) => (
            <span key={word} style={wordLook(caption.effect, caption.outline, i, style.text_color, style.accent)}>
              {word}{' '}
            </span>
          ))}
        </p>}
      </div>
      <figcaption className="text-xs text-zinc-400">Style preview with sample captions</figcaption>
    </figure>
  )
}
