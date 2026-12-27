/** Plays a decoded song from any point, and knows exactly which moment is being heard. */
export class WordPlayer {
  private context: AudioContext | null = null
  private source: AudioBufferSourceNode | null = null
  private startedAt = 0
  private from = 0
  private rate = 1

  constructor(private buffer: AudioBuffer) {}

  get playing(): boolean {
    return this.source !== null
  }

  play(from: number, rate = 1): void {
    this.stop()
    const context = (this.context ??= new AudioContext())
    void context.resume()
    const source = context.createBufferSource()
    source.buffer = this.buffer
    source.playbackRate.value = rate
    source.connect(context.destination)
    source.start(0, Math.max(0, Math.min(from, this.buffer.duration - 0.01)))
    this.source = source
    this.startedAt = context.currentTime
    this.from = from
    this.rate = rate
  }

  /** Song seconds reaching the speakers now. Headphones can lag by a fifth of a second, which matters for taps. */
  time(): number {
    if (!this.context || !this.source) return this.from
    const heard = this.context.currentTime - this.startedAt - (this.context.outputLatency || 0)
    return this.from + Math.max(0, heard) * this.rate
  }

  stop(): void {
    if (!this.source) return
    this.from = this.time()
    this.source.stop()
    this.source.disconnect()
    this.source = null
  }

  close(): void {
    this.stop()
    void this.context?.close()
    this.context = null
  }
}
