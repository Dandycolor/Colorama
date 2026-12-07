// Server-side retouch for the Telegram bot: the same pipeline and auto
// strength as the editor, with sharp for decoding/encoding.

import sharp from "sharp"
import "./image-data-shim"
import { renderPixels } from "../render/pipeline"
import { autoStrength } from "../render/auto-strength"
import { decodeCompactLUT, COMPACT_LUT_EXT } from "../lut-binary"
import { parseLUTFromText } from "../lut-parser"
import { readExif, type ExifInfo } from "../exif"
import { presetSettings } from "../preset-settings"
import { apiPresetToPreset } from "../preset-convert"
import { storage } from "../storage"
import { defaultSettings, type PhotoSettings } from "../types"
import type { PresetMetadata } from "../preset-schema"

// Parsed LUTs survive between invocations on a warm function instance.
const lutCache = new Map<string, Promise<ImageData>>()

export function loadPresetLut(lutPath: string): Promise<ImageData> {
  let cached = lutCache.get(lutPath)
  if (!cached) {
    cached = (async () => {
      const obj = await storage.get(lutPath)
      if (!obj || obj === "not-modified") throw new Error(`LUT not found: ${lutPath}`)
      const bytes = new Uint8Array(await new Response(obj.stream).arrayBuffer())
      if (lutPath.toLowerCase().endsWith(COMPACT_LUT_EXT)) return decodeCompactLUT(bytes)
      return parseLUTFromText(new TextDecoder().decode(bytes), lutPath).data
    })()
    cached.catch(() => lutCache.delete(lutPath))
    lutCache.set(lutPath, cached)
    if (lutCache.size > 24) lutCache.delete(lutCache.keys().next().value as string)
  }
  return cached
}

export interface RetouchOptions {
  auto: boolean
  quality?: number
}

export interface RetouchResult {
  jpeg: Buffer
  width: number
  height: number
  /** LUT strength used (null for adjustment-only presets). */
  strength: number | null
  autoReason?: string
  exif: ExifInfo | null
}

export async function retouch(input: Buffer, preset: PresetMetadata, opts: RetouchOptions): Promise<RetouchResult> {
  const lut = preset.lutPath ? await loadPresetLut(preset.lutPath) : null
  const settings: PhotoSettings = { ...defaultSettings, ...presetSettings(apiPresetToPreset(preset), lut) }
  const lutTable = lut ? { data: lut.data, size: lut.height, width: lut.width } : null
  const exif = await readExif(new Blob([input as BlobPart]))

  // .rotate() applies the EXIF orientation, like browsers do.
  const base = () => sharp(input, { failOn: "none" }).rotate().toColourspace("srgb")

  let autoReason: string | undefined
  if (opts.auto && lutTable) {
    const small = await base().resize(320, 320, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const result = autoStrength(
      new Uint8ClampedArray(small.data.buffer, small.data.byteOffset, small.data.length),
      small.info.width,
      small.info.height,
      { ...settings, lutIntensity: settings.lutMaxIntensity ?? 100 },
      lutTable,
      { ev100: exif?.ev100, iso: exif?.iso },
    )
    settings.lutIntensity = result.strength
    autoReason = result.limitedBy
  }

  const { data, info } = await base().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length)
  const { lutData: _lut, ...render } = settings
  renderPixels(pixels, info.width, info.height, render, lutTable)

  const jpeg = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .removeAlpha()
    .jpeg({ quality: opts.quality ?? 92, chromaSubsampling: "4:4:4", mozjpeg: true })
    .withIccProfile("srgb")
    .toBuffer()

  return {
    jpeg,
    width: info.width,
    height: info.height,
    strength: lutTable ? Math.round(settings.lutIntensity) : null,
    autoReason,
    exif,
  }
}
