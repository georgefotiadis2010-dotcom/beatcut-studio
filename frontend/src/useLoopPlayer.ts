import { useCallback, useEffect, useRef, useState } from 'react'
import type { Trim } from './trim'

/** Decodes a song and loops a slice of it with sample-exact loop points. */
export function useLoopPlayer(url: string, trim: Trim | null, muted = false) {
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null)
  const [error, setError] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [seekAt, setSeekAt] = useState(0)
  const context = useRef<AudioContext | null>(null)
  const startedAt = useRef(0)
  const held = useRef(0)
  const gain = useRef<GainNode | null>(null)

  useEffect(() => {
    let cancelled = false
    setBuffer(null)
    setError(false)
    setPlaying(false)
    if (!url) return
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

  useEffect(() => {
    held.current = trim?.start ?? 0
  }, [trim?.start, trim?.end])

  useEffect(() => {
    if (gain.current) gain.current.gain.value = muted ? 0 : 1
  }, [muted])

  // Restarts from the held point whenever the trim, or a seek, changes mid-playback.
  useEffect(() => {
    if (!playing || !buffer || !trim) return
    const ctx = (context.current ??= new AudioContext())
    void ctx.resume()
    const source = ctx.createBufferSource()
    const node = ctx.createGain()
    node.gain.value = muted ? 0 : 1
    gain.current = node
    source.buffer = buffer
    source.loop = true
    source.loopStart = trim.start
    source.loopEnd = trim.end
    source.connect(node)
    node.connect(ctx.destination)
    const from = Math.min(trim.end - 0.001, Math.max(trim.start, held.current || trim.start))
    source.start(0, from)
    startedAt.current = ctx.currentTime - (from - trim.start)
    return () => {
      const elapsed = ctx.currentTime - startedAt.current
      const length = trim.end - trim.start
      held.current = trim.start + ((elapsed % length) + length) % length
      source.stop()
      source.disconnect()
      node.disconnect()
      if (gain.current === node) gain.current = null
    }
    // muted is applied on the gain node, so toggling it must not restart the song.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, buffer, trim, seekAt])

  /** Current position in the song, in seconds. */
  const position = useCallback(() => {
    if (!trim) return 0
    if (!playing || !context.current) return held.current || trim.start
    const elapsed = context.current.currentTime - startedAt.current
    const length = trim.end - trim.start
    return trim.start + ((elapsed % length) + length) % length
  }, [trim, playing])

  const toggle = useCallback(() => setPlaying((on) => !on), [])
  const seek = useCallback((time: number) => {
    held.current = time
    setSeekAt((n) => n + 1)
  }, [])
  return { buffer, error, playing, toggle, position, seek }
}
