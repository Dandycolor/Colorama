// Point vignette: the photo stays bright at a chosen point and falls off into
// darkness around it. Distances are fractions of the frame's half diagonal, so
// the preview, thumbnails and the full-size export match.

import { remapPoint, type Crop, type Size } from "../crop"
import { defaultVignette, type PhotoSettings } from "../types"

/** Radius of full darkness for a spread of 0..100, in half diagonals (2 covers the frame from any corner). */
export function vignetteRadius(spread: number = defaultVignette.vignetteSpread): number {
  return 0.15 + (Math.max(0, Math.min(100, spread)) / 100) * 1.85
}

/** The settings that keep the point on the same spot of the photo after a new crop. */
export function vignetteAfterCrop(s: PhotoSettings, raw: Size, crop: Crop | null): Partial<PhotoSettings> {
  if (s.vignetteMode !== "point") return {}
  const from = { x: s.vignetteX ?? defaultVignette.vignetteX, y: s.vignetteY ?? defaultVignette.vignetteY }
  const p = remapPoint(from, raw, s.crop ?? null, crop)
  const inside = (v: number) => Math.max(0, Math.min(1, v))
  const spread = ((vignetteRadius(s.vignetteSpread) * p.scale - 0.15) / 1.85) * 100
  return {
    vignetteX: inside(p.x),
    vignetteY: inside(p.y),
    vignetteSpread: Math.round(Math.max(0, Math.min(100, spread))),
  }
}

const STEPS = 1024

/** Brightness factor by distance from the point. */
export class PointVignette {
  private readonly table = new Float32Array(STEPS + 2)
  private readonly px: number
  private readonly py: number
  private readonly scale: number
  private dy2 = 0

  constructor(width: number, height: number, amount: number, s: Pick<PhotoSettings, "vignetteX" | "vignetteY" | "vignetteSpread">) {
    this.px = (s.vignetteX ?? defaultVignette.vignetteX) * width
    this.py = (s.vignetteY ?? defaultVignette.vignetteY) * height
    const radius = (vignetteRadius(s.vignetteSpread) * Math.hypot(width, height)) / 2
    this.scale = STEPS / radius
    for (let i = 0; i <= STEPS + 1; i++) {
      const t = Math.min(1, i / STEPS)
      this.table[i] = 1 - amount * t * t * (3 - 2 * t)
    }
  }

  startRow(y: number): void {
    const dy = y + 0.5 - this.py
    this.dy2 = dy * dy
  }

  at(x: number): number {
    const dx = x + 0.5 - this.px
    const d = Math.sqrt(dx * dx + this.dy2) * this.scale
    if (d >= STEPS) return this.table[STEPS]
    const i = d | 0
    return this.table[i] + (this.table[i + 1] - this.table[i]) * (d - i)
  }
}
