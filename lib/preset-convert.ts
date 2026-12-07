import type { Preset } from "./presets"
import type { PresetMetadata } from "./preset-schema"
import { compactPresetName } from "./preset-names"

/** Stored preset metadata -> the editor's Preset (LUT served via /api/lut). */
export function apiPresetToPreset(apiPreset: PresetMetadata): Preset {
  return {
    id: apiPreset.id,
    name: apiPreset.shortName,
    title: compactPresetName(apiPreset),
    category: apiPreset.category,
    description: `${apiPreset.name}${apiPreset.description ? " — " + apiPreset.description : ""}`,
    lutPath: apiPreset.lutPath ? `/api/lut?pathname=${encodeURIComponent(apiPreset.lutPath)}` : undefined,
    intensity: apiPreset.intensity,
    adjustments: apiPreset.adjustments ?? {},
    curves: apiPreset.curves,
    hsl: apiPreset.hsl,
    splitToning: apiPreset.splitToning,
  }
}
