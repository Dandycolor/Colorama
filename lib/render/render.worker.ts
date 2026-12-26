/// <reference lib="webworker" />
import { RenderEngine } from "./engine"
import type { LutTable, RenderSettings } from "./pipeline"
import type { AutoStrengthResult, StrengthHints } from "./auto-strength"

export type WorkerRequest =
  | { type: "lut"; id: number; lut: LutTable }
  | { type: "drop-lut"; id: number }
  | { type: "source"; id: string; image: ImageBitmap }
  | { type: "preview"; seq: number; sourceId: string; settings: RenderSettings; lutId: number | null }
  | { type: "thumb-source"; id: string; image: ImageBitmap }
  | { type: "analysis-source"; id: string; image: ImageBitmap }
  | { type: "auto"; seq: number; sourceId: string; settings: RenderSettings; lutId: number | null; hints: StrengthHints }
  | { type: "thumb"; seq: number; sourceId: string; settings: RenderSettings; lutId: number | null }
  | { type: "export"; seq: number; file: Blob; settings: RenderSettings; lutId: number | null; quality: number }

export type WorkerResponse =
  | { type: "preview"; seq: number; image: ImageBitmap | null }
  | { type: "export"; seq: number; blob: Blob }
  | { type: "auto"; seq: number; result: AutoStrengthResult | null }
  | { type: "error"; seq: number; message: string }

const ctx = self as unknown as DedicatedWorkerGlobalScope
const engine = new RenderEngine((w, h) => new OffscreenCanvas(w, h))

ctx.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data
  try {
    switch (msg.type) {
      case "lut":
        engine.addLut(msg.id, msg.lut)
        break
      case "drop-lut":
        engine.dropLut(msg.id)
        break
      case "source":
        engine.setSource(msg.id, msg.image)
        msg.image.close()
        break
      case "preview": {
        const canvas = engine.renderPreview(msg.sourceId, msg.settings, msg.lutId) as OffscreenCanvas | null
        const image = canvas ? canvas.transferToImageBitmap() : null
        const res: WorkerResponse = { type: "preview", seq: msg.seq, image }
        ctx.postMessage(res, image ? [image] : [])
        break
      }
      case "thumb-source":
        engine.setThumbSource(msg.id, msg.image)
        msg.image.close()
        break
      case "thumb": {
        const canvas = engine.renderThumb(msg.sourceId, msg.settings, msg.lutId) as OffscreenCanvas | null
        const image = canvas ? canvas.transferToImageBitmap() : null
        ctx.postMessage({ type: "preview", seq: msg.seq, image } satisfies WorkerResponse, image ? [image] : [])
        break
      }
      case "analysis-source":
        engine.setAnalysisSource(msg.id, msg.image)
        msg.image.close()
        break
      case "auto": {
        const result = engine.autoStrength(msg.sourceId, msg.settings, msg.lutId, msg.hints)
        ctx.postMessage({ type: "auto", seq: msg.seq, result } satisfies WorkerResponse)
        break
      }
      case "export": {
        const blob = await engine.exportImage(msg.file, msg.settings, msg.lutId, msg.quality)
        ctx.postMessage({ type: "export", seq: msg.seq, blob } satisfies WorkerResponse)
        break
      }
    }
  } catch (err) {
    if ("seq" in msg) {
      ctx.postMessage({
        type: "error",
        seq: msg.seq,
        message: err instanceof Error ? err.message : String(err),
      } satisfies WorkerResponse)
    } else {
      console.error("[render worker]", err)
    }
  }
}
