// Contact sheets for the bot: one photo rendered with many presets, laid out
// in a labelled grid (VSCO-style), as JPEGs ready to send.

import path from "path"
import sharp from "sharp"
import "./image-data-shim"
import { renderPixels } from "../render/pipeline"
import { autoStrength } from "../render/auto-strength"
import { presetSettings } from "../preset-settings"
import { apiPresetToPreset } from "../preset-convert"
import { presetDisplayName } from "../preset-names"
import { readExif } from "../exif"
import { defaultSettings, type PhotoSettings } from "../types"
import type { PresetMetadata } from "../preset-schema"
import { loadPresetLut } from "./retouch"

const COLS = 3
const TILE = 400 // tile width, px
const LABEL = 70 // label strip height
const GAP = 8
const FONT = path.join(process.cwd(), "lib/server/fonts/Inter-Bold.ttf")

function escapeMarkup(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

async function label(short: string, name: string, note: string): Promise<Buffer> {
  const markup =
    `<span foreground="#ffffff" size="19pt">${escapeMarkup(short)}</span>` +
    `<span foreground="#d9d9d9" size="15pt">   ${escapeMarkup(truncate(name, 26))}</span>\n` +
    `<span foreground="#8c8c8c" size="12pt">${escapeMarkup(note)}</span>`
  const text = sharp({ text: { text: markup, font: "Inter Bold", fontfile: FONT, rgba: true, dpi: 72, spacing: 4 } })
  const { width = 0, height = 0 } = await text.metadata()
  const max = { width: Math.min(width, TILE - 20), height: Math.min(height, LABEL - 12) }
  // Never wider/taller than the strip, so the composite stays inside the sheet.
  return text.extract({ left: 0, top: 0, ...max }).png().toBuffer()
}

export interface Sheet {
  jpeg: Buffer
  presets: PresetMetadata[]
}

export async function renderContactSheets(
  input: Buffer,
  presets: PresetMetadata[],
  opts: { auto: boolean; perSheet?: number },
): Promise<Sheet[]> {
  const perSheet = opts.perSheet ?? 12
  const small = await sharp(input, { failOn: "none" })
    .rotate()
    .toColourspace("srgb")
    .resize(TILE, TILE * 1.4, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width: w, height: h } = small.info
  const source = new Uint8ClampedArray(small.data.buffer, small.data.byteOffset, small.data.length)
  const exif = await readExif(new Blob([input as BlobPart]))
  const cellH = h + LABEL

  // Render every tile (image + label) first.
  const tiles: { image: Buffer; label: Buffer }[] = []
  for (const p of presets) {
    let note = "только настройки"
    let pixels = new Uint8ClampedArray(source)
    try {
      const lut = p.lutPath ? await loadPresetLut(p.lutPath) : null
      const settings: PhotoSettings = { ...defaultSettings, ...presetSettings(apiPresetToPreset(p), lut) }
      const table = lut ? { data: lut.data, size: lut.height, width: lut.width } : null
      if (table) {
        if (opts.auto) {
          const r = autoStrength(source, w, h, { ...settings, lutIntensity: settings.lutMaxIntensity ?? 100 }, table, {
            ev100: exif?.ev100,
            iso: exif?.iso,
          })
          settings.lutIntensity = r.strength
          note = `авто ${r.strength}%`
        } else {
          note = `${Math.round(settings.lutIntensity)}%`
        }
      }
      const { lutData: _lut, ...render } = settings
      renderPixels(pixels, w, h, render, table)
    } catch (err) {
      console.error("Sheet tile failed", p.id, err)
      pixels = new Uint8ClampedArray(source)
      note = "ошибка LUT"
    }
    const image = await sharp(Buffer.from(pixels.buffer, pixels.byteOffset, pixels.length), {
      raw: { width: w, height: h, channels: 4 },
    })
      .removeAlpha()
      .png()
      .toBuffer()
    tiles.push({ image, label: await label(p.shortName, presetDisplayName(p), note) })
  }

  const sheets: Sheet[] = []
  for (let start = 0; start < presets.length; start += perSheet) {
    const group = tiles.slice(start, start + perSheet)
    const rows = Math.ceil(group.length / COLS)
    const cols = Math.min(COLS, group.length)
    const width = cols * w + (cols + 1) * GAP
    const height = rows * cellH + (rows + 1) * GAP
    const layers: sharp.OverlayOptions[] = []
    group.forEach((t, i) => {
      const left = GAP + (i % COLS) * (w + GAP)
      const top = GAP + Math.floor(i / COLS) * (cellH + GAP)
      layers.push({ input: t.image, left, top })
      layers.push({ input: t.label, left: left + 10, top: top + h + 10 })
    })
    const jpeg = await sharp({ create: { width, height, channels: 3, background: "#121212" } })
      .composite(layers)
      .jpeg({ quality: 86, mozjpeg: true })
      .toBuffer()
    sheets.push({ jpeg, presets: presets.slice(start, start + perSheet) })
  }
  return sheets
}
