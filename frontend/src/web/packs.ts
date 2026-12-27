import { thumbUrl, uploadClips, type Clip, type ClipColor } from '../api'

export type { ClipColor }

export type ColorWeights = Partial<Record<ClipColor, number>>

export type ColorSortMeta = {
  color: ClipColor
  hue: number
  chroma: number
  luminance: number
  colors?: ColorWeights
}

export type PackClip = {
  id: string
  name: string
  url: string
  thumb: string
  duration: number
  width: number
  height: number
  mime: string
  color: ClipColor
  hue: number
  chroma: number
  luminance?: number
  colors?: ColorWeights
  license: string
  author: string
  attributionUrl: string
  source?: string
  suggestedFilter?: string
  corsOk: boolean
  videoVerified?: boolean
}

export type Pack = {
  id: string
  name: string
  description: string
  genres: string[]
  mood: string
  license: string
  source: string
  clipCount: number
  dominantColors: ClipColor[]
  avgHue?: number
  avgChroma?: number
  avgLuminance?: number
  clips: PackClip[]
}

export type ColorBucketSummary = {
  color: ClipColor
  count: number
  share: number
  swatch: string
  glow: string
  label: string
}

export type PackColorSummary = {
  total: number
  dominantColors: ClipColor[]
  buckets: ColorBucketSummary[]
  counts: Record<ClipColor, number>
  shares: Record<ClipColor, number>
  avgHue: number
  avgChroma: number
  avgLuminance: number
}

export type ColorSortable = {
  color: ClipColor
  name?: string
  hue?: number
  chroma?: number
  luminance?: number
}

export type ClipImportProgress = {
  phase: 'downloading' | 'importing' | 'done'
  loaded: number
  total: number | null
  fraction: number | null
}

export type ClipImportFailure = {
  ok: false
  packClip: PackClip
  error: string
  isCorsOrNetwork: boolean
  cancelled: boolean
  sourceUrl: string
}

export type ClipImportResult =
  | { ok: true; clip: Clip; packClip: PackClip }
  | ClipImportFailure

export type PackImportProgress = {
  completed: number
  total: number
  currentIndex: number
  currentClip: PackClip
  clipProgress: ClipImportProgress
  importedCount: number
  failedCount: number
}

export type PackImportResult = {
  packId: string
  imported: Clip[]
  failed: ClipImportFailure[]
  cancelled: boolean
}

/** Exact Viryl 9-color spectrum order ('mono' corresponds to Viryl's B&W swatch). */
export const COLOR_ORDER: readonly ClipColor[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'mono',
] as const

export const COLOR_SWATCH: Record<ClipColor, string> = {
  red: '#f5484d',
  orange: '#f2853a',
  yellow: '#e8c33d',
  green: '#3ecf74',
  teal: '#38c5bb',
  blue: '#4f8dff',
  purple: '#a05ce8',
  pink: '#f06bb4',
  mono: 'linear-gradient(135deg, #f2f2f2 0 50%, #2a2a2e 50% 100%)',
}

export const COLOR_GLOW: Record<ClipColor, string> = {
  red: '#f5484d',
  orange: '#f2853a',
  yellow: '#e8c33d',
  green: '#3ecf74',
  teal: '#38c5bb',
  blue: '#4f8dff',
  purple: '#a05ce8',
  pink: '#f06bb4',
  mono: '#c9c9d1',
}

export const COLOR_LABEL: Record<ClipColor, string> = {
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  teal: 'Teal',
  blue: 'Blue',
  purple: 'Purple',
  pink: 'Pink',
  mono: 'B&W',
}

/** Canonical hue centers matching Viryl's swatch hexes (used as fallback when hue metadata is absent). */
const DEFAULT_HUE: Record<ClipColor, number> = {
  red: 0,
  orange: 24.5,
  yellow: 47,
  green: 142.3,
  teal: 175.7,
  blue: 218.9,
  purple: 269.1,
  pink: 327.1,
  mono: 0,
}

const COLOR_INDEX: Record<ClipColor, number> = Object.fromEntries(
  COLOR_ORDER.map((c, i) => [c, i]),
) as Record<ClipColor, number>

/** Hue boundaries matching backend/clips.py and Viryl's 9-color wheel. */
const HUE_BUCKETS: ReadonlyArray<readonly [number, ClipColor]> = [
  [16, 'red'],
  [42, 'orange'],
  [68, 'yellow'],
  [160, 'green'],
  [195, 'teal'],
  [250, 'blue'],
  [295, 'purple'],
  [342, 'pink'],
  [361, 'red'],
]
const MONO_CHROMA_THRESHOLD = 0.07

export const PACKS: Pack[] = []

function unwrappedHue(color: ClipColor, hue: number | undefined): number {
  const raw = typeof hue === 'number' && Number.isFinite(hue) ? ((hue % 360) + 360) % 360 : DEFAULT_HUE[color]
  if (color === 'red' && raw >= 300) return raw - 360
  return raw
}

function circularMeanHue(items: ReadonlyArray<{ hue: number; weight: number }>): number {
  let sinSum = 0
  let cosSum = 0
  let total = 0
  for (const item of items) {
    if (!Number.isFinite(item.hue) || !Number.isFinite(item.weight) || item.weight <= 0) continue
    const rad = (item.hue * Math.PI) / 180
    sinSum += Math.sin(rad) * item.weight
    cosSum += Math.cos(rad) * item.weight
    total += item.weight
  }
  if (total <= 0) return 0
  return Math.round((((Math.atan2(sinSum, cosSum) * 180) / Math.PI) + 360) % 360 * 10) / 10
}

/** Viryl multi-bucket color matching rule (`score >= 0.3` or top color with `score >= 0.2`). */
export function colorMatches(
  colors: ColorWeights | undefined,
  target: ClipColor,
  topColor?: ClipColor,
): boolean {
  const score = colors?.[target] ?? 0
  return score >= 0.3 || (topColor === target && score >= 0.2)
}

/**
 * Sort clips in Viryl's exact spectrum order:
 * saturated families `red → orange → yellow → green → teal → blue → purple → pink`
 * ordered by hue (red unwrapped across 0°), followed by `mono` sorted dark → light.
 */
export function sortClipsByColor<T extends ColorSortable>(clips: readonly T[]): T[] {
  return [...clips].sort((a, b) => {
    const ai = COLOR_INDEX[a.color] ?? COLOR_ORDER.length
    const bi = COLOR_INDEX[b.color] ?? COLOR_ORDER.length
    if (ai !== bi) return ai - bi

    if (a.color === 'mono') {
      const al = a.luminance ?? 0.5
      const bl = b.luminance ?? 0.5
      if (Math.abs(al - bl) > 0.0005) return al - bl
      const ac = a.chroma ?? 0
      const bc = b.chroma ?? 0
      if (Math.abs(ac - bc) > 0.0005) return ac - bc
      return (a.name ?? '').localeCompare(b.name ?? '')
    }

    const ah = unwrappedHue(a.color, a.hue)
    const bh = unwrappedHue(b.color, b.hue)
    if (Math.abs(ah - bh) > 0.05) return ah - bh

    const ac = a.chroma ?? 0
    const bc = b.chroma ?? 0
    if (Math.abs(ac - bc) > 0.0005) return bc - ac

    const al = a.luminance ?? 0.5
    const bl = b.luminance ?? 0.5
    if (Math.abs(al - bl) > 0.0005) return bl - al

    return (a.name ?? '').localeCompare(b.name ?? '')
  })
}

/** Summarize a pack's color distribution across all 9 Viryl color families. */
export function packColorSummary(pack: Pack): PackColorSummary {
  const counts = Object.fromEntries(COLOR_ORDER.map((c) => [c, 0])) as Record<ClipColor, number>
  const weightedSums = Object.fromEntries(COLOR_ORDER.map((c) => [c, 0])) as Record<ClipColor, number>
  const chromaticHues: Array<{ hue: number; weight: number }> = []
  let chromaTotal = 0
  let lumTotal = 0
  let lumCount = 0

  for (const clip of pack.clips) {
    const family = COLOR_INDEX[clip.color] !== undefined ? clip.color : 'mono'
    counts[family] += 1
    weightedSums[family] += family === 'mono' ? 1 : Math.max(0.1, clip.chroma)
    chromaTotal += Number.isFinite(clip.chroma) ? clip.chroma : 0
    if (typeof clip.luminance === 'number' && Number.isFinite(clip.luminance)) {
      lumTotal += clip.luminance
      lumCount += 1
    }
    if (family !== 'mono') {
      chromaticHues.push({
        hue: clip.hue,
        weight: Math.max(0.05, Number.isFinite(clip.chroma) ? clip.chroma : 0.1),
      })
    }
  }

  const total = pack.clips.length
  const shares = Object.fromEntries(
    COLOR_ORDER.map((c) => [c, total > 0 ? Math.round((counts[c] / total) * 1000) / 1000 : 0]),
  ) as Record<ClipColor, number>

  const buckets: ColorBucketSummary[] = COLOR_ORDER.map((color) => ({
    color,
    count: counts[color],
    share: shares[color],
    swatch: COLOR_SWATCH[color],
    glow: COLOR_GLOW[color],
    label: COLOR_LABEL[color],
  }))

  const dominantColors = COLOR_ORDER
    .filter((c) => counts[c] > 0)
    .sort((a, b) => counts[b] - counts[a] || weightedSums[b] - weightedSums[a] || COLOR_INDEX[a] - COLOR_INDEX[b])
    .slice(0, 3)

  return {
    total,
    dominantColors: dominantColors.length ? dominantColors : ['mono'],
    buckets,
    counts,
    shares,
    avgHue: circularMeanHue(chromaticHues),
    avgChroma: total > 0 ? Math.round((chromaTotal / total) * 1000) / 1000 : 0,
    avgLuminance: lumCount > 0 ? Math.round((lumTotal / lumCount) * 1000) / 1000 : 0.5,
  }
}

/** Sort packs along the Viryl color spectrum using their dominant family, circular hue, and luminance. */
export function sortPacksByColor(packs: readonly Pack[]): Pack[] {
  const meta = packs.map((pack) => {
    const summary = packColorSummary(pack)
    const primary = pack.dominantColors[0] ?? summary.dominantColors[0] ?? 'mono'
    const avgHue = typeof pack.avgHue === 'number' && Number.isFinite(pack.avgHue) ? pack.avgHue : summary.avgHue
    const avgChroma =
      typeof pack.avgChroma === 'number' && Number.isFinite(pack.avgChroma) ? pack.avgChroma : summary.avgChroma
    const avgLuminance =
      typeof pack.avgLuminance === 'number' && Number.isFinite(pack.avgLuminance)
        ? pack.avgLuminance
        : summary.avgLuminance
    return { pack, primary, avgHue, avgChroma, avgLuminance }
  })

  return meta
    .sort((a, b) => {
      const ai = COLOR_INDEX[a.primary] ?? COLOR_ORDER.length
      const bi = COLOR_INDEX[b.primary] ?? COLOR_ORDER.length
      if (ai !== bi) return ai - bi

      if (a.primary === 'mono') {
        if (Math.abs(a.avgLuminance - b.avgLuminance) > 0.001) return a.avgLuminance - b.avgLuminance
        return a.pack.name.localeCompare(b.pack.name)
      }

      const ah = unwrappedHue(a.primary, a.avgHue)
      const bh = unwrappedHue(b.primary, b.avgHue)
      if (Math.abs(ah - bh) > 0.5) return ah - bh
      if (Math.abs(a.avgChroma - b.avgChroma) > 0.001) return b.avgChroma - a.avgChroma
      return a.pack.name.localeCompare(b.pack.name)
    })
    .map((m) => m.pack)
}

/** Filter packs by mood, genre, title, license, source, color family, or clip metadata (AND across terms). */
export function filterPacksByMoodOrGenre(packs: readonly Pack[], query: string): Pack[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return [...packs]
  return packs.filter((pack) => {
    const haystack = [
      pack.id,
      pack.name,
      pack.description,
      pack.mood,
      pack.license,
      pack.source,
      ...pack.genres,
      ...pack.dominantColors,
      ...pack.dominantColors.map((c) => COLOR_LABEL[c]),
      ...pack.clips.flatMap((c) => [c.name, c.author, c.color, c.license]),
    ]
      .join(' ')
      .toLowerCase()
    return terms.every((term) => haystack.includes(term))
  })
}

// --- Local clip color-sort metadata -----------------------------------------

const localColorCache = new Map<string, ColorSortMeta>()

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function readMetaFromClip(clip: Clip): Partial<ColorSortMeta> {
  const extra = clip as Clip & Partial<ColorSortMeta>
  return {
    hue: typeof extra.hue === 'number' && Number.isFinite(extra.hue) ? extra.hue : undefined,
    chroma: typeof extra.chroma === 'number' && Number.isFinite(extra.chroma) ? extra.chroma : undefined,
    luminance: typeof extra.luminance === 'number' && Number.isFinite(extra.luminance) ? extra.luminance : undefined,
    colors: extra.colors && typeof extra.colors === 'object' ? extra.colors : undefined,
  }
}

/**
 * Synchronously attach `ColorSortMeta` (`hue`, `chroma`, `luminance`, `colors`) to user-uploaded
 * clips so they sort seamlessly alongside pack clips in `MediaPanel` and `FootageTab`.
 * Prefers backend metadata, then cached thumbnail samples, then Viryl canonical family defaults.
 */
export function addLocalColorSortMeta<T extends Clip>(clips: readonly T[]): Array<T & ColorSortMeta> {
  return clips.map((clip) => {
    const existing = readMetaFromClip(clip)
    const cached = localColorCache.get(clip.id)
    const color = COLOR_INDEX[clip.color] !== undefined ? clip.color : 'mono'
    const fallbackHue = DEFAULT_HUE[color]
    const fallbackChroma = color === 'mono' ? 0.02 : 0.45
    const fallbackLum = 0.5
    return {
      ...clip,
      color,
      hue: existing.hue ?? cached?.hue ?? fallbackHue,
      chroma: existing.chroma ?? cached?.chroma ?? fallbackChroma,
      luminance: existing.luminance ?? cached?.luminance ?? fallbackLum,
      colors: existing.colors ?? cached?.colors ?? { [color]: 1 },
    }
  })
}

async function sampleClipThumbColor(clip: Clip): Promise<ColorSortMeta | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const size = 48
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return resolve(null)
        ctx.drawImage(img, 0, 0, size, size)
        const { data } = ctx.getImageData(0, 0, size, size)
        const count = size * size
        const totals = new Map<ClipColor, number>()
        const bucketHues = new Map<ClipColor, Array<{ hue: number; weight: number }>>()
        let chromaSum = 0
        let lumSum = 0
        let monoPixels = 0

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] / 255
          const g = data[i + 1] / 255
          const b = data[i + 2] / 255
          lumSum += 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b)
          const high = Math.max(r, g, b)
          const chroma = high - Math.min(r, g, b)
          chromaSum += chroma
          if (chroma < MONO_CHROMA_THRESHOLD) monoPixels += 1
          if (chroma <= 0) continue
          const sixth =
            high === r ? ((g - b) / chroma + 6) % 6 : high === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
          const hue = sixth * 60
          const bucket = HUE_BUCKETS.find(([end]) => hue < end)?.[1] ?? 'red'
          totals.set(bucket, (totals.get(bucket) ?? 0) + chroma)
          const arr = bucketHues.get(bucket)
          if (arr) arr.push({ hue, weight: chroma })
          else bucketHues.set(bucket, [{ hue, weight: chroma }])
        }

        const meanChroma = Math.round((chromaSum / count) * 1000) / 1000
        const meanLum = Math.round((lumSum / count) * 1000) / 1000
        const monoShare = Math.round((monoPixels / count) * 1000) / 1000

        if (meanChroma < MONO_CHROMA_THRESHOLD || totals.size === 0) {
          return resolve({
            color: 'mono',
            hue: 0,
            chroma: meanChroma,
            luminance: meanLum,
            colors: { mono: Math.max(monoShare, 0.5) },
          })
        }

        let winner: ClipColor = 'mono'
        let best = -1
        let totalChroma = 0
        for (const [k, v] of totals) {
          totalChroma += v
          if (v > best) {
            best = v
            winner = k
          }
        }
        const colors: ColorWeights = {}
        for (const [k, v] of totals) {
          const share = v / totalChroma
          if (share >= 0.02) colors[k] = Math.round(share * 1000) / 1000
        }
        if (monoShare >= 0.2) colors.mono = monoShare

        resolve({
          color: winner,
          hue: circularMeanHue(bucketHues.get(winner) ?? []),
          chroma: meanChroma,
          luminance: meanLum,
          colors,
        })
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = thumbUrl(clip.id)
  })
}

/**
 * Lazily inspect local clip thumbnails to populate exact pixel `hue`, `chroma`, and `luminance`
 * (cached per clip id) so browser-mode uploads and mono clips sort accurately in Viryl spectrum order.
 */
export async function enrichLocalClipsColorMeta<T extends Clip>(
  clips: readonly T[],
): Promise<Array<T & ColorSortMeta>> {
  const missing = clips.filter((c) => {
    const existing = readMetaFromClip(c)
    return (existing.hue === undefined || existing.luminance === undefined) && !localColorCache.has(c.id)
  })
  await Promise.all(
    missing.map(async (clip) => {
      const sampled = await sampleClipThumbColor(clip)
      if (sampled) localColorCache.set(clip.id, sampled)
    }),
  )
  return addLocalColorSortMeta(clips)
}

// --- Downloading & importing packs into the local library -------------------

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted) || (error instanceof DOMException && error.name === 'AbortError')
}

function extensionForClip(clip: PackClip, contentType: string): string {
  const ct = contentType.toLowerCase()
  const mime = (clip.mime || '').toLowerCase()
  if (ct.includes('webm') || mime.includes('webm') || /\.webm(\?|$)/i.test(clip.url)) return '.webm'
  if (ct.includes('quicktime') || mime.includes('quicktime') || /\.mov(\?|$)/i.test(clip.url)) return '.mov'
  return '.mp4'
}

function safeFileName(clip: PackClip, ext: string): string {
  const slug = clip.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return `${clip.id}-${slug || 'clip'}${ext}`
}

async function fetchVideoBlob(
  url: string,
  onProgress?: (progress: ClipImportProgress) => void,
  signal?: AbortSignal,
): Promise<{ blob: Blob; contentType: string }> {
  const res = await fetch(url, { method: 'GET', mode: 'cors', signal })
  if (!res.ok) {
    if (res.status === 429) {
      throw new Error('The source host is rate-limiting requests right now (HTTP 429). Try again shortly or open the source link.')
    }
    throw new Error(`Download failed (HTTP ${res.status}). Open the source link to download manually.`)
  }
  const contentType = res.headers.get('content-type') ?? ''
  if (contentType.toLowerCase().includes('text/html')) {
    throw new Error('Source returned a web page instead of a video file. Open the source link to download manually.')
  }
  const totalHeader = res.headers.get('content-length')
  const total = totalHeader && /^\d+$/.test(totalHeader) ? Number(totalHeader) : null

  if (!res.body) {
    const blob = await res.blob()
    onProgress?.({ phase: 'downloading', loaded: blob.size, total: blob.size || total, fraction: 1 })
    return { blob, contentType: contentType || blob.type }
  }

  const reader = res.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let loaded = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (signal?.aborted) {
        await reader.cancel().catch(() => {})
        throw new DOMException('Import cancelled', 'AbortError')
      }
      chunks.push(new Uint8Array(value))
      loaded += value.byteLength
      onProgress?.({
        phase: 'downloading',
        loaded,
        total,
        fraction: total && total > 0 ? Math.min(1, loaded / total) : null,
      })
    }
  } finally {
    reader.releaseLock()
  }

  const blob = new Blob(chunks, { type: contentType || undefined })
  return { blob, contentType: contentType || blob.type }
}

/**
 * Download a real royalty-free pack clip (`fetch` → `Blob` → `File`), tag it with `packId`,
 * and import it through `uploadClips` into BeatCut's library / IndexedDB.
 * Reports CORS, network, HTTP, and cancellation failures gracefully without throwing.
 */
export async function importPackClipToLibrary(
  clip: PackClip,
  packId: string,
  onProgress?: (progress: ClipImportProgress) => void,
  signal?: AbortSignal,
): Promise<ClipImportResult> {
  const sourceUrl = clip.attributionUrl || clip.url
  if (signal?.aborted) {
    return { ok: false, packClip: clip, error: 'Import cancelled.', isCorsOrNetwork: false, cancelled: true, sourceUrl }
  }
  onProgress?.({ phase: 'downloading', loaded: 0, total: null, fraction: 0 })
  try {
    const { blob, contentType } = await fetchVideoBlob(clip.url, onProgress, signal)
    if (blob.size === 0) {
      return {
        ok: false,
        packClip: clip,
        error: 'Downloaded file was empty. Try opening the source link directly.',
        isCorsOrNetwork: false,
        cancelled: false,
        sourceUrl,
      }
    }
    const ext = extensionForClip(clip, contentType)
    const mime =
      ext === '.webm' ? 'video/webm' : ext === '.mov' ? 'video/quicktime' : 'video/mp4'
    const file = new File([blob], safeFileName(clip, ext), { type: mime })
    if (signal?.aborted) {
      return { ok: false, packClip: clip, error: 'Import cancelled.', isCorsOrNetwork: false, cancelled: true, sourceUrl }
    }
    onProgress?.({ phase: 'importing', loaded: blob.size, total: blob.size, fraction: 1 })
    const result = await uploadClips([file], packId)
    if (result.clips.length > 0) {
      onProgress?.({ phase: 'done', loaded: blob.size, total: blob.size, fraction: 1 })
      return { ok: true, clip: result.clips[0], packClip: clip }
    }
    const detail = result.errors[0]?.detail || 'Could not import this video into your library.'
    return { ok: false, packClip: clip, error: detail, isCorsOrNetwork: false, cancelled: false, sourceUrl }
  } catch (error) {
    if (isAbortError(error, signal)) {
      return { ok: false, packClip: clip, error: 'Import cancelled.', isCorsOrNetwork: false, cancelled: true, sourceUrl }
    }
    const isCorsOrNetwork = error instanceof TypeError
    const message = isCorsOrNetwork
      ? 'This host blocked direct browser download (CORS or network error). Open the source link to download manually.'
      : error instanceof Error
        ? error.message
        : String(error)
    return { ok: false, packClip: clip, error: message, isCorsOrNetwork, cancelled: false, sourceUrl }
  }
}

/**
 * Sequentially download and import every clip in a pack into BeatCut's library / IndexedDB.
 * Supports per-clip progress callbacks, graceful partial failures, and `AbortSignal` cancellation.
 */
export async function importPackToLibrary(
  pack: Pack,
  onProgress?: (progress: PackImportProgress) => void,
  signal?: AbortSignal,
): Promise<PackImportResult> {
  const imported: Clip[] = []
  const failed: ClipImportFailure[] = []
  const total = pack.clips.length
  let cancelled = false

  for (let i = 0; i < total; i++) {
    const packClip = pack.clips[i]
    if (signal?.aborted) {
      cancelled = true
      break
    }
    const result = await importPackClipToLibrary(
      packClip,
      pack.id,
      (clipProgress) => {
        onProgress?.({
          completed: imported.length + failed.length,
          total,
          currentIndex: i,
          currentClip: packClip,
          clipProgress,
          importedCount: imported.length,
          failedCount: failed.length,
        })
      },
      signal,
    )
    if (result.ok) {
      imported.push(result.clip)
    } else if (result.cancelled) {
      cancelled = true
      break
    } else {
      failed.push(result)
    }
    onProgress?.({
      completed: imported.length + failed.length,
      total,
      currentIndex: i,
      currentClip: packClip,
      clipProgress: { phase: 'done', loaded: 0, total: null, fraction: 1 },
      importedCount: imported.length,
      failedCount: failed.length,
    })
  }

  return { packId: pack.id, imported, failed, cancelled }
}
