// Preset type definition — all presets are managed via Admin Panel
import type { ToneCurves, HSLSettings, PhotoSettings, SplitToning } from "./types"

export interface Preset {
  id: string
  name: string
  /** Readable name for lists ("Bright and Clean"); `name` is the short code. */
  title?: string
  category: string
  description: string
  lutPath?: string
  /** Default LUT strength 0..100 */
  intensity?: number
  adjustments: {
    exposure?: number
    contrast?: number
    highlights?: number
    shadows?: number
    whites?: number
    blacks?: number
    temperature?: number
    tint?: number
    saturation?: number
    vibrance?: number
    clarity?: number
    fade?: number
    grain?: number
    vignette?: number
  }
  curves?: Partial<ToneCurves>
  hsl?: Partial<HSLSettings>
  splitToning?: Partial<SplitToning>
  /** Saved by the user from the editor: the complete look, used instead of the fields above. */
  own?: PhotoSettings
}

// No built-in presets — all presets are uploaded via Admin Panel
export const presets: Preset[] = []

export const presetCategories = [
  { id: "all", name: "All" },
]
