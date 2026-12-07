"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ImageIcon, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { createPreviewScheduler, loadPreviewSource } from "@/lib/render/renderer"
import { defaultSettings, type PhotoSettings } from "@/lib/types"

const PHOTO_KEY = "colorama_admin_test_photo"
const SOURCE_ID = "admin-test-photo"

/** Built-in test card: hue sweep, grey ramp and skin-tone patches. */
async function makeTestCard(): Promise<Blob> {
  const w = 1200
  const h = 800
  const c = document.createElement("canvas")
  c.width = w
  c.height = h
  const ctx = c.getContext("2d")!
  for (let x = 0; x < w; x++) {
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.6)
    const hue = (x / w) * 360
    g.addColorStop(0, `hsl(${hue} 100% 85%)`)
    g.addColorStop(0.5, `hsl(${hue} 100% 50%)`)
    g.addColorStop(1, `hsl(${hue} 100% 12%)`)
    ctx.fillStyle = g
    ctx.fillRect(x, 0, 1, h * 0.6)
  }
  const grey = ctx.createLinearGradient(0, 0, w, 0)
  grey.addColorStop(0, "#000")
  grey.addColorStop(1, "#fff")
  ctx.fillStyle = grey
  ctx.fillRect(0, h * 0.6, w, h * 0.15)
  const skins = ["#f6d7c3", "#e8b896", "#d29b74", "#a8714e", "#7a4e32", "#4a2f1f"]
  const sw = w / skins.length
  skins.forEach((s, i) => {
    ctx.fillStyle = s
    ctx.fillRect(i * sw, h * 0.75, sw, h * 0.25)
  })
  return new Promise((resolve) => c.toBlob((b) => resolve(b!), "image/jpeg", 0.92))
}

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

/**
 * Live preview of a preset on a test photo. `settings` is null while the
 * preset's LUT is still loading.
 */
export function PresetPreview({ settings, busy }: { settings: PhotoSettings | null; busy?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const schedulerRef = useRef<ReturnType<typeof createPreviewScheduler> | null>(null)
  const [ready, setReady] = useState(false)
  const [usingCard, setUsingCard] = useState(true)
  const [showOriginal, setShowOriginal] = useState(false)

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

  const loadSource = useCallback(async (blob: Blob, isCard: boolean) => {
    setReady(false)
    const size = await loadPreviewSource(SOURCE_ID, blob)
    if (size) {
      setUsingCard(isCard)
      setReady(true)
    }
  }, [])

  // Remembered test photo, or the built-in test card.
  useEffect(() => {
    void (async () => {
      let saved: string | null = null
      try {
        saved = localStorage.getItem(PHOTO_KEY)
      } catch {}
      if (saved) {
        try {
          await loadSource(await (await fetch(saved)).blob(), false)
          return
        } catch {}
      }
      await loadSource(await makeTestCard(), true)
    })()
  }, [loadSource])

  useEffect(() => {
    if (!ready) return
    const s = showOriginal || !settings ? defaultSettings : settings
    schedulerRef.current?.render(SOURCE_ID, s)
  }, [ready, settings, showOriginal])

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return
    const small = await shrink(file)
    await loadSource(small, false)
    try {
      localStorage.setItem(PHOTO_KEY, await blobToDataUrl(small))
    } catch {
      // Too big for storage: still used for this visit.
    }
  }

  const resetPhoto = async () => {
    try {
      localStorage.removeItem(PHOTO_KEY)
    } catch {}
    await loadSource(await makeTestCard(), true)
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative aspect-[3/2] w-full rounded-lg bg-black/40 overflow-hidden flex items-center justify-center select-none"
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
        <label className="cursor-pointer">
          <input type="file" accept="image/*" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-muted">
            <ImageIcon className="w-3.5 h-3.5" /> Test photo
          </span>
        </label>
        {!usingCard && (
          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={resetPhoto}>
            Test card
          </Button>
        )}
      </div>
    </div>
  )
}
