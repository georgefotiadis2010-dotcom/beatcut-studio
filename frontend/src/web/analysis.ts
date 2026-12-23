// The browser's version of backend/analysis.py. The beat tracking follows
// librosa's (ISC license), so both versions of the app find the same beats.
import type { Section } from '../api'

export const SAMPLE_RATE = 22050
const HOP = 256
const FFT = 2048
const ONSET_DELAY = (2 * HOP) / SAMPLE_RATE
const FRAME_RATE = SAMPLE_RATE / HOP
const SLOW_BPM = 90
const SUGGESTED_SEC = 30

export type Analysis = {
  duration_sec: number
  bpm: number
  beats: number[]
  downbeats: number[]
  energy_curve: number[]
  sections: Section[]
  suggested_start: number
  suggested_end: number
}

const round = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits

/** In-place complex FFT for one power-of-two size. */
function makeFft(size: number) {
  const cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size))
  const sin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / size))
  const bits = Math.log2(size)
  const reversed = Uint32Array.from({ length: size }, (_, i) => {
    let r = 0
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b)
    return r
  })
  return (re: Float64Array, im: Float64Array) => {
    for (let i = 0; i < size; i++) {
      const j = reversed[i]
      if (j > i) {
        const a = re[i], b = im[i]
        re[i] = re[j]; im[i] = im[j]
        re[j] = a; im[j] = b
      }
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half)
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * step], s = sin[k * step]
          const p = start + k, q = p + half
          const x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c
          re[q] = re[p] - x; im[q] = im[p] - y
          re[p] += x; im[p] += y
        }
      }
    }
  }
}

const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))

function melFilters(count: number, maxHz: number) {
  const step = 200 / 3, knee = 1000 / step, logStep = Math.log(6.4) / 27
  const toMel = (hz: number) => (hz < 1000 ? hz / step : knee + Math.log(hz / 1000) / logStep)
  const toHz = (mel: number) => (mel < knee ? mel * step : 1000 * Math.exp(logStep * (mel - knee)))
  const top = toMel(maxHz)
  const edges = Array.from({ length: count + 2 }, (_, i) => toHz((top * i) / (count + 1)))
  return Array.from({ length: count }, (_, m) => {
    const [low, mid, high] = edges.slice(m, m + 3)
    const from = Math.max(0, Math.ceil((low * FFT) / SAMPLE_RATE))
    const to = Math.min(FFT / 2, Math.floor((high * FFT) / SAMPLE_RATE))
    const weights: number[] = []
    for (let bin = from; bin <= to; bin++) {
      const hz = (bin * SAMPLE_RATE) / FFT
      weights.push((Math.max(0, Math.min((hz - low) / (mid - low), (high - hz) / (high - mid))) * 2) / (high - low))
    }
    return { from, weights }
  })
}

/** Onset strength of the full mix and of the bass alone. */
function onsetStrengths(y: Float32Array): [Float32Array, Float32Array] {
  const frames = 1 + Math.floor(y.length / HOP)
  const banks = [melFilters(128, SAMPLE_RATE / 2), melFilters(8, 200)]
  const levels = banks.map((bank) => new Float32Array(frames * bank.length))
  const window = hann(FFT), fft = makeFft(FFT)
  const re = new Float64Array(FFT), im = new Float64Array(FFT)
  // Two frames go through each FFT, one as the real part and one as the imaginary.
  for (let f = 0; f < frames; f += 2) {
    for (let i = 0; i < FFT; i++) {
      const at = f * HOP - FFT / 2 + i
      re[i] = (y[at] ?? 0) * window[i]
      im[i] = f + 1 < frames ? (y[at + HOP] ?? 0) * window[i] : 0
    }
    fft(re, im)
    const first = new Float64Array(FFT / 2 + 1), second = new Float64Array(FFT / 2 + 1)
    for (let k = 0; k <= FFT / 2; k++) {
      const m = (FFT - k) % FFT
      first[k] = ((re[k] + re[m]) ** 2 + (im[k] - im[m]) ** 2) / 4
      second[k] = ((im[k] + im[m]) ** 2 + (re[m] - re[k]) ** 2) / 4
    }
    banks.forEach((bank, b) =>
      bank.forEach(({ from, weights }, m) => {
        let one = 0, two = 0
        for (let i = 0; i < weights.length; i++) {
          one += weights[i] * first[from + i]
          two += weights[i] * second[from + i]
        }
        levels[b][f * bank.length + m] = one
        if (f + 1 < frames) levels[b][(f + 1) * bank.length + m] = two
      }),
    )
  }
  return levels.map((level, b) => {
    const bands = banks[b].length
    let loudest = -Infinity
    for (let i = 0; i < level.length; i++) {
      level[i] = 10 * Math.log10(Math.max(1e-10, level[i]))
      if (level[i] > loudest) loudest = level[i]
    }
    for (let i = 0; i < level.length; i++) level[i] = Math.max(level[i], loudest - 80)
    const onsets = new Float32Array(frames)
    const shift = 1 + FFT / (2 * HOP)
    for (let f = shift; f < frames; f++) {
      const now = (f - shift + 1) * bands
      let sum = 0
      for (let m = 0; m < bands; m++) sum += Math.max(0, level[now + m] - level[now - bands + m])
      onsets[f] = sum / bands
    }
    return onsets
  }) as [Float32Array, Float32Array]
}

function estimateTempo(onsets: Float32Array): number {
  const size = Math.floor((8 * SAMPLE_RATE) / HOP), half = size >> 1, n = onsets.length
  const padded = new Float64Array(n + 2 * half)
  padded.set(onsets, half)
  for (let i = 0; i < half; i++) {
    padded[i] = (onsets[0] * i) / half
    padded[half + n + i] = (onsets[n - 1] * (half - 1 - i)) / half
  }
  const window = hann(size), fft = makeFft(2048)
  const re = new Float64Array(2048), im = new Float64Array(2048), total = new Float64Array(size)
  for (let f = 0; f < n && f + size <= padded.length; f++) {
    re.fill(0); im.fill(0)
    for (let i = 0; i < size; i++) re[i] = padded[f + i] * window[i]
    fft(re, im)
    for (let k = 0; k < 2048; k++) {
      re[k] = re[k] ** 2 + im[k] ** 2
      im[k] = 0
    }
    fft(re, im)
    // The zero-lag value is always the largest.
    if (re[0] > 1e-12) for (let k = 0; k < size; k++) total[k] += re[k] / re[0]
  }
  let best = -Infinity, tempo = 120
  for (let k = 1; k < size; k++) {
    const bpm = (60 * FRAME_RATE) / k
    if (bpm >= 320) continue
    const score = Math.log1p((1e6 * Math.max(0, total[k])) / n) - 0.5 * Math.log2(bpm / 120) ** 2
    if (score > best) {
      best = score
      tempo = bpm
    }
  }
  return tempo
}

/** librosa's dynamic-programming beat tracker. Returns beat times. */
function trackAt(onsets: Float32Array, bpm: number): number[] {
  const n = onsets.length, period = Math.round((FRAME_RATE * 60) / bpm)
  const mean = onsets.reduce((a, b) => a + b, 0) / n
  const spread = Math.sqrt(onsets.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) || 1
  const local = new Float64Array(n)
  const window = Float64Array.from({ length: 2 * period + 1 }, (_, i) => Math.exp(-0.5 * (((i - period) * 32) / period) ** 2))
  for (let i = 0; i < n; i++) {
    const last = Math.min(i + period, window.length)
    for (let k = Math.max(0, i + period - n + 1); k < last; k++) local[i] += (window[k] * onsets[i + period - k]) / spread
  }
  const threshold = 0.01 * local.reduce((a, b) => Math.max(a, b), 0)
  const link = new Int32Array(n), score = new Float64Array(n)
  let first = true
  for (let i = 0; i < n; i++) {
    let best = -Infinity, from = -1
    for (let at = i - Math.round(period / 2); at > i - 2 * period - 1 && at >= 0; at--) {
      const s = score[at] - 100 * Math.log((i - at) / period) ** 2
      if (s > best) {
        best = s
        from = at
      }
    }
    score[i] = local[i] + (from >= 0 ? best : 0)
    if (first && local[i] < threshold) link[i] = -1
    else {
      link[i] = from
      first = false
    }
  }
  const peaks: number[] = []
  for (let i = 1; i < n; i++) if (score[i] > score[i - 1] && score[i] >= (score[i + 1] ?? score[i])) peaks.push(i)
  const cutoff = 0.5 * percentile(peaks.map((i) => score[i]), 50)
  let at = peaks.findLast((i) => score[i] >= cutoff) ?? n - 1
  const beats: number[] = []
  for (; at >= 0; at = link[at]) beats.push(at)
  beats.reverse()
  // Beats before the first sound or after the last aren't real.
  let start = 0, end = n - 1
  while (start < n && local[start] <= 0) start++
  while (end > 0 && local[end] <= 0) end--
  return beats.filter((b) => b >= start && b <= end).map((b) => (b * HOP) / SAMPLE_RATE)
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0
  const sorted = values.toSorted((a, b) => a - b)
  const at = ((sorted.length - 1) * p) / 100, low = Math.floor(at)
  return sorted[low] + ((sorted[low + 1] ?? sorted[low]) - sorted[low]) * (at - low)
}

function strengthAt(onsets: Float32Array, time: number): number {
  const frame = Math.floor((time * SAMPLE_RATE) / HOP + 1e-6)
  let best = 0
  for (let f = Math.max(0, frame - 3); f < Math.min(onsets.length, frame + 4); f++) best = Math.max(best, onsets[f])
  return best
}

function measureBpm(beats: number[], fallback: number): number {
  if (beats.length < 2) return fallback
  const span = Math.min(16, beats.length - 1)
  return (60 * span) / percentile(beats.slice(span).map((b, i) => b - beats[i]), 50)
}

export function analyze(y: Float32Array): Analysis {
  const duration = y.length / SAMPLE_RATE
  if (duration < 2) throw new Error('This audio is too short to analyze.')
  if (y.every((v) => Math.abs(v) < 1e-4)) throw new Error('This audio is silent.')

  const [onsets, bass] = onsetStrengths(y)
  const tempo = estimateTempo(onsets)
  let beats = trackAt(onsets, tempo)
  let bpm = measureBpm(beats, tempo)
  if (bpm < SLOW_BPM && beats.length > 1) {
    const middles = beats.slice(1).map((b, i) => (b + beats[i]) / 2)
    const median = (band: Float32Array, times: number[]) => percentile(times.map((t) => strengthAt(band, t)), 50)
    if ([onsets, bass].some((band) => median(band, middles) > 0.5 * median(band, beats))) {
      beats = trackAt(onsets, bpm * 2)
      bpm = measureBpm(beats, bpm * 2)
    }
  }
  const phases = [0, 1, 2, 3].map((p) => {
    const hits = beats.filter((_, i) => i % 4 === p).map((t) => strengthAt(bass, t))
    return hits.length ? hits.reduce((a, b) => a + b, 0) / hits.length : -1
  })
  const phase = beats.length < 4 ? 0 : phases.indexOf(Math.max(...phases))
  const early = (t: number) => Math.max(0, t - ONSET_DELAY)
  const downbeats = beats.filter((_, i) => i % 4 === phase).map(early)
  beats = beats.map(early)

  const power = new Float64Array(y.length + 1)
  for (let i = 0; i < y.length; i++) power[i + 1] = power[i] + y[i] ** 2
  const loudness = (start: number, end: number) => {
    const a = Math.round(start * SAMPLE_RATE), b = Math.min(Math.round(end * SAMPLE_RATE), y.length)
    return b > a ? Math.sqrt(Math.max(power[b] - power[a], 0) / (b - a)) : 0
  }
  const energy = Array.from({ length: Math.ceil(duration) }, (_, t) => loudness(t, t + 1))
  const peak = Math.max(...energy)

  let start = 0
  if (duration > SUGGESTED_SEC) {
    let best = -1
    for (const t of downbeats) {
      const level = loudness(t, t + SUGGESTED_SEC)
      if (t <= duration - SUGGESTED_SEC && level > best) {
        best = level
        start = t
      }
    }
  }
  return {
    duration_sec: round(duration),
    bpm: round(bpm, 1),
    beats: beats.map((b) => round(b)),
    downbeats: downbeats.map((b) => round(b)),
    energy_curve: energy.map((e) => round(e / peak, 4)),
    sections: labelSections(loudness, downbeats, duration),
    suggested_start: round(start),
    suggested_end: round(Math.min(duration, start + SUGGESTED_SEC)),
  }
}

function labelSections(loudness: (a: number, b: number) => number, downbeats: number[], duration: number): Section[] {
  const inner = downbeats.filter((t, i) => i % 4 === 0 && t > 1 && t < duration - 1)
  const edges = [0, ...inner, duration]
  const levels = edges.slice(1).map((end, i) => loudness(edges[i], end))
  const low = percentile(levels, 10), high = percentile(levels, 90)
  const contrast = high > low * 1.25, threshold = low + 0.6 * (high - low)
  const sections: Section[] = []
  levels.forEach((level, i) => {
    const label = contrast && level >= threshold ? 'Chorus/Drop' : 'Verse'
    const last = sections.at(-1)
    if (last?.label === label) last.end = edges[i + 1]
    else sections.push({ label, start: edges[i], end: edges[i + 1] })
  })
  const first = sections[0]
  if (sections.length > 1 && first.label === 'Verse') {
    const introEnd = edges.slice(1).find((t) => t >= 8) ?? first.end
    if (first.end - introEnd > 8) {
      sections.splice(1, 0, { label: 'Verse', start: introEnd, end: first.end })
      first.end = introEnd
    }
    first.label = 'Intro'
  }
  return sections.map((s) => ({ label: s.label, start: round(s.start), end: round(s.end) }))
}

type Grid = { bpm: number; beats: number[]; downbeats: number[] }

/** Beat grid at half, normal or double the detected tempo. */
export function scaleTempo(detected: Grid, factor: number) {
  let { beats, downbeats } = detected
  if (factor !== 1 && beats.length > 1 && downbeats.length) {
    const phase = beats.indexOf(downbeats[0]) % 2
    const alternate = beats.filter((_, i) => i % 2 === phase)
    if (factor === 2) {
      downbeats = alternate
      beats = [...beats, ...beats.slice(1).map((b, i) => round((b + beats[i]) / 2))].sort((a, b) => a - b)
    } else {
      downbeats = downbeats.filter((_, i) => i % 2 === 0)
      beats = alternate
    }
  }
  return { bpm: round(detected.bpm * factor, 1), beats, downbeats, tempo_factor: factor }
}
