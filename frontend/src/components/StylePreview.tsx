import { useEffect, useState } from 'react'
import { listClips, thumbUrl, type Style } from '../api'

/** Convert pixels in the 1080-wide video to this preview's size. */
const px = (pixels: number) => `${(pixels / 1080) * 100}cqw`

const HOOK_TOP = { top: '13%', 'upper-mid': '27%', center: '43%' }

// `bottom` is the distance from the bottom of the frame, with and without the safe zone.
const CAPTIONS = {
  bold: { size: 92, weight: 800, bottom: ['32%', '16%'], words: ['YOUR', 'LYRICS', 'HERE'] },
  minimal: { size: 60, weight: 500, bottom: ['32%', '16%'], words: ['your', 'lyrics', 'here'] },
  karaoke: { size: 64, weight: 700, bottom: ['25%', '8%'], words: ['Your', 'lyrics', 'fill', 'as', 'sung'] },
}
const ACTIVE_WORD = 1

export default function StylePreview({ style, bpm }: { style: Style; bpm: number }) {
  const [thumb, setThumb] = useState<string | null>(null)
  const caption = CAPTIONS[style.caption_style]
  const shadow = `0 ${px(4)} ${px(14)} rgb(0 0 0 / 0.8)`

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
    const lit = style.caption_style === 'karaoke' ? word <= ACTIVE_WORD : word === ACTIVE_WORD
    return lit ? style.accent : '#ffffff'
  }

  return (
    <figure className="flex h-full max-h-[720px] flex-col items-center gap-2">
      <div
        className="@container relative aspect-[9/16] min-h-0 flex-1 overflow-hidden rounded-xl border border-line bg-zinc-700 text-center leading-tight text-white"
        style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif' }}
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
        {style.hook_text.trim() && (
          <p
            className="absolute inset-x-[11%] font-bold break-words whitespace-pre-wrap"
            style={{ top: HOOK_TOP[style.hook_position], fontSize: px(style.hook_size), textShadow: shadow }}
          >
            {style.hook_text.trim()}
          </p>
        )}
        <p
          className="absolute inset-x-[11%]"
          style={{
            bottom: caption.bottom[style.safe_zone ? 0 : 1],
            fontSize: px(caption.size),
            fontWeight: caption.weight,
            textShadow: shadow,
          }}
        >
          {caption.words.map((word, i) => (
            <span key={word} style={{ color: colorOf(i) }}>
              {word}{' '}
            </span>
          ))}
        </p>
      </div>
      <figcaption className="text-xs text-zinc-400">Style preview with sample captions</figcaption>
    </figure>
  )
}
