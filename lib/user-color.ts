// Tone curves and the per-colour mixer. A preset's own `curves` / `hsl` and the
// ones the user edits by hand use the same maths, as two separate layers.
// Pure maths, shared by the renderer and the editors.

import type { CurvePoint, HSLSettings, ToneCurves } from "./types"

// ---- Curves ---------------------------------------------------------------

export type CurveChannel = keyof ToneCurves

export const LINEAR_CURVE: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 255, y: 255 },
]

export const NEUTRAL_CURVES: ToneCurves = {
  rgb: LINEAR_CURVE,
  red: LINEAR_CURVE,
  green: LINEAR_CURVE,
  blue: LINEAR_CURVE,
}

export function isLinear(points: CurvePoint[]): boolean {
  return points[0]?.x === 0 && points[points.length - 1]?.x === 255 && points.every((p) => p.x === p.y)
}

/** Null when no channel changes anything, so an untouched photo stays untouched. */
export function normalizeCurves(c: ToneCurves): ToneCurves | null {
  return isLinear(c.rgb) && isLinear(c.red) && isLinear(c.green) && isLinear(c.blue) ? null : c
}

/**
 * Smooth curve through the points, as 256 outputs. Monotone cubic
 * interpolation: it never overshoots, so no dips appear between points.
 */
export function curveTable(points: CurvePoint[]): Float32Array {
  const p = [...points].sort((a, b) => a.x - b.x)
  const n = p.length
  const table = new Float32Array(256)
  const slope: number[] = []
  for (let i = 0; i < n - 1; i++) slope.push((p[i + 1].y - p[i].y) / Math.max(1e-6, p[i + 1].x - p[i].x))
  const m = p.map((_, i) => {
    if (i === 0) return slope[0] ?? 0
    if (i === n - 1) return slope[n - 2]
    return slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2
  })
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      m[i] = m[i + 1] = 0
      continue
    }
    const a = m[i] / slope[i]
    const b = m[i + 1] / slope[i]
    const s = a * a + b * b
    if (s > 9) {
      const k = 3 / Math.sqrt(s)
      m[i] = k * a * slope[i]
      m[i + 1] = k * b * slope[i]
    }
  }
  let j = 0
  for (let x = 0; x < 256; x++) {
    let y: number
    if (x <= p[0].x) y = p[0].y
    else if (x >= p[n - 1].x) y = p[n - 1].y
    else {
      while (x > p[j + 1].x) j++
      const h = p[j + 1].x - p[j].x
      const t = (x - p[j].x) / h
      const t2 = t * t
      const t3 = t2 * t
      y =
        (2 * t3 - 3 * t2 + 1) * p[j].y +
        (t3 - 2 * t2 + t) * h * m[j] +
        (3 * t2 - 2 * t3) * p[j + 1].y +
        (t3 - t2) * h * m[j + 1]
    }
    table[x] = y < 0 ? 0 : y > 255 ? 255 : y
  }
  return table
}

/** Reads a table at a fractional position, clamping to its range. */
export function sampleTable(table: Float32Array, v: number): number {
  if (v <= 0) return table[0]
  if (v >= 255) return table[255]
  const i = v | 0
  return table[i] + (table[i + 1] - table[i]) * (v - i)
}

/** Red, green and blue tables with the master curve applied first. */
export function channelTables(c: ToneCurves | null | undefined): [Float32Array, Float32Array, Float32Array] | null {
  if (!c || !normalizeCurves(c)) return null
  const master = curveTable(c.rgb)
  const build = (points: CurvePoint[]) => {
    if (isLinear(points)) return master
    const own = curveTable(points)
    return master.map((v) => sampleTable(own, v))
  }
  return [build(c.red), build(c.green), build(c.blue)]
}

// ---- Colour mixer -----------------------------------------------------------

export const MIXER_CHANNELS = [
  { key: "red", label: "Red", hue: 0 },
  { key: "orange", label: "Orange", hue: 30 },
  { key: "yellow", label: "Yellow", hue: 60 },
  { key: "green", label: "Green", hue: 120 },
  { key: "aqua", label: "Aqua", hue: 180 },
  { key: "blue", label: "Blue", hue: 225 },
  { key: "purple", label: "Purple", hue: 270 },
  { key: "magenta", label: "Magenta", hue: 315 },
] as const satisfies readonly { key: keyof HSLSettings; label: string; hue: number }[]

const ZERO = { hue: 0, saturation: 0, luminance: 0 }

export const NEUTRAL_MIXER = Object.fromEntries(MIXER_CHANNELS.map((c) => [c.key, ZERO])) as unknown as HSLSettings

export function normalizeMixer(m: HSLSettings): HSLSettings | null {
  return MIXER_CHANNELS.every(({ key }) => !m[key].hue && !m[key].saturation && !m[key].luminance) ? null : m
}

/** A full hue slider turns the colour this many degrees. */
const HUE_RANGE = 30

/**
 * For every whole degree of hue: shift in degrees, saturation and brightness
 * change (-1..1). Blended between neighbouring channels, so a gradient such as
 * skin never shows a step where one channel ends and the next begins.
 */
export function mixerTable(m: HSLSettings | null | undefined): Float32Array | null {
  if (!m || !normalizeMixer(m)) return null
  const table = new Float32Array(361 * 3)
  const n = MIXER_CHANNELS.length
  for (let deg = 0; deg <= 360; deg++) {
    const h = deg % 360
    let i = n - 1
    while (MIXER_CHANNELS[i].hue > h) i--
    const from = MIXER_CHANNELS[i]
    const to = MIXER_CHANNELS[(i + 1) % n]
    const linear = (h - from.hue) / ((to.hue || 360) - from.hue)
    const t = linear * linear * (3 - 2 * linear)
    const a = m[from.key]
    const b = m[to.key]
    table[deg * 3] = ((a.hue + (b.hue - a.hue) * t) / 100) * HUE_RANGE
    table[deg * 3 + 1] = (a.saturation + (b.saturation - a.saturation) * t) / 100
    table[deg * 3 + 2] = (a.luminance + (b.luminance - a.luminance) * t) / 100
  }
  return table
}

/** Smooth ramp: 0 at 0, 1 from 1 on. */
function smooth(t: number): number {
  return t >= 1 ? 1 : t * t * (3 - 2 * t)
}

/** Applies the mixer to one pixel (0..255) in place. Greys are never touched. */
export function mixPixel(px: Float64Array, table: Float32Array): void {
  const r = px[0] < 0 ? 0 : px[0] > 255 ? 255 : px[0]
  const g = px[1] < 0 ? 0 : px[1] > 255 ? 255 : px[1]
  const b = px[2] < 0 ? 0 : px[2] > 255 ? 255 : px[2]
  const max = r > g ? (r > b ? r : b) : g > b ? g : b
  const min = r < g ? (r < b ? r : b) : g < b ? g : b
  const c = max - min
  if (c <= 0) return
  let h = max === r ? (g - b) / c : max === g ? 2 + (b - r) / c : 4 + (r - g) / c
  if (h < 0) h += 6
  const pos = h * 60
  const i = pos | 0
  const f = pos - i
  const k = i * 3
  // Near-grey and very dark pixels have an unreliable hue (noise, JPEG blocks):
  // fade the effect in with colour, or neighbouring pixels jump apart.
  const sat = c / max
  const w = (sat >= 0.2 ? 1 : sat * 5) * (c >= 24 ? 1 : c / 24)
  const dh = (table[k] + (table[k + 3] - table[k]) * f) * w
  const ds = (table[k + 1] + (table[k + 4] - table[k + 1]) * f) * w
  // Brightness needs a clearly coloured pixel. On muted surfaces (a grey-blue
  // wall) JPEG stores the tint in coarse steps, so the hue flips between, say,
  // aqua and blue in patches; a strong shift there would paint them dark.
  const wl = smooth(sat * 2) * smooth(c / 48)
  const dl = (table[k + 2] + (table[k + 5] - table[k + 2]) * f) * wl
  if (!dh && !ds && !dl) return

  let nr = r
  let ng = g
  let nb = b
  if (dh) {
    h = (h + dh / 60 + 6) % 6
    const x = c * (1 - Math.abs((h % 2) - 1))
    const s = h | 0
    nr = min + (s === 0 || s === 5 ? c : s === 1 || s === 4 ? x : 0)
    ng = min + (s === 1 || s === 2 ? c : s === 0 || s === 3 ? x : 0)
    nb = min + (s === 3 || s === 4 ? c : s === 2 || s === 5 ? x : 0)
  }
  if (ds) {
    const grey = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb
    nr = grey + (nr - grey) * (1 + ds)
    ng = grey + (ng - grey) * (1 + ds)
    nb = grey + (nb - grey) * (1 + ds)
  }
  if (dl) {
    const gain = 1 + dl * (dl > 0 ? 0.5 : 0.7)
    nr *= gain
    ng *= gain
    nb *= gain
  }
  px[0] = nr
  px[1] = ng
  px[2] = nb
}
