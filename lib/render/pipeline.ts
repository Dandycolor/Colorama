// Single-pass pixel pipeline shared by the preview worker, export and the
// main-thread fallback. Pure: no DOM access, so it runs inside a Web Worker.
//
// Order (unchanged from the original renderer):
//   clarity/sharpness (detail.ts) -> halation (film.ts) -> bloom/streaks (light.ts) -> LUT -> curves -> exposure/brightness/contrast -> tone ranges -> WB
//   -> user curves -> HSL -> user colour mixer -> saturation -> vibrance -> split toning -> fade -> grain -> film grain -> vignette
//
// Everything that depends only on settings is precomputed once per frame,
// and the per-pixel loop allocates nothing.

import { DEFAULT_GRAIN_SIZE, defaultLight, type CurvePoint, type HSLSettings, type PhotoSettings } from "../types"
import { applyDetail } from "./detail"
import { applyHalation, FilmGrain } from "./film"
import { applyLight } from "./light"
import { channelTables, mixerTable, mixPixel, sampleTable } from "../user-color"

/** Settings without the LUT payload — cheap to post to a worker. */
export type RenderSettings = Omit<PhotoSettings, "lutData">

export interface LutTable {
  /** RGBA pixels of the 2D-unwrapped 3D LUT (width = size * size, height = size). */
  data: Uint8ClampedArray
  size: number
  width: number
}

const GRAIN_AMOUNT = 60
/**
 * Grain is defined on a lattice of GRAIN_REF cells along the image's long
 * edge, so a 2048 px preview and a 6000 px export show the same grain (same
 * size relative to the frame, same pattern) instead of per-pixel noise that
 * gets ~3x finer, and visually weaker, at full resolution.
 */
const GRAIN_REF = 2048
const CURVE_BLEND = 0.35

/** Deterministic noise in [-0.5, 0.5) for a lattice point. */
function grainHash(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y + 0x9e3779b9, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296 - 0.5
}

const DEFAULT_CURVE: readonly CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 64, y: 64 },
  { x: 128, y: 128 },
  { x: 192, y: 192 },
  { x: 255, y: 255 },
]

const HSL_CHANNELS = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"] as const
const HSL_CENTERS = [0, 30, 60, 120, 180, 210, 270, 315]

function isDefaultCurve(points: CurvePoint[] | undefined): boolean {
  if (!points || points.length !== 5) return true
  return points.every(
    (p, i) => Math.abs(p.x - DEFAULT_CURVE[i].x) < 2 && Math.abs(p.y - DEFAULT_CURVE[i].y) < 2,
  )
}

function createCurveLUT(points: CurvePoint[]): Uint8Array {
  const lut = new Uint8Array(256)
  const sorted = [...points].sort((a, b) => a.x - b.x)
  for (let i = 0; i < 256; i++) {
    let p0 = sorted[0]
    let p1 = sorted[sorted.length - 1]
    for (let j = 0; j < sorted.length - 1; j++) {
      if (i >= sorted[j].x && i <= sorted[j + 1].x) {
        p0 = sorted[j]
        p1 = sorted[j + 1]
        break
      }
    }
    if (p1.x === p0.x) {
      lut[i] = Math.max(0, Math.min(255, p0.y))
    } else {
      const t = (i - p0.x) / (p1.x - p0.x)
      lut[i] = Math.max(0, Math.min(255, Math.round(p0.y + t * (p1.y - p0.y))))
    }
  }
  return lut
}

/** Hue (0..360) -> HSL channel index, same buckets as before. */
function channelIndex(hue: number): number {
  if (hue < 15 || hue >= 345) return 0
  if (hue < 45) return 1
  if (hue < 75) return 2
  if (hue < 165) return 3
  if (hue < 195) return 4
  if (hue < 255) return 5
  if (hue < 285) return 6
  return 7
}

// Scratch buffers so the hot loop never allocates tuples.
const hsl = new Float64Array(3)
const rgb = new Float64Array(3)
const px = new Float64Array(3)

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255
  g /= 255
  b /= 255
  const max = r > g ? (r > b ? r : b) : g > b ? g : b
  const min = r < g ? (r < b ? r : b) : g < b ? g : b
  let h = 0
  let s = 0
  const l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
    else if (max === g) h = ((b - r) / d + 2) / 6
    else h = ((r - g) / d + 4) / 6
  }
  hsl[0] = h * 360
  hsl[1] = s * 100
  hsl[2] = l * 100
}

function hue2rgb(p: number, q: number, t: number) {
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

function hslToRgb(h: number, s: number, l: number) {
  h /= 360
  s /= 100
  l /= 100
  if (s === 0) {
    rgb[0] = rgb[1] = rgb[2] = Math.round(l * 255)
    return
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  rgb[0] = Math.round(hue2rgb(p, q, h + 1 / 3) * 255)
  rgb[1] = Math.round(hue2rgb(p, q, h) * 255)
  rgb[2] = Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
}

interface Prepared {
  identity: boolean
  lut: LutTable | null
  lutFactor: number
  curveR: Float32Array | null
  curveG: Float32Array | null
  curveB: Float32Array | null
  exposure: number
  brightness: number
  contrast: number
  highlights: number
  shadows: number
  whites: number
  blacks: number
  temperature: number
  tint: number
  hslAdj: Float64Array | null // 8 channels x (hue, sat, lum)
  saturation: number
  vibrance: number
  split: RenderSettings["splitToning"] | null
  fade: number
  grain: number
  vignette: number
  filmGrain: number
  userCurves: ReturnType<typeof channelTables>
  mixer: Float32Array | null
}

function prepare(s: RenderSettings, lut: LutTable | null): Prepared {
  const curves = s.curves
  let curveR: Float32Array | null = null
  let curveG: Float32Array | null = null
  let curveB: Float32Array | null = null
  if (curves) {
    const rgbL = isDefaultCurve(curves.rgb) ? null : createCurveLUT(curves.rgb)
    const rL = isDefaultCurve(curves.red) ? null : createCurveLUT(curves.red)
    const gL = isDefaultCurve(curves.green) ? null : createCurveLUT(curves.green)
    const bL = isDefaultCurve(curves.blue) ? null : createCurveLUT(curves.blue)
    if (rgbL || rL || gL || bL) {
      const build = (ch: Uint8Array | null) => {
        const t = new Float32Array(256)
        for (let v = 0; v < 256; v++) {
          let c = rgbL ? rgbL[v] : v
          if (ch) c = ch[c]
          t[v] = v + (c - v) * CURVE_BLEND
        }
        return t
      }
      curveR = build(rL)
      curveG = build(gL)
      curveB = build(bL)
    }
  }

  let hslAdj: Float64Array | null = null
  if (s.hsl) {
    const adj = new Float64Array(24)
    let any = false
    HSL_CHANNELS.forEach((key, i) => {
      const a = s.hsl[key as keyof HSLSettings]
      if (!a) return
      adj[i * 3] = a.hue
      adj[i * 3 + 1] = a.saturation
      adj[i * 3 + 2] = a.luminance
      if (a.hue || a.saturation || a.luminance) any = true
    })
    if (any) hslAdj = adj
  }

  const st = s.splitToning
  const split = st && (st.highlightSaturation > 0 || st.shadowSaturation > 0) ? st : null

  const p: Prepared = {
    identity: false,
    lut: lut && s.lutIntensity > 0 ? lut : null,
    lutFactor: s.lutIntensity / 100,
    curveR,
    curveG,
    curveB,
    exposure: s.exposure ? Math.pow(2, s.exposure / 200) : 1,
    brightness: (s.brightness / 100) * 15,
    contrast: (s.contrast + 100) / 100,
    highlights: s.highlights / 100,
    shadows: s.shadows / 100,
    whites: (s.whites || 0) / 100,
    blacks: (s.blacks || 0) / 100,
    temperature: s.temperature * 0.1,
    tint: s.tint * 0.08,
    hslAdj,
    saturation: (s.saturation + 100) / 100,
    vibrance: s.vibrance / 100,
    split,
    fade: (s.fade || 0) / 100,
    grain: s.grain > 0 ? s.grain / 100 : 0,
    vignette: s.vignette > 0 ? s.vignette / 100 : 0,
    filmGrain: s.filmGrain || 0,
    userCurves: channelTables(s.userCurves),
    mixer: mixerTable(s.userHsl),
  }
  p.identity =
    !p.lut &&
    !curveR &&
    !s.exposure &&
    !s.brightness &&
    !s.contrast &&
    !s.highlights &&
    !s.shadows &&
    !p.whites &&
    !p.blacks &&
    !s.temperature &&
    !s.tint &&
    !hslAdj &&
    !s.saturation &&
    !s.vibrance &&
    !split &&
    p.fade <= 0 &&
    !p.grain &&
    !p.vignette &&
    !p.filmGrain &&
    !p.userCurves &&
    !p.mixer
  return p
}

/** Applies all adjustments to RGBA pixels in place. */
export function renderPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  settings: RenderSettings,
  lut: LutTable | null,
): void {
  if (settings.clarity || settings.sharpen) {
    applyDetail(data, width, height, settings.clarity || 0, settings.sharpen || 0)
  }

  if (settings.halation) applyHalation(data, width, height, settings.halation)
  if (settings.bloom || settings.streaks) {
    applyLight(data, width, height, {
      bloom: settings.bloom ?? 0,
      streaks: settings.streaks ?? 0,
      threshold: settings.lightThreshold ?? defaultLight.lightThreshold,
      length: settings.streakLength ?? defaultLight.streakLength,
      temperature: settings.streakTemperature ?? defaultLight.streakTemperature,
    })
  }

  const p = prepare(settings, lut)
  if (p.identity) return

  const {
    lutFactor,
    curveR,
    curveG,
    curveB,
    exposure,
    brightness,
    contrast,
    highlights,
    shadows,
    whites,
    blacks,
    temperature,
    tint,
    hslAdj,
    saturation,
    vibrance,
    split,
    fade,
    grain,
    vignette,
    mixer,
  } = p
  const film = p.filmGrain ? new FilmGrain(width, height, p.filmGrain, settings.filmGrainSize ?? DEFAULT_GRAIN_SIZE) : null
  const userR = p.userCurves ? p.userCurves[0] : null
  const userG = p.userCurves ? p.userCurves[1] : null
  const userB = p.userCurves ? p.userCurves[2] : null
  const lutData = p.lut ? p.lut.data : null
  const lutSize = p.lut ? p.lut.size : 0
  const lutWidth = p.lut ? p.lut.width : 0
  const lutScale = (lutSize - 1) / 255
  const lutMax = lutSize - 1
  const doExposure = settings.exposure !== 0
  const doBrightness = settings.brightness !== 0
  const doContrast = settings.contrast !== 0
  const doHighlights = settings.highlights !== 0
  const doShadows = settings.shadows !== 0
  const doTemp = settings.temperature !== 0
  const doTint = settings.tint !== 0
  const doSat = settings.saturation !== 0
  const doVib = settings.vibrance !== 0
  const fadeAmount = fade * 10
  const fadeMult = 1 - fade * 0.05
  // Lattice cell size in pixels. Below 1 (small renders such as thumbnails)
  // each pixel averages several cells, so the visible amplitude drops.
  const grainCell = Math.max(width, height) / GRAIN_REF
  const grainStep = grainCell > 1 ? 1 / grainCell : 1
  const grainAmp = grain * GRAIN_AMOUNT * Math.min(1, grainCell)
  let gx0 = -1
  let g00 = 0
  let g10 = 0
  let g01 = 0
  let g11 = 0

  const splitMid = split ? 50 + split.balance * 0.25 : 0

  const cx = width / 2
  const cy = height / 2
  const vigK = vignette ? (vignette * 0.8) / Math.sqrt(cx * cx + cy * cy) : 0

  let i = 0
  for (let y = 0; y < height; y++) {
    const dy2 = (y - cy) * (y - cy)
    // Grain lattice row: bilinear between two rows of cells.
    const gy = y * grainStep
    const gy0 = gy | 0
    const wy = gy - gy0
    const wyA = 1 - wy
    // Normalising by sqrt(sum of squared weights) keeps the noise strength
    // the same between lattice points and on them (no visible grid).
    const ny = wyA * wyA + wy * wy
    gx0 = -1
    if (film) film.startRow(y)
    for (let x = 0; x < width; x++, i += 4) {
      let r = data[i]
      let g = data[i + 1]
      let b = data[i + 2]

      if (lutData) {
        // Trilinear interpolation between the 8 surrounding grid points, so
        // small LUTs (16³–33³) don't produce banding.
        const fr = r * lutScale
        const fg = g * lutScale
        const fb = b * lutScale
        const r0 = fr | 0
        const g0 = fg | 0
        const b0 = fb | 0
        const dr = fr - r0
        const dg = fg - g0
        const db = fb - b0
        const sr = r0 < lutMax ? 4 : 0
        const sg = g0 < lutMax ? lutWidth * 4 : 0
        const sb = b0 < lutMax ? lutSize * 4 : 0
        const p000 = (g0 * lutWidth + r0 + b0 * lutSize) * 4
        const p100 = p000 + sr
        const p010 = p000 + sg
        const p110 = p010 + sr
        const p001 = p000 + sb
        const p101 = p001 + sr
        const p011 = p001 + sg
        const p111 = p011 + sr
        const w000 = (1 - dr) * (1 - dg) * (1 - db)
        const w100 = dr * (1 - dg) * (1 - db)
        const w010 = (1 - dr) * dg * (1 - db)
        const w110 = dr * dg * (1 - db)
        const w001 = (1 - dr) * (1 - dg) * db
        const w101 = dr * (1 - dg) * db
        const w011 = (1 - dr) * dg * db
        const w111 = dr * dg * db
        const lr =
          lutData[p000] * w000 + lutData[p100] * w100 + lutData[p010] * w010 + lutData[p110] * w110 +
          lutData[p001] * w001 + lutData[p101] * w101 + lutData[p011] * w011 + lutData[p111] * w111
        const lg =
          lutData[p000 + 1] * w000 + lutData[p100 + 1] * w100 + lutData[p010 + 1] * w010 + lutData[p110 + 1] * w110 +
          lutData[p001 + 1] * w001 + lutData[p101 + 1] * w101 + lutData[p011 + 1] * w011 + lutData[p111 + 1] * w111
        const lb =
          lutData[p000 + 2] * w000 + lutData[p100 + 2] * w100 + lutData[p010 + 2] * w010 + lutData[p110 + 2] * w110 +
          lutData[p001 + 2] * w001 + lutData[p101 + 2] * w101 + lutData[p011 + 2] * w011 + lutData[p111 + 2] * w111
        // Rounded to 8-bit: the curve tables below are indexed by integer value.
        r = Math.round(r + (lr - r) * lutFactor)
        g = Math.round(g + (lg - g) * lutFactor)
        b = Math.round(b + (lb - b) * lutFactor)
      }

      if (curveR) {
        r = curveR[r]
        g = curveG![g]
        b = curveB![b]
      }

      if (doExposure) {
        r *= exposure
        g *= exposure
        b *= exposure
      }
      if (doBrightness) {
        r += brightness
        g += brightness
        b += brightness
      }
      if (doContrast) {
        r = (r - 127.5) * contrast + 127.5
        g = (g - 127.5) * contrast + 127.5
        b = (b - 127.5) * contrast + 127.5
      }

      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b

      if (doHighlights && lum > 128) {
        const adj = highlights * ((lum - 128) / 127) * 20
        r += adj
        g += adj
        b += adj
      }
      if (doShadows && lum < 128) {
        const adj = shadows * ((128 - lum) / 128) * 20
        r += adj
        g += adj
        b += adj
      }
      if (whites !== 0 && lum > 200) {
        const adj = whites * ((lum - 200) / 55) * 12
        r += adj
        g += adj
        b += adj
      }
      if (blacks !== 0 && lum < 55) {
        const adj = blacks * ((55 - lum) / 55) * 12
        r += adj
        g += adj
        b += adj
      }

      if (doTemp || doTint) {
        const strength = lum > 180 ? Math.max(0.2, 1 - (lum - 180) / 75) : 1
        if (doTemp) {
          r += temperature * strength
          b -= temperature * strength
        }
        if (doTint) g += tint * strength
      }

      if (userR) {
        r = sampleTable(userR, r)
        g = sampleTable(userG!, g)
        b = sampleTable(userB!, b)
      }

      if (hslAdj) {
        rgbToHsl(r < 0 ? 0 : r > 255 ? 255 : r, g < 0 ? 0 : g > 255 ? 255 : g, b < 0 ? 0 : b > 255 ? 255 : b)
        let h = hsl[0]
        let s = hsl[1]
        let l = hsl[2]
        const ch = channelIndex(h)
        const ah = hslAdj[ch * 3]
        const as = hslAdj[ch * 3 + 1]
        const al = hslAdj[ch * 3 + 2]
        if (ah || as || al) {
          let dist = Math.abs(h - HSL_CENTERS[ch])
          if (dist > 180) dist = 360 - dist
          const influence = Math.max(0, 1 - dist / 45) * 0.3
          h += ah * influence
          s = Math.max(0, Math.min(100, s + as * influence))
          l = Math.max(0, Math.min(100, l + al * influence))
        }
        hslToRgb(h, s, l)
        r = rgb[0]
        g = rgb[1]
        b = rgb[2]
      }

      if (mixer) {
        px[0] = r
        px[1] = g
        px[2] = b
        mixPixel(px, mixer)
        r = px[0]
        g = px[1]
        b = px[2]
      }

      if (doSat) {
        const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
        r = gray + (r - gray) * saturation
        g = gray + (g - gray) * saturation
        b = gray + (b - gray) * saturation
      }

      if (doVib) {
        const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
        const max = r > g ? (r > b ? r : b) : g > b ? g : b
        const avg = (r + g + b) / 3
        const k = 1 + vibrance * (1 - (max - avg) / 128)
        r = gray + (r - gray) * k
        g = gray + (g - gray) * k
        b = gray + (b - gray) * k
      }

      if (split) {
        rgbToHsl(r, g, b)
        const l = hsl[2]
        const isHighlight = l > splitMid
        const sat = isHighlight ? split.highlightSaturation : split.shadowSaturation
        if (sat !== 0) {
          const maxDist = isHighlight ? 100 - splitMid : splitMid
          const blend = (Math.abs(l - splitMid) / maxDist) * (sat / 100) * 0.08
          hslToRgb(isHighlight ? split.highlightHue : split.shadowHue, 50, l)
          r += (rgb[0] - r) * blend
          g += (rgb[1] - g) * blend
          b += (rgb[2] - b) * blend
        }
      }

      if (fade > 0) {
        r = fadeAmount + r * fadeMult
        g = fadeAmount + g * fadeMult
        b = fadeAmount + b * fadeMult
      }

      // Clamp like the old 8-bit store between stages.
      r = r < 0 ? 0 : r > 255 ? 255 : r
      g = g < 0 ? 0 : g > 255 ? 255 : g
      b = b < 0 ? 0 : b > 255 ? 255 : b

      if (grainAmp) {
        const gx = x * grainStep
        const ix = gx | 0
        if (ix !== gx0) {
          gx0 = ix
          g00 = grainHash(ix, gy0)
          g10 = grainHash(ix + 1, gy0)
          g01 = grainHash(ix, gy0 + 1)
          g11 = grainHash(ix + 1, gy0 + 1)
        }
        const wx = gx - ix
        const wxA = 1 - wx
        const n =
          ((g00 * wxA + g10 * wx) * wyA + (g01 * wxA + g11 * wx) * wy) / Math.sqrt((wxA * wxA + wx * wx) * ny)
        const noise = n * grainAmp
        r = r + noise
        g = g + noise
        b = b + noise
        r = r < 0 ? 0 : r > 255 ? 255 : r
        g = g < 0 ? 0 : g > 255 ? 255 : g
        b = b < 0 ? 0 : b > 255 ? 255 : b
      }

      if (film) {
        px[0] = r
        px[1] = g
        px[2] = b
        film.apply(px, x)
        r = px[0]
        g = px[1]
        b = px[2]
        r = r < 0 ? 0 : r > 255 ? 255 : r
        g = g < 0 ? 0 : g > 255 ? 255 : g
        b = b < 0 ? 0 : b > 255 ? 255 : b
      }

      if (vigK) {
        const v = 1 - Math.sqrt((x - cx) * (x - cx) + dy2) * vigK
        r *= v
        g *= v
        b *= v
      }

      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
    }
  }
}
