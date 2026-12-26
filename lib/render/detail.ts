// Clarity and sharpness: the two adjustments that need neighbouring pixels.
// They run as a pre-pass on luminance, before the per-pixel pipeline, so LUTs
// see the final detail and grain is never sharpened.
//
// Both radii are defined relative to the frame, not in pixels, so a 2048 px
// preview and a 6000 px export look the same.

/** Long edge at which one sharpening "cell" is one pixel (the preview size). */
const DETAIL_REF = 2048
/** Long edge of the reduced luminance grid that clarity is computed on. */
const CLARITY_GRID = 512
/** Clarity neighbourhood radius, in grid cells (~1.5% of the frame). */
const CLARITY_RADIUS = 8
/** Local variance above which an edge is kept as is, which avoids halos. */
const CLARITY_EPS = 900
const CLARITY_GAIN = 1.2
/** Softer on the minus side: a full gain would wipe texture out completely. */
const CLARITY_SOFTEN = 0.55
const SHARPEN_SIGMA = 0.8
const SHARPEN_GAIN = 1.8

/** Box blur with clamped edges, in place; `tmp` has the same size. */
export function boxBlur(src: Float32Array, tmp: Float32Array, w: number, h: number, radius: number) {
  const norm = 1 / (radius * 2 + 1)
  for (let y = 0; y < h; y++) {
    const o = y * w
    let sum = 0
    for (let k = -radius; k <= radius; k++) sum += src[o + Math.min(w - 1, Math.max(0, k))]
    for (let x = 0; x < w; x++) {
      tmp[o + x] = sum * norm
      sum += src[o + Math.min(w - 1, x + radius + 1)] - src[o + Math.max(0, x - radius)]
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let k = -radius; k <= radius; k++) sum += tmp[Math.min(h - 1, Math.max(0, k)) * w + x]
    for (let y = 0; y < h; y++) {
      src[y * w + x] = sum * norm
      sum += tmp[Math.min(h - 1, y + radius + 1) * w + x] - tmp[Math.max(0, y - radius) * w + x]
    }
  }
}

/**
 * Guided filter on a reduced grid: the smooth base layer of a pixel with
 * luminance Y is a * Y + b, with a and b interpolated from this grid.
 */
function clarityBase(data: Uint8ClampedArray, width: number, height: number) {
  const scale = Math.min(1, CLARITY_GRID / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const mean = new Float32Array(w * h)
  const count = new Float32Array(w * h)
  const col = new Int32Array(width)
  for (let x = 0; x < width; x++) col[x] = Math.min(w - 1, Math.floor((x * w) / width))
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.min(h - 1, Math.floor((y * h) / height)) * w
    for (let x = 0; x < width; x++, i += 4) {
      const c = row + col[x]
      mean[c] += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      count[c]++
    }
  }
  const square = new Float32Array(w * h)
  for (let c = 0; c < mean.length; c++) {
    mean[c] /= count[c]
    square[c] = mean[c] * mean[c]
  }
  const tmp = new Float32Array(w * h)
  const radius = Math.max(1, Math.round((CLARITY_RADIUS * Math.max(w, h)) / CLARITY_GRID))
  boxBlur(mean, tmp, w, h, radius)
  boxBlur(square, tmp, w, h, radius)
  const a = square
  const b = mean
  for (let c = 0; c < a.length; c++) {
    const variance = Math.max(0, square[c] - mean[c] * mean[c])
    const k = variance / (variance + CLARITY_EPS)
    a[c] = k
    b[c] = mean[c] * (1 - k)
  }
  boxBlur(a, tmp, w, h, radius)
  boxBlur(b, tmp, w, h, radius)
  return { a, b, w, h }
}

/** Applies clarity (-100..100) and sharpness (0..100) to RGBA pixels in place. */
export function applyDetail(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  clarity: number,
  sharpen: number,
): void {
  const clarityK = (clarity / 100) * (clarity > 0 ? CLARITY_GAIN : CLARITY_SOFTEN)
  // Below one pixel per cell (thumbnails) the effect is mostly invisible.
  const cell = Math.max(width, height) / DETAIL_REF
  const sharpK = (Math.max(0, sharpen) / 100) * SHARPEN_GAIN * Math.min(1, cell)
  if (!clarityK && !sharpK) return

  const base = clarityK ? clarityBase(data, width, height) : null
  // Bilinear lookup into the clarity grid: columns once, rows once per line.
  const gridW = base ? base.w : 0
  const col = new Int32Array(base ? width : 0)
  const frac = new Float32Array(base ? width : 0)
  const aRow = new Float32Array(gridW + 1)
  const bRow = new Float32Array(gridW + 1)
  for (let x = 0; x < col.length; x++) {
    const gx = Math.min(gridW - 1, Math.max(0, ((x + 0.5) * gridW) / width - 0.5))
    col[x] = gx
    frac[x] = gx - col[x]
  }

  // Gaussian blur for sharpening. Only the rows around the current one are
  // kept, so a 24 MP export needs no extra full-size buffers.
  const sigma = SHARPEN_SIGMA * Math.max(1, cell)
  const R = sharpK ? Math.ceil(sigma * 2) : 0
  const size = 2 * R + 1
  const kernel = new Float32Array(R + 1)
  let total = 0
  for (let k = 0; k <= R; k++) {
    kernel[k] = Math.exp((-k * k) / (2 * sigma * sigma))
    total += k ? 2 * kernel[k] : kernel[k]
  }
  for (let k = 0; k <= R; k++) kernel[k] /= total

  const padded = new Float32Array(width + 2 * R)
  const blurred = new Float32Array(width)
  const ring: Float32Array[] = []
  if (sharpK) for (let k = 0; k < size; k++) ring.push(new Float32Array(width))

  const blurRow = (y: number) => {
    let i = y * width * 4
    for (let x = 0; x < width; x++, i += 4) {
      padded[x + R] = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    }
    padded.fill(padded[R], 0, R)
    padded.fill(padded[width + R - 1], width + R)
    const out = ring[y % size]
    const k0 = kernel[0]
    for (let x = 0; x < width; x++) out[x] = padded[x + R] * k0
    for (let k = 1; k <= R; k++) {
      const wk = kernel[k]
      for (let x = 0; x < width; x++) out[x] += (padded[x + R - k] + padded[x + R + k]) * wk
    }
  }
  if (sharpK) for (let y = 0; y < Math.min(R, height); y++) blurRow(y)

  for (let y = 0; y < height; y++) {
    if (sharpK) {
      if (y + R < height) blurRow(y + R)
      const mid = ring[y % size]
      const k0 = kernel[0]
      for (let x = 0; x < width; x++) blurred[x] = mid[x] * k0
      for (let k = 1; k <= R; k++) {
        const up = ring[Math.max(0, y - k) % size]
        const down = ring[Math.min(height - 1, y + k) % size]
        const wk = kernel[k]
        for (let x = 0; x < width; x++) blurred[x] += (up[x] + down[x]) * wk
      }
    }

    if (base) {
      const gy = Math.min(base.h - 1, Math.max(0, ((y + 0.5) * base.h) / height - 0.5))
      const y0 = gy | 0
      const fy = gy - y0
      const row0 = y0 * gridW
      const row1 = Math.min(base.h - 1, y0 + 1) * gridW
      for (let c = 0; c < gridW; c++) {
        aRow[c] = base.a[row0 + c] + (base.a[row1 + c] - base.a[row0 + c]) * fy
        bRow[c] = base.b[row0 + c] + (base.b[row1 + c] - base.b[row0 + c]) * fy
      }
      aRow[gridW] = aRow[gridW - 1]
      bRow[gridW] = bRow[gridW - 1]
    }

    let i = y * width * 4
    for (let x = 0; x < width; x++, i += 4) {
      const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      let delta = 0
      if (base) {
        const c = col[x]
        const f = frac[x]
        const smooth = (aRow[c] + (aRow[c + 1] - aRow[c]) * f) * lum + bRow[c] + (bRow[c + 1] - bRow[c]) * f
        // Midtones get the full effect; black and white stay put.
        const t = lum / 255
        delta += (lum - smooth) * 4 * t * (1 - t) * clarityK
      }
      if (sharpK) {
        const d = lum - blurred[x]
        const m = d < 0 ? -d : d
        // Fades out differences of a level or two, so flat noisy areas stay calm.
        delta += d * (m / (m + 1.5)) * sharpK
      }
      data[i] += delta
      data[i + 1] += delta
      data[i + 2] += delta
    }
  }
}
