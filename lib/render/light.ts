// Lens effects around bright lights: bloom (a soft glow in the light's own
// colour) and horizontal streaks, as anamorphic lenses draw them.
//
// Both are computed on reduced grids sized relative to the frame, so preview
// and export match, and are added as linear light in one pass over the photo.

import { boxBlur } from "./detail"
import { addLight, hash, TO_LINEAR } from "./film"

export interface LightOptions {
  /** 0..100 each. */
  bloom: number
  streaks: number
  /** How bright a light must be to count, 0..100. */
  threshold: number
  length: number
  /** -100 blue .. 0 white .. 100 amber. */
  temperature: number
}

const BLOOM_GRID = 512
/** Box blur radius in grid cells (three passes) and weight. */
const BLOOM_RINGS = [
  { radius: 2, gain: 0.5 },
  { radius: 7, gain: 0.7 },
  { radius: 20, gain: 0.8 },
]

/** Finer than bloom: streaks are thin. */
const STREAK_GRID = 1024
/** Lights wider than about twice this (grid cells) are surfaces, not lamps. */
const LAMP_RADIUS = 28
/** Vertical neighbourhood in which streaks must stand out, see below. */
const STAND_OUT_RADIUS = 40
const STAND_OUT = 1.6
const STREAK_GAIN = 1.7

/** Averages values of the photo's pixels into a grid of the given long edge. */
function gridFor(width: number, height: number, longEdge: number) {
  const scale = Math.min(1, longEdge / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const col = new Int32Array(width)
  for (let x = 0; x < width; x++) col[x] = Math.min(w - 1, Math.floor((x * w) / width))
  return { w, h, col, count: new Float32Array(w * h), unit: Math.max(w, h) / longEdge }
}

/** Bilinear positions of the photo's columns in a grid. */
function columns(width: number, w: number) {
  const at = new Int32Array(width)
  const frac = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const gx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / width - 0.5))
    at[x] = gx
    frac[x] = gx - at[x]
  }
  return { at, frac }
}

/** One interpolated grid row for photo row y, padded by one; returns its peak. */
function readRow(grid: Float32Array, w: number, h: number, y: number, height: number, out: Float32Array): number {
  const gy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / height - 0.5))
  const y0 = gy | 0
  const f = gy - y0
  const a = y0 * w
  const b = Math.min(h - 1, y0 + 1) * w
  let peak = 0
  for (let c = 0; c < w; c++) {
    const v = grid[a + c] + (grid[b + c] - grid[a + c]) * f
    out[c] = v
    if (v > peak) peak = v
  }
  out[w] = out[w - 1]
  return peak
}

/** Streaks to the left and right of every lamp in the grid, in place. */
function drawStreaks(source: Float32Array, w: number, h: number, unit: number, length: number) {
  const tmp = new Float32Array(w * h)
  // Broad bright areas (sky, white walls) would smear over the whole frame.
  const area = source.slice()
  boxBlur(area, tmp, w, h, Math.max(1, Math.round(LAMP_RADIUS * unit)))
  for (let c = 0; c < source.length; c++) {
    const lamp = Math.max(0, 1 - area[c] * 1.6)
    source[c] *= lamp * lamp
  }

  // Distance over which a streak fades to a third: 1.5% to 25% of the frame.
  const reach = STREAK_GRID * unit * 0.015 * Math.pow(17, Math.max(0, Math.min(100, length)) / 100)
  const slow = Math.exp(-1 / reach)
  const fast = Math.exp(-4 / reach)
  const right = new Float32Array(w)
  for (let y = 0; y < h; y++) {
    const o = y * w
    let far = 0
    let near = 0
    for (let x = 0; x < w; x++) {
      const v = source[o + x]
      far = Math.max(v, far * slow)
      near = Math.max(v, near * fast)
      right[x] = 0.45 * far + 0.55 * near
    }
    far = 0
    near = 0
    for (let x = w - 1; x >= 0; x--) {
      const v = source[o + x]
      far = Math.max(v, far * slow)
      near = Math.max(v, near * fast)
      const left = 0.45 * far + 0.55 * near
      source[o + x] = Math.max(left, right[x])
    }
  }

  // Poles, road lines and window frames are bright over many rows, and their
  // streaks would merge into a haze. Only what stands out from the rows above
  // and below stays, which leaves the thin lines of compact lights.
  const radius = Math.max(2, Math.round(STAND_OUT_RADIUS * unit))
  const k = STAND_OUT / (radius * 2 + 1)
  const sum = new Float64Array(w)
  const rowAt = (y: number) => Math.min(h - 1, Math.max(0, y)) * w
  for (let d = -radius; d <= radius; d++) {
    const o = rowAt(d)
    for (let x = 0; x < w; x++) sum[x] += source[o + x]
  }
  for (let y = 0; y < h; y++) {
    const o = y * w
    const next = rowAt(y + radius + 1)
    const last = rowAt(y - radius)
    for (let x = 0; x < w; x++) {
      tmp[o + x] = Math.max(0, source[o + x] - sum[x] * k)
      sum[x] += source[next + x] - source[last + x]
    }
  }

  // Softens the steps between rows without making the streaks thick.
  for (let y = 0; y < h; y++) {
    const o = y * w
    const up = Math.max(0, y - 1) * w
    const down = Math.min(h - 1, y + 1) * w
    for (let x = 0; x < w; x++) source[o + x] = 0.5 * tmp[o + x] + 0.25 * (tmp[up + x] + tmp[down + x])
  }
}

/** Adds bloom and streaks to RGBA pixels in place. */
export function applyLight(data: Uint8ClampedArray, width: number, height: number, options: LightOptions): void {
  const bloomK = Math.max(0, options.bloom) / 100
  const streakK = (Math.max(0, options.streaks) / 100) * STREAK_GAIN
  if (!bloomK && !streakK) return

  // Weight by brightness: nothing below the threshold, full close to white.
  const from = 80 + 1.6 * Math.max(0, Math.min(100, options.threshold))
  const full = from + (255 - from) * 0.8
  const weight = new Float32Array(256)
  for (let v = 0; v < 256; v++) {
    const t = Math.max(0, Math.min(1, (v - from) / (full - from)))
    weight[v] = t * t * (3 - 2 * t)
  }

  const bloom = bloomK ? gridFor(width, height, BLOOM_GRID) : null
  const glow = bloom ? [0, 1, 2].map(() => new Float32Array(bloom.w * bloom.h)) : []
  const streak = streakK ? gridFor(width, height, STREAK_GRID) : null
  const lamps = new Float32Array(streak ? streak.w * streak.h : 0)
  let any = false
  for (let y = 0, i = 0; y < height; y++) {
    const bRow = bloom ? Math.min(bloom.h - 1, Math.floor((y * bloom.h) / height)) * bloom.w : 0
    const sRow = streak ? Math.min(streak.h - 1, Math.floor((y * streak.h) / height)) * streak.w : 0
    for (let x = 0; x < width; x++, i += 4) {
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      // Half luminance, half strongest channel, so red and blue lamps count too.
      const max = r > g ? (r > b ? r : b) : g > b ? g : b
      const l = weight[(0.5 * max + 0.106 * r + 0.358 * g + 0.036 * b) | 0]
      if (bloom) {
        const c = bRow + bloom.col[x]
        bloom.count[c]++
        if (l) {
          glow[0][c] += l * TO_LINEAR[r]
          glow[1][c] += l * TO_LINEAR[g]
          glow[2][c] += l * TO_LINEAR[b]
        }
      }
      if (streak) {
        const c = sRow + streak.col[x]
        streak.count[c]++
        lamps[c] += l
      }
      if (l) any = true
    }
  }
  if (!any) return

  if (bloom) {
    const { w, h, count, unit } = bloom
    const tmp = new Float32Array(w * h)
    for (const channel of glow) {
      for (let c = 0; c < channel.length; c++) channel[c] /= count[c]
      const source = channel.slice()
      channel.fill(0)
      // Each ring blurs the previous one further.
      for (const { radius, gain } of BLOOM_RINGS) {
        const r = Math.max(1, Math.round(radius * unit))
        for (let pass = 0; pass < 3; pass++) boxBlur(source, tmp, w, h, r)
        for (let c = 0; c < channel.length; c++) channel[c] += source[c] * gain * bloomK
      }
    }
  }
  if (streak) {
    for (let c = 0; c < lamps.length; c++) lamps[c] /= streak.count[c]
    drawStreaks(lamps, streak.w, streak.h, streak.unit, options.length)
  }

  const t = Math.max(-1, Math.min(1, options.temperature / 100))
  const tintR = streakK * (t < 0 ? 1 + 0.92 * t : 1)
  const tintG = streakK * (t < 0 ? 1 + 0.6 * t : 1 - 0.55 * t)
  const tintB = streakK * (t < 0 ? 1 : 1 - 0.93 * t)

  const bCols = columns(bloom ? width : 0, bloom ? bloom.w : 1)
  const sCols = columns(streak ? width : 0, streak ? streak.w : 1)
  const rows = glow.map(() => new Float32Array(bloom!.w + 1))
  const sLine = new Float32Array(streak ? streak.w + 1 : 0)

  for (let y = 0; y < height; y++) {
    let peak = 0
    if (bloom) for (let ch = 0; ch < 3; ch++) peak = Math.max(peak, readRow(glow[ch], bloom.w, bloom.h, y, height, rows[ch]))
    if (streak) peak = Math.max(peak, readRow(lamps, streak.w, streak.h, y, height, sLine))
    if (peak < 1e-4) continue
    let i = y * width * 4
    for (let x = 0; x < width; x++, i += 4) {
      let r = 0
      let g = 0
      let b = 0
      if (bloom) {
        const c = bCols.at[x]
        const f = bCols.frac[x]
        r = rows[0][c] + (rows[0][c + 1] - rows[0][c]) * f
        g = rows[1][c] + (rows[1][c + 1] - rows[1][c]) * f
        b = rows[2][c] + (rows[2][c + 1] - rows[2][c]) * f
      }
      if (streak) {
        const c = sCols.at[x]
        const s = sLine[c] + (sLine[c + 1] - sLine[c]) * sCols.frac[x]
        r += s * tintR
        g += s * tintG
        b += s * tintB
      }
      if (r + g + b < 1e-4) continue
      const dither = hash(x, y) - 0.5
      data[i] = addLight(data[i], r) + dither
      data[i + 1] = addLight(data[i + 1], g) + dither
      data[i + 2] = addLight(data[i + 2], b) + dither
    }
  }
}
