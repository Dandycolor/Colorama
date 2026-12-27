import type { Crop } from "./crop"
import type { ExifInfo } from "./exif"

// Curve point for tone curves
export interface CurvePoint {
  x: number // 0-255 input
  y: number // 0-255 output
}

// HSL adjustment for individual color channel
export interface HSLAdjustment {
  hue: number // -180 to 180
  saturation: number // -100 to 100
  luminance: number // -100 to 100
}

// Split toning settings
export interface SplitToning {
  highlightHue: number // 0-360
  highlightSaturation: number // 0-100
  shadowHue: number // 0-360
  shadowSaturation: number // 0-100
  balance: number // -100 to 100 (negative = more shadow, positive = more highlight)
}

// Tone curve with RGB channels
export interface ToneCurves {
  rgb: CurvePoint[] // Master curve
  red: CurvePoint[]
  green: CurvePoint[]
  blue: CurvePoint[]
}

// HSL adjustments for 8 color channels
export interface HSLSettings {
  red: HSLAdjustment
  orange: HSLAdjustment
  yellow: HSLAdjustment
  green: HSLAdjustment
  aqua: HSLAdjustment
  blue: HSLAdjustment
  purple: HSLAdjustment
  magenta: HSLAdjustment
}

export interface LoadedLUT {
  data: ImageData
  name: string
  // Extended settings that can be applied with LUT
  curves?: ToneCurves
  hsl?: Partial<HSLSettings>
  splitToning?: Partial<SplitToning>
  adjustments?: {
    exposure?: number
    contrast?: number
    highlights?: number
    shadows?: number
    whites?: number
    blacks?: number
    temperature?: number
    tint?: number
    vibrance?: number
    saturation?: number
    fade?: number
    grain?: number
  }
}

export interface PhotoSettings {
  /** Preset the current look came from (for highlighting); not used for rendering. */
  presetId?: string | null
  /** Strength was picked automatically for this photo (and the limit that set it). */
  lutAuto?: boolean
  lutAutoReason?: string
  /** Upper bound for auto strength: the preset's own strength. */
  lutMaxIntensity?: number

  /** Crop, straighten, turns and mirroring; null = the whole photo. Applied before everything else. */
  crop?: Crop | null

  /** Curves and colour mixer set by hand, on top of the preset's own (see user-color.ts). */
  userCurves?: ToneCurves | null
  userHsl?: HSLSettings | null

  /** Film effects (see render/film.ts), 0..100 each. */
  halation?: number
  filmGrain?: number
  filmGrainSize?: number

  /** Lens effects around bright lights (see render/light.ts). */
  bloom?: number
  streaks?: number
  lightThreshold?: number
  streakLength?: number
  /** -100 blue .. 100 amber. */
  streakTemperature?: number

  /** "frame" darkens towards the corners, "point" away from a point (see render/vignette.ts). */
  vignetteMode?: "frame" | "point"
  /** The point, as fractions of the cropped frame. */
  vignetteX?: number
  vignetteY?: number
  /** How far the light reaches around the point, 0..100. */
  vignetteSpread?: number

  // LUT
  lutData: ImageData | null
  lutName: string | null
  lutIntensity: number

  // Light & Basic adjustments
  brightness: number
  contrast: number
  saturation: number
  exposure: number
  highlights: number
  shadows: number
  whites: number
  blacks: number
  temperature: number
  tint: number
  vibrance: number
  clarity: number

  curves: ToneCurves

  hsl: HSLSettings

  splitToning: SplitToning

  fade: number // 0-100

  // WebGL Effects
  ripple: number
  pixelation: number
  vignette: number
  grain: number
  blur: number
  sharpen: number
}

export interface Photo {
  id: string
  file: File
  url: string
  /** Small JPEG for the library strip; filled in asynchronously after import. */
  thumbUrl?: string
  /** Camera data, when the file has EXIF; filled in after import. */
  exif?: ExifInfo | null
  name: string
  settings: PhotoSettings
}

// Default curve - linear (no adjustment)
export const defaultCurve: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 64, y: 64 },
  { x: 128, y: 128 },
  { x: 192, y: 192 },
  { x: 255, y: 255 },
]

export const defaultHSL: HSLAdjustment = {
  hue: 0,
  saturation: 0,
  luminance: 0,
}

export const defaultSplitToning: SplitToning = {
  highlightHue: 0,
  highlightSaturation: 0,
  shadowHue: 0,
  shadowSaturation: 0,
  balance: 0,
}

export const DEFAULT_GRAIN_SIZE = 40

export const defaultLight = {
  bloom: 0,
  streaks: 0,
  lightThreshold: 70,
  streakLength: 50,
  streakTemperature: -60,
}

export const defaultVignette = {
  vignetteMode: "frame" as "frame" | "point",
  vignetteX: 0.5,
  vignetteY: 0.5,
  vignetteSpread: 50,
}

export const defaultSettings: PhotoSettings = {
  presetId: null,
  crop: null,
  userCurves: null,
  userHsl: null,
  halation: 0,
  filmGrain: 0,
  filmGrainSize: DEFAULT_GRAIN_SIZE,
  ...defaultLight,
  ...defaultVignette,
  lutData: null,
  lutName: null,
  lutIntensity: 100,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  temperature: 0,
  tint: 0,
  vibrance: 0,
  clarity: 0,
  curves: {
    rgb: [...defaultCurve],
    red: [...defaultCurve],
    green: [...defaultCurve],
    blue: [...defaultCurve],
  },
  hsl: {
    red: { ...defaultHSL },
    orange: { ...defaultHSL },
    yellow: { ...defaultHSL },
    green: { ...defaultHSL },
    aqua: { ...defaultHSL },
    blue: { ...defaultHSL },
    purple: { ...defaultHSL },
    magenta: { ...defaultHSL },
  },
  splitToning: { ...defaultSplitToning },
  fade: 0,
  ripple: 0,
  pixelation: 0,
  vignette: 0,
  grain: 0,
  blur: 0,
  sharpen: 0,
}
