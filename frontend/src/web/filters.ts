import type { TransitionType } from '../api'

// Real WebGL2 multi-pass video filter engine matching the real Viryl Studio screen recording
// (ORIGINAL, DOTS, GOD RAYS, MONITOR, B&W) plus FILM and PHOSPHOR CRT studio modes, content color
// grades (TEAL, GOLDEN, MIDNIGHT, MATTE) and DIGICAM / VHS, with a high-craft Canvas2D fallback for
// zero black frames.
// Used identically by both LivePreview.tsx and WebCodecs MP4 export (web/render.ts).

export type ActiveVideoFilter =
  | 'none'
  | 'teal'
  | 'golden'
  | 'midnight'
  | 'matte'
  | 'digicam'
  | 'vhs'
  | 'dots'
  | 'godrays'
  | 'monitor'
  | 'bw'
  | 'flash'
  | 'film'
  | 'phosphor'

export type LegacyVideoFilter =
  | 'mono'
  | 'noir'
  | 'warm'
  | 'cool'
  | 'dream'
  | 'fade'
  | 'punch'
  | 'sepia'

export type VideoFilter = ActiveVideoFilter | LegacyVideoFilter

export type DotsColorMode = 'white' | 'color'
export type MonitorScheme = 'blue' | 'ice' | 'amber' | 'cyan' | 'pink' | 'rgb'
export type PhosphorScheme = 'green' | 'amber' | 'cyan' | 'pink' | 'blue' | 'mono'
export type PhosphorMode = 'dot' | 'crt' | 'dither'
export type PhosphorDensity = 'fine' | 'med' | 'bold'
export type FlashMode = 'noir' | 'trix' | 'strobe'

export type FilterDef = {
  id: ActiveVideoFilter
  label: string
  /** Display name shown on the right of the FILTER header (empty for Original). */
  activeLabel: string
  /** True for filters directly observed in the real Viryl Studio recording. */
  fromRecording?: boolean
  /** CSS hint for lightweight thumbnail previews. */
  css: string
}

/** Color grades first, then the Viryl Studio recording filters, then the studio WebGL2 extras. */
export const FILTER_PRESETS: FilterDef[] = [
  { id: 'none', label: 'Original', activeLabel: '', fromRecording: true, css: 'none' },
  { id: 'teal', label: 'Teal', activeLabel: 'teal', css: 'hue-rotate(-12deg) saturate(1.3) contrast(1.15)' },
  { id: 'golden', label: 'Golden', activeLabel: 'golden hour', css: 'sepia(0.35) saturate(1.2) brightness(1.04)' },
  { id: 'midnight', label: 'Midnight', activeLabel: 'midnight', css: 'saturate(0.6) brightness(0.82) hue-rotate(8deg)' },
  { id: 'matte', label: 'Matte', activeLabel: 'matte', css: 'contrast(0.82) saturate(0.8) brightness(1.06)' },
  { id: 'digicam', label: 'Digicam', activeLabel: 'digicam', css: 'saturate(1.25) contrast(1.12) brightness(1.08)' },
  { id: 'vhs', label: 'VHS', activeLabel: 'vhs', css: 'saturate(1.2) contrast(0.88) blur(0.4px)' },
  { id: 'dots', label: 'Dots', activeLabel: 'dots', fromRecording: true, css: 'grayscale(1) contrast(1.45)' },
  { id: 'godrays', label: 'God Rays', activeLabel: 'god rays', fromRecording: true, css: 'brightness(1.1) contrast(0.92)' },
  { id: 'monitor', label: 'Monitor', activeLabel: 'monitor', fromRecording: true, css: 'saturate(0.85) contrast(1.15)' },
  { id: 'bw', label: 'B&W', activeLabel: 'b&w', fromRecording: true, css: 'grayscale(1) contrast(1.22)' },
  { id: 'flash', label: 'Flash', activeLabel: 'flash', css: 'grayscale(1) contrast(1.55) brightness(0.92)' },
  { id: 'film', label: 'Film', activeLabel: 'film', css: 'contrast(1.04) saturate(1.12) hue-rotate(-6deg)' },
  { id: 'phosphor', label: 'Phosphor', activeLabel: 'phosphor', css: 'grayscale(1) contrast(1.38) brightness(0.92)' },
]

/** Backward-compatible exports used by earlier LookPanel drafts. */
export const TREATMENT_FILTERS: FilterDef[] = FILTER_PRESETS.filter((f) =>
  f.id === 'none' || f.id === 'bw' || f.id === 'film',
)
export const VIDEO_FILTERS: FilterDef[] = FILTER_PRESETS

export const DOTS_COLOR_MODES: { id: DotsColorMode; label: string }[] = [
  { id: 'white', label: 'White' },
  { id: 'color', label: 'Color' },
]

export type MonitorSchemeDef = {
  id: MonitorScheme
  label: string
  color: string
  dark: string
  mid: string
  core: string
  isRainbow?: boolean
}

/** Exact 6 MONITOR color swatches extracted from Viryl Studio recording (`crop_left_monitor.png`). */
export const MONITOR_SCHEMES: MonitorSchemeDef[] = [
  { id: 'blue', label: 'Royal Blue', color: '#284ffe', dark: '#080e26', mid: '#284ffe', core: '#b6c5ff' },
  { id: 'ice', label: 'Ice Blue', color: '#b3c6fd', dark: '#0e1320', mid: '#8ca5ef', core: '#eef3ff' },
  { id: 'amber', label: 'Amber', color: '#fda931', dark: '#1a1106', mid: '#f09422', core: '#ffe8bd' },
  { id: 'cyan', label: 'Cyan', color: '#52d0fc', dark: '#07171f', mid: '#38bdf8', core: '#d4f6ff' },
  { id: 'pink', label: 'Pink', color: '#fd51c0', dark: '#1d0816', mid: '#f042b4', core: '#ffd0ee' },
  {
    id: 'rgb',
    label: 'Spectrum',
    color: 'conic-gradient(#cb3541, #fda931, #75c92a, #36c6d3, #284ffe, #712ac8, #cb3541)',
    dark: '#080a0d',
    mid: '#ffffff',
    core: '#ffffff',
    isRainbow: true,
  },
]

export const PHOSPHOR_MODES: { id: PhosphorMode; label: string }[] = [
  { id: 'dot', label: 'Dot' },
  { id: 'crt', label: 'CRT' },
  { id: 'dither', label: 'Dither' },
]

export const PHOSPHOR_DENSITIES: { id: PhosphorDensity; label: string }[] = [
  { id: 'fine', label: 'Fine' },
  { id: 'med', label: 'Med' },
  { id: 'bold', label: 'Bold' },
]

export const FLASH_MODES: { id: FlashMode; label: string; desc: string }[] = [
  { id: 'noir', label: 'Noir', desc: 'Painterly Kuwahara, cool charcoal & halation' },
  { id: 'trix', label: 'Tri-X', desc: 'Pushed 35mm silver-gelatin & clumpy grain' },
  { id: 'strobe', label: 'Strobe', desc: 'Deep glow, anamorphic streak & motion echo' },
]

export type PhosphorSchemeDef = {
  id: PhosphorScheme
  label: string
  color: string
  glow: string
  dark: string
  mid: string
  core: string
  halo: string
}

export const PHOSPHOR_SCHEMES: PhosphorSchemeDef[] = [
  {
    id: 'green',
    label: 'Green',
    color: '#52ff7a',
    glow: 'rgba(82,255,122,0.35)',
    dark: '#031006',
    mid: '#19c84a',
    core: '#a4ffb8',
    halo: '#52ff7a',
  },
  {
    id: 'amber',
    label: 'Amber',
    color: '#ffae42',
    glow: 'rgba(255,174,66,0.35)',
    dark: '#120902',
    mid: '#e07b18',
    core: '#ffe0a8',
    halo: '#ffae42',
  },
  {
    id: 'cyan',
    label: 'Cyan',
    color: '#4fe8ff',
    glow: 'rgba(79,232,255,0.35)',
    dark: '#021014',
    mid: '#11b5cc',
    core: '#bdf8ff',
    halo: '#4fe8ff',
  },
  {
    id: 'pink',
    label: 'Pink',
    color: '#ff62b8',
    glow: 'rgba(255,98,184,0.35)',
    dark: '#14030c',
    mid: '#d92f88',
    core: '#ffc0e2',
    halo: '#ff62b8',
  },
  {
    id: 'blue',
    label: 'Blue',
    color: '#5a9bff',
    glow: 'rgba(90,155,255,0.35)',
    dark: '#030816',
    mid: '#2f6ef0',
    core: '#bed7ff',
    halo: '#5a9bff',
  },
  {
    id: 'mono',
    label: 'White',
    color: '#f0f0f5',
    glow: 'rgba(240,240,245,0.30)',
    dark: '#070709',
    mid: '#a8a8b2',
    core: '#f7f7fb',
    halo: '#e8e8f0',
  },
]

export const DEFAULT_DOTS_SIZE = 0.28
export const DEFAULT_DOTS_COLOR: DotsColorMode = 'white'
export const DEFAULT_MONITOR_SCHEME: MonitorScheme = 'ice'
export const DEFAULT_GODRAYS_INTENSITY = 0.6
export const DEFAULT_FLASH_MODE: FlashMode = 'noir'
export const DEFAULT_FLASH_GLOW = 0.72

/** Maps legacy CSS filter IDs seamlessly onto the real WebGL2 filter modes. */
export function resolveVideoFilter(raw?: string | null): ActiveVideoFilter {
  switch (raw) {
    case 'teal':
    case 'cool':
      return 'teal'
    case 'golden':
    case 'warm':
      return 'golden'
    case 'midnight':
      return 'midnight'
    case 'matte':
    case 'fade':
      return 'matte'
    case 'digicam':
      return 'digicam'
    case 'vhs':
      return 'vhs'
    case 'dots':
      return 'dots'
    case 'godrays':
      return 'godrays'
    case 'monitor':
      return 'monitor'
    case 'bw':
    case 'mono':
    case 'noir':
      return 'bw'
    case 'flash':
      return 'flash'
    case 'film':
    case 'dream':
    case 'punch':
    case 'sepia':
      return 'film'
    case 'phosphor':
      return 'phosphor'
    default:
      return 'none'
  }
}

export type FilterOptions = {
  filter?: VideoFilter
  intensity?: number
  // DOTS
  dotsSize?: number
  dotsColorMode?: DotsColorMode
  // MONITOR
  monitorScheme?: MonitorScheme
  // PHOSPHOR
  phosphorScheme?: PhosphorScheme
  phosphorMode?: PhosphorMode
  phosphorDensity?: PhosphorDensity
  // FLASH B&W
  flashMode?: FlashMode
  flashGlow?: number
}

export type FilterSource = HTMLCanvasElement | HTMLVideoElement | ImageBitmap | OffscreenCanvas

export type FilterProcessor = {
  readonly backend: 'webgl2' | 'canvas2d'
  process: (
    source: FilterSource,
    targetCtx: CanvasRenderingContext2D,
    width: number,
    height: number,
    opts: FilterOptions,
    timeSec?: number,
  ) => void
  dispose: () => void
}

/** Exact Viryl `stageGeometry` math: true 16:9 widescreen viewport centered inside 9:16. */
export const CINEMATIC_BAR_SHARE = (1 - (9 / 16) * (9 / 16)) / 2 // ≈ 0.3418 (34.18%)
export const SUBTLE_BAR_SHARE = 0.135

export function getBarShare(bars: boolean, barMode?: 'cinematic' | 'subtle'): number {
  if (!bars) return 0
  return barMode === 'subtle' ? SUBTLE_BAR_SHARE : CINEMATIC_BAR_SHARE
}

/** @deprecated CSS ctx.filter pipeline replaced by createFilterProcessor(). */
export function getCanvasFilter(_filter: VideoFilter = 'none', _intensity = 1): string {
  return 'none'
}

/** @deprecated Overlay hack pipeline replaced by createFilterProcessor(). */
export function drawFilterOverlays(
  _ctx: CanvasRenderingContext2D,
  _width: number,
  _height: number,
  _filter: VideoFilter = 'none',
  _phosphorScheme: PhosphorScheme = 'green',
  _intensity = 1,
  _timeSec = 0,
): void {
  // Handled optically inside the WebGL2 / Canvas2D filter processor.
}

export function makeGrainCanvas(size = 256): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(size, size)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255
    img.data[i] = v
    img.data[i + 1] = v
    img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c
}

// ---------------------------------------------------------------------------
// Color helpers
// ---------------------------------------------------------------------------

type RGB = [number, number, number]

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

function hexToLinearRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16)
  return [
    srgbToLinear(((n >> 16) & 255) / 255),
    srgbToLinear(((n >> 8) & 255) / 255),
    srgbToLinear((n & 255) / 255),
  ]
}

function hexToSrgbBytes(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const PHOSPHOR_CACHE = new Map<
  PhosphorScheme,
  { dark: RGB; mid: RGB; core: RGB; halo: RGB; midBytes: RGB; coreBytes: RGB; haloBytes: RGB; darkBytes: RGB }
>()

function getPhosphorColors(id: PhosphorScheme = 'green') {
  const def = PHOSPHOR_SCHEMES.find((s) => s.id === id) ?? PHOSPHOR_SCHEMES[0]
  let cached = PHOSPHOR_CACHE.get(def.id)
  if (!cached) {
    cached = {
      dark: hexToLinearRgb(def.dark),
      mid: hexToLinearRgb(def.mid),
      core: hexToLinearRgb(def.core),
      halo: hexToLinearRgb(def.halo),
      darkBytes: hexToSrgbBytes(def.dark),
      midBytes: hexToSrgbBytes(def.mid),
      coreBytes: hexToSrgbBytes(def.core),
      haloBytes: hexToSrgbBytes(def.halo),
    }
    PHOSPHOR_CACHE.set(def.id, cached)
  }
  return { def, ...cached }
}

const MONITOR_CACHE = new Map<
  MonitorScheme,
  { dark: RGB; mid: RGB; core: RGB; darkBytes: RGB; midBytes: RGB; coreBytes: RGB; isRainbow: boolean }
>()

function getMonitorColors(id: MonitorScheme = DEFAULT_MONITOR_SCHEME) {
  const def = MONITOR_SCHEMES.find((s) => s.id === id) ?? MONITOR_SCHEMES[1]
  let cached = MONITOR_CACHE.get(def.id)
  if (!cached) {
    cached = {
      dark: hexToLinearRgb(def.dark),
      mid: hexToLinearRgb(def.mid),
      core: hexToLinearRgb(def.core),
      darkBytes: hexToSrgbBytes(def.dark),
      midBytes: hexToSrgbBytes(def.mid),
      coreBytes: hexToSrgbBytes(def.core),
      isRainbow: Boolean(def.isRainbow),
    }
    MONITOR_CACHE.set(def.id, cached)
  }
  return { def, ...cached }
}

const DOT_PITCH_REF: Record<PhosphorDensity, number> = { fine: 8, med: 12, bold: 18 }
const CRT_SCAN_REF: Record<PhosphorDensity, number> = { fine: 4, med: 6, bold: 9 }
const DITHER_CELL_REF: Record<PhosphorDensity, number> = { fine: 1.6, med: 2.6, bold: 4.2 }

// ---------------------------------------------------------------------------
// WebGL2 GLSL ES 3.00 Shaders
// ---------------------------------------------------------------------------

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`

// Pass 1: Bright highlight extraction + horizontal 9-tap separable Gaussian blur (sqrt-encoded in RGBA8)
// uMode: 1=phosphor dot, 2=phosphor crt, 3=phosphor dither, 4=bw, 5=film, 6=dots, 7=godrays, 8=monitor, 15=flash noir, 16=flash trix, 17=flash strobe
const BLOOM_H_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSrc;
uniform int uMode;
uniform vec2 uStep;

vec3 toLinear(vec3 c) {
  return pow(max(c, 0.0), vec3(2.2));
}

vec3 extractBright(vec2 uv) {
  vec3 c = toLinear(texture(uSrc, clamp(uv, 0.0, 1.0)).rgb);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (uMode <= 3) {
    float lc = smoothstep(0.05, 0.94, pow(max(l, 0.0), 0.90));
    float e = pow(lc, 1.35) * smoothstep(0.14, 0.85, lc);
    return vec3(e);
  } else if (uMode == 4) {
    float ml = dot(c, vec3(0.26, 0.62, 0.12));
    float e = smoothstep(0.45, 1.0, ml) * max(ml - 0.25, 0.0) * 1.15;
    return vec3(e);
  } else if (uMode == 5) {
    // Film: soft cyan-neutral highlight glow
    vec3 hal = max(c - vec3(0.42), 0.0) / 0.58;
    float e = smoothstep(0.0, 1.0, l) * smoothstep(0.32, 0.92, l);
    return mix(vec3(e) * vec3(0.92, 1.02, 1.02), hal * vec3(0.96, 1.02, 1.00), 0.45) * 0.85;
  } else if (uMode == 6) {
    return vec3(0.0);
  } else if (uMode == 7) {
    // God rays / Pro-Mist: soft silky highlight extraction preserving sky + sunlit warm highlights
    float e = smoothstep(0.22, 0.88, l);
    vec3 hueNorm = c / max(l, 0.10);
    vec3 tint = mix(vec3(1.0, 0.96, 0.86), clamp(hueNorm, 0.0, 1.6), 0.28);
    return tint * pow(e, 1.18) * 1.12;
  } else if (uMode == 10) {
    // Golden: sun-kissed highlights keep their own warm hue
    float e = smoothstep(0.42, 0.95, l);
    return c * e * 1.1;
  } else if (uMode == 11) {
    // Midnight: practical lights / neon bloom
    float e = smoothstep(0.35, 0.90, l);
    return mix(vec3(e), c, 0.4) * e;
  } else if (uMode == 13) {
    // Digicam: CCD highlight bloom from near-clipped areas only
    float e = smoothstep(0.55, 1.0, l);
    return mix(vec3(e), c * e, 0.3) * 1.1;
  } else if (uMode == 14) {
    // VHS: soft tape highlight bleed
    float e = smoothstep(0.50, 1.0, l);
    return c * e;
  } else if (uMode == 15) {
    // Flash Noir: punchy cool-silver halation around bright rims, poles & highlights
    float ml = dot(c, vec3(0.30, 0.56, 0.14));
    float e = smoothstep(0.30, 0.86, ml);
    return vec3(pow(e, 1.10) * 1.35);
  } else if (uMode == 16) {
    // Flash Tri-X: tight silver-base halation on top ~10% highlights only
    float ml = dot(c, vec3(0.40, 0.50, 0.10));
    float e = smoothstep(0.50, 0.96, ml);
    return vec3(pow(e, 1.35) * 1.10);
  } else if (uMode == 17) {
    // Flash Strobe: aggressive Deep Glow extraction for blazing paparazzi halo + streaks
    float ml = dot(c, vec3(0.28, 0.60, 0.12));
    float e = smoothstep(0.22, 0.80, ml);
    return vec3(pow(e, 1.05) * 1.55);
  } else {
    // Monitor LED bleed
    float e = smoothstep(0.30, 0.95, l);
    return mix(vec3(e), c * e, 0.5) * 0.9;
  }
}

void main() {
  const float w[5] = float[5](0.204164, 0.180174, 0.123832, 0.066282, 0.027631);
  vec3 sum = extractBright(vUv) * w[0];
  sum += (extractBright(vUv + uStep * 1.4) + extractBright(vUv - uStep * 1.4)) * w[1];
  sum += (extractBright(vUv + uStep * 3.0) + extractBright(vUv - uStep * 3.0)) * w[2];
  sum += (extractBright(vUv + uStep * 4.8) + extractBright(vUv - uStep * 4.8)) * w[3];
  sum += (extractBright(vUv + uStep * 6.8) + extractBright(vUv - uStep * 6.8)) * w[4];
  outColor = vec4(sqrt(clamp(sum, 0.0, 1.0)), 1.0);
}
`

// Pass 2: Vertical 9-tap separable Gaussian blur (sqrt domain for smooth zero-band halo)
const BLOOM_V_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uBloomH;
uniform vec2 uStep;

void main() {
  const float w[5] = float[5](0.204164, 0.180174, 0.123832, 0.066282, 0.027631);
  vec3 sum = texture(uBloomH, clamp(vUv, 0.0, 1.0)).rgb * w[0];
  sum += (texture(uBloomH, clamp(vUv + uStep * 1.4, 0.0, 1.0)).rgb + texture(uBloomH, clamp(vUv - uStep * 1.4, 0.0, 1.0)).rgb) * w[1];
  sum += (texture(uBloomH, clamp(vUv + uStep * 3.0, 0.0, 1.0)).rgb + texture(uBloomH, clamp(vUv - uStep * 3.0, 0.0, 1.0)).rgb) * w[2];
  sum += (texture(uBloomH, clamp(vUv + uStep * 4.8, 0.0, 1.0)).rgb + texture(uBloomH, clamp(vUv - uStep * 4.8, 0.0, 1.0)).rgb) * w[3];
  sum += (texture(uBloomH, clamp(vUv + uStep * 6.8, 0.0, 1.0)).rgb + texture(uBloomH, clamp(vUv - uStep * 6.8, 0.0, 1.0)).rgb) * w[4];
  outColor = vec4(clamp(sum, 0.0, 1.0), 1.0);
}
`

// Temporal echo persistence pass for Flash Strobe shutter-drag ghost trails
const ECHO_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uCurr;
uniform sampler2D uPrevEcho;
uniform float uDecay;
uniform float uReset;

void main() {
  vec3 curr = texture(uCurr, clamp(vUv, 0.0, 1.0)).rgb;
  if (uReset > 0.5) {
    outColor = vec4(curr, 1.0);
    return;
  }
  vec3 prev = texture(uPrevEcho, clamp(vUv, 0.0, 1.0)).rgb;
  float currL = dot(curr, vec3(0.28, 0.60, 0.12));
  float prevL = dot(prev, vec3(0.28, 0.60, 0.12));
  // Bright-weighted persistence so dark backgrounds stay deep black while bright movers ghost cleanly
  float gate = smoothstep(0.26, 0.72, prevL);
  vec3 trail = prev * (uDecay * mix(0.28, 1.0, gate));
  vec3 outCol = max(curr, trail);
  outCol = mix(outCol, max(curr, prev * uDecay), 0.14 * (1.0 - smoothstep(0.0, 0.30, currL)));
  outColor = vec4(clamp(outCol, 0.0, 1.0), 1.0);
}
`

// Pass 3: Optical composite matching real Viryl Studio shaders + studio B&W / Film / Phosphor / Flash B&W
const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSrc;
uniform sampler2D uBloom;
uniform sampler2D uEcho;
uniform int uMode;          // 1=p.dot, 2=p.crt, 3=p.dither, 4=bw, 5=film, 6=dots, 7=godrays, 8=monitor,
                            // 9=teal, 10=golden, 11=midnight, 12=matte, 13=digicam, 14=vhs,
                            // 15=flash noir, 16=flash trix, 17=flash strobe
uniform int uSubMode;       // dots: 0=white,1=color | monitor: 0=tinted,1=rgb
uniform vec2 uResolution;
uniform float uRefScale;    // height / 1920.0
uniform float uCellPx;      // pitch/scanline/dither cell size in output px
uniform float uIntensity;
uniform float uGlow;        // flash glow/halation amount 0..1
uniform float uTime;
uniform vec3 uDark;
uniform vec3 uMid;
uniform vec3 uCore;
uniform vec3 uHalo;

const float PI = 3.14159265359;

vec3 toLinear(vec3 c) {
  return pow(max(c, 0.0), vec3(2.2));
}

vec3 toSrgb(vec3 c) {
  c = max(c, 0.0);
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return clamp(mix(lo, hi, step(vec3(0.0031308), c)), 0.0, 1.0);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float filmNoise(vec2 px, float seed) {
  return hash12(px + vec2(seed * 17.31, seed * 43.17)) - 0.5;
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Organic swirling directional brush-stroke grain biased near vertical (painterly dry-brush feel)
float flashBrushTexture(vec2 px, float resY, float timeSec) {
  float t = floor(timeSec * 12.0);
  // Normalize stroke scale to frame height so preview & 1080x1920 export show identical brushwork
  vec2 sp = px * (960.0 / max(resY, 1.0));
  vec2 flowCoord = sp * 0.015 + vec2(t * 0.11, -t * 0.08);
  float n1 = valueNoise(flowCoord);
  float n2 = valueNoise(flowCoord * 2.1 + vec2(17.3, 41.7));
  float angle = (n1 - 0.5) * 1.65 + (n2 - 0.5) * 0.70;
  float ca = cos(angle);
  float sa = sin(angle);
  vec2 r = vec2(ca * sp.x - sa * sp.y, sa * sp.x + ca * sp.y);
  // Fine elongated brush strokes + secondary counter-weave for rich oil-paint/dry-brush relief
  float f1 = valueNoise(vec2(r.x * 0.46, r.y * 0.09) + vec2(t * 1.3, t * 0.7));
  float f2 = valueNoise(vec2(r.x * 1.05 + 11.4, r.y * 0.22 - 7.1) + vec2(-t * 0.9, t * 1.7));
  float f3 = valueNoise(vec2(r.x * 0.20 - 5.2, r.y * 0.78 + 19.8) + vec2(t * 0.6, -t * 1.1));
  float ridge = 1.0 - abs(f1 * 2.0 - 1.0);
  float fine = (f2 - 0.5) * 0.92 + (f3 - 0.5) * 0.42;
  return (ridge - 0.52) * 1.15 + fine;
}

float flashLuma(vec3 lin) {
  return dot(toSrgb(lin), vec3(0.30, 0.56, 0.14));
}

float trixLuma(vec3 lin) {
  // Classic panchromatic Tri-X + Yellow #8 contrast weighting
  return dot(toSrgb(lin), vec3(0.40, 0.50, 0.10));
}

// Fast oriented 4-sector Kuwahara oil-paint filter (edge-preserving painterly brushwork)
float kuwaharaOriented(vec2 uv, vec2 texel, float angle, float radiusPx) {
  float ca = cos(angle);
  float sa = sin(angle);
  // Elongate slightly along tangent direction so brushstrokes flow cleanly along contours & curl field
  vec2 tx = vec2(ca, sa) * texel * radiusPx * 1.45;
  vec2 ty = vec2(-sa, ca) * texel * radiusPx * 0.68;

  float s[4];
  float sq[4];
  for (int q = 0; q < 4; q++) {
    vec2 dir = vec2(q == 1 || q == 3 ? 1.0 : -1.0, q >= 2 ? 1.0 : -1.0);
    float a = flashLuma(toLinear(texture(uSrc, clamp(uv, 0.0, 1.0)).rgb));
    float b = flashLuma(toLinear(texture(uSrc, clamp(uv + tx * dir.x, 0.0, 1.0)).rgb));
    float c = flashLuma(toLinear(texture(uSrc, clamp(uv + ty * dir.y, 0.0, 1.0)).rgb));
    float d = flashLuma(toLinear(texture(uSrc, clamp(uv + tx * dir.x * 0.85 + ty * dir.y * 0.85, 0.0, 1.0)).rgb));
    float m = (a + b + c + d) * 0.25;
    s[q] = m;
    sq[q] = (a * a + b * b + c * c + d * d) * 0.25 - m * m;
  }
  float bestMean = s[0];
  float bestVar = sq[0];
  for (int q = 1; q < 4; q++) {
    if (sq[q] < bestVar) {
      bestVar = sq[q];
      bestMean = s[q];
    }
  }
  return bestMean;
}

float luma709(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float bayer2(vec2 a) {
  a = mod(floor(a), 2.0);
  return fract(a.x * 0.5 + a.y * a.y * 0.75);
}

float bayer8(vec2 p) {
  p = floor(p);
  return bayer2(p) + bayer2(p * 0.5) * 0.25 + bayer2(p * 0.25) * 0.0625 + (0.5 / 64.0);
}

vec3 sampleCellAvg(vec2 centerUv, vec2 halfSpanUv) {
  vec3 a = toLinear(texture(uSrc, clamp(centerUv, 0.0, 1.0)).rgb);
  vec3 b = toLinear(texture(uSrc, clamp(centerUv + vec2(halfSpanUv.x, halfSpanUv.y), 0.0, 1.0)).rgb);
  vec3 c = toLinear(texture(uSrc, clamp(centerUv + vec2(-halfSpanUv.x, halfSpanUv.y), 0.0, 1.0)).rgb);
  vec3 d = toLinear(texture(uSrc, clamp(centerUv + vec2(halfSpanUv.x, -halfSpanUv.y), 0.0, 1.0)).rgb);
  vec3 e = toLinear(texture(uSrc, clamp(centerUv + vec2(-halfSpanUv.x, -halfSpanUv.y), 0.0, 1.0)).rgb);
  return (a * 2.0 + b + c + d + e) / 6.0;
}

vec3 softShoulder(vec3 x, float strength) {
  return x / (1.0 + x * strength) * (1.0 + strength);
}

// ---- Color-grade helpers (grades run on display-referred sRGB, like a LUT) ----

vec3 fromSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

// 1 inside +-inner degrees of center, fading to 0 at +-outer.
float hueBand(float hDeg, float center, float inner, float outer) {
  float d = abs(mod(hDeg - center + 540.0, 360.0) - 180.0);
  return 1.0 - smoothstep(inner, outer, d);
}

vec3 sCurve(vec3 x, float amount) {
  x = clamp(x, 0.0, 1.0);
  return mix(x, x * x * (3.0 - 2.0 * x), amount);
}

// Teal: dense cyan sky, navy-teal blacks, cool off-white highlights, peach skin kept warm.
// Channel curves fitted to the reference reel: blacks #041f3d, neutral whites ~#dcdee2.
vec3 gradeTeal(vec3 c) {
  vec3 hsv = rgb2hsv(c);
  float h = hsv.x * 360.0;
  float s = hsv.y;
  float v = hsv.z;

  float blueW = hueBand(h, 215.0, 30.0, 55.0) * smoothstep(0.06, 0.28, s);
  float greenW = hueBand(h, 115.0, 35.0, 60.0) * smoothstep(0.08, 0.30, s);
  float hh = h + (181.0 - h) * 0.9 * blueW + 10.0 * greenW * (1.0 - smoothstep(0.35, 0.7, v));
  s = mix(s, min(1.0, s * 2.4 + 0.12), blueW);
  s = mix(s, min(1.0, s * 1.15), greenW);
  v *= mix(1.0, 0.58, blueW);
  vec3 cool = sCurve(hsv2rgb(vec3(fract(hh / 360.0), s, v)), 0.22);
  float rTop = pow(cool.r, 4.0);
  cool = vec3(
    0.02 + 0.85 * mix(pow(cool.r, 1.75), cool.r, rTop),
    0.11 + 0.76 * pow(cool.g, 0.75),
    0.23 + 0.66 * cool.b
  );

  float warmW = hueBand(h, 22.0, 18.0, 38.0) * smoothstep(0.10, 0.26, hsv.y) * smoothstep(0.18, 0.42, hsv.z);
  float L = luma709(c);
  vec3 skin = pow(c, vec3(1.3)) * 0.82;
  skin = mix(vec3(luma709(skin)), skin, 1.15) + vec3(0.02, 0.11, 0.23) * (1.0 - L) * 0.35;
  return mix(cool, skin, warmW * 0.85);
}

// Golden hour: warm white balance, olive-gold greens, muted teal-ish blues, creamy lifted blacks.
vec3 gradeGolden(vec3 c) {
  vec3 hsv = rgb2hsv(c);
  float h = hsv.x * 360.0;
  float sw = smoothstep(0.06, 0.25, hsv.y);
  float greenW = hueBand(h, 110.0, 35.0, 60.0) * sw;
  float blueW = hueBand(h, 215.0, 35.0, 60.0) * sw;
  float warmW = hueBand(h, 30.0, 25.0, 45.0) * sw;
  h += (68.0 - h) * 0.35 * greenW;
  h += (195.0 - h) * 0.25 * blueW;
  float s = hsv.y * (1.0 + 0.18 * warmW) * mix(1.0, 0.85, greenW) * mix(1.0, 0.72, blueW);
  vec3 g = sCurve(hsv2rgb(vec3(fract(h / 360.0), clamp(s * 1.05, 0.0, 1.0), hsv.z)), 0.18);
  return vec3(
    0.045 + 0.955 * pow(g.r, 0.9),
    0.03 + 0.92 * g.g,
    0.025 + 0.78 * pow(g.b, 1.12)
  );
}

// Midnight: desaturated blue-hour night look with inky navy blacks; skin keeps a little warmth.
vec3 gradeMidnight(vec3 c) {
  vec3 hsv = rgb2hsv(c);
  float warmW = hueBand(hsv.x * 360.0, 22.0, 18.0, 38.0) * smoothstep(0.10, 0.26, hsv.y);
  float L = luma709(c);
  vec3 d = mix(vec3(L), c, mix(0.55, 0.8, warmW)) * 0.78;
  d = sCurve(d, 0.35);
  return vec3(
    0.012 + 0.84 * pow(d.r, 1.3),
    0.02 + 0.90 * pow(d.g, 1.15),
    0.055 + 0.93 * pow(d.b, 0.98)
  );
}

// Matte: soft pastel film-scan look, lifted milky blacks, sage greens, powder blues, warm highs.
vec3 gradeMatte(vec3 c) {
  vec3 hsv = rgb2hsv(c);
  float h = hsv.x * 360.0;
  float sw = smoothstep(0.06, 0.25, hsv.y);
  float greenW = hueBand(h, 110.0, 35.0, 60.0) * sw;
  float blueW = hueBand(h, 215.0, 35.0, 60.0) * sw;
  h += (85.0 - h) * 0.3 * greenW;
  h += (200.0 - h) * 0.3 * blueW;
  float s = hsv.y * 0.8 * mix(1.0, 0.75, greenW) * mix(1.0, 0.8, blueW);
  vec3 m = sCurve(hsv2rgb(vec3(fract(h / 360.0), s, hsv.z)), 0.12);
  float L = luma709(m);
  m = vec3(0.115, 0.11, 0.10) + (vec3(0.95, 0.93, 0.88) - vec3(0.115, 0.11, 0.10)) * m;
  m += vec3(-0.01, 0.006, 0.008) * (1.0 - smoothstep(0.0, 0.5, L));
  m += vec3(0.015, 0.004, -0.015) * smoothstep(0.5, 1.0, L);
  return m;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec3 orig = toLinear(texture(uSrc, vUv).rgb);
  vec3 bloomSqrt = texture(uBloom, vUv).rgb;
  vec3 bloomLin = bloomSqrt * bloomSqrt;
  float bloomL = luma709(bloomLin);
  vec2 centered = vUv - 0.5;
  float r2 = dot(centered, centered);
  vec3 outLin = orig;

  if (uMode == 6) {
    // -----------------------------------------------------------------
    // DOTS (1:1 Viryl Studio recording: crisp halftone dots on #060607)
    // -----------------------------------------------------------------
    float cellPx = max(uCellPx, 3.0);
    vec2 cellIdx = floor(px / cellPx);
    vec2 cellUv = (cellIdx + 0.5) * cellPx / uResolution;
    vec2 q = (0.28 * cellPx) / uResolution;
    vec3 cellCol = sampleCellAvg(cellUv, q);

    float L = luma709(cellCol);
    // Crisp halftone mapping matching zoom_dots_texture.png (tight black diamonds in sky, clean pinpoints in foliage)
    float Lc = smoothstep(0.04, 0.86, pow(max(L, 0.0), 0.88));
    vec2 local = fract(px / cellPx) - 0.5;
    float d = length(local) * 2.0;
    float aa = max(1.6 / cellPx, 0.055);

    // Unlit tiny substrate trace in pure black shadows
    vec3 bg = vec3(0.0018, 0.0018, 0.0022);
    float microR = 0.22;
    float microDot = smoothstep(microR + aa, microR - aa, d);
    bg += vec3(0.006) * microDot;

    float r = mix(0.20, 0.94, pow(Lc, 0.56));
    float disc = smoothstep(r + aa, r - aa, d);
    float rn = clamp(d / max(r, 0.01), 0.0, 1.0);
    // Crisp flat-ish dot interior with minimal edge rolloff (no neon phosphor wash)
    float edgeSoft = 1.0 - 0.10 * smoothstep(0.62, 1.0, rn);

    vec3 dotCol;
    if (uSubMode == 1) {
      // COLOR mode: vivid source RGB dots on black ground
      vec3 sat = mix(vec3(L), cellCol, 1.18);
      dotCol = max(sat, 0.0) * (1.12 + 0.14 * Lc) * edgeSoft;
    } else {
      // WHITE mode: clean neutral silver-white dots matching Viryl recording
      float shade = mix(0.06, 0.86, pow(Lc, 0.65)) * edgeSoft;
      dotCol = vec3(shade, shade, shade * 1.015);
    }

    outLin = bg + disc * dotCol;
  } else if (uMode == 7) {
    // -----------------------------------------------------------------
    // GOD RAYS (1:1 Viryl Studio recording: volumetric scatter + Pro-Mist)
    // -----------------------------------------------------------------
    float origL = luma709(orig);

    // 16-tap jittered volumetric radial light scatter marching toward elevated sky origin
    vec2 origin = vec2(0.46, 0.92);
    vec2 delta = (origin - vUv) * (0.56 / 16.0);
    float jitter = hash12(px + vec2(3.17, 7.41));
    vec2 sampleUv = vUv + delta * jitter;
    vec3 rays = vec3(0.0);
    float w = 1.0;
    float totalW = 0.0;
    for (int i = 0; i < 16; i++) {
      sampleUv += delta;
      vec3 s = texture(uBloom, clamp(sampleUv, 0.0, 1.0)).rgb;
      rays += (s * s) * w;
      totalW += w;
      w *= 0.91;
    }
    rays /= max(totalW, 0.001);

    // Silky warm atmospheric glow + directional shafts + gentle lifted olive-warm shadow veil
    vec3 warmBloom = bloomLin * vec3(1.04, 0.99, 0.88) * 0.40;
    vec3 warmRays = rays * vec3(1.06, 0.98, 0.84) * 0.56;
    vec3 shadowVeil = vec3(0.012, 0.010, 0.007) * (1.0 - smoothstep(0.0, 0.44, origL));
    vec3 haze = clamp(warmBloom + warmRays + shadowVeil, 0.0, 0.86);

    // Screen-style silky atmospheric blend so bright skies stay creamy without clipping harshly
    outLin = 1.0 - (1.0 - clamp(orig, 0.0, 1.0)) * (1.0 - haze);
    outLin *= mix(vec3(1.0), vec3(1.02, 0.995, 0.95), 0.35);
    outLin = softShoulder(outLin, 0.14);
  } else if (uMode == 8) {
    // -----------------------------------------------------------------
    // MONITOR (1:1 Viryl Studio recording: vertical LED bricks + gaps)
    // -----------------------------------------------------------------
    float cellW = max(uCellPx, 3.0);
    float cellH = cellW * 1.56;
    vec2 cellSize = vec2(cellW, cellH);
    vec2 cellIdx = floor(px / cellSize);
    vec2 cellUv = (cellIdx + 0.5) * cellSize / uResolution;
    vec2 q = (0.28 * cellSize) / uResolution;
    vec3 cellCol = sampleCellAvg(cellUv, q);

    vec2 local = fract(px / cellSize);
    // Crisp dark vertical & horizontal mortar gaps around each vertical brick
    float aaX = max(1.1 / cellW, 0.04);
    float aaY = max(1.1 / cellH, 0.03);
    float maskX = smoothstep(0.14 - aaX, 0.14 + aaX, local.x) * smoothstep(0.86 + aaX, 0.86 - aaX, local.x);
    float maskY = smoothstep(0.10 - aaY, 0.10 + aaY, local.y) * smoothstep(0.90 + aaY, 0.90 - aaY, local.y);
    float brick = maskX * maskY;

    // Subtle internal glass micro-texture inside each LED brick
    float subX = 0.88 + 0.12 * sin(local.x * PI * 3.0 - 0.5);
    float subY = 0.90 + 0.10 * sin(local.y * PI);
    float brickTex = subX * subY;

    vec3 mortar = vec3(0.0033, 0.0040, 0.0052); // #0b0d10 linear

    if (uSubMode == 1) {
      // Full-spectrum RGB sub-pixel stadium monitor mode
      float sub = local.x * 3.0;
      vec3 subMask = vec3(
        smoothstep(0.90, 0.15, abs(sub - 0.5)),
        smoothstep(0.90, 0.15, abs(sub - 1.5)),
        smoothstep(0.90, 0.15, abs(sub - 2.5))
      );
      vec3 rgbBrick = mix(cellCol * 1.38, cellCol * subMask * 2.25, 0.62) * brickTex + vec3(0.010);
      outLin = mortar + brick * rgbBrick + bloomLin * 0.16;
    } else {
      // Tinted swatch mode (e.g. Viryl default ice blue #b3c6fd) with subtle real-hue bleed in shadows
      float L = luma709(cellCol);
      float Lc = smoothstep(0.02, 0.92, pow(max(L, 0.0), 0.84));
      vec3 tintRamp = mix(uDark, mix(uMid, uCore, pow(Lc, 1.55)), Lc * 0.92 + 0.08);
      vec3 hybrid = mix(tintRamp, cellCol * 1.15, 0.22 * (1.0 - pow(Lc, 2.0)));
      outLin = mortar + brick * (hybrid * 1.16 * brickTex) + uMid * (bloomL * 0.14);
    }

    outLin *= 1.0 - 0.14 * r2;
    outLin = softShoulder(outLin, 0.14);
  } else if (uMode == 1) {
    // -----------------------------------------------------------------
    // Phosphor / Dot Matrix (Viryl MatrixWord dot & halo physics)
    // -----------------------------------------------------------------
    float cellPx = max(uCellPx, 2.0);
    vec2 cellIdx = floor(px / cellPx);
    vec2 cellCenterUv = (cellIdx + 0.5) * cellPx / uResolution;
    vec2 q = (0.28 * cellPx) / uResolution;
    vec3 cellCol = sampleCellAvg(cellCenterUv, q);

    float L = luma709(cellCol);
    float Lc = smoothstep(0.03, 0.96, pow(max(L, 0.0), 0.90));
    float wave = 0.965 + 0.035 * sin(cellIdx.x * 0.27 + cellIdx.y * 0.19 + uTime * 2.1) * cos(cellIdx.y * 0.31 - uTime * 1.3);
    float Lw = clamp(Lc * wave, 0.0, 1.0);

    vec2 local = fract(px / cellPx) - 0.5;
    float d = length(local) * 2.0;
    float aa = max(1.8 / cellPx, 0.06);

    float rBg = 0.78;
    float bgDot = smoothstep(rBg + aa, rBg - aa, d);
    vec3 substrate = uDark * 0.92 + uMid * (0.035 * bgDot);

    float r = mix(0.32, 0.92, pow(Lw, 0.65));
    float hotBoost = 1.0 + 0.10 * smoothstep(0.62, 0.92, Lw);
    float disc = smoothstep(r + aa, r - aa, d);
    float rn = clamp(d / max(r, 0.01), 0.0, 1.0);
    float coreFalloff = mix(1.0, 0.85, smoothstep(0.0, 0.7, rn)) * mix(1.0, 0.706, smoothstep(0.7, 1.0, rn));

    vec3 dotTint = mix(uMid, uCore, pow(Lw, 1.75));
    vec3 dotBody = dotTint * (Lw * hotBoost * coreFalloff * 1.24);

    float localHalo = exp(-d * d * 2.8) * pow(Lw, 1.45) * 0.26;
    vec3 cBloomSqrt = texture(uBloom, clamp(cellCenterUv, 0.0, 1.0)).rgb;
    float cBloomL = luma709(cBloomSqrt * cBloomSqrt);
    vec3 bloomCol = uHalo * (mix(bloomL, cBloomL, 0.25) * mix(0.42, 0.28, disc));

    outLin = substrate + disc * dotBody + uHalo * localHalo + bloomCol;
    outLin *= 1.0 - 0.18 * r2;
    outLin += filmNoise(px, floor(uTime * 24.0)) * 0.014 * (0.35 + 0.65 * Lw);
    outLin = softShoulder(outLin, 0.16);
  } else if (uMode == 2) {
    // -----------------------------------------------------------------
    // Phosphor / CRT (shadow mask + scanlines + curvature + halation)
    // -----------------------------------------------------------------
    vec2 uv = centered * (1.0 + 0.045 * r2) + 0.5;
    vec2 edge = smoothstep(vec2(0.0), vec2(0.006), uv) * smoothstep(vec2(0.0), vec2(0.006), 1.0 - uv);
    float bezel = edge.x * edge.y;

    float fringe = (1.35 * uRefScale) / max(uResolution.x, 1.0);
    vec3 sL = toLinear(texture(uSrc, clamp(uv - vec2(fringe, 0.0), 0.0, 1.0)).rgb);
    vec3 sC = toLinear(texture(uSrc, clamp(uv, 0.0, 1.0)).rgb);
    vec3 sR = toLinear(texture(uSrc, clamp(uv + vec2(fringe, 0.0), 0.0, 1.0)).rgb);
    float L = luma709(vec3(mix(sC.r, sR.r, 0.5), sC.g, mix(sC.b, sL.b, 0.5)));
    float Lc = smoothstep(0.02, 0.96, pow(max(L, 0.0), 0.90));

    float scanH = max(uCellPx, 1.8);
    float beamY = sin(uv.y * uResolution.y * PI / scanH);
    float scanline = mix(0.60, 1.0, pow(abs(beamY), 0.62));
    float scanW = mix(scanline, 1.0, 0.36 * Lc);

    float grilleX = uv.x * uResolution.x / max(scanH * 0.58, 1.2);
    vec3 triad = 0.87 + 0.13 * cos(6.2831853 * (grilleX + vec3(0.0, 0.333, 0.667)));
    vec3 mask = mix(vec3(1.0), triad, 0.52);

    vec3 bSq = texture(uBloom, clamp(uv, 0.0, 1.0)).rgb;
    float bL = luma709(bSq * bSq);

    float humY = fract(uTime * 0.12);
    float hum = exp(-pow((uv.y - humY) * 9.5, 2.0)) * 0.05;

    vec3 baseCol = mix(uDark, mix(uMid, uCore, pow(Lc, 1.55)), Lc);
    outLin = baseCol * scanW * mask * (1.18 + hum) + uHalo * (bL * 0.88);
    outLin *= 1.0 - 0.30 * r2;
    outLin += filmNoise(px, floor(uTime * 30.0)) * 0.024 * (0.25 + 0.75 * Lc);
    outLin *= bezel;
    outLin = softShoulder(outLin, 0.18);
  } else if (uMode == 3) {
    // -----------------------------------------------------------------
    // Phosphor / Dither (crisp 8x8 ordered Bayer stipple)
    // -----------------------------------------------------------------
    float ditherPx = max(uCellPx, 1.0);
    vec2 cellIdx = floor(px / ditherPx);
    vec2 cellUv = (cellIdx + 0.5) * ditherPx / uResolution;
    vec2 q = (0.30 * ditherPx) / uResolution;
    vec3 cellCol = sampleCellAvg(cellUv, q);

    float L = luma709(cellCol);
    float Lc = clamp(pow(max(L + 0.02, 0.0), 0.86), 0.0, 1.0);
    Lc = clamp((Lc - 0.5) * 1.32 + 0.52, 0.0, 1.0);

    float b = bayer8(cellIdx);
    float stipple = smoothstep(b - 0.13, b + 0.13, Lc);

    vec3 lit = mix(uMid, uCore, pow(Lc, 1.35));
    outLin = mix(uDark, lit, stipple) + uHalo * (bloomL * 0.24);
    outLin *= 1.0 - 0.14 * r2;
    outLin += filmNoise(px, floor(uTime * 18.0)) * 0.018;
    outLin = softShoulder(outLin, 0.12);
  } else if (uMode >= 9 && uMode <= 12) {
    // -----------------------------------------------------------------
    // Clean color grades: TEAL / GOLDEN / MIDNIGHT / MATTE
    // -----------------------------------------------------------------
    vec3 src = texture(uSrc, vUv).rgb;
    vec3 g = uMode == 9 ? gradeTeal(src) : uMode == 10 ? gradeGolden(src) : uMode == 11 ? gradeMidnight(src) : gradeMatte(src);
    outLin = fromSrgb(g);
    if (uMode == 10) {
      vec3 glow = bloomLin * vec3(1.0, 0.68, 0.36) * 0.34;
      outLin = 1.0 - (1.0 - clamp(outLin, 0.0, 1.0)) * (1.0 - glow);
    } else if (uMode == 11) {
      outLin += bloomLin * vec3(0.45, 0.68, 1.0) * 0.16;
    }
    float vig = uMode == 9 ? 0.12 : uMode == 10 ? 0.16 : uMode == 11 ? 0.26 : 0.08;
    outLin *= 1.0 - vig * smoothstep(0.06, 0.5, r2);
  } else if (uMode == 13) {
    // -----------------------------------------------------------------
    // DIGICAM (2000s CCD point-and-shoot: crunchy sharpening, cool WB,
    // punchy color, near-clipped bloom, blotchy chroma noise in shadows)
    // -----------------------------------------------------------------
    vec2 tx = vec2(max(uRefScale, 0.5)) / uResolution;
    vec3 c = texture(uSrc, vUv).rgb;
    vec3 nb = texture(uSrc, clamp(vUv + vec2(tx.x, 0.0), 0.0, 1.0)).rgb
            + texture(uSrc, clamp(vUv - vec2(tx.x, 0.0), 0.0, 1.0)).rgb
            + texture(uSrc, clamp(vUv + vec2(0.0, tx.y), 0.0, 1.0)).rgb
            + texture(uSrc, clamp(vUv - vec2(0.0, tx.y), 0.0, 1.0)).rgb;
    c = clamp(c + (c - nb * 0.25) * 1.1, 0.0, 1.0);
    c *= vec3(0.95, 1.0, 1.07);
    c = mix(vec3(luma709(c)), c, 1.25);
    c = pow(clamp((c - 0.03) * 1.14, 0.0, 1.0), vec3(0.84));
    float cl = luma709(c);
    vec2 blk = floor(px / max(2.0 * uRefScale, 1.0));
    float seed = floor(uTime * 15.0);
    vec3 nz = vec3(filmNoise(blk, seed), filmNoise(blk + 31.7, seed), filmNoise(blk + 77.3, seed));
    float shadowN = 1.0 - smoothstep(0.0, 0.45, cl);
    c += (nz - (nz.r + nz.g + nz.b) / 3.0) * 0.07 * shadowN + nz.g * 0.025 * shadowN;
    outLin = fromSrgb(c);
    vec3 glow = bloomLin * vec3(0.92, 0.98, 1.0) * 0.7;
    outLin = 1.0 - (1.0 - clamp(outLin, 0.0, 1.0)) * (1.0 - glow);
    outLin *= 1.0 - 0.10 * smoothstep(0.08, 0.5, r2);
  } else if (uMode == 14) {
    // -----------------------------------------------------------------
    // VHS (line jitter, smeared low-res chroma, edge ringing, lifted
    // blacks, scanlines, tracking band + head-switching noise)
    // -----------------------------------------------------------------
    float rs = max(uRefScale, 0.35);
    float seed = floor(uTime * 30.0);
    float line = floor(px.y / max(2.0 * rs, 1.0));
    float jitter = (hash12(vec2(line, seed)) - 0.5) * 0.0016 + sin(vUv.y * 9.0 + uTime * 1.7) * 0.0009;
    float bandY = 0.07 + 0.03 * sin(uTime * 0.9);
    float band = 1.0 - smoothstep(0.0, 0.03, abs(vUv.y - bandY));
    jitter += band * (hash12(vec2(line * 1.37, seed + 3.0)) - 0.5) * 0.018;
    float head = 1.0 - smoothstep(0.0, 0.022, vUv.y);
    jitter += head * (0.012 + 0.02 * hash12(vec2(line, seed + 9.0)));
    vec2 uv = vec2(vUv.x + jitter, vUv.y);

    const vec3 YW = vec3(0.299, 0.587, 0.114);
    float dx = rs / uResolution.x;
    float Y = dot(texture(uSrc, clamp(uv - vec2(1.5 * dx, 0.0), 0.0, 1.0)).rgb, YW) * 0.25
            + dot(texture(uSrc, clamp(uv, 0.0, 1.0)).rgb, YW) * 0.5
            + dot(texture(uSrc, clamp(uv + vec2(1.5 * dx, 0.0), 0.0, 1.0)).rgb, YW) * 0.25;
    float Ywide = (dot(texture(uSrc, clamp(uv - vec2(5.0 * dx, 0.0), 0.0, 1.0)).rgb, YW)
                 + dot(texture(uSrc, clamp(uv + vec2(5.0 * dx, 0.0), 0.0, 1.0)).rgb, YW)) * 0.5;
    Y += (Y - Ywide) * 0.5;
    vec2 iq = vec2(0.0);
    for (int i = 0; i < 8; i++) {
      vec3 s = texture(uSrc, clamp(uv + vec2((float(i) - 1.0) * 5.0 * dx, 0.0), 0.0, 1.0)).rgb;
      iq += vec2(dot(s, vec3(0.596, -0.274, -0.322)), dot(s, vec3(0.211, -0.523, 0.312)));
    }
    iq *= 1.2 / 8.0;
    vec3 c = clamp(vec3(
      Y + 0.956 * iq.x + 0.621 * iq.y,
      Y - 0.272 * iq.x - 0.647 * iq.y,
      Y - 1.106 * iq.x + 1.703 * iq.y
    ), 0.0, 1.0);
    float L = luma709(c);
    c = 0.07 + 0.86 * c;
    c += vec3(-0.008, 0.0, 0.02) * (1.0 - L) + vec3(0.02, 0.0, 0.01) * L;
    c *= 0.93 + 0.07 * sin(px.y * PI / max(1.5 * rs, 0.75));
    c += filmNoise(px, seed) * 0.05;
    c += step(0.985, hash12(vec2(floor(px.x / (3.0 * rs)), line + seed))) * band * 0.6;
    c += head * (hash12(px + seed) - 0.5) * 0.25;
    outLin = fromSrgb(c);
    outLin += bloomLin * vec3(1.0, 0.8, 0.85) * 0.14;
    outLin *= 1.0 - 0.2 * smoothstep(0.06, 0.5, r2);
  } else if (uMode == 4) {
    // -----------------------------------------------------------------
    // B&W (silver-gelatin: anchored S-curve + split tone + fine grain)
    // -----------------------------------------------------------------
    float L = dot(orig, vec3(0.26, 0.62, 0.12));
    float s = max(L, 0.0);
    float pivoted = pow(max(s / 0.18, 0.0), 1.18) * 0.18;
    float rolled = (pivoted / (1.0 + pivoted * 0.28)) * 1.12;
    float Lc = clamp(mix(s, rolled, 0.72), 0.0, 1.0);

    vec3 shadowTone = vec3(0.0028, 0.0031, 0.0044);   // #090a0d linear
    vec3 highlightTone = vec3(0.913, 0.896, 0.855);   // #f5f3ee linear
    outLin = mix(shadowTone, highlightTone, Lc);
    outLin += vec3(0.95, 0.94, 0.91) * (bloomL * 0.18);

    float grainMask = 0.18 + 0.82 * (4.0 * Lc * (1.0 - Lc));
    outLin += filmNoise(floor(px / max(uRefScale * 1.0, 0.6)), floor(uTime * 24.0)) * (0.042 * grainMask);
    outLin *= 1.0 - 0.14 * r2;
  } else if (uMode == 15) {
    // -----------------------------------------------------------------
    // Flash Noir (reference replica: oriented Kuwahara oil-paint +
    //             swirling flow-field brushwork + shutter-drag trail +
    //             velvety cool charcoal & Deep Glow silver halation)
    // -----------------------------------------------------------------
    vec2 tx = vec2(1.0) / max(uResolution, vec2(1.0));
    float kScale = max(uResolution.y / 960.0, 0.45);
    float gAmt = clamp(uGlow, 0.0, 1.0);

    // 1. Local image gradient for true edge-aligned painterly flow
    float lL = flashLuma(toLinear(texture(uSrc, clamp(vUv - vec2(tx.x * 1.5, 0.0), 0.0, 1.0)).rgb));
    float lR = flashLuma(toLinear(texture(uSrc, clamp(vUv + vec2(tx.x * 1.5, 0.0), 0.0, 1.0)).rgb));
    float lD = flashLuma(toLinear(texture(uSrc, clamp(vUv - vec2(0.0, tx.y * 1.5), 0.0, 1.0)).rgb));
    float lU = flashLuma(toLinear(texture(uSrc, clamp(vUv + vec2(0.0, tx.y * 1.5), 0.0, 1.0)).rgb));
    vec2 grad = vec2(lR - lL, lU - lD);
    float edgeMag = length(grad);
    float edgeAngle = atan(grad.x, -grad.y); // tangent along edge

    // Organic vertical-biased curl angle for flat shadows/backgrounds (matches gx/gy ~ 1.45)
    vec2 flowSp = px * (960.0 / max(uResolution.y, 1.0)) * 0.015 + vec2(floor(uTime * 12.0) * 0.08, 0.0);
    float curlAngle = (valueNoise(flowSp) - 0.5) * 1.55 + (valueNoise(flowSp * 2.1 + 17.3) - 0.5) * 0.65;
    float edgeW = smoothstep(0.04, 0.22, edgeMag);
    float brushAngle = mix(curlAngle, edgeAngle, edgeW * 0.72);

    // 2. Real oriented Kuwahara oil-paint stylization (flattens texture into silky painted planes, crisp edges)
    float lPaint = kuwaharaOriented(vUv, tx, brushAngle, 2.35 * kScale);
    float l0 = flashLuma(orig);
    float lStylized = mix(l0, lPaint, 0.74 * clamp(uIntensity, 0.0, 1.0));

    // 3. Kinetic horizontal shutter-drag highlight trail + crisp edge bite
    float dx = 0.0032;
    float lM1 = flashLuma(toLinear(texture(uSrc, clamp(vUv - vec2(dx * 0.9, 0.0), 0.0, 1.0)).rgb));
    float lP1 = flashLuma(toLinear(texture(uSrc, clamp(vUv + vec2(dx * 0.9, 0.0), 0.0, 1.0)).rgb));
    float lM2 = flashLuma(toLinear(texture(uSrc, clamp(vUv - vec2(dx * 2.0, 0.0), 0.0, 1.0)).rgb));
    float lP2 = flashLuma(toLinear(texture(uSrc, clamp(vUv + vec2(dx * 2.0, 0.0), 0.0, 1.0)).rgb));
    float lM3 = flashLuma(toLinear(texture(uSrc, clamp(vUv - vec2(dx * 3.4, 0.0), 0.0, 1.0)).rgb));
    float lP3 = flashLuma(toLinear(texture(uSrc, clamp(vUv + vec2(dx * 3.4, 0.0), 0.0, 1.0)).rgb));
    float lDrag = lStylized * 0.30 + (lM1 + lP1) * 0.18 + (lM2 + lP2) * 0.11 + (lM3 + lP3) * 0.06;
    float lPeak = max(lStylized, max(max(lM1, lP1) * 0.90, max(lM2, lP2) * 0.74));
    float lBase = mix(lStylized, lDrag, 0.48);
    float lSharp = clamp(lBase + (l0 - lDrag) * 0.34, 0.0, 1.0);
    float lMix = mix(lSharp, lPeak, smoothstep(0.50, 0.92, lPeak) * 0.54);

    // 4. Steep flash S-curve: sinks mid-darks into deep velvety charcoal, blasts whites luminous
    float curved = smoothstep(0.18, 0.83, lMix);
    curved = pow(clamp(curved, 0.0, 1.0), 1.58);
    curved = clamp(mix(curved, curved * curved * (3.0 - 2.0 * curved), 0.65), 0.0, 1.0);

    vec3 shadowTone = vec3(0.0056, 0.0055, 0.0068);
    vec3 highlightTone = vec3(0.950, 0.946, 0.968);
    vec3 monoSrgb = toSrgb(mix(shadowTone, highlightTone, curved));

    // 5. Tactile painterly dry-brush relief + clumpy shadow-weighted silver grain
    float brush = flashBrushTexture(px, uResolution.y, uTime);
    float fineGrain = filmNoise(floor(px * (1080.0 / max(uResolution.y, 1.0))), floor(uTime * 18.0));
    float brushMask = mix(1.0, 0.16, smoothstep(0.48, 0.94, curved));
    float grainMask = mix(0.82, 0.22, smoothstep(0.58, 0.95, curved));
    monoSrgb += brush * (0.072 * brushMask) + fineGrain * (0.036 * grainMask);
    monoSrgb += vec3(-0.0025, -0.002, 0.0055) * (1.0 - smoothstep(0.0, 0.58, curved));
    vec3 baseLin = fromSrgb(clamp(monoSrgb, 0.0, 1.0));

    // 6. Dual-layer Deep Glow silver halation scaled by Glow slider
    float bWide = bloomL;
    float bTight = pow(max(bloomL, 0.0), 0.58);
    float glowAmt = mix(0.0, 1.35, gAmt);
    vec3 glow = vec3(0.96, 0.97, 1.02) * clamp((bWide * 0.42 + bTight * 0.13) * glowAmt, 0.0, 0.88);
    outLin = 1.0 - (1.0 - clamp(baseLin, 0.0, 1.0)) * (1.0 - glow);
    outLin *= 1.0 - 0.20 * smoothstep(0.03, 0.50, r2);
  } else if (uMode == 16) {
    // -----------------------------------------------------------------
    // Flash Tri-X (pushed Kodak Tri-X 400 / Acros+Ye silver-gelatin:
    //              panchromatic mix, Rodinal micro-contrast acutance,
    //              creamy shoulder, coarse clumpy shadow-weighted grain
    //              & tight silver-base halation)
    // -----------------------------------------------------------------
    vec2 tx = vec2(1.0) / max(uResolution, vec2(1.0));
    float gAmt = clamp(uGlow, 0.0, 1.0);
    float l0 = trixLuma(orig);
    // Rodinal high-acutance edge bite (local 4-neighbor unsharp mask)
    float lNb = (
      trixLuma(toLinear(texture(uSrc, clamp(vUv + vec2(tx.x * 1.4, 0.0), 0.0, 1.0)).rgb)) +
      trixLuma(toLinear(texture(uSrc, clamp(vUv - vec2(tx.x * 1.4, 0.0), 0.0, 1.0)).rgb)) +
      trixLuma(toLinear(texture(uSrc, clamp(vUv + vec2(0.0, tx.y * 1.4), 0.0, 1.0)).rgb)) +
      trixLuma(toLinear(texture(uSrc, clamp(vUv - vec2(0.0, tx.y * 1.4), 0.0, 1.0)).rgb))
    ) * 0.25;
    float lAcu = clamp(l0 + (l0 - lNb) * 0.68, 0.0, 1.0);

    // Pushed +2 stop characteristic curve with creamy silver-gelatin highlight roll-off
    float pivoted = pow(max(lAcu, 0.0) / 0.34, 1.45) * 0.34;
    float rolled = pivoted / (1.0 + pivoted * 0.26) * 1.18;
    float lc = clamp(mix(rolled, smoothstep(0.08, 0.90, lAcu), 0.34), 0.0, 1.0);

    // Selenium darkroom split-tone: rich cool obsidian shadows -> warm archival paper whites
    vec3 shadowTone = vec3(0.0040, 0.0041, 0.0052);
    vec3 highlightTone = vec3(0.910, 0.896, 0.858);
    vec3 monoSrgb = toSrgb(mix(shadowTone, highlightTone, lc));

    // Authentic two-scale clumpy silver halide grain concentrated in shadows & midtones
    float normY = 1080.0 / max(uResolution.y, 1.0);
    float t24 = floor(uTime * 24.0);
    float crystal = filmNoise(floor(px * normY), t24);
    float clump = valueNoise(px * normY * 0.42 + vec2(t24 * 13.7, t24 * 29.3)) - 0.5;
    float shadowWeight = 0.28 + 0.72 * pow(1.0 - lc, 1.05);
    monoSrgb += (crystal * 0.068 + clump * 0.056) * shadowWeight;
    vec3 baseLin = fromSrgb(clamp(monoSrgb, 0.0, 1.0));

    // Tight silver-base halation kissing top ~10% highlights
    float bTight = pow(max(bloomL, 0.0), 0.82);
    vec3 glow = vec3(0.98, 0.96, 0.92) * clamp((bloomL * 0.30 + bTight * 0.08) * mix(0.0, 1.25, gAmt), 0.0, 0.60);
    outLin = 1.0 - (1.0 - clamp(baseLin, 0.0, 1.0)) * (1.0 - glow);
    outLin *= 1.0 - 0.18 * smoothstep(0.06, 0.55, r2);
  } else if (uMode == 17) {
    // -----------------------------------------------------------------
    // Flash Strobe (high-energy music video paparazzi / Shutterdrag:
    //               real temporal echo trail, horizontal anamorphic
    //               light streaks, intense Deep Glow & silver fringe)
    // -----------------------------------------------------------------
    float gAmt = clamp(uGlow, 0.0, 1.0);
    vec3 echoLin = toLinear(texture(uEcho, clamp(vUv, 0.0, 1.0)).rgb);
    float lCurr = flashLuma(orig);
    float lEcho = flashLuma(echoLin);
    // Blend temporal echo strongly on bright moving silhouettes while keeping darks pure
    float lSrc = max(lCurr, lEcho * 0.92);

    // Aggressive spatial shutter-drag highlight ghost trail
    float dx = 0.0052;
    float lM1 = flashLuma(toLinear(texture(uSrc, clamp(vUv - vec2(dx * 1.0, 0.0), 0.0, 1.0)).rgb));
    float lP1 = flashLuma(toLinear(texture(uSrc, clamp(vUv + vec2(dx * 1.0, 0.0), 0.0, 1.0)).rgb));
    float lM2 = flashLuma(toLinear(texture(uSrc, clamp(vUv - vec2(dx * 2.2, 0.0), 0.0, 1.0)).rgb));
    float lP2 = flashLuma(toLinear(texture(uSrc, clamp(vUv + vec2(dx * 2.2, 0.0), 0.0, 1.0)).rgb));
    float lM3 = flashLuma(toLinear(texture(uSrc, clamp(vUv - vec2(dx * 3.6, 0.0), 0.0, 1.0)).rgb));
    float lP3 = flashLuma(toLinear(texture(uSrc, clamp(vUv + vec2(dx * 3.6, 0.0), 0.0, 1.0)).rgb));
    float lTrail = max(lSrc, max(max(lM1, lP1) * 0.86, max(max(lM2, lP2) * 0.68, max(lM3, lP3) * 0.48)));
    float lMix = mix(lSrc, lTrail, smoothstep(0.42, 0.88, lTrail) * 0.65);

    // Razor-sharp paparazzi contrast curve
    float curved = smoothstep(0.16, 0.78, lMix);
    curved = pow(clamp(curved, 0.0, 1.0), 1.48);
    curved = clamp(mix(curved, curved * curved * (3.0 - 2.0 * curved), 0.58), 0.0, 1.0);

    // Subtle cool chromatic prism fringe strictly on high-contrast blazing edges (zero shadow tint)
    float fr = 0.0022 * smoothstep(0.58, 0.95, curved);
    float rawR = smoothstep(0.16, 0.78, flashLuma(toLinear(texture(uSrc, clamp(vUv + vec2(fr, 0.0), 0.0, 1.0)).rgb)));
    float rawB = smoothstep(0.16, 0.78, flashLuma(toLinear(texture(uSrc, clamp(vUv - vec2(fr, 0.0), 0.0, 1.0)).rgb)));
    float frR = pow(clamp(rawR, 0.0, 1.0), 1.48);
    float frB = pow(clamp(rawB, 0.0, 1.0), 1.48);
    frR = clamp(mix(frR, frR * frR * (3.0 - 2.0 * frR), 0.58), 0.0, 1.0);
    frB = clamp(mix(frB, frB * frB * (3.0 - 2.0 * frB), 0.58), 0.0, 1.0);
    float edgeGate = smoothstep(0.55, 0.92, curved) * clamp(abs(frR - frB) * 3.0, 0.0, 1.0);
    vec3 monoSrgb = toSrgb(mix(vec3(0.0038, 0.0040, 0.0054), vec3(0.96, 0.965, 0.99), curved));
    monoSrgb.r = mix(monoSrgb.r, toSrgb(mix(vec3(0.0038), vec3(0.96), frR)).r, 0.28 * edgeGate);
    monoSrgb.b = mix(monoSrgb.b, toSrgb(mix(vec3(0.0054), vec3(0.99), frB)).b, 0.36 * edgeGate);

    // Fine kinetic film grit
    float normY = 1080.0 / max(uResolution.y, 1.0);
    monoSrgb += filmNoise(floor(px * normY), floor(uTime * 24.0)) * (0.032 * mix(0.85, 0.20, curved));
    vec3 baseLin = fromSrgb(clamp(monoSrgb, 0.0, 1.0));

    // Silky 8-tap horizontal anamorphic light-streak flare from bloom texture (zero banding)
    vec3 streak = vec3(0.0);
    float stW = 0.0;
    for (int i = 1; i <= 8; i++) {
      float t = float(i) / 8.0;
      float off = t * 0.072;
      float w = exp(-t * t * 2.4);
      vec3 sL = texture(uBloom, clamp(vUv - vec2(off, 0.0), 0.0, 1.0)).rgb;
      vec3 sR = texture(uBloom, clamp(vUv + vec2(off, 0.0), 0.0, 1.0)).rgb;
      streak += (sL * sL + sR * sR) * w;
      stW += 2.0 * w;
    }
    streak /= max(stW, 0.001);
    float bWide = bloomL;
    float bTight = pow(max(bloomL, 0.0), 0.54);
    float glowAmt = mix(0.0, 1.42, gAmt);
    vec3 deepGlow = vec3(0.94, 0.97, 1.03) * ((bWide * 0.44 + bTight * 0.14 + luma709(streak) * 0.32) * glowAmt);
    outLin = 1.0 - (1.0 - clamp(baseLin, 0.0, 1.0)) * (1.0 - clamp(deepGlow, 0.0, 0.90));
    outLin *= 1.0 - 0.22 * smoothstep(0.03, 0.48, r2);
  } else {
    // -----------------------------------------------------------------
    // Film (exact sRGB cinema teal/cyan grade fitted to matched pair:
    //       WebGL2 & Canvas2D share identical sRGB math for ΔRGB ≤ 1)
    // -----------------------------------------------------------------
    vec3 origSrgb = texture(uSrc, vUv).rgb;
    float r = origSrgb.r;
    float g = origSrgb.g;
    float b = origSrgb.b;
    float l = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    // 1. Wide smooth cool/sky mask (no narrow cliffs -> zero halos/seams)
    float br = max(0.0, b - r);
    float gr = max(0.0, g - r);
    float coolRaw = smoothstep(0.00, 0.28, br * 0.90 + gr * 0.28);
    float hiSoft = smoothstep(0.74, 0.94, l) * (1.0 - smoothstep(0.04, 0.20, br));
    float cool = coolRaw * (1.0 - hiSoft * 0.90);

    // 2. Gentle warm/skin & green/foliage masks
    float warm = smoothstep(0.02, 0.26, r - b);
    float green = smoothstep(0.02, 0.22, g - b);

    // 3. Soft global film S-curve
    float or_ = mix(r, r * r * (3.0 - 2.0 * r), 0.28);
    float og_ = mix(g, g * g * (3.0 - 2.0 * g), 0.14);
    float ob_ = mix(b, b * b * (3.0 - 2.0 * b), 0.10);

    // 4. Deep moody cinema teal shift in cool/sky/shaded-pants zones
    float midBlue = smoothstep(0.55, 0.88, b);
    or_ *= 1.0 - (0.64 + 0.30 * midBlue) * cool;
    og_ = mix(og_, g * 0.61 + b * 0.03 + 0.03 * (1.0 - midBlue), cool * 0.78);
    ob_ = mix(ob_, b * 0.54 + g * 0.05 + 0.03 * (1.0 - midBlue), cool * 0.90);

    // 5. Emerald-teal shadow foliage + natural olive sunlit grass
    float sunG = smoothstep(0.42, 0.80, l);
    or_ *= 1.0 - 0.36 * green * (1.0 - sunG * 0.58);
    og_ = mix(og_, og_ * mix(1.22, 0.92, sunG) + 0.045 * (1.0 - sunG), green * 0.68);
    ob_ = mix(ob_, ob_ + 0.19 * (1.0 - sunG * 0.35), green * 0.78);

    // 6. Protected warm-tan skin tones (subtle desaturation, never pink)
    or_ = mix(or_, r * 0.80, warm * 0.52);
    og_ = mix(og_, g * 0.96, warm * 0.48);
    ob_ = mix(ob_, b * 0.92 + 0.085, warm * 0.52);

    // 7. Smooth deep navy-teal shadow split-tone lift (#022044)
    float shd = 1.0 - smoothstep(0.0, 0.50, l);
    shd = shd * shd;
    or_ *= 1.0 - 0.42 * shd;
    og_ += 0.092 * shd * (1.0 - warm * 0.55);
    ob_ += 0.215 * shd * (1.0 - warm * 0.55);

    // 8. Luminous white-mint highlight polish (#d0d9d6)
    float hi = smoothstep(0.58, 0.90, l) * (1.0 - cool);
    or_ = mix(or_, or_ * 0.99 + 0.015, hi);
    og_ = mix(og_, og_ * 1.04 + 0.020, hi);
    ob_ = mix(ob_, ob_ * 1.02 + 0.018, hi);

    // 9. Soft milky highlight shoulder
    or_ = or_ * 0.96 / (1.0 + max(0.0, or_ - 0.84) * 0.25);
    og_ = og_ * 0.97 / (1.0 + max(0.0, og_ - 0.84) * 0.22);
    ob_ = ob_ * 0.96 / (1.0 + max(0.0, ob_ - 0.84) * 0.22);

    vec3 gradedSrgb = clamp(vec3(or_, og_, ob_), 0.0, 1.0);
    // Subtle finishing touches (light enough to keep measured colors locked)
    gradedSrgb += bloomLin * vec3(0.86, 1.0, 0.99) * 0.06;
    float grainMask = 0.22 + 0.78 * (4.0 * clamp(l, 0.0, 1.0) * (1.0 - clamp(l, 0.0, 1.0)));
    gradedSrgb += filmNoise(floor(px / max(uRefScale * 1.0, 0.6)), floor(uTime * 24.0)) * (0.012 * grainMask);
    gradedSrgb *= 1.0 - 0.08 * r2;

    outColor = vec4(mix(origSrgb, clamp(gradedSrgb, 0.0, 1.0), clamp(uIntensity, 0.0, 1.0)), 1.0);
    return;
  }

  vec3 blended = mix(orig, max(outLin, 0.0), clamp(uIntensity, 0.0, 1.0));
  outColor = vec4(toSrgb(blended), 1.0);
}
`

// ---------------------------------------------------------------------------
// WebGL2 helpers
// ---------------------------------------------------------------------------

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Unable to create WebGL2 shader.')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown'
    gl.deleteShader(shader)
    throw new Error(`Shader compile failed: ${log}`)
  }
  return shader
}

function createProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc)
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc)
  const program = gl.createProgram()
  if (!program) {
    gl.deleteShader(vert)
    gl.deleteShader(frag)
    throw new Error('Unable to create WebGL2 program.')
  }
  gl.attachShader(program, vert)
  gl.attachShader(program, frag)
  gl.linkProgram(program)
  gl.deleteShader(vert)
  gl.deleteShader(frag)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'unknown'
    gl.deleteProgram(program)
    throw new Error(`Program link failed: ${log}`)
  }
  return program
}

function createTexture(gl: WebGL2RenderingContext, w = 1, h = 1): WebGLTexture {
  const tex = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  return tex
}

function createFbo(gl: WebGL2RenderingContext, tex: WebGLTexture): WebGLFramebuffer {
  const fbo = gl.createFramebuffer()!
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return fbo
}

function modeInt(filter: ActiveVideoFilter, phosphorMode: PhosphorMode, flashMode: FlashMode = DEFAULT_FLASH_MODE): number {
  switch (filter) {
    case 'dots':
      return 6
    case 'godrays':
      return 7
    case 'monitor':
      return 8
    case 'bw':
      return 4
    case 'flash':
      return flashMode === 'trix' ? 16 : flashMode === 'strobe' ? 17 : 15
    case 'film':
      return 5
    case 'phosphor':
      return phosphorMode === 'crt' ? 2 : phosphorMode === 'dither' ? 3 : 1
    case 'teal':
      return 9
    case 'golden':
      return 10
    case 'midnight':
      return 11
    case 'matte':
      return 12
    case 'digicam':
      return 13
    case 'vhs':
      return 14
    default:
      return 0
  }
}

/** Filters whose composite never reads the bloom texture, so both blur passes are skipped. */
const NO_BLOOM = new Set<ActiveVideoFilter>(['dots', 'teal', 'matte'])

const BLOOM_RADIUS: Partial<Record<ActiveVideoFilter, number>> = {
  flash: 0.0092,
  godrays: 0.0085,
  golden: 0.0075,
  digicam: 0.0065,
  midnight: 0.006,
  film: 0.0052,
  vhs: 0.004,
  monitor: 0.0038,
}

// ---------------------------------------------------------------------------
// CPU ports of the GLSL color grades (Canvas2D fallback). Keep in sync with gradeTeal & co.
// ---------------------------------------------------------------------------

type GradeFilter = 'teal' | 'golden' | 'midnight' | 'matte' | 'digicam' | 'vhs'
const GRADE_FILTERS = new Set<ActiveVideoFilter>(['teal', 'golden', 'midnight', 'matte', 'digicam', 'vhs'])

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const sCurve1 = (x: number, amount: number) => {
  x = clamp01(x)
  return x + (x * x * (3 - 2 * x) - x) * amount
}

function hueBand(h: number, center: number, inner: number, outer: number) {
  const d = Math.abs(((h - center + 540) % 360) - 180)
  return 1 - smoothstep(inner, outer, d)
}

function rgbToHsv(r: number, g: number, b: number): RGB {
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  let h = 0
  if (d > 1e-10) {
    if (max === r) h = ((g - b) / d + 6) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
  }
  return [h * 60, max > 1e-10 ? d / max : 0, max]
}

function hsvToRgb(h: number, s: number, v: number): RGB {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return [f(5), f(3), f(1)]
}

/** Grades one display-referred pixel (0..1) the same way the GLSL composite does, minus optics. */
function gradePixel(filter: GradeFilter, r: number, g: number, b: number): RGB {
  const [h, s0, v0] = rgbToHsv(r, g, b)
  if (filter === 'teal') {
    const blueW = hueBand(h, 215, 30, 55) * smoothstep(0.06, 0.28, s0)
    const greenW = hueBand(h, 115, 35, 60) * smoothstep(0.08, 0.3, s0)
    const hh = h + (181 - h) * 0.9 * blueW + 10 * greenW * (1 - smoothstep(0.35, 0.7, v0))
    let s = s0 + (Math.min(1, s0 * 2.4 + 0.12) - s0) * blueW
    s += (Math.min(1, s * 1.15) - s) * greenW
    const v = v0 * (1 + (0.58 - 1) * blueW)
    const [cr, cg, cb] = hsvToRgb(((hh % 360) + 360) % 360, s, v).map((x) => sCurve1(x, 0.22))
    const rTop = cr ** 4
    const cool: RGB = [0.02 + 0.85 * (cr ** 1.75 + (cr - cr ** 1.75) * rTop), 0.11 + 0.76 * cg ** 0.75, 0.23 + 0.66 * cb]
    const warmW = hueBand(h, 22, 18, 38) * smoothstep(0.1, 0.26, s0) * smoothstep(0.18, 0.42, v0) * 0.85
    const shade = (1 - luma(r, g, b)) * 0.35
    const base = [r, g, b].map((x) => x ** 1.3 * 0.82)
    const bl = luma(base[0], base[1], base[2])
    const skin = base.map((x, i) => bl + (x - bl) * 1.15 + [0.02, 0.11, 0.23][i] * shade)
    return [cool[0] + (skin[0] - cool[0]) * warmW, cool[1] + (skin[1] - cool[1]) * warmW, cool[2] + (skin[2] - cool[2]) * warmW]
  }
  if (filter === 'golden' || filter === 'matte') {
    const sw = smoothstep(0.06, 0.25, s0)
    const greenW = hueBand(h, 110, 35, 60) * sw
    const blueW = hueBand(h, 215, 35, 60) * sw
    if (filter === 'golden') {
      const warmW = hueBand(h, 30, 25, 45) * sw
      let hh = h + (68 - h) * 0.35 * greenW
      hh += (195 - hh) * 0.25 * blueW
      const s = s0 * (1 + 0.18 * warmW) * (1 - 0.15 * greenW) * (1 - 0.28 * blueW)
      const [gr, gg, gb] = hsvToRgb(((hh % 360) + 360) % 360, clamp01(s * 1.05), v0).map((x) => sCurve1(x, 0.18))
      return [0.045 + 0.955 * gr ** 0.9, 0.03 + 0.92 * gg, 0.025 + 0.78 * gb ** 1.12]
    }
    let hh = h + (85 - h) * 0.3 * greenW
    hh += (200 - hh) * 0.3 * blueW
    const s = s0 * 0.8 * (1 - 0.25 * greenW) * (1 - 0.2 * blueW)
    const m = hsvToRgb(((hh % 360) + 360) % 360, s, v0).map((x) => sCurve1(x, 0.12))
    const l = luma(m[0], m[1], m[2])
    const lo = 1 - smoothstep(0, 0.5, l)
    const hi = smoothstep(0.5, 1, l)
    return [
      0.115 + 0.835 * m[0] - 0.01 * lo + 0.015 * hi,
      0.11 + 0.82 * m[1] + 0.006 * lo + 0.004 * hi,
      0.1 + 0.78 * m[2] + 0.008 * lo - 0.015 * hi,
    ]
  }
  if (filter === 'midnight') {
    const warmW = hueBand(h, 22, 18, 38) * smoothstep(0.1, 0.26, s0)
    const l = luma(r, g, b)
    const k = 0.55 + 0.25 * warmW
    const [dr, dg, db] = [r, g, b].map((x) => sCurve1((l + (x - l) * k) * 0.78, 0.35))
    return [0.012 + 0.84 * dr ** 1.3, 0.02 + 0.9 * dg ** 1.15, 0.055 + 0.93 * db ** 0.98]
  }
  if (filter === 'digicam') {
    let [cr, cg, cb] = [r * 0.95, g, b * 1.07]
    const l = luma(cr, cg, cb)
    ;[cr, cg, cb] = [cr, cg, cb].map((x) => clamp01((l + (x - l) * 1.25 - 0.03) * 1.14) ** 0.84)
    return [cr, cg, cb]
  }
  // vhs tone only (no geometry in the fallback)
  const l = luma(r, g, b)
  const sat = [r, g, b].map((x) => clamp01(l + (x - l) * 1.2))
  return [
    0.07 + 0.86 * sat[0] - 0.008 * (1 - l) + 0.02 * l,
    0.07 + 0.86 * sat[1],
    0.07 + 0.86 * sat[2] + 0.02 * (1 - l) + 0.01 * l,
  ]
}

// ---------------------------------------------------------------------------
// High-craft Canvas2D fallback (zero black frames, never flat CSS/multiply hacks)
// ---------------------------------------------------------------------------

function makeCanvas2DFallback() {
  const work = document.createElement('canvas')
  const workCtx = work.getContext('2d', { willReadFrequently: true })!
  const glow = document.createElement('canvas')
  const glowCtx = glow.getContext('2d')!

  return function process2D(
    source: FilterSource,
    targetCtx: CanvasRenderingContext2D,
    width: number,
    height: number,
    filter: ActiveVideoFilter,
    opts: Required<Pick<FilterOptions, 'intensity' | 'dotsSize' | 'dotsColorMode' | 'monitorScheme' | 'phosphorScheme' | 'phosphorMode' | 'phosphorDensity' | 'flashMode' | 'flashGlow'>>,
    timeSec: number,
  ) {
    const k = Math.max(0, Math.min(1, opts.intensity))
    if (filter === 'none' || k <= 0.001) {
      targetCtx.drawImage(source, 0, 0, width, height)
      return
    }

    const refScale = height / 1920
    if (work.width !== width || work.height !== height) {
      work.width = width
      work.height = height
    }
    workCtx.clearRect(0, 0, width, height)
    workCtx.drawImage(source, 0, 0, width, height)

    if (filter === 'dots') {
      const cellPx = Math.max(4, Math.round((9 + (32 - 9) * opts.dotsSize) * (width / 1080)))
      const cols = Math.ceil(width / cellPx)
      const rows = Math.ceil(height / cellPx)
      if (glow.width !== cols || glow.height !== rows) {
        glow.width = cols
        glow.height = rows
      }
      glowCtx.drawImage(work, 0, 0, cols, rows)
      const pixels = glowCtx.getImageData(0, 0, cols, rows).data

      targetCtx.save()
      if (k < 0.999) targetCtx.drawImage(work, 0, 0, width, height)
      targetCtx.globalAlpha = k
      targetCtx.fillStyle = '#060607'
      targetCtx.fillRect(0, 0, width, height)

      for (let ry = 0; ry < rows; ry++) {
        for (let cx = 0; cx < cols; cx++) {
          const i = (ry * cols + cx) * 4
          const r0 = pixels[i]
          const g0 = pixels[i + 1]
          const b0 = pixels[i + 2]
          const l = (0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0) / 255
          const lc = Math.max(0, Math.min(1, (l ** 0.88 - 0.04) / 0.82))
          if (lc <= 0.03) continue
          const rad = cellPx * 0.47 * (0.22 + 0.78 * lc ** 0.56)
          if (opts.dotsColorMode === 'color') {
            targetCtx.fillStyle = `rgb(${Math.min(255, Math.round(r0 * 1.12))},${Math.min(255, Math.round(g0 * 1.12))},${Math.min(255, Math.round(b0 * 1.12))})`
          } else {
            const v = Math.round(20 + 216 * lc ** 0.65)
            targetCtx.fillStyle = `rgb(${v},${v},${Math.min(255, v + 2)})`
          }
          targetCtx.beginPath()
          targetCtx.arc((cx + 0.5) * cellPx, (ry + 0.5) * cellPx, rad, 0, Math.PI * 2)
          targetCtx.fill()
        }
      }
      targetCtx.restore()
      return
    }

    if (filter === 'monitor') {
      const cellW = Math.max(3, Math.round(width / 101))
      const cellH = Math.max(5, Math.round(cellW * 1.56))
      const cols = Math.ceil(width / cellW)
      const rows = Math.ceil(height / cellH)
      if (glow.width !== cols || glow.height !== rows) {
        glow.width = cols
        glow.height = rows
      }
      glowCtx.drawImage(work, 0, 0, cols, rows)
      const pixels = glowCtx.getImageData(0, 0, cols, rows).data
      const scheme = getMonitorColors(opts.monitorScheme)

      targetCtx.save()
      if (k < 0.999) targetCtx.drawImage(work, 0, 0, width, height)
      targetCtx.globalAlpha = k
      targetCtx.fillStyle = '#0b0d10'
      targetCtx.fillRect(0, 0, width, height)
      const bw = Math.max(1, cellW * 0.72)
      const bh = Math.max(1, cellH * 0.8)
      const ox = (cellW - bw) / 2
      const oy = (cellH - bh) / 2

      for (let ry = 0; ry < rows; ry++) {
        for (let cx = 0; cx < cols; cx++) {
          const i = (ry * cols + cx) * 4
          const r0 = pixels[i]
          const g0 = pixels[i + 1]
          const b0 = pixels[i + 2]
          if (scheme.isRainbow) {
            targetCtx.fillStyle = `rgb(${r0},${g0},${b0})`
          } else {
            const l = (0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0) / 255
            const lc = Math.max(0, Math.min(1, l ** 0.84))
            const [dr, dg, db] = scheme.darkBytes
            const [mr, mg, mb] = scheme.midBytes
            const [cr, cg, cb] = scheme.coreBytes
            const t = lc ** 1.55
            const tr = mr + (cr - mr) * t
            const tg = mg + (cg - mg) * t
            const tb = mb + (cb - mb) * t
            const rr = Math.round(dr + (tr - dr) * lc)
            const gg = Math.round(dg + (tg - dg) * lc)
            const bb = Math.round(db + (tb - db) * lc)
            targetCtx.fillStyle = `rgb(${rr},${gg},${bb})`
          }
          targetCtx.fillRect(cx * cellW + ox, ry * cellH + oy, bw, bh)
        }
      }
      targetCtx.restore()
      return
    }

    if (filter === 'godrays') {
      const bw = Math.max(16, Math.round(width / 12))
      const bh = Math.max(16, Math.round(height / 12))
      if (glow.width !== bw || glow.height !== bh) {
        glow.width = bw
        glow.height = bh
      }
      glowCtx.drawImage(work, 0, 0, bw, bh)
      targetCtx.save()
      targetCtx.drawImage(work, 0, 0, width, height)
      targetCtx.globalCompositeOperation = 'screen'
      targetCtx.globalAlpha = 0.55 * k
      targetCtx.filter = 'blur(18px) brightness(1.15)'
      targetCtx.drawImage(glow, 0, 0, width, height)
      targetCtx.restore()
      return
    }

    if (filter === 'phosphor') {
      const scheme = getPhosphorColors(opts.phosphorScheme)
      const [dr, dg, db] = scheme.darkBytes
      const [mr, mg, mb] = scheme.midBytes
      const [cr, cg, cb] = scheme.coreBytes
      const [hr, hg, hb] = scheme.haloBytes
      const basePx = opts.phosphorMode === 'dither' ? DITHER_CELL_REF[opts.phosphorDensity] : DOT_PITCH_REF[opts.phosphorDensity]
      const cellPx = Math.max(4, Math.round(basePx * refScale * (opts.phosphorMode === 'dither' ? 2.2 : 1)))
      const cols = Math.ceil(width / cellPx)
      const rows = Math.ceil(height / cellPx)

      if (glow.width !== cols || glow.height !== rows) {
        glow.width = cols
        glow.height = rows
      }
      glowCtx.drawImage(work, 0, 0, cols, rows)
      const pixels = glowCtx.getImageData(0, 0, cols, rows).data

      targetCtx.save()
      if (k < 0.999) targetCtx.drawImage(work, 0, 0, width, height)
      targetCtx.globalAlpha = k
      targetCtx.fillStyle = `rgb(${dr},${dg},${db})`
      targetCtx.fillRect(0, 0, width, height)

      for (let ry = 0; ry < rows; ry++) {
        for (let cx = 0; cx < cols; cx++) {
          const i = (ry * cols + cx) * 4
          const l = (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255
          const lc = Math.max(0, Math.min(1, l ** 0.92 * 1.12 - 0.04))
          const px = (cx + 0.5) * cellPx
          const py = (ry + 0.5) * cellPx
          const maxR = cellPx * 0.45

          targetCtx.fillStyle = `rgba(${mr},${mg},${mb},0.035)`
          targetCtx.beginPath()
          targetCtx.arc(px, py, maxR * 0.78, 0, Math.PI * 2)
          targetCtx.fill()

          if (lc > 0.04) {
            const r = maxR * (0.34 + 0.60 * lc ** 0.65)
            const t = lc ** 1.7
            const rr = Math.round(mr + (cr - mr) * t)
            const gg = Math.round(mg + (cg - mg) * t)
            const bb = Math.round(mb + (cb - mb) * t)
            if (lc > 0.42) {
              const halo = targetCtx.createRadialGradient(px, py, r * 0.25, px, py, r * 2.2)
              halo.addColorStop(0, `rgba(${hr},${hg},${hb},${(lc * 0.36).toFixed(3)})`)
              halo.addColorStop(1, `rgba(${hr},${hg},${hb},0)`)
              targetCtx.fillStyle = halo
              targetCtx.beginPath()
              targetCtx.arc(px, py, r * 2.2, 0, Math.PI * 2)
              targetCtx.fill()
            }
            const dotGrad = targetCtx.createRadialGradient(px, py, 0, px, py, r)
            dotGrad.addColorStop(0, `rgba(${rr},${gg},${bb},${lc.toFixed(3)})`)
            dotGrad.addColorStop(0.7, `rgba(${rr},${gg},${bb},${(lc * 0.85).toFixed(3)})`)
            dotGrad.addColorStop(1, `rgba(${rr},${gg},${bb},${(lc * 0.60).toFixed(3)})`)
            targetCtx.fillStyle = dotGrad
            targetCtx.beginPath()
            targetCtx.arc(px, py, r, 0, Math.PI * 2)
            targetCtx.fill()
          }
        }
      }
      targetCtx.restore()
      return
    }

    // Color grade / B&W / Film Canvas2D pixel kernel
    const img = workCtx.getImageData(0, 0, width, height)
    const d = img.data
    const seed = Math.floor(timeSec * 24)
    const ss = (a: number, b: number, x: number) => {
      const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a)
      return t * t * (3 - 2 * t)
    }
    const mix = (a: number, b: number, t: number) => a + (b - a) * t
    const c01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
    const grade = GRADE_FILTERS.has(filter) ? (filter as GradeFilter) : null
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255
      const g = d[i + 1] / 255
      const b = d[i + 2] / 255
      const n = (((i * 2654435761 + seed * 1013904223) >>> 0) / 4294967295 - 0.5)
      if (grade) {
        const [tr, tg, tb] = gradePixel(grade, r, g, b)
        d[i] = d[i] + (clamp01(tr) * 255 - d[i]) * k
        d[i + 1] = d[i + 1] + (clamp01(tg) * 255 - d[i + 1]) * k
        d[i + 2] = d[i + 2] + (clamp01(tb) * 255 - d[i + 2]) * k
      } else if (filter === 'flash') {
        // Canvas2D mirror for Flash B&W modes (Noir / Tri-X / Strobe)
        const fm = opts.flashMode
        const l = fm === 'trix'
          ? 0.40 * r + 0.50 * g + 0.10 * b
          : 0.30 * r + 0.56 * g + 0.14 * b
        let lc: number
        if (fm === 'trix') {
          const piv = (Math.max(l, 0) / 0.34) ** 1.45 * 0.34
          const rol = (piv / (1 + piv * 0.26)) * 1.18
          lc = c01(mix(rol, ss(0.08, 0.90, l), 0.34))
        } else {
          lc = ss(fm === 'strobe' ? 0.16 : 0.18, fm === 'strobe' ? 0.78 : 0.83, l)
          lc = lc ** (fm === 'strobe' ? 1.48 : 1.58)
          lc = c01(mix(lc, lc * lc * (3 - 2 * lc), fm === 'strobe' ? 0.58 : 0.65))
        }
        const pxIdx = i >> 2
        const normY = 960 / Math.max(height, 1)
        const pxX = (pxIdx % width) * normY
        const pxY = ((pxIdx / width) | 0) * normY
        const mask = mix(1.0, 0.16, ss(0.48, 0.94, lc))
        let base: number
        if (fm === 'trix') {
          const gr = n * 0.068 * (0.28 + 0.72 * (1 - lc) ** 1.05)
          base = 0.058 + (0.956 - 0.058) * lc + gr
          d[i] = d[i] + (c01(base) * 255 - d[i]) * k
          d[i + 1] = d[i + 1] + (c01(base - 0.005 * lc) * 255 - d[i + 1]) * k
          d[i + 2] = d[i + 2] + (c01(base + 0.006 * (1 - lc) - 0.018 * lc) * 255 - d[i + 2]) * k
        } else {
          const streak = fm === 'noir'
            ? (Math.sin(pxX * 0.46 + Math.sin(pxY * 0.055 + seed * 0.2) * 3.4) * 0.5 +
                Math.sin(pxX * 1.05 - pxY * 0.08 + seed * 0.7) * 0.5) * 0.036
            : 0
          const gr = (streak + n * 0.036) * mask
          base = (fm === 'strobe' ? 0.056 : 0.071) + (0.98 - (fm === 'strobe' ? 0.056 : 0.071)) * lc + gr
          const tr = c01(base - 0.0025 * (1 - lc)) * 255
          const tg = c01(base - 0.002 * (1 - lc)) * 255
          const tb = c01(base + 0.0055 * (1 - lc)) * 255
          d[i] = d[i] + (tr - d[i]) * k
          d[i + 1] = d[i + 1] + (tg - d[i + 1]) * k
          d[i + 2] = d[i + 2] + (tb - d[i + 2]) * k
        }
      } else if (filter === 'bw') {
        const l = 0.26 * r + 0.62 * g + 0.12 * b
        const lc = Math.max(0, Math.min(1, (l * 1.2) / (l + 0.35)))
        const gr = n * 0.04 * (0.2 + 0.8 * 4 * lc * (1 - lc))
        const tr = 9 + (245 - 9) * lc + gr * 255
        const tg = 10 + (243 - 10) * lc + gr * 255
        const tb = 13 + (238 - 13) * lc + gr * 255
        d[i] = d[i] + (Math.max(0, Math.min(255, tr)) - d[i]) * k
        d[i + 1] = d[i + 1] + (Math.max(0, Math.min(255, tg)) - d[i + 1]) * k
        d[i + 2] = d[i + 2] + (Math.max(0, Math.min(255, tb)) - d[i + 2]) * k
      } else {
        // Exact sRGB mirror of WebGL2 `uMode == 5` film grade
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b

        // 1. Wide smooth cool/sky mask
        const br = Math.max(0, b - r)
        const gr = Math.max(0, g - r)
        const coolRaw = ss(0.0, 0.28, br * 0.90 + gr * 0.28)
        const hiSoft = ss(0.74, 0.94, l) * (1 - ss(0.04, 0.20, br))
        const cool = coolRaw * (1 - hiSoft * 0.90)

        // 2. Gentle warm/skin & green/foliage masks
        const warm = ss(0.02, 0.26, r - b)
        const green = ss(0.02, 0.22, g - b)

        // 3. Soft global film S-curve
        let or_ = mix(r, r * r * (3 - 2 * r), 0.28)
        let og_ = mix(g, g * g * (3 - 2 * g), 0.14)
        let ob_ = mix(b, b * b * (3 - 2 * b), 0.10)

        // 4. Deep moody cinema teal shift in cool/sky/shaded-pants zones
        const midBlue = ss(0.55, 0.88, b)
        or_ *= 1 - (0.64 + 0.30 * midBlue) * cool
        og_ = mix(og_, g * 0.61 + b * 0.03 + 0.03 * (1 - midBlue), cool * 0.78)
        ob_ = mix(ob_, b * 0.54 + g * 0.05 + 0.03 * (1 - midBlue), cool * 0.90)

        // 5. Emerald-teal shadow foliage + natural olive sunlit grass
        const sunG = ss(0.42, 0.80, l)
        or_ *= 1 - 0.36 * green * (1 - sunG * 0.58)
        og_ = mix(og_, og_ * mix(1.22, 0.92, sunG) + 0.045 * (1 - sunG), green * 0.68)
        ob_ = mix(ob_, ob_ + 0.19 * (1 - sunG * 0.35), green * 0.78)

        // 6. Protected warm-tan skin tones
        or_ = mix(or_, r * 0.80, warm * 0.52)
        og_ = mix(og_, g * 0.96, warm * 0.48)
        ob_ = mix(ob_, b * 0.92 + 0.085, warm * 0.52)

        // 7. Smooth deep navy-teal shadow split-tone lift (#022044)
        let shd = 1 - ss(0.0, 0.50, l)
        shd = shd * shd
        or_ *= 1 - 0.42 * shd
        og_ += 0.092 * shd * (1 - warm * 0.55)
        ob_ += 0.215 * shd * (1 - warm * 0.55)

        // 8. Luminous white-mint highlight polish (#d0d9d6)
        const hi = ss(0.58, 0.90, l) * (1 - cool)
        or_ = mix(or_, or_ * 0.99 + 0.015, hi)
        og_ = mix(og_, og_ * 1.04 + 0.020, hi)
        ob_ = mix(ob_, ob_ * 1.02 + 0.018, hi)

        // 9. Soft milky highlight shoulder
        or_ = (or_ * 0.96) / (1 + Math.max(0, or_ - 0.84) * 0.25)
        og_ = (og_ * 0.97) / (1 + Math.max(0, og_ - 0.84) * 0.22)
        ob_ = (ob_ * 0.96) / (1 + Math.max(0, ob_ - 0.84) * 0.22)

        const cl = c01(l)
        const grainMask = 0.22 + 0.78 * (4 * cl * (1 - cl))
        const grn = n * (0.012 * grainMask)
        const tr = c01(c01(or_) + grn) * 255
        const tg = c01(c01(og_) + grn) * 255
        const tb = c01(c01(ob_) + grn) * 255
        d[i] = d[i] + (tr - d[i]) * k
        d[i + 1] = d[i + 1] + (tg - d[i + 1]) * k
        d[i + 2] = d[i + 2] + (tb - d[i + 2]) * k
      }
    }
    workCtx.putImageData(img, 0, 0)
    targetCtx.drawImage(work, 0, 0, width, height)
    if (filter === 'film' || filter === 'flash') {
      const isFlash = filter === 'flash'
      const bw = Math.max(16, Math.round(width / (isFlash ? 8 : 10)))
      const bh = Math.max(16, Math.round(height / (isFlash ? 8 : 10)))
      if (glow.width !== bw || glow.height !== bh) {
        glow.width = bw
        glow.height = bh
      }
      glowCtx.drawImage(work, 0, 0, bw, bh)
      targetCtx.save()
      targetCtx.globalCompositeOperation = 'screen'
      if (isFlash) {
        const gAmt = Math.max(0, Math.min(1, opts.flashGlow))
        const shift = Math.max(2, Math.round(width * (opts.flashMode === 'strobe' ? 0.006 : 0.003)))
        targetCtx.globalAlpha = (opts.flashMode === 'strobe' ? 0.24 : 0.14) * k * (0.4 + 0.6 * gAmt)
        targetCtx.filter = 'blur(2px) brightness(1.08)'
        targetCtx.drawImage(work, -shift, 0, width, height)
        targetCtx.drawImage(work, shift, 0, width, height)
        targetCtx.globalAlpha = (opts.flashMode === 'trix' ? 0.18 : opts.flashMode === 'strobe' ? 0.48 : 0.34) * k * gAmt
        targetCtx.filter = `blur(${opts.flashMode === 'trix' ? 14 : 22}px) brightness(1.22)`
        targetCtx.drawImage(glow, 0, 0, width, height)
      } else {
        targetCtx.globalAlpha = 0.05 * k
        targetCtx.filter = 'blur(14px) brightness(1.04)'
        targetCtx.drawImage(glow, 0, 0, width, height)
      }
      targetCtx.restore()
    }
  }
}

// ---------------------------------------------------------------------------
// Public reusable GPU filter processor
// ---------------------------------------------------------------------------

export function createFilterProcessor(): FilterProcessor {
  const fallback2D = makeCanvas2DFallback()
  const glCanvas = document.createElement('canvas')
  let gl: WebGL2RenderingContext | null = null
  let lost = false
  let disposed = false

  type GlState = {
    vao: WebGLVertexArrayObject
    bloomHProg: WebGLProgram
    bloomVProg: WebGLProgram
    echoProg: WebGLProgram
    compProg: WebGLProgram
    srcTex: WebGLTexture
    bloomATex: WebGLTexture
    bloomBTex: WebGLTexture
    echoATex: WebGLTexture
    echoBTex: WebGLTexture
    bloomAFbo: WebGLFramebuffer
    bloomBFbo: WebGLFramebuffer
    echoAFbo: WebGLFramebuffer
    echoBFbo: WebGLFramebuffer
    uBloomH: Record<string, WebGLUniformLocation | null>
    uBloomV: Record<string, WebGLUniformLocation | null>
    uEcho: Record<string, WebGLUniformLocation | null>
    uComp: Record<string, WebGLUniformLocation | null>
    curW: number
    curH: number
    curBW: number
    curBH: number
    curEW: number
    curEH: number
    echoRead: 0 | 1
    echoActive: boolean
    lastEchoTime: number
  }

  let state: GlState | null = null

  function destroyGlResources() {
    if (!gl || !state) {
      state = null
      return
    }
    gl.deleteTexture(state.srcTex)
    gl.deleteTexture(state.bloomATex)
    gl.deleteTexture(state.bloomBTex)
    gl.deleteTexture(state.echoATex)
    gl.deleteTexture(state.echoBTex)
    gl.deleteFramebuffer(state.bloomAFbo)
    gl.deleteFramebuffer(state.bloomBFbo)
    gl.deleteFramebuffer(state.echoAFbo)
    gl.deleteFramebuffer(state.echoBFbo)
    gl.deleteProgram(state.bloomHProg)
    gl.deleteProgram(state.bloomVProg)
    gl.deleteProgram(state.echoProg)
    gl.deleteProgram(state.compProg)
    gl.deleteVertexArray(state.vao)
    state = null
  }

  function initGlResources(ctx: WebGL2RenderingContext): GlState {
    const vao = ctx.createVertexArray()!
    const bloomHProg = createProgram(ctx, VERT_SRC, BLOOM_H_FRAG)
    const bloomVProg = createProgram(ctx, VERT_SRC, BLOOM_V_FRAG)
    const echoProg = createProgram(ctx, VERT_SRC, ECHO_FRAG)
    const compProg = createProgram(ctx, VERT_SRC, COMPOSITE_FRAG)
    const srcTex = createTexture(ctx, 1, 1)
    const bloomATex = createTexture(ctx, 1, 1)
    const bloomBTex = createTexture(ctx, 1, 1)
    const echoATex = createTexture(ctx, 1, 1)
    const echoBTex = createTexture(ctx, 1, 1)
    const bloomAFbo = createFbo(ctx, bloomATex)
    const bloomBFbo = createFbo(ctx, bloomBTex)
    const echoAFbo = createFbo(ctx, echoATex)
    const echoBFbo = createFbo(ctx, echoBTex)

    const loc = (prog: WebGLProgram, names: string[]) =>
      Object.fromEntries(names.map((n) => [n, ctx.getUniformLocation(prog, n)]))

    return {
      vao,
      bloomHProg,
      bloomVProg,
      echoProg,
      compProg,
      srcTex,
      bloomATex,
      bloomBTex,
      echoATex,
      echoBTex,
      bloomAFbo,
      bloomBFbo,
      echoAFbo,
      echoBFbo,
      uBloomH: loc(bloomHProg, ['uSrc', 'uMode', 'uStep']),
      uBloomV: loc(bloomVProg, ['uBloomH', 'uStep']),
      uEcho: loc(echoProg, ['uCurr', 'uPrevEcho', 'uDecay', 'uReset']),
      uComp: loc(compProg, [
        'uSrc',
        'uBloom',
        'uEcho',
        'uMode',
        'uSubMode',
        'uResolution',
        'uRefScale',
        'uCellPx',
        'uIntensity',
        'uGlow',
        'uTime',
        'uDark',
        'uMid',
        'uCore',
        'uHalo',
      ]),
      curW: 0,
      curH: 0,
      curBW: 0,
      curBH: 0,
      curEW: 0,
      curEH: 0,
      echoRead: 0,
      echoActive: false,
      lastEchoTime: -1,
    }
  }

  const onContextLost = (e: Event) => {
    e.preventDefault()
    lost = true
    state = null
  }
  const onContextRestored = () => {
    if (disposed || !gl) return
    lost = false
    try {
      state = initGlResources(gl)
    } catch {
      lost = true
      state = null
    }
  }

  try {
    const context = glCanvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    })
    if (context) {
      gl = context
      glCanvas.addEventListener('webglcontextlost', onContextLost)
      glCanvas.addEventListener('webglcontextrestored', onContextRestored)
      state = initGlResources(gl)
    }
  } catch {
    destroyGlResources()
    gl = null
    state = null
  }

  function ensureSize(ctx: WebGL2RenderingContext, s: GlState, width: number, height: number): boolean {
    const bw = Math.max(1, Math.ceil(width / 4))
    const bh = Math.max(1, Math.ceil(height / 4))
    const ew = Math.max(1, Math.ceil(width / 2))
    const eh = Math.max(1, Math.ceil(height / 2))
    if (s.curW === width && s.curH === height && s.curBW === bw && s.curBH === bh && s.curEW === ew && s.curEH === eh) return false
    glCanvas.width = width
    glCanvas.height = height
    ctx.bindTexture(ctx.TEXTURE_2D, s.bloomATex)
    ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, bw, bh, 0, ctx.RGBA, ctx.UNSIGNED_BYTE, null)
    ctx.bindTexture(ctx.TEXTURE_2D, s.bloomBTex)
    ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, bw, bh, 0, ctx.RGBA, ctx.UNSIGNED_BYTE, null)
    ctx.bindTexture(ctx.TEXTURE_2D, s.echoATex)
    ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ew, eh, 0, ctx.RGBA, ctx.UNSIGNED_BYTE, null)
    ctx.bindTexture(ctx.TEXTURE_2D, s.echoBTex)
    ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ew, eh, 0, ctx.RGBA, ctx.UNSIGNED_BYTE, null)
    s.curW = width
    s.curH = height
    s.curBW = bw
    s.curBH = bh
    s.curEW = ew
    s.curEH = eh
    s.echoActive = false
    return true
  }

  return {
    get backend(): 'webgl2' | 'canvas2d' {
      return gl && state && !lost ? 'webgl2' : 'canvas2d'
    },

    process(source, targetCtx, width, height, opts, timeSec = 0) {
      if (disposed || width <= 0 || height <= 0) return
      const filter = resolveVideoFilter(opts.filter)
      const resolved = {
        intensity: Math.max(0, Math.min(1, opts.intensity ?? (filter === 'godrays' ? DEFAULT_GODRAYS_INTENSITY : 1))),
        dotsSize: Math.max(0, Math.min(1, opts.dotsSize ?? DEFAULT_DOTS_SIZE)),
        dotsColorMode: opts.dotsColorMode ?? DEFAULT_DOTS_COLOR,
        monitorScheme: opts.monitorScheme ?? DEFAULT_MONITOR_SCHEME,
        phosphorScheme: opts.phosphorScheme ?? 'green',
        phosphorMode: opts.phosphorMode ?? 'dot',
        phosphorDensity: opts.phosphorDensity ?? 'med',
        flashMode: opts.flashMode ?? DEFAULT_FLASH_MODE,
        flashGlow: Math.max(0, Math.min(1, opts.flashGlow ?? DEFAULT_FLASH_GLOW)),
      }

      if (filter === 'none' || resolved.intensity <= 0.001) {
        if (state) state.echoActive = false
        targetCtx.drawImage(source, 0, 0, width, height)
        return
      }

      if (!gl || !state || lost) {
        fallback2D(source, targetCtx, width, height, filter, resolved, timeSec)
        return
      }

      try {
        const resized = ensureSize(gl, state, width, height)
        const mode = modeInt(filter, resolved.phosphorMode, resolved.flashMode)
        const refScale = height / 1920
        const aspect = width / height

        gl.bindVertexArray(state.vao)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, state.srcTex)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)

        if (!NO_BLOOM.has(filter)) {
          const radiusV =
            filter === 'phosphor'
              ? resolved.phosphorMode === 'dither'
                ? 0.0032
                : 0.0046
              : filter === 'flash'
                ? resolved.flashMode === 'trix'
                  ? 0.0048
                  : resolved.flashMode === 'strobe'
                    ? 0.0115
                    : 0.0096
                : BLOOM_RADIUS[filter] ?? 0.0036
          const stepX = radiusV / Math.max(aspect, 0.01)
          const stepY = radiusV

          gl.bindFramebuffer(gl.FRAMEBUFFER, state.bloomAFbo)
          gl.viewport(0, 0, state.curBW, state.curBH)
          gl.useProgram(state.bloomHProg)
          gl.uniform1i(state.uBloomH.uSrc, 0)
          gl.uniform1i(state.uBloomH.uMode, mode)
          gl.uniform2f(state.uBloomH.uStep, stepX, 0)
          gl.drawArrays(gl.TRIANGLES, 0, 3)

          gl.bindFramebuffer(gl.FRAMEBUFFER, state.bloomBFbo)
          gl.viewport(0, 0, state.curBW, state.curBH)
          gl.useProgram(state.bloomVProg)
          gl.activeTexture(gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, state.bloomATex)
          gl.uniform1i(state.uBloomV.uBloomH, 0)
          gl.uniform2f(state.uBloomV.uStep, 0, stepY)
          gl.drawArrays(gl.TRIANGLES, 0, 3)
        }

        // Optional temporal ping-pong echo pass for Flash Strobe motion trails
        let activeEchoTex: WebGLTexture = state.srcTex
        if (filter === 'flash' && resolved.flashMode === 'strobe') {
          const dt = timeSec - state.lastEchoTime
          const needsReset = resized || !state.echoActive || dt < -0.001 || dt > 0.12
          const pausedFrame = !needsReset && Math.abs(dt) < 0.001
          if (!pausedFrame) {
            const readIdx = state.echoRead
            const writeIdx: 0 | 1 = readIdx === 0 ? 1 : 0
            const prevTex = readIdx === 0 ? state.echoATex : state.echoBTex
            const targetFbo = writeIdx === 0 ? state.echoAFbo : state.echoBFbo
            gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo)
            gl.viewport(0, 0, state.curEW, state.curEH)
            gl.useProgram(state.echoProg)
            gl.activeTexture(gl.TEXTURE0)
            gl.bindTexture(gl.TEXTURE_2D, state.srcTex)
            gl.uniform1i(state.uEcho.uCurr, 0)
            gl.activeTexture(gl.TEXTURE1)
            gl.bindTexture(gl.TEXTURE_2D, prevTex)
            gl.uniform1i(state.uEcho.uPrevEcho, 1)
            gl.uniform1f(state.uEcho.uDecay, 0.72)
            gl.uniform1f(state.uEcho.uReset, needsReset ? 1.0 : 0.0)
            gl.drawArrays(gl.TRIANGLES, 0, 3)
            state.echoRead = writeIdx
            state.echoActive = true
            state.lastEchoTime = timeSec
          }
          activeEchoTex = state.echoRead === 0 ? state.echoATex : state.echoBTex
        } else {
          state.echoActive = false
        }

        // Pass 3: Optical composite to default framebuffer
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.viewport(0, 0, width, height)
        gl.useProgram(state.compProg)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, state.srcTex)
        gl.uniform1i(state.uComp.uSrc, 0)
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, state.bloomBTex)
        gl.uniform1i(state.uComp.uBloom, 1)
        gl.activeTexture(gl.TEXTURE2)
        gl.bindTexture(gl.TEXTURE_2D, activeEchoTex)
        gl.uniform1i(state.uComp.uEcho, 2)

        let cellPx = 12 * refScale
        let subMode = 0
        let dark: RGB = [0, 0, 0]
        let mid: RGB = [1, 1, 1]
        let core: RGB = [1, 1, 1]
        let halo: RGB = [1, 1, 1]

        if (filter === 'dots') {
          cellPx = (9 + (32 - 9) * resolved.dotsSize) * (width / 1080)
          subMode = resolved.dotsColorMode === 'color' ? 1 : 0
        } else if (filter === 'monitor') {
          cellPx = width / 101
          const ms = getMonitorColors(resolved.monitorScheme)
          subMode = ms.isRainbow ? 1 : 0
          dark = ms.dark
          mid = ms.mid
          core = ms.core
          halo = ms.mid
        } else if (filter === 'phosphor') {
          const cellRef =
            resolved.phosphorMode === 'crt'
              ? CRT_SCAN_REF[resolved.phosphorDensity]
              : resolved.phosphorMode === 'dither'
                ? DITHER_CELL_REF[resolved.phosphorDensity]
                : DOT_PITCH_REF[resolved.phosphorDensity]
          cellPx = cellRef * refScale
          const ps = getPhosphorColors(resolved.phosphorScheme)
          dark = ps.dark
          mid = ps.mid
          core = ps.core
          halo = ps.halo
        }

        gl.uniform1i(state.uComp.uMode, mode)
        gl.uniform1i(state.uComp.uSubMode, subMode)
        gl.uniform2f(state.uComp.uResolution, width, height)
        gl.uniform1f(state.uComp.uRefScale, refScale)
        gl.uniform1f(state.uComp.uCellPx, cellPx)
        gl.uniform1f(state.uComp.uIntensity, resolved.intensity)
        gl.uniform1f(state.uComp.uGlow, resolved.flashGlow)
        gl.uniform1f(state.uComp.uTime, timeSec)
        gl.uniform3f(state.uComp.uDark, dark[0], dark[1], dark[2])
        gl.uniform3f(state.uComp.uMid, mid[0], mid[1], mid[2])
        gl.uniform3f(state.uComp.uCore, core[0], core[1], core[2])
        gl.uniform3f(state.uComp.uHalo, halo[0], halo[1], halo[2])

        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.bindVertexArray(null)

        targetCtx.drawImage(glCanvas, 0, 0, width, height)
      } catch {
        fallback2D(source, targetCtx, width, height, filter, resolved, timeSec)
      }
    },

    dispose() {
      if (disposed) return
      disposed = true
      glCanvas.removeEventListener('webglcontextlost', onContextLost)
      glCanvas.removeEventListener('webglcontextrestored', onContextRestored)
      destroyGlResources()
      gl = null
      glCanvas.width = 0
      glCanvas.height = 0
    },
  }
}

/** Draws darken overlay, film grain, vignette, and letterbox bars identically across preview & export. */
export function drawOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opts: {
    darkOverlay: number
    grain: number
    vignette: boolean
    barShare: number
    grainPattern: CanvasPattern | null
    vignetteGradient: CanvasGradient
  },
) {
  if (opts.darkOverlay > 0) {
    ctx.fillStyle = `rgb(0 0 0 / ${opts.darkOverlay / 100})`
    ctx.fillRect(0, 0, width, height)
  }
  if (opts.grain > 0 && opts.grainPattern) {
    ctx.save()
    ctx.globalAlpha = (opts.grain / 100) * 0.38
    ctx.globalCompositeOperation = 'overlay'
    const ox = (Math.random() * 128) | 0
    const oy = (Math.random() * 128) | 0
    ctx.translate(ox, oy)
    ctx.fillStyle = opts.grainPattern
    ctx.fillRect(-ox, -oy, width + ox, height + oy)
    ctx.restore()
  }
  if (opts.vignette) {
    ctx.fillStyle = opts.vignetteGradient
    ctx.fillRect(0, 0, width, height)
  }
  if (opts.barShare > 0) {
    const bar = Math.round(height * opts.barShare)
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, width, bar)
    ctx.fillRect(0, height - bar, width, bar)
  }
}

// ---------------------------------------------------------------------------
// #6 Beat-synced transitions & #8 Auto color match (shared preview & export)
// ---------------------------------------------------------------------------

let transitionScratch: HTMLCanvasElement | null = null
let transitionScratchCtx: CanvasRenderingContext2D | null = null

function getTransitionScratch(width: number, height: number) {
  if (!transitionScratch) {
    transitionScratch = document.createElement('canvas')
    transitionScratchCtx = transitionScratch.getContext('2d', { alpha: false })
  }
  if (transitionScratch.width !== width || transitionScratch.height !== height) {
    transitionScratch.width = width
    transitionScratch.height = height
  }
  return { canvas: transitionScratch, ctx: transitionScratchCtx! }
}

/** Deterministic PRNG for repeatable glitch transitions across preview & MP4 export. */
function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123
  return x - Math.floor(x)
}

/** Applies a beat-synced cut transition with a smooth decay envelope (default 0.14s). */
export function drawTransition(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  type: TransitionType = 'none',
  localTime: number,
  duration = 0.14,
): void {
  if (type === 'none' || duration <= 0 || localTime < 0 || localTime >= duration) return
  const p = Math.max(0, Math.min(1, localTime / duration))
  const e = (1 - p) * (1 - p) // crisp onset, smooth cubic-like decay
  if (e <= 0.002) return

  if (type === 'flash') {
    const grad = ctx.createRadialGradient(
      width / 2,
      height / 2,
      0,
      width / 2,
      height / 2,
      Math.hypot(width, height) * 0.62,
    )
    grad.addColorStop(0, `rgba(255,255,255,${(0.72 * e).toFixed(3)})`)
    grad.addColorStop(1, `rgba(255,244,228,${(0.46 * e).toFixed(3)})`)
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
    return
  }

  if (type === 'dip') {
    ctx.save()
    ctx.fillStyle = `rgba(0,0,0,${(0.84 * e).toFixed(3)})`
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
    return
  }

  if (type === 'zoom') {
    const { canvas: scratch, ctx: sctx } = getTransitionScratch(width, height)
    sctx.drawImage(ctx.canvas, 0, 0, width, height)
    const z1 = 1 + 0.095 * e
    const z2 = 1 + 0.17 * e
    ctx.save()
    ctx.drawImage(scratch, (width - width * z1) / 2, (height - height * z1) / 2, width * z1, height * z1)
    ctx.globalAlpha = 0.42 * e
    ctx.drawImage(scratch, (width - width * z2) / 2, (height - height * z2) / 2, width * z2, height * z2)
    ctx.restore()
    return
  }

  if (type === 'glitch') {
    const { canvas: scratch, ctx: sctx } = getTransitionScratch(width, height)
    sctx.drawImage(ctx.canvas, 0, 0, width, height)
    const tick = Math.floor(localTime * 60) + 1
    const bands = 7
    ctx.save()
    for (let i = 0; i < bands; i++) {
      const y = Math.floor(hash01(tick * 13 + i * 7.3) * height)
      const h = Math.max(4, Math.floor((0.02 + hash01(tick * 19 + i * 11.7) * 0.09) * height))
      const dx = Math.round((hash01(tick * 29 + i * 5.1) - 0.5) * 0.09 * width * e)
      ctx.drawImage(scratch, 0, y, width, h, dx, y, width, h)
    }
    // Subtle cyan/magenta edge split + crisp scan tear bar
    ctx.globalCompositeOperation = 'screen'
    ctx.globalAlpha = 0.24 * e
    const shift = Math.max(2, Math.round(0.014 * width * e))
    ctx.drawImage(scratch, shift, 0, width, height)
    ctx.fillStyle = '#ff3b7f'
    ctx.fillRect(0, 0, shift, height)
    ctx.fillStyle = '#3de8ff'
    ctx.fillRect(width - shift, 0, shift, height)
    const tearY = Math.floor(hash01(tick * 41) * height)
    ctx.globalAlpha = 0.42 * e
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, tearY, width, Math.max(2, Math.round(height * 0.003)))
    ctx.restore()
  }
}

export type ColorStats = {
  meanR: number
  meanG: number
  meanB: number
  luma: number
}

let statsCanvas: HTMLCanvasElement | null = null
let statsCtx: CanvasRenderingContext2D | null = null

/** Computes fast trimmed mean RGB & luma (0..1) on a 32×32 downsample for cross-clip matching. */
export function computeColorStats(source: FilterSource): ColorStats {
  if (!statsCanvas) {
    statsCanvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
    statsCtx = statsCanvas.getContext('2d', { willReadFrequently: true })
  }
  const sctx = statsCtx!
  sctx.clearRect(0, 0, 32, 32)
  sctx.drawImage(source, 0, 0, 32, 32)
  const data = sctx.getImageData(0, 0, 32, 32).data

  let sr = 0, sg = 0, sb = 0, count = 0
  let ar = 0, ag = 0, ab = 0
  const total = 32 * 32
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255
    const g = data[i + 1] / 255
    const b = data[i + 2] / 255
    ar += r
    ag += g
    ab += b
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if (l > 0.03 && l < 0.97) {
      sr += r
      sg += g
      sb += b
      count++
    }
  }
  const n = count > 24 ? count : total
  const meanR = (count > 24 ? sr : ar) / n
  const meanG = (count > 24 ? sg : ag) / n
  const meanB = (count > 24 ? sb : ab) / n
  const luma = 0.2126 * meanR + 0.7152 * meanG + 0.0722 * meanB
  return { meanR, meanG, meanB, luma }
}

/** Gently normalizes exposure & white-balance bias toward a neutral target using fast GPU compositing. */
export function applyColorMatch(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stats: ColorStats,
): void {
  const targetLuma = 0.44
  const rawGain = targetLuma / Math.max(stats.luma, 0.12)
  const gain = Math.max(0.78, Math.min(1.28, rawGain))
  const adj = 1 + (gain - 1) * 0.55

  if (adj > 1.015) {
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    ctx.globalAlpha = Math.min(0.28, (adj - 1) * 0.85)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  } else if (adj < 0.985) {
    ctx.save()
    ctx.globalCompositeOperation = 'multiply'
    ctx.globalAlpha = Math.min(0.28, (1 - adj) * 0.9)
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }

  // Gentle white-balance neutralizer (preserves intentional moody neon casts)
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  const biasR = clamp((stats.luma - stats.meanR) * 0.34, -0.08, 0.08)
  const biasG = clamp((stats.luma - stats.meanG) * 0.34, -0.08, 0.08)
  const biasB = clamp((stats.luma - stats.meanB) * 0.34, -0.08, 0.08)
  const maxBias = Math.max(Math.abs(biasR), Math.abs(biasG), Math.abs(biasB))
  if (maxBias > 0.012) {
    const tr = Math.round(clamp(128 + biasR * 255 * 2.4, 64, 192))
    const tg = Math.round(clamp(128 + biasG * 255 * 2.4, 64, 192))
    const tb = Math.round(clamp(128 + biasB * 255 * 2.4, 64, 192))
    ctx.save()
    ctx.globalCompositeOperation = 'soft-light'
    ctx.globalAlpha = Math.min(0.26, maxBias * 3.0)
    ctx.fillStyle = `rgb(${tr},${tg},${tb})`
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }
}
