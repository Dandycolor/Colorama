// Compact LUT format (.clut): gzip of
//   "CLUT" | version u8 (1) | size u8 | 2 reserved bytes | RGB bytes
// The RGB bytes follow the 2D-unwrapped table layout used by the renderer
// (width = size * size, height = size). A 64³ .cube of ~7 MB becomes a few
// hundred KB with no loss, since the renderer works in 8-bit anyway.

const MAGIC = [0x43, 0x4c, 0x55, 0x54] // "CLUT"
const HEADER = 8

export const COMPACT_LUT_EXT = ".clut"

async function pipeThrough(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(out).arrayBuffer())
}

export async function encodeCompactLUT(table: ImageData): Promise<Uint8Array> {
  const size = table.height
  if (size > 255 || table.width !== size * size) throw new Error("Unsupported LUT size")
  const count = size * size * size
  const raw = new Uint8Array(HEADER + count * 3)
  raw.set(MAGIC, 0)
  raw[4] = 1
  raw[5] = size
  const src = table.data
  for (let i = 0, o = HEADER; i < count; i++, o += 3) {
    raw[o] = src[i * 4]
    raw[o + 1] = src[i * 4 + 1]
    raw[o + 2] = src[i * 4 + 2]
  }
  return pipeThrough(raw, new CompressionStream("gzip"))
}

export async function decodeCompactLUT(bytes: Uint8Array): Promise<ImageData> {
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? await pipeThrough(bytes, new DecompressionStream("gzip")) : bytes
  if (!MAGIC.every((b, i) => raw[i] === b) || raw[4] !== 1) throw new Error("Not a compact LUT")
  const size = raw[5]
  const count = size * size * size
  if (raw.length < HEADER + count * 3) throw new Error("Truncated LUT")
  const table = new ImageData(size * size, size)
  const out = table.data
  for (let i = 0, o = HEADER; i < count; i++, o += 3) {
    out[i * 4] = raw[o]
    out[i * 4 + 1] = raw[o + 1]
    out[i * 4 + 2] = raw[o + 2]
    out[i * 4 + 3] = 255
  }
  return table
}
