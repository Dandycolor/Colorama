// Rendering engine used both inside the Web Worker and as a main-thread
// fallback. Keeps the decoded preview source and parsed LUTs so that each
// slider move only costs one pass of renderPixels.

import { renderPixels, type LutTable, type RenderSettings } from "./pipeline"
import { croppedSize, drawCropped } from "../crop"
import { autoStrength, type AutoStrengthResult, type StrengthHints } from "./auto-strength"

export const ANALYSIS_CACHE = 12

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement
type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

function ctx2d(canvas: AnyCanvas, readback: boolean): Ctx2D {
  return canvas.getContext("2d", { willReadFrequently: readback }) as Ctx2D
}

export class RenderEngine {
  private luts = new Map<number, LutTable>()
  private source: { id: string; pixels: Uint8ClampedArray; width: number; height: number } | null = null
  private output: AnyCanvas | null = null
  private frame: ImageData | null = null

  constructor(private makeCanvas: (width: number, height: number) => AnyCanvas) {}

  addLut(id: number, lut: LutTable) {
    this.luts.set(id, lut)
  }

  /** The client decides what to drop (renderer.ts), so both sides always agree on what is loaded. */
  dropLut(id: number) {
    this.luts.delete(id)
  }

  private lut(id: number | null): LutTable | null {
    if (id == null) return null
    const lut = this.luts.get(id)
    // Never fall back to "no LUT": the photo would silently come out unfiltered.
    if (!lut) throw new Error(`LUT ${id} is not loaded`)
    return lut
  }

  /** Decodes a (pre-scaled) preview image once; later frames reuse its pixels. */
  setSource(id: string, image: ImageBitmap) {
    const { width, height } = image
    const canvas = this.makeCanvas(width, height)
    const ctx = ctx2d(canvas, true)
    ctx.drawImage(image, 0, 0)
    const pixels = ctx.getImageData(0, 0, width, height).data
    this.source = { id, pixels, width, height }
    this.output = this.makeCanvas(width, height)
    this.frame = new ImageData(width, height)
  }

  /** Renders the current source; returns the canvas holding the frame, or null if the source changed. */
  renderPreview(sourceId: string, settings: RenderSettings, lutId: number | null): AnyCanvas | null {
    const src = this.source
    if (!src || src.id !== sourceId || !this.output || !this.frame) return null
    const frame = this.frame
    frame.data.set(src.pixels)
    renderPixels(frame.data, src.width, src.height, settings, this.lut(lutId))
    ctx2d(this.output, false).putImageData(frame, 0, 0)
    return this.output
  }

  // A second, small source for preset thumbnails, so a grid of previews can
  // render while the main preview keeps its own photo.
  private thumb: { id: string; pixels: Uint8ClampedArray; width: number; height: number } | null = null
  private thumbOutput: AnyCanvas | null = null
  private thumbFrame: ImageData | null = null

  setThumbSource(id: string, image: ImageBitmap) {
    const { width, height } = image
    const canvas = this.makeCanvas(width, height)
    const ctx = ctx2d(canvas, true)
    ctx.drawImage(image, 0, 0)
    this.thumb = { id, pixels: ctx.getImageData(0, 0, width, height).data, width, height }
    this.thumbOutput = this.makeCanvas(width, height)
    this.thumbFrame = new ImageData(width, height)
  }

  renderThumb(sourceId: string, settings: RenderSettings, lutId: number | null): AnyCanvas | null {
    const src = this.thumb
    if (!src || src.id !== sourceId || !this.thumbOutput || !this.thumbFrame) return null
    this.thumbFrame.data.set(src.pixels)
    renderPixels(this.thumbFrame.data, src.width, src.height, settings, this.lut(lutId))
    ctx2d(this.thumbOutput, false).putImageData(this.thumbFrame, 0, 0)
    return this.thumbOutput
  }

  // Small copies of recent photos for auto-strength analysis (kept apart from
  // the preview/thumbnail sources so batch analysis never disturbs them).
  private analysis = new Map<string, { pixels: Uint8ClampedArray; width: number; height: number }>()

  setAnalysisSource(id: string, image: ImageBitmap) {
    const { width, height } = image
    const canvas = this.makeCanvas(width, height)
    const ctx = ctx2d(canvas, true)
    ctx.drawImage(image, 0, 0)
    this.analysis.delete(id)
    this.analysis.set(id, { pixels: ctx.getImageData(0, 0, width, height).data, width, height })
    if (this.analysis.size > ANALYSIS_CACHE) this.analysis.delete(this.analysis.keys().next().value as string)
  }

  hasAnalysisSource(id: string) {
    return this.analysis.has(id)
  }

  autoStrength(id: string, settings: RenderSettings, lutId: number | null, hints: StrengthHints): AutoStrengthResult | null {
    const src = this.analysis.get(id)
    if (!src) return null
    return autoStrength(src.pixels, src.width, src.height, settings, this.lut(lutId), hints)
  }

  /** Full-resolution render straight to an encoded JPEG. */
  async exportImage(file: Blob, settings: RenderSettings, lutId: number | null, quality: number): Promise<Blob> {
    const lut = this.lut(lutId) // before the first await: it may be dropped meanwhile
    const image = await createImageBitmap(file)
    const { crop } = settings
    const { width, height } = crop ? croppedSize(image, crop) : image
    const canvas = this.makeCanvas(width, height)
    const ctx = ctx2d(canvas, true)
    if (crop) drawCropped(ctx, image, image, crop)
    else ctx.drawImage(image, 0, 0)
    image.close()
    const data = ctx.getImageData(0, 0, width, height)
    renderPixels(data.data, width, height, settings, lut)
    ctx.putImageData(data, 0, 0)
    if ("convertToBlob" in canvas) {
      return canvas.convertToBlob({ type: "image/jpeg", quality })
    }
    return new Promise((resolve, reject) =>
      (canvas as HTMLCanvasElement).toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("JPEG encoding failed"))),
        "image/jpeg",
        quality,
      ),
    )
  }
}
