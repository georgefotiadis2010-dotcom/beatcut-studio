import { useCallback, useEffect, useRef, useState } from 'react'
import type { Trim } from './trim'

/** Decodes a song and loops a slice of it with sample-exact loop points. */
export function useLoopPlayer(url: string, trim: Trim | null) {
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null)
  const [error, setError] = useState(false)
  const [playing, setPlaying] = useState(false)
  const context = useRef<AudioContext | null>(null)
  const startedAt = useRef(0)

  useEffect(() => {
    let cancelled = false
    setBuffer(null)
    setError(false)
    setPlaying(false)
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Audio returned ${res.status}`)
        return res.arrayBuffer()
      })
      .then((data) => new OfflineAudioContext(2, 1, 44100).decodeAudioData(data))
      .then((decoded) => !cancelled && setBuffer(decoded))
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [url])

  useEffect(
    () => () => {
      context.current?.close()
      context.current = null
    },
    [],
  )

  // Restarts from the top of the slice whenever the trim changes mid-playback.
  useEffect(() => {
    if (!playing || !buffer || !trim) return
    const ctx = (context.current ??= new AudioContext())
    void ctx.resume()
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.loopStart = trim.start
    source.loopEnd = trim.end
    source.connect(ctx.destination)
    source.start(0, trim.start)
    startedAt.current = ctx.currentTime
    return () => {
      source.stop()
      source.disconnect()
    }
  }, [playing, buffer, trim])

  /** Current position in the song, in seconds. */
  const position = useCallback(() => {
    if (!context.current || !trim) return 0
    const elapsed = context.current.currentTime - startedAt.current
    return trim.start + (elapsed % (trim.end - trim.start))
  }, [trim])

  const toggle = useCallback(() => setPlaying((on) => !on), [])
  return { buffer, error, playing, toggle, position }
}
