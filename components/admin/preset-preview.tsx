"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ImageIcon, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { createPreviewScheduler, loadPreviewSource } from "@/lib/render/renderer"
import { defaultSettings, type PhotoSettings } from "@/lib/types"

const PHOTO_KEY = "colorama_admin_test_photo"
const DEFAULT_PHOTO = "/test-photo.webp"

/** Downscaled copy small enough to remember in localStorage. */
async function shrink(file: Blob, edge = 1400): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const s = Math.min(1, edge / Math.max(bmp.width, bmp.height))
  const c = document.createElement("canvas")
  c.width = Math.round(bmp.width * s)
  c.height = Math.round(bmp.height * s)
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return new Promise((resolve) => c.toBlob((b) => resolve(b!), "image/jpeg", 0.85))
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = reject
    r.readAsDataURL(blob)
  })
}

export interface TestPhoto {
  blob: Blob | null
  /** Bumps on every change; use it in source ids so renders refresh. */
  version: number
  isDefault: boolean
  pick: (file: File | undefined) => Promise<void>
  reset: () => Promise<void>
}

/** The admin's test photo: a remembered upload, or the bundled default. */
export function useTestPhoto(): TestPhoto {
  const [blob, setBlob] = useState<Blob | null>(null)
  const [version, setVersion] = useState(0)
  const [isDefault, setIsDefault] = useState(true)

  const apply = useCallback((b: Blob, def: boolean) => {
    setBlob(b)
    setIsDefault(def)
    setVersion((v) => v + 1)
  }, [])

  const loadDefault = useCallback(async () => {
    apply(await (await fetch(DEFAULT_PHOTO)).blob(), true)
  }, [apply])

  useEffect(() => {
    void (async () => {
      let saved: string | null = null
      try {
        saved = localStorage.getItem(PHOTO_KEY)
      } catch {}
      if (saved) {
        try {
          apply(await (await fetch(saved)).blob(), false)
          return
        } catch {}
      }
      await loadDefault()
    })()
  }, [apply, loadDefault])

  const pick = useCallback(
    async (file: File | undefined) => {
      if (!file) return
      const small = await shrink(file)
      apply(small, false)
      try {
        localStorage.setItem(PHOTO_KEY, await blobToDataUrl(small))
      } catch {
        // Too big for storage: still used for this visit.
      }
    },
    [apply],
  )

  const reset = useCallback(async () => {
    try {
      localStorage.removeItem(PHOTO_KEY)
    } catch {}
    await loadDefault()
  }, [loadDefault])

  return { blob, version, isDefault, pick, reset }
}

/** Picker + reset controls for the test photo. */
export function TestPhotoControls({ photo }: { photo: TestPhoto }) {
  return (
    <div className="flex items-center gap-1 text-xs text-muted-foreground">
      <label className="cursor-pointer">
        <input type="file" accept="image/*" className="hidden" onChange={(e) => photo.pick(e.target.files?.[0])} />
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-muted">
          <ImageIcon className="w-3.5 h-3.5" /> Test photo
        </span>
      </label>
      {!photo.isDefault && (
        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={photo.reset}>
          Default
        </Button>
      )}
    </div>
  )
}

/**
 * Live preview of a preset on the test photo. `settings` is null while the
 * preset's LUT is still loading.
 */
export function PresetPreview({
  settings,
  busy,
  photo,
}: {
  settings: PhotoSettings | null
  busy?: boolean
  photo: TestPhoto
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const schedulerRef = useRef<ReturnType<typeof createPreviewScheduler> | null>(null)
  const [readyId, setReadyId] = useState<string | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  const sourceId = `admin-preview:${photo.version}`

  useEffect(() => {
    const scheduler = createPreviewScheduler((frame) => {
      const canvas = canvasRef.current
      if (canvas) {
        if (canvas.width !== frame.width || canvas.height !== frame.height) {
          canvas.width = frame.width
          canvas.height = frame.height
        }
        canvas.getContext("2d")!.drawImage(frame, 0, 0)
      }
      if ("close" in frame) frame.close()
    })
    schedulerRef.current = scheduler
    return () => scheduler.dispose()
  }, [])

  useEffect(() => {
    if (!photo.blob) return
    let cancelled = false
    loadPreviewSource(sourceId, photo.blob).then((size) => {
      if (!cancelled && size) setReadyId(sourceId)
    })
    return () => {
      cancelled = true
    }
  }, [photo.blob, sourceId])

  const ready = readyId === sourceId
  useEffect(() => {
    if (!ready) return
    schedulerRef.current?.render(sourceId, showOriginal || !settings ? defaultSettings : settings)
  }, [ready, sourceId, settings, showOriginal])

  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative h-[55vh] min-h-[280px] w-full rounded-lg bg-black/40 overflow-hidden flex items-center justify-center select-none"
        onPointerDown={() => setShowOriginal(true)}
        onPointerUp={() => setShowOriginal(false)}
        onPointerLeave={() => setShowOriginal(false)}
        title="Hold to compare with the original"
      >
        <canvas ref={canvasRef} className="max-w-full max-h-full object-contain" />
        {(!ready || busy) && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/30">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {showOriginal && (
          <span className="absolute top-2 left-2 text-[10px] uppercase tracking-wider bg-black/60 px-1.5 py-0.5 rounded">
            Original
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="flex-1">Hold the image to see the original</span>
        <TestPhotoControls photo={photo} />
      </div>
    </div>
  )
}
