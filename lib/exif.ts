// Minimal EXIF reader for JPEG files: camera, lens and exposure settings.
// Returns null for files without EXIF (PNG, WebP, stripped JPEGs).

export interface ExifInfo {
  make?: string
  model?: string
  lens?: string
  iso?: number
  /** Seconds, e.g. 0.002 for 1/500 s. */
  exposureTime?: number
  fNumber?: number
  exposureBias?: number
  focalLength?: number
  dateTime?: string
  /** Scene brightness as EV at ISO 100 (≈15 sunny, ≈10 overcast, ≈5 indoor, <3 night). */
  ev100?: number
}

const TAGS: Record<number, keyof ExifInfo | "exifIfd"> = {
  0x010f: "make",
  0x0110: "model",
  0x8769: "exifIfd",
  0x829a: "exposureTime",
  0x829d: "fNumber",
  0x8827: "iso",
  0x9003: "dateTime",
  0x9204: "exposureBias",
  0x920a: "focalLength",
  0xa434: "lens",
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }

function readTiff(view: DataView, tiff: number): ExifInfo {
  const little = view.getUint16(tiff) === 0x4949
  const u16 = (o: number) => view.getUint16(o, little)
  const u32 = (o: number) => view.getUint32(o, little)
  const i32 = (o: number) => view.getInt32(o, little)
  const out: ExifInfo = {}

  const readIfd = (offset: number, depth: number) => {
    if (depth > 2 || offset + 2 > view.byteLength) return
    const count = u16(offset)
    for (let i = 0; i < count; i++) {
      const entry = offset + 2 + i * 12
      if (entry + 12 > view.byteLength) return
      const key = TAGS[u16(entry)]
      if (!key) continue
      const type = u16(entry + 2)
      const n = u32(entry + 4)
      const size = (TYPE_SIZE[type] ?? 1) * n
      const at = size > 4 ? tiff + u32(entry + 8) : entry + 8
      if (at + size > view.byteLength) continue
      let value: number | string
      if (type === 2) {
        let s = ""
        for (let j = 0; j < n; j++) {
          const c = view.getUint8(at + j)
          if (c === 0) break
          s += String.fromCharCode(c)
        }
        value = s.trim()
      } else if (type === 3) value = u16(at)
      else if (type === 4) value = u32(at)
      else if (type === 5) value = u32(at) / (u32(at + 4) || 1)
      else if (type === 10) value = i32(at) / (i32(at + 4) || 1)
      else continue
      if (key === "exifIfd") readIfd(tiff + (value as number), depth + 1)
      else (out as Record<string, number | string>)[key] = value
    }
  }

  readIfd(tiff + u32(tiff + 4), 0)
  if (out.fNumber && out.exposureTime && out.iso) {
    out.ev100 = Math.log2((out.fNumber * out.fNumber) / out.exposureTime) - Math.log2(out.iso / 100)
  }
  return out
}

export async function readExif(file: Blob): Promise<ExifInfo | null> {
  try {
    // EXIF lives in the first APP1 segment, near the start of the file.
    const view = new DataView(await file.slice(0, 256 * 1024).arrayBuffer())
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null
    let offset = 2
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset)
      const length = view.getUint16(offset + 2)
      if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966 /* "Exif" */) {
        const info = readTiff(view, offset + 10)
        return Object.keys(info).length ? info : null
      }
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break // start of image data
      offset += 2 + length
    }
  } catch {
    // Corrupt or unusual file: treat as no EXIF.
  }
  return null
}

export function formatExposure(e: ExifInfo): string {
  const parts: string[] = []
  const camera = [e.make, e.model].filter(Boolean).join(" ")
  // Many models already start with the make ("Canon Canon EOS R6").
  if (e.model && e.make && e.model.toLowerCase().startsWith(e.make.toLowerCase().split(" ")[0])) parts.push(e.model)
  else if (camera) parts.push(camera)
  if (e.iso) parts.push(`ISO ${e.iso}`)
  if (e.fNumber) parts.push(`f/${+e.fNumber.toFixed(1)}`)
  if (e.exposureTime) {
    parts.push(e.exposureTime >= 1 ? `${+e.exposureTime.toFixed(1)}s` : `1/${Math.round(1 / e.exposureTime)}s`)
  }
  if (e.focalLength) parts.push(`${Math.round(e.focalLength)}mm`)
  if (e.exposureBias) parts.push(`${e.exposureBias > 0 ? "+" : ""}${+e.exposureBias.toFixed(1)} EV`)
  return parts.join(" · ")
}
