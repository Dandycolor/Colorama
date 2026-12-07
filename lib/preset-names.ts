import type { PresetMetadata } from "./preset-schema"

/**
 * Human name of the LUT file behind a preset:
 * "presets/luts/1796657115360_q81oe_preset_1774466838936_6j76j2typ_Polaroid 690 muted.clut"
 * -> "Polaroid 690 muted".
 */
export function lutFileLabel(lutPath: string | undefined): string | null {
  if (!lutPath) return null
  let name = lutPath.split("/").pop() ?? ""
  name = name.replace(/\.[^.]+$/, "")
  // Upload prefixes, possibly stacked: "<ms>_<rand5>_" and "preset_<ms>_<rand>_".
  for (let i = 0; i < 4; i++) {
    const next = name.replace(/^\d{10,}_[a-z0-9]{4,6}_/i, "").replace(/^preset_\d{10,}_[a-z0-9]+_/i, "")
    if (next === name) break
    name = next
  }
  name = name.replace(/[_ ](sRGB|DisplayP3)$/i, "").replace(/_/g, " ").trim()
  return name || null
}

/** A name worth showing: numeric or code-only names fall back to the LUT file name. */
export function presetDisplayName(p: Pick<PresetMetadata, "name" | "shortName" | "lutPath">): string {
  const meaningful = p.name && !/^[\d\s.-]+$/.test(p.name) && p.name !== p.shortName
  return (meaningful ? p.name : lutFileLabel(p.lutPath)) || p.name || p.shortName
}

/** True when a preset's name says nothing (e.g. "7") but its LUT file has a real name. */
export function needsName(p: PresetMetadata): boolean {
  return presetDisplayName(p) !== p.name && !!lutFileLabel(p.lutPath)
}
