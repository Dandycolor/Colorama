import { COMPACT_LUT_EXT, decodeCompactLUT } from "./lut-binary"

// Parses .cube and .3dl LUTs into a 2D-unwrapped RGBA table:
// width = size * size, height = size, pixel (r + b * size, g) = output color.

export interface ParsedLUT {
  data: ImageData
  name: string
}

function readTriplets(text: string): { colors: Float32Array; count: number; size: number; title: string | null; max: number } {
  const lines = text.split(/\r?\n/)
  const colors = new Float32Array(lines.length * 3)
  let count = 0
  let size = 0
  let title: string | null = null
  let max = 0

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    if (trimmed.startsWith("TITLE")) {
      title = trimmed.replace("TITLE", "").replace(/"/g, "").trim()
      continue
    }
    if (trimmed.startsWith("LUT_3D_SIZE")) {
      size = Number.parseInt(trimmed.split(/\s+/)[1])
      continue
    }
    if (trimmed.startsWith("DOMAIN") || trimmed.startsWith("LUT_1D_SIZE")) continue

    const parts = trimmed.split(/\s+/)
    if (parts.length !== 3) continue
    const r = Number(parts[0])
    const g = Number(parts[1])
    const b = Number(parts[2])
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) continue
    colors[count * 3] = r
    colors[count * 3 + 1] = g
    colors[count * 3 + 2] = b
    count++
    if (r > max) max = r
    if (g > max) max = g
    if (b > max) max = b
  }

  return { colors, count, size, title, max }
}

/**
 * @param redFastest .cube lists red fastest; .3dl lists blue fastest.
 * @param scale multiplier that maps source values to 0..255.
 */
function buildTable(colors: Float32Array, count: number, size: number, redFastest: boolean, scale: number): ImageData {
  const width = size * size
  const image = new ImageData(width, size)
  const out = image.data

  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const index = redFastest ? r + g * size + b * size * size : r * size * size + g * size + b
        if (index >= count) continue
        const p = (g * width + r + b * size) * 4
        out[p] = Math.round(colors[index * 3] * scale)
        out[p + 1] = Math.round(colors[index * 3 + 1] * scale)
        out[p + 2] = Math.round(colors[index * 3 + 2] * scale)
        out[p + 3] = 255
      }
    }
  }
  return image
}

function parseCube(text: string, fileName: string): ParsedLUT {
  const { colors, count, size: declared, title } = readTriplets(text)
  const size = declared || Math.round(Math.cbrt(count))
  return {
    data: buildTable(colors, count, size, true, 255),
    name: title || fileName.replace(/\.cube$/i, ""),
  }
}

function parse3DL(text: string, fileName: string): ParsedLUT {
  const { colors, count, max } = readTriplets(text)
  // Bit depth from the largest value: 8, 10, 12 (default) or 16 bit.
  const depth = max <= 255 ? 255 : max <= 1023 ? 1023 : max <= 4095 ? 4095 : 65535
  const size = Math.round(Math.cbrt(count))
  return {
    data: buildTable(colors, count, size, false, 255 / depth),
    name: fileName.replace(/\.3dl$/i, ""),
  }
}

export function parseLUTFromText(text: string, name: string): ParsedLUT {
  // `name` may be a URL like /api/lut?pathname=presets%2Fluts%2Fx.3dl — the extension is still at the end.
  return name.toLowerCase().endsWith(".3dl") ? parse3DL(text, name) : parseCube(text, name)
}

/** Grid size of a parsed table. */
export function lutSize(table: ImageData): number {
  return table.height
}

export async function parseLUT(file: File): Promise<ParsedLUT> {
  return parseLUTFromText(await file.text(), file.name)
}

// Fetch and parse each preset LUT once per session.
const urlCache = new Map<string, Promise<ParsedLUT>>()

export function loadLUTFromUrl(url: string, fileName: string = url): Promise<ParsedLUT> {
  let cached = urlCache.get(url)
  if (!cached) {
    cached = (async (): Promise<ParsedLUT> => {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`LUT request failed: ${res.status}`)
      if (fileName.toLowerCase().endsWith(COMPACT_LUT_EXT)) {
        return { data: await decodeCompactLUT(new Uint8Array(await res.arrayBuffer())), name: fileName }
      }
      return parseLUTFromText(await res.text(), fileName)
    })()
    cached.catch(() => urlCache.delete(url))
    urlCache.set(url, cached)
  }
  return cached
}
