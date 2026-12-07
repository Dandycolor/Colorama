// Shape of a preset as stored in presets.json and served by /api/presets.
// Shared by the API routes, the admin constructor and the editor.

import type { HSLSettings, SplitToning, ToneCurves } from "./types"

export const PRESET_ADJUSTMENTS = [
  { key: "exposure", label: "Exposure", min: -100, max: 100 },
  { key: "contrast", label: "Contrast", min: -100, max: 100 },
  { key: "highlights", label: "Highlights", min: -100, max: 100 },
  { key: "shadows", label: "Shadows", min: -100, max: 100 },
  { key: "whites", label: "Whites", min: -100, max: 100 },
  { key: "blacks", label: "Blacks", min: -100, max: 100 },
  { key: "temperature", label: "Temperature", min: -100, max: 100 },
  { key: "tint", label: "Tint", min: -100, max: 100 },
  { key: "saturation", label: "Saturation", min: -100, max: 100 },
  { key: "vibrance", label: "Vibrance", min: -100, max: 100 },
  { key: "fade", label: "Fade", min: 0, max: 100 },
  { key: "grain", label: "Grain", min: 0, max: 100 },
  { key: "vignette", label: "Vignette", min: 0, max: 100 },
] as const

export type PresetAdjustmentKey = (typeof PRESET_ADJUSTMENTS)[number]["key"]
export type PresetAdjustments = Partial<Record<PresetAdjustmentKey, number>>

export interface PresetMetadata {
  id: string
  name: string
  shortName: string
  category: string
  description: string
  /** Blob pathname under presets/luts/. Absent for adjustment-only (XMP) presets. */
  lutPath?: string
  /** Grid size of the LUT, for display. */
  lutSize?: number
  createdAt: string
  /** Hidden from the editor when false. Missing = enabled. */
  enabled?: boolean
  /** Default LUT strength, 0..100. Missing = 100. */
  intensity?: number
  adjustments?: PresetAdjustments
  curves?: Partial<ToneCurves>
  hsl?: Partial<HSLSettings>
  splitToning?: Partial<SplitToning>
}

const clamp = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" ? v : Number(v)
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")

export function sanitizeAdjustments(input: unknown): PresetAdjustments | undefined {
  if (!input || typeof input !== "object") return undefined
  const out: PresetAdjustments = {}
  for (const { key, min, max } of PRESET_ADJUSTMENTS) {
    const v = (input as Record<string, unknown>)[key]
    if (v === undefined || v === null) continue
    const n = clamp(v, min, max, 0)
    if (n !== 0) out[key] = n
  }
  return Object.keys(out).length ? out : undefined
}

/** Fields an admin may set. Unknown keys are dropped; id/createdAt are kept from `base`. */
export function sanitizePresetFields(input: Record<string, unknown>, base?: PresetMetadata): Partial<PresetMetadata> {
  const out: Partial<PresetMetadata> = {}
  if ("name" in input) out.name = str(input.name, 80).trim() || base?.name || "Untitled"
  if ("shortName" in input) out.shortName = str(input.shortName, 6).trim() || base?.shortName || "?"
  if ("category" in input) out.category = str(input.category, 24).trim() || base?.category || "A"
  if ("description" in input) out.description = str(input.description, 200)
  if ("lutPath" in input) {
    const p = str(input.lutPath, 300)
    out.lutPath = p.startsWith("presets/luts/") ? p : undefined
  }
  if ("lutSize" in input) out.lutSize = clamp(input.lutSize, 2, 256, 0) || undefined
  if ("enabled" in input) out.enabled = input.enabled !== false
  if ("intensity" in input) out.intensity = clamp(input.intensity, 0, 100, 100)
  if ("adjustments" in input) out.adjustments = sanitizeAdjustments(input.adjustments)
  // Curves / HSL / split toning come from parsed XMP files; keep them as plain JSON.
  for (const key of ["curves", "hsl", "splitToning"] as const) {
    if (key in input) {
      const v = input[key]
      out[key] = v && typeof v === "object" ? (JSON.parse(JSON.stringify(v)) as never) : undefined
    }
  }
  return out
}

export function newPresetId() {
  return `preset_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
}
