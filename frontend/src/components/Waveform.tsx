import { useEffect, useRef } from 'react'
import WaveSurfer from 'wavesurfer.js'
import RegionsPlugin, { type Region } from 'wavesurfer.js/dist/plugins/regions.esm.js'
import type { Edge, Trim } from '../trim'

type Props = {
  buffer: AudioBuffer
  trim: Trim
  playing: boolean
  position: () => number
  /** `edge` is undefined when the whole region was dragged. */
  onChange: (trim: Trim, edge?: Edge) => void
}

export default function Waveform({ buffer, trim, playing, position, onChange }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const playhead = useRef<HTMLDivElement>(null)
  const region = useRef<Region | null>(null)
  const latest = useRef({ trim, onChange })
  latest.current = { trim, onChange }

  useEffect(() => {
    const regions = RegionsPlugin.create()
    const wave = WaveSurfer.create({
      container: container.current!,
      height: 88,
      waveColor: '#71717a',
      progressColor: '#71717a',
      cursorWidth: 0,
      interact: false,
      normalize: true,
      barWidth: 2,
      barGap: 1,
      peaks: [buffer.getChannelData(0)],
      duration: buffer.duration,
      plugins: [regions],
    })
    wave.on('ready', () => {
      region.current = regions.addRegion({
        ...latest.current.trim,
        color: 'rgba(255, 122, 89, 0.28)',
        drag: true,
        resize: true,
      })
    })
    regions.on('region-updated', ({ start, end }, side) =>
      latest.current.onChange({ start, end }, side),
    )
    return () => {
      region.current = null
      wave.destroy()
    }
  }, [buffer])

  useEffect(() => {
    region.current?.setOptions(trim)
  }, [trim])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    const draw = () => {
      if (playhead.current) {
        playhead.current.style.left = `${(position() / buffer.duration) * 100}%`
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [playing, position, buffer])

  return (
    <div className="relative">
      <div ref={container} />
      <div
        ref={playhead}
        hidden={!playing}
        className="pointer-events-none absolute inset-y-0 z-10 w-px bg-ink"
      />
    </div>
  )
}
