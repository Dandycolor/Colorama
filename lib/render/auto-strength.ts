// Auto strength: the strongest LUT strength that keeps the photo within
// sane limits of what the preset does to it.
//
// Calibrated on a real case: a warm, slightly dark photo (mean L* ≈ 44)
// where 100% of a cool film LUT dropped the median L* by ~12, shifted b*
// (yellow→blue) by ~13 and crushed 4.6% more pixels to black ("too dark,
// blue-green"), while 58% (median −7, b* −7, +0.5% crushed) looked right.
//
// Limits scale with the photo: dark photos tolerate less darkening, and
// EXIF hints (night / high ISO) tighten them further.

import { renderPixels, type LutTable, type RenderSettings } from "./pipeline"

export interface PhotoStats {
  meanL: number
  medianL: number
  a: number
  b: number
  /** Share of pixels with L* < 12. */
  crushed: number
  /** Share of pixels with L* > 97. */
  clipped: number
}

export interface StrengthHints {
  /** Scene brightness from EXIF (EV at ISO 100); < 7 means indoor/night. */
  ev100?: number
  iso?: number
}

export interface AutoStrengthResult {
  strength: number
  /** Why it isn't 100: the limit that bound, for the UI. */
  limitedBy: "none" | "darkening" | "brightening" | "color" | "shadows" | "highlights"
  original: PhotoStats
  result: PhotoStats
}

const MIN_STRENGTH = 30

// sRGB -> L*a*b* via a 256-entry linearisation table.
const LIN = new Float64Array(256)
for (let i = 0; i < 256; i++) {
  const v = i / 255
  LIN[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)

/** Lab statistics over every `step`-th pixel. */
export function photoStats(data: Uint8ClampedArray, step = 1): PhotoStats {
  const hist = new Uint32Array(101)
  let sumL = 0
  let sumA = 0
  let sumB = 0
  let crushed = 0
  let clipped = 0
  let n = 0
  for (let i = 0; i < data.length; i += 4 * step) {
    const R = LIN[data[i]]
    const G = LIN[data[i + 1]]
    const B = LIN[data[i + 2]]
    const fx = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047)
    const fy = f(0.2126 * R + 0.7152 * G + 0.0722 * B)
    const fz = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883)
    const L = 116 * fy - 16
    sumL += L
    sumA += 500 * (fx - fy)
    sumB += 200 * (fy - fz)
    if (L < 12) crushed++
    if (L > 97) clipped++
    hist[Math.max(0, Math.min(100, Math.round(L)))]++
    n++
  }
  let acc = 0
  let medianL = 50
  for (let l = 0; l <= 100; l++) {
    acc += hist[l]
    if (acc >= n / 2) {
      medianL = l
      break
    }
  }
  return {
    meanL: sumL / n,
    medianL,
    a: sumA / n,
    b: sumB / n,
    crushed: crushed / n,
    clipped: clipped / n,
  }
}

function limits(o: PhotoStats, hints: StrengthHints) {
  // 4 L* on very dark photos, up to 10 on bright ones (≈6.4 at mean L* 44).
  let maxDarken = Math.max(4, Math.min(10, 4 + 0.1 * (o.meanL - 20)))
  let maxColor = 7.5
  if (hints.ev100 !== undefined && hints.ev100 < 7) maxDarken *= 0.75 // night/indoor: keep it bright
  if (hints.iso !== undefined && hints.iso >= 3200) maxDarken *= 0.85 // darkening shows noise
  if (o.meanL > 70) maxColor = 9 // bright, airy photos carry a tint more easily
  return {
    maxDarken,
    maxBrighten: 12,
    maxColor,
    maxCrush: 0.04, // deep blacks are often the look (classic chrome, bleach bypass)
    maxClip: 0.025, // blown highlights are what reads as "burnt"
  }
}

function check(o: PhotoStats, r: PhotoStats, lim: ReturnType<typeof limits>): AutoStrengthResult["limitedBy"] {
  const dMedian = r.medianL - o.medianL
  if (-dMedian > lim.maxDarken) return "darkening"
  if (dMedian > lim.maxBrighten) return "brightening"
  if (Math.hypot(r.a - o.a, r.b - o.b) > lim.maxColor) return "color"
  if (r.crushed - o.crushed > lim.maxCrush) return "shadows"
  if (r.clipped - o.clipped > lim.maxClip) return "highlights"
  return "none"
}

/**
 * Finds the highest LUT strength (≤ settings.lutIntensity) within limits.
 * `pixels` is a small RGBA copy of the photo (a few hundred px across).
 */
export function autoStrength(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  settings: RenderSettings,
  lut: LutTable | null,
  hints: StrengthHints = {},
): AutoStrengthResult {
  const step = Math.max(1, Math.floor((width * height) / 20000)) // ~20k samples is plenty
  const original = photoStats(pixels, step)
  const max = Math.max(0, Math.min(100, settings.lutIntensity))
  const scratch = new Uint8ClampedArray(pixels.length)
  // Grain, vignette and detail are intentional and not the LUT's doing: leave them out of the measurement.
  const measure = (strength: number) => {
    scratch.set(pixels)
    renderPixels(scratch, width, height, { ...settings, lutIntensity: strength, grain: 0, vignette: 0, clarity: 0, sharpen: 0, userCurves: null, userHsl: null, halation: 0, filmGrain: 0, bloom: 0, streaks: 0 }, lut)
    return photoStats(scratch, step)
  }

  // Limits scale with the photo itself, but the shift is measured against
  // the preset's own adjustments at 0% LUT, so only the LUT is judged.
  const lim = limits(original, hints)
  const base = lut ? measure(0) : original
  const full = measure(max)
  const fullCheck = check(base, full, lim)
  if (!lut || fullCheck === "none" || max <= MIN_STRENGTH) {
    return { strength: max, limitedBy: fullCheck === "none" || !lut ? "none" : fullCheck, original, result: full }
  }

  // Effects grow monotonically with strength: binary search for the edge.
  let lo = MIN_STRENGTH
  let hi = max
  let best = measure(lo)
  if (check(base, best, lim) !== "none") {
    return { strength: MIN_STRENGTH, limitedBy: fullCheck, original, result: best }
  }
  for (let i = 0; i < 6 && hi - lo > 2; i++) {
    const mid = (lo + hi) / 2
    const r = measure(mid)
    if (check(base, r, lim) === "none") {
      lo = mid
      best = r
    } else {
      hi = mid
    }
  }
  return { strength: Math.round(lo), limitedBy: fullCheck, original, result: best }
}
