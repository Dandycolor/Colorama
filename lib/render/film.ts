// Two things film does that a LUT cannot: halation and real grain.
//
// Halation: bright light passes through the emulsion, bounces off the film
// base and exposes the layers again from behind, the red one most. It needs
// neighbouring pixels, so it runs as a pre-pass on the photo, before the look.
//
// Film grain: unlike flat noise, it is strongest in the darker midtones, fades
// in deep shadows and highlights, and differs a little between colour layers.
//
// All sizes are relative to the frame, so preview and export match.

import { boxBlur } from "./detail"

// ---- Halation ---------------------------------------------------------------

const GRID = 512
/** Brightness (0..255) where light starts to scatter; full from 250. */
const LIGHT_FROM = 170
/** Blur radius in grid cells (box blur, three passes) and light per colour layer. */
const RINGS = [
  { radius: 2, color: [0.75, 0.24, 0.06] },
  { radius: 9, color: [1.15, 0.26, 0.05] },
]

export const TO_LINEAR = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const v = i / 255
  TO_LINEAR[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
/** Linear light back to 0..255, indexed by its square root (even steps for the eye). */
const FROM_LINEAR = new Float32Array(2049)
for (let i = 0; i <= 2048; i++) {
  const l = (i / 2048) ** 2
  FROM_LINEAR[i] = 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055)
}

/** Deterministic noise in [0, 1). */
export function hash(x: number, y: number): number {
  let h = Math.imul(x + 0x3c6ef372, 0x27d4eb2d) ^ Math.imul(y + 0x9e3779b9, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/** Adds the glow around bright lights (amount 0..100), in place. */
export function applyHalation(data: Uint8ClampedArray, width: number, height: number, amount: number): void {
  const k = Math.max(0, amount) / 100
  if (!k) return

  // How much light each value sends through the film.
  const light = new Float32Array(256)
  for (let v = LIGHT_FROM; v < 256; v++) {
    const t = Math.min(1, (v - LIGHT_FROM) / (250 - LIGHT_FROM))
    light[v] = t * t
  }

  const long = Math.max(width, height)
  const scale = Math.min(1, GRID / long)
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const source = new Float32Array(w * h)
  const count = new Float32Array(w * h)
  const cellOf = new Int32Array(width)
  for (let x = 0; x < width; x++) cellOf[x] = Math.min(w - 1, Math.floor((x * w) / width))
  let any = false
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.min(h - 1, Math.floor((y * h) / height)) * w
    for (let x = 0; x < width; x++, i += 4) {
      const c = row + cellOf[x]
      const l = 0.3 * light[data[i]] + 0.5 * light[data[i + 1]] + 0.2 * light[data[i + 2]]
      count[c]++
      if (l) {
        source[c] += l
        any = true
      }
    }
  }
  if (!any) return
  for (let c = 0; c < source.length; c++) source[c] /= count[c]

  const tmp = new Float32Array(w * h)
  const glow = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)]
  for (const { radius, color } of RINGS) {
    const layer = source.slice()
    const r = Math.max(1, Math.round((radius * Math.max(w, h)) / GRID))
    for (let pass = 0; pass < 3; pass++) boxBlur(layer, tmp, w, h, r)
    for (let ch = 0; ch < 3; ch++) {
      const g = glow[ch]
      const gain = color[ch] * k
      // Only light that lands beside its source shows; a white wall or an
      // overcast sky doesn't tint itself.
      for (let c = 0; c < g.length; c++) g[c] += Math.max(0, layer[c] - source[c] * layer[c]) * gain
    }
  }

  const col = new Int32Array(width)
  const frac = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const gx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / width - 0.5))
    col[x] = gx
    frac[x] = gx - col[x]
  }
  const rows = glow.map(() => new Float32Array(w + 1))
  const [rowR, rowG, rowB] = rows

  for (let y = 0; y < height; y++) {
    const gy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / height - 0.5))
    const y0 = gy | 0
    const fy = gy - y0
    const a = y0 * w
    const b = Math.min(h - 1, y0 + 1) * w
    let peak = 0
    for (let ch = 0; ch < 3; ch++) {
      const row = rows[ch]
      const g = glow[ch]
      for (let c = 0; c < w; c++) {
        row[c] = g[a + c] + (g[b + c] - g[a + c]) * fy
        if (row[c] > peak) peak = row[c]
      }
      row[w] = row[w - 1]
    }
    if (peak < 1e-5) continue

    let i = y * width * 4
    for (let x = 0; x < width; x++, i += 4) {
      const c = col[x]
      const f = frac[x]
      const r = rowR[c] + (rowR[c + 1] - rowR[c]) * f
      if (r < 1e-5) continue
      const g = rowG[c] + (rowG[c + 1] - rowG[c]) * f
      const bl = rowB[c] + (rowB[c + 1] - rowB[c]) * f
      // Dither: a wide, faint glow would otherwise show 8-bit bands.
      const dither = hash(x, y) - 0.5
      data[i] = addLight(data[i], r) + dither
      data[i + 1] = addLight(data[i + 1], g) + dither
      data[i + 2] = addLight(data[i + 2], bl) + dither
    }
  }
}

/** Adds linear light to a 0..255 value; approaches white without clipping. */
export function addLight(value: number, light: number): number {
  const base = TO_LINEAR[value]
  const sum = base + (light / (1 + light)) * (1 - base)
  const pos = Math.sqrt(sum) * 2048
  const j = pos | 0
  if (j >= 2048) return 255
  return FROM_LINEAR[j] + (FROM_LINEAR[j + 1] - FROM_LINEAR[j]) * (pos - j)
}

// ---- Film grain ---------------------------------------------------------------

/** Grains along the long edge at the smallest and the largest size setting. */
const GRAINS_FINE = 2800
const GRAINS_COARSE = 800
/** Standard deviation, in 0..255 levels, at amount 100 where grain is strongest. */
const GRAIN_LEVELS = 22
const SHARED = 0.88
const OWN = Math.sqrt(1 - SHARED * SHARED)

/** Grain strength by brightness. */
const GRAIN_BY_TONE = new Float32Array(257)
{
  let max = 0
  for (let i = 0; i <= 256; i++) {
    const t = Math.min(1, i / 255)
    GRAIN_BY_TONE[i] = Math.pow(t, 0.6) * Math.pow(1 - t, 0.9)
    max = Math.max(max, GRAIN_BY_TONE[i])
  }
  for (let i = 0; i <= 256; i++) GRAIN_BY_TONE[i] = 0.12 + 0.88 * (GRAIN_BY_TONE[i] / max)
}

/** Grain for one frame; row by row, so an export needs no full-size buffer. */
export class FilmGrain {
  private readonly step: number
  private readonly amp: number
  private readonly columns: number
  /** Four fields (shared, red, green, blue) for the lattice rows above and below. */
  private above: Float32Array
  private below: Float32Array
  private readonly mixed: Float32Array
  private latticeRow = -2

  constructor(
    width: number,
    height: number,
    amount: number,
    size: number,
  ) {
    const grains = GRAINS_FINE * Math.pow(GRAINS_COARSE / GRAINS_FINE, Math.max(0, Math.min(100, size)) / 100)
    const cell = Math.max(width, height) / grains
    // Below one pixel per grain several grains average out within a pixel.
    this.step = cell > 1 ? 1 / cell : 1
    this.amp = (amount / 100) * GRAIN_LEVELS * Math.min(1, cell)
    this.columns = Math.ceil(width * this.step) + 2
    this.above = new Float32Array(this.columns * 4)
    this.below = new Float32Array(this.columns * 4)
    this.mixed = new Float32Array(this.columns * 4)
  }

  private fill(row: Float32Array, y: number) {
    for (let c = 0; c < this.columns; c++) {
      for (let f = 0; f < 4; f++) {
        // Sum of two uniform values: closer to a bell curve; variance 1.
        const seed = f * 7919
        row[c * 4 + f] = (hash(c + seed, y) + hash(c + seed + 40503, y) - 1) * 2.449
      }
    }
  }

  /** Prepares row y; rows must be asked for in order. */
  startRow(y: number) {
    const gy = y * this.step
    const y0 = gy | 0
    if (y0 !== this.latticeRow) {
      if (y0 === this.latticeRow + 1) {
        const free = this.above
        this.above = this.below
        this.below = free
      } else {
        this.fill(this.above, y0)
      }
      this.fill(this.below, y0 + 1)
      this.latticeRow = y0
    }
    const f = gy - y0
    // Keeps the strength even between lattice points, so no grid shows.
    const norm = 1 / Math.sqrt((1 - f) * (1 - f) + f * f)
    const wa = (1 - f) * norm
    const wb = f * norm
    const { above, below, mixed } = this
    for (let c = 0; c < mixed.length; c++) mixed[c] = above[c] * wa + below[c] * wb
  }

  /** Adds grain to one pixel (0..255) in place. */
  apply(px: Float64Array, x: number) {
    const gx = x * this.step
    const c = gx | 0
    const f = gx - c
    const lum = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]
    const k = (this.amp * GRAIN_BY_TONE[lum | 0]) / Math.sqrt((1 - f) * (1 - f) + f * f)
    const wa = (1 - f) * k
    const wb = f * k
    const m = this.mixed
    const i = c * 4
    const shared = (m[i] * wa + m[i + 4] * wb) * SHARED
    px[0] += shared + (m[i + 1] * wa + m[i + 5] * wb) * OWN
    px[1] += shared + (m[i + 2] * wa + m[i + 6] * wb) * OWN
    px[2] += shared + (m[i + 3] * wa + m[i + 7] * wb) * OWN
  }
}
