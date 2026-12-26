// Tint smoothing for the colour mixer.
//
// JPEG keeps colour in coarse blocks with only a few levels, and high ISO adds
// colour noise. The mixer treats neighbouring hues differently, so it would
// turn those invisible steps into visible patches. This evens out small tint
// differences first and leaves brightness and real colour edges alone.
//
// Self-guided filter on a reduced grid, sized relative to the frame, so
// thumbnails, preview and export match.

import { boxBlur } from "./detail"

const GRID = 512
const RADIUS = 6
/** Tint variance (levels squared) that counts as noise rather than as an edge. */
const EPS = 60

export class ChromaSmoother {
  private readonly height: number
  private readonly w: number
  private readonly h: number
  private readonly col: Int32Array
  private readonly frac: Float32Array
  /** Smoothed tint = keep * tint + base, for blue-luma and red-luma. */
  private readonly grids: Float32Array[]
  private readonly rows: Float32Array[]

  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.height = height
    const long = Math.max(width, height)
    const scale = Math.min(1, GRID / long)
    const w = (this.w = Math.max(1, Math.round(width * scale)))
    const h = (this.h = Math.max(1, Math.round(height * scale)))
    const n = w * h
    const mb = new Float32Array(n)
    const mr = new Float32Array(n)
    const count = new Float32Array(n)
    const cell = new Int32Array(width)
    for (let x = 0; x < width; x++) cell[x] = Math.min(w - 1, Math.floor((x * w) / width))
    for (let y = 0, i = 0; y < height; y++) {
      const row = Math.min(h - 1, Math.floor((y * h) / height)) * w
      for (let x = 0; x < width; x++, i += 4) {
        const c = row + cell[x]
        const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
        mb[c] += data[i + 2] - lum
        mr[c] += data[i] - lum
        count[c]++
      }
    }
    const square = new Float32Array(n)
    for (let c = 0; c < n; c++) {
      mb[c] /= count[c]
      mr[c] /= count[c]
      square[c] = mb[c] * mb[c] + mr[c] * mr[c]
    }
    const tmp = new Float32Array(n)
    const r = Math.max(1, Math.round((RADIUS * Math.max(w, h)) / GRID))
    for (const g of [mb, mr, square]) boxBlur(g, tmp, w, h, r)
    // One weight for both axes, so smoothing never shifts the hue of an edge.
    const keep = square
    for (let c = 0; c < n; c++) {
      const variance = Math.max(0, square[c] - mb[c] * mb[c] - mr[c] * mr[c])
      const k = variance / (variance + EPS)
      keep[c] = k
      mb[c] *= 1 - k
      mr[c] *= 1 - k
    }
    this.grids = [keep, mb, mr]
    for (const g of this.grids) boxBlur(g, tmp, w, h, r)
    this.rows = this.grids.map(() => new Float32Array(w + 1))

    this.col = new Int32Array(width)
    this.frac = new Float32Array(width)
    for (let x = 0; x < width; x++) {
      const gx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / width - 0.5))
      this.col[x] = gx
      this.frac[x] = gx - this.col[x]
    }
  }

  startRow(y: number): void {
    const { w, h } = this
    const gy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / this.height - 0.5))
    const y0 = gy | 0
    const f = gy - y0
    const a = y0 * w
    const b = Math.min(h - 1, y0 + 1) * w
    for (let k = 0; k < 3; k++) {
      const g = this.grids[k]
      const out = this.rows[k]
      for (let c = 0; c < w; c++) out[c] = g[a + c] + (g[b + c] - g[a + c]) * f
      out[w] = out[w - 1]
    }
  }

  /** Evens out the tint of one pixel (0..255) in place; its luminance stays. */
  apply(px: Float64Array, x: number): void {
    const c = this.col[x]
    const f = this.frac[x]
    const [keep, blue, red] = this.rows
    const k = keep[c] + (keep[c + 1] - keep[c]) * f
    const lum = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]
    const db = (px[2] - lum) * k + blue[c] + (blue[c + 1] - blue[c]) * f
    const dr = (px[0] - lum) * k + red[c] + (red[c + 1] - red[c]) * f
    px[0] = lum + dr
    px[1] = lum - (0.2126 * dr + 0.0722 * db) / 0.7152
    px[2] = lum + db
  }
}
