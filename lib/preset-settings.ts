// Preset -> photo settings mapping, shared by the editor (client) and the
// Telegram bot (server). No fetching here: the caller supplies the parsed LUT.

import type { Preset } from "./presets"
import { DEFAULT_GRAIN_SIZE, defaultLight, defaultVignette, defaultCurve, defaultHSL, type PhotoSettings } from "./types"

/**
 * Settings a preset applies: its LUT (if any) at the preset's strength plus
 * its own adjustments. Like a Lightroom preset, it replaces every tonal
 * setting, so switching presets never stacks the previous one's tweaks.
 */
export function presetSettings(preset: Preset, lut: ImageData | null): Partial<PhotoSettings> {
  const a = preset.adjustments
  return {
    presetId: preset.id,
    lutData: lut,
    lutName: lut ? preset.name : null,
    lutIntensity: preset.intensity ?? 100,
    lutMaxIntensity: preset.intensity ?? 100,
    lutAuto: false,
    lutAutoReason: undefined,
    exposure: a.exposure ?? 0,
    contrast: a.contrast ?? 0,
    highlights: a.highlights ?? 0,
    shadows: a.shadows ?? 0,
    whites: a.whites ?? 0,
    blacks: a.blacks ?? 0,
    temperature: a.temperature ?? 0,
    tint: a.tint ?? 0,
    saturation: a.saturation ?? 0,
    vibrance: a.vibrance ?? 0,
    clarity: a.clarity ?? 0,
    fade: a.fade ?? 0,
    grain: a.grain ?? 0,
    vignette: a.vignette ?? 0,
    userCurves: null,
    userHsl: null,
    halation: 0,
    filmGrain: 0,
    filmGrainSize: DEFAULT_GRAIN_SIZE,
    ...defaultLight,
    ...defaultVignette,
    curves: {
      rgb: preset.curves?.rgb ?? [...defaultCurve],
      red: preset.curves?.red ?? [...defaultCurve],
      green: preset.curves?.green ?? [...defaultCurve],
      blue: preset.curves?.blue ?? [...defaultCurve],
    },
    hsl: {
      red: preset.hsl?.red ?? { ...defaultHSL },
      orange: preset.hsl?.orange ?? { ...defaultHSL },
      yellow: preset.hsl?.yellow ?? { ...defaultHSL },
      green: preset.hsl?.green ?? { ...defaultHSL },
      aqua: preset.hsl?.aqua ?? { ...defaultHSL },
      blue: preset.hsl?.blue ?? { ...defaultHSL },
      purple: preset.hsl?.purple ?? { ...defaultHSL },
      magenta: preset.hsl?.magenta ?? { ...defaultHSL },
    },
    splitToning: {
      highlightHue: preset.splitToning?.highlightHue ?? 0,
      highlightSaturation: preset.splitToning?.highlightSaturation ?? 0,
      shadowHue: preset.splitToning?.shadowHue ?? 0,
      shadowSaturation: preset.splitToning?.shadowSaturation ?? 0,
      balance: preset.splitToning?.balance ?? 0,
    },
  }
}
