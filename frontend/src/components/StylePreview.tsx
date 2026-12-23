import { useEffect, useState } from 'react'
import { listClips, thumbUrl, type CaptionStyle, type Style } from '../api'

/** Convert pixels in the 1080-wide video to this preview's size. */
const px = (pixels: number) => `${(pixels / 1080) * 100}cqw`

const HOOK_TOP = { top: '13%', 'upper-mid': '27%', center: '43%' }

// Keep in step with CAPTION_STYLES in backend/engine.py.
// `bottom` is the distance from the bottom of the frame, with and without the safe zone.
const CAPTIONS = {
  bold: { font: '"Avenir Next Condensed"', size: 118, weight: 900, outline: 7, bottom: ['32%', '16%'], words: ['THIS', 'IS', 'IT'] },
  minimal: { font: '"Avenir Next"', size: 72, weight: 600, outline: 2, bottom: ['32%', '16%'], words: ['words', 'appear', 'as', 'sung'] },
  karaoke: { font: '"Avenir Next"', size: 64, weight: 700, outline: 4, bottom: ['25%', '8%'], words: ['Your', 'lyrics', 'fill', 'as', 'sung'] },
}
const ACTIVE_WORD = 1
const LINE_HEIGHT = 1.366 // matches how the renderer spaces Avenir Next

type Props = { style: Style; look: CaptionStyle; hook: string; bpm: number }

export default function StylePreview({ style, look, hook, bpm }: Props) {
  const [thumb, setThumb] = useState<string | null>(null)
  const caption = CAPTIONS[look]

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

  const colorOf = (word: number) => {
    const lit = look === 'karaoke' ? word <= ACTIVE_WORD : word === ACTIVE_WORD
    return lit ? style.accent : style.text_color
  }

  return (
    <figure className="flex h-full max-h-[720px] flex-col items-center gap-2">
      <div
        className="@container relative aspect-[9/16] min-h-0 flex-1 overflow-hidden rounded-xl border border-line bg-zinc-700 text-center text-white"
        style={{ lineHeight: LINE_HEIGHT }}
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
            bottom: caption.bottom[style.safe_zone ? 0 : 1],
            fontSize: px(caption.size),
            fontFamily: `${caption.font}, sans-serif`,
            fontWeight: caption.weight,
            WebkitTextStroke: `${px(caption.outline * 2)} black`,
            paintOrder: 'stroke fill',
          }}
        >
          {caption.words.map((word, i) => (
            <span
              key={word}
              style={{
                color: colorOf(i),
                visibility: look === 'minimal' && i > ACTIVE_WORD ? 'hidden' : undefined,
              }}
            >
              {word}{' '}
            </span>
          ))}
        </p>}
      </div>
      <figcaption className="text-xs text-zinc-400">Style preview with sample captions</figcaption>
    </figure>
  )
}
