"use client"

// Main-thread client for the render worker. Falls back to running the same
// engine on the main thread when Workers + OffscreenCanvas are unavailable.

import type { PhotoSettings } from "../types"
import { croppedSize, drawCropped, type Crop } from "../crop"
import { ANALYSIS_CACHE, RenderEngine } from "./engine"
import type { AutoStrengthResult, StrengthHints } from "./auto-strength"
import type { LutTable, RenderSettings } from "./pipeline"
import type { WorkerRequest, WorkerResponse } from "./render.worker"

/** Longest edge of the preview image. The full-size image is only processed on export. */
export const PREVIEW_MAX_EDGE = 2048

type Frame = ImageBitmap | HTMLCanvasElement | OffscreenCanvas

// ---- LUT identity -------------------------------------------------------

const lutIds = new WeakMap<ImageData, number>()
let nextLutId = 1

function lutIdFor(lut: ImageData | null): number | null {
  if (!lut) return null
  let id = lutIds.get(lut)
  if (id === undefined) {
    id = nextLutId++
    lutIds.set(lut, id)
  }
  return id
}

function toLutTable(lut: ImageData): LutTable {
  return { data: lut.data, size: lut.height, width: lut.width }
}

function split(settings: PhotoSettings): { render: RenderSettings; lut: ImageData | null } {
  const { lutData, ...render } = settings
  return { render, lut: lutData ?? null }
}

// ---- Backend selection --------------------------------------------------

function workerSupported(): boolean {
  if (typeof window === "undefined" || typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") {
    return false
  }
  try {
    return !!new OffscreenCanvas(1, 1).getContext("2d")
  } catch {
    return false
  }
}

let worker: Worker | null = null
let local: RenderEngine | null = null
/** LUTs kept by the renderer, least recently used first. A 64³ one takes 1 MB. */
const MAX_LUTS = 64
const loadedLuts = new Set<number>()
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
let seq = 0

function getLocal(): RenderEngine {
  if (!local) {
    local = new RenderEngine((w, h) => {
      const c = document.createElement("canvas")
      c.width = w
      c.height = h
      return c
    })
  }
  return local
}

function failWorker(reason: string) {
  console.warn("[renderer] worker unavailable, rendering on main thread:", reason)
  worker?.terminate()
  worker = null
  for (const p of pending.values()) p.reject(new Error(reason))
  pending.clear()
  loadedLuts.clear()
  currentSource = null
  thumbSource = null
  analysisLoaded.length = 0
  analysisPending.clear()
}

function getWorker(): Worker | null {
  if (worker) return worker
  if (local || !workerSupported()) return null
  try {
    worker = new Worker(new URL("./render.worker.ts", import.meta.url), { type: "module" })
  } catch (err) {
    failWorker(String(err))
    getLocal()
    return null
  }
  worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
    const msg = e.data
    const p = pending.get(msg.seq)
    if (!p) return
    pending.delete(msg.seq)
    if (msg.type === "error") p.reject(new Error(msg.message))
    else if (msg.type === "preview") p.resolve(msg.image)
    else if (msg.type === "auto") p.resolve(msg.result)
    else p.resolve(msg.blob)
  }
  worker.onerror = (e) => {
    failWorker(e.message || "worker error")
    getLocal()
  }
  return worker
}

function post(msg: WorkerRequest, transfer: Transferable[] = []) {
  getWorker()!.postMessage(msg, transfer)
}

function ensureLut(lut: ImageData | null): number | null {
  const id = lutIdFor(lut)
  if (id == null || !lut) return null
  const viaWorker = !!getWorker()
  if (loadedLuts.delete(id)) {
    loadedLuts.add(id) // most recently used last
    return id
  }
  // Copy for the worker so the main-thread ImageData stays intact.
  if (viaWorker) post({ type: "lut", id, lut: { ...toLutTable(lut), data: new Uint8ClampedArray(lut.data) } })
  else getLocal().addLut(id, toLutTable(lut))
  loadedLuts.add(id)
  if (loadedLuts.size > MAX_LUTS) {
    const oldest = loadedLuts.values().next().value as number
    loadedLuts.delete(oldest)
    if (viaWorker) post({ type: "drop-lut", id: oldest })
    else getLocal().dropLut(oldest)
  }
  return id
}

function request<T>(msg: WorkerRequest & { seq: number }, transfer?: Transferable[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    pending.set(msg.seq, { resolve: resolve as (v: unknown) => void, reject })
    post(msg, transfer)
  })
}

// ---- Preview ------------------------------------------------------------

let currentSource: string | null = null
let sourceGeneration = 0

/**
 * Decodes a photo at preview resolution and hands it to the renderer.
 * Resolves to the preview size, or null if a newer photo was requested meanwhile.
 */
export async function loadPreviewSource(
  id: string,
  file: Blob,
  crop?: Crop | null,
): Promise<{ width: number; height: number; full: { width: number; height: number } } | null> {
  const generation = ++sourceGeneration
  const { image, full } = await decodeScaled(file, PREVIEW_MAX_EDGE, crop)
  if (generation !== sourceGeneration) {
    image.close()
    return null
  }
  const size = { width: image.width, height: image.height, full }
  if (getWorker()) {
    post({ type: "source", id, image }, [image])
  } else {
    getLocal().setSource(id, image)
    image.close()
  }
  currentSource = id
  return size
}

/**
 * Renders frames for the current preview source with at most one frame in
 * flight: while the worker is busy only the newest settings are kept, so fast
 * slider drags never queue up stale work.
 */
export function createPreviewScheduler(onFrame: (frame: Frame) => void) {
  let busy = false
  let next: { sourceId: string; settings: PhotoSettings } | null = null
  let disposed = false

  const run = async () => {
    if (!next || disposed) return
    const job = next
    next = null
    busy = true
    try {
      const { render, lut } = split(job.settings)
      const lutId = ensureLut(lut)
      let frame: Frame | null
      if (getWorker()) {
        frame = await request<ImageBitmap | null>({
          type: "preview",
          seq: ++seq,
          sourceId: job.sourceId,
          settings: render,
          lutId,
        })
      } else {
        frame = getLocal().renderPreview(job.sourceId, render, lutId) as HTMLCanvasElement | null
      }
      if (frame && !disposed) onFrame(frame)
      else if (frame && "close" in frame) frame.close()
    } catch (err) {
      console.error("[renderer] preview failed", err)
    } finally {
      busy = false
      if (next) void run()
    }
  }

  return {
    render(sourceId: string, settings: PhotoSettings) {
      if (sourceId !== currentSource) return
      next = { sourceId, settings }
      if (!busy) void run()
    },
    dispose() {
      disposed = true
      next = null
    },
  }
}

// ---- Thumbnails (preset grids) ------------------------------------------

/** Long edges of preset grid thumbnails: the smallest that is sharp at the tile size is used. */
export const THUMB_EDGES = [480, 960, 1600] as const

let thumbSource: string | null = null
let thumbGeneration = 0

/** Decodes a photo, crops it and scales it down to `edge`. `full` is the uncropped size. */
async function decodeScaled(file: Blob, edge: number, crop?: Crop | null) {
  const bitmap = await createImageBitmap(file)
  const full = { width: bitmap.width, height: bitmap.height }
  const target = crop ? croppedSize(full, crop) : full
  const scale = Math.min(1, edge / Math.max(target.width, target.height))
  if (!crop && scale >= 1) return { image: bitmap, full }
  const width = Math.max(1, Math.round(target.width * scale))
  const height = Math.max(1, Math.round(target.height * scale))
  let image: ImageBitmap
  if (crop) {
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    drawCropped(canvas.getContext("2d")!, bitmap, full, crop, scale)
    image = await createImageBitmap(canvas)
  } else {
    image = await createImageBitmap(bitmap, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" })
  }
  bitmap.close()
  return { image, full }
}

/** Decodes the photo that preset thumbnails are rendered from. Null if superseded. */
export async function loadThumbSource(
  id: string,
  file: Blob,
  crop?: Crop | null,
  edge: number = THUMB_EDGES[0],
): Promise<{ width: number; height: number } | null> {
  const generation = ++thumbGeneration
  const { image } = await decodeScaled(file, edge, crop)
  if (generation !== thumbGeneration) {
    image.close()
    return null
  }
  const size = { width: image.width, height: image.height }
  if (getWorker()) {
    post({ type: "thumb-source", id, image }, [image])
  } else {
    getLocal().setThumbSource(id, image)
    image.close()
  }
  thumbSource = id
  return size
}

/** Renders one thumbnail; the caller owns (and should close) the returned bitmap. */
export async function renderThumb(sourceId: string, settings: PhotoSettings): Promise<ImageBitmap | null> {
  if (sourceId !== thumbSource) return null
  const { render, lut } = split(settings)
  const lutId = ensureLut(lut)
  if (getWorker()) {
    return request<ImageBitmap | null>({ type: "thumb", seq: ++seq, sourceId, settings: render, lutId })
  }
  const canvas = getLocal().renderThumb(sourceId, render, lutId) as HTMLCanvasElement | null
  // The engine reuses its canvas, so hand back an independent copy.
  return canvas ? createImageBitmap(canvas) : null
}

// ---- Auto strength ------------------------------------------------------

const ANALYSIS_EDGE = 320
// Mirrors the engine's insertion-ordered cache of analysis sources.
const analysisLoaded: string[] = []
const analysisPending = new Map<string, Promise<void>>()

function ensureAnalysisSource(id: string, file: Blob): Promise<void> {
  if (analysisLoaded.includes(id)) return Promise.resolve()
  let pending = analysisPending.get(id)
  if (!pending) {
    pending = (async () => {
      const { image } = await decodeScaled(file, ANALYSIS_EDGE)
      if (getWorker()) post({ type: "analysis-source", id, image }, [image])
      else {
        getLocal().setAnalysisSource(id, image)
        image.close()
      }
      analysisLoaded.push(id)
      if (analysisLoaded.length > ANALYSIS_CACHE) analysisLoaded.shift()
    })().finally(() => analysisPending.delete(id))
    analysisPending.set(id, pending)
  }
  return pending
}

/**
 * Strongest LUT strength (up to settings.lutIntensity) that keeps this photo
 * within limits. `id` identifies the photo; its small copy is cached.
 */
export async function computeAutoStrength(
  id: string,
  file: Blob,
  settings: PhotoSettings,
  hints: StrengthHints = {},
): Promise<AutoStrengthResult | null> {
  const { render, lut } = split(settings)
  if (!lut) return null
  await ensureAnalysisSource(id, file)
  const lutId = ensureLut(lut)
  if (getWorker()) {
    return request<AutoStrengthResult | null>({ type: "auto", seq: ++seq, sourceId: id, settings: render, lutId, hints })
  }
  return getLocal().autoStrength(id, render, lutId, hints)
}

// ---- Export -------------------------------------------------------------

export async function exportImage(file: Blob, settings: PhotoSettings, quality = 0.95): Promise<Blob> {
  const { render, lut } = split(settings)
  const lutId = ensureLut(lut)
  if (getWorker()) {
    try {
      return await request<Blob>({ type: "export", seq: ++seq, file, settings: render, lutId, quality })
    } catch (err) {
      if (getWorker()) throw err
      // Worker died mid-export: retry on the main thread.
      return exportImage(file, settings, quality)
    }
  }
  return getLocal().exportImage(file, render, lutId, quality)
}
