"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { defaultSettings, type Photo } from "@/lib/types"
import { MoreHorizontal, ZoomIn, ZoomOut, Maximize2, Settings, SplitSquareHorizontal } from "lucide-react"
import type React from "react"
import { useRouter } from "next/navigation"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { createPreviewScheduler, loadPreviewSource } from "@/lib/render/renderer"
import { formatExposure } from "@/lib/exif"
import { useZoomPan } from "@/hooks/use-zoom-pan"
import { cn, isTextField } from "@/lib/utils"

interface PhotoPreviewProps {
  photo: Photo | null
  compact?: boolean
  /** Undo / redo buttons, shown in the desktop header. */
  actions?: ReactNode
}

const COMPARE_HINT = "Hold to see the original (or hold the photo, or the \\ key)"

export function PhotoPreview({ photo, compact = false, actions }: PhotoPreviewProps) {
  const router = useRouter()
  const schedulerRef = useRef<ReturnType<typeof createPreviewScheduler> | null>(null)

  // Id of the photo whose pixels the renderer currently holds.
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const isInitialLoading = !!photo && loadedId !== photo.id

  const photoId = photo?.id ?? null
  const photoFile = photo?.file ?? null

  const {
    zoom,
    holding,
    containerRef,
    contentRef: canvasRef,
    containerStyle,
    contentStyle,
    zoomIn,
    zoomOut,
    reset,
  } = useZoomPan(photoId)
  // Before/after: the original shows while the photo, the button or the \ key is held.
  const [comparePressed, setComparePressed] = useState(false)
  const comparing = holding || comparePressed
  useEffect(() => {
    const release = () => setComparePressed(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Backslash" || isTextField(e.target)) return
      e.preventDefault()
      setComparePressed(e.type === "keydown")
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("keyup", onKey)
    window.addEventListener("blur", release)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("keyup", onKey)
      window.removeEventListener("blur", release)
    }
  }, [])
  const compareProps = {
    title: COMPARE_HINT,
    "aria-label": "Hold to see the original",
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      setComparePressed(true)
    },
    onPointerUp: () => setComparePressed(false),
    onLostPointerCapture: () => setComparePressed(false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    style: { touchAction: "none", WebkitTouchCallout: "none" },
  } as const

  const zoomLabel = `${Math.round(zoom * 100)}%`

  // One frame scheduler per mounted preview; frames arrive from the render worker.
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
    return () => {
      scheduler.dispose()
      schedulerRef.current = null
    }
  }, [])

  // Decode the photo once, at preview resolution, whenever the selection changes.
  useEffect(() => {
    if (!photoId || !photoFile) return
    let cancelled = false
    loadPreviewSource(photoId, photoFile)
      .then((size) => {
        if (cancelled || !size) return
        setLoadedId(photoId)
      })
      .catch((err) => console.error("Failed to decode photo:", err))
    return () => {
      cancelled = true
    }
  }, [photoId, photoFile])

  // Re-render on every settings change; the scheduler drops intermediate frames.
  const settings = photo?.settings
  useEffect(() => {
    if (!photoId || !settings || loadedId !== photoId) return
    schedulerRef.current?.render(photoId, comparing ? defaultSettings : settings)
  }, [photoId, settings, loadedId, comparing])

  const originalBadge = comparing && (
    <span className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 rounded-full bg-black/70 text-xs text-white pointer-events-none">
      Original
    </span>
  )

  if (!photo) {
    return (
      <div
        className={
          compact
            ? "w-full h-full flex items-center justify-center"
            : "flex-1 flex items-center justify-center bg-background"
        }
      >
        <div className="text-center text-muted-foreground">
          <p className="text-sm">Select a photo to edit</p>
        </div>
      </div>
    )
  }

  if (compact) {
    return (
      <div
        ref={containerRef}
        className="w-full h-full flex items-center justify-center overflow-hidden relative"
        style={containerStyle}
      >
        {isInitialLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/50 z-10">
            <div className="w-6 h-6 border-2 border-muted-foreground border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        {originalBadge}
        <Button
          size="sm"
          variant="secondary"
          className={cn("absolute top-2 left-2 z-20 h-7 w-7 p-0", comparing && "bg-foreground text-background")}
          {...compareProps}
        >
          <SplitSquareHorizontal className="h-3 w-3" />
        </Button>
        <div className="absolute top-2 right-2 flex gap-1 z-20">
          <Button size="sm" variant="secondary" className="h-7 w-7 p-0" onClick={zoomIn}>
            <ZoomIn className="h-3 w-3" />
          </Button>
          <Button size="sm" variant="secondary" className="h-7 w-7 p-0" onClick={zoomOut}>
            <ZoomOut className="h-3 w-3" />
          </Button>
          {zoom > 1 && (
            <Button size="sm" variant="secondary" className="h-7 px-2 text-xs tabular-nums" onClick={reset} title="Back to 100%">
              {zoomLabel}
              <Maximize2 className="h-3 w-3" />
            </Button>
          )}
        </div>
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-full object-contain"
          style={{
            width: "auto",
            height: "auto",
            maxWidth: "100%",
            maxHeight: "100%",
            ...contentStyle,
          }}
        />
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col bg-background overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-2 h-2 rounded-full bg-muted-foreground/30 shrink-0" />
          <span className="text-sm text-muted-foreground truncate">{photo.name}</span>
          {photo.exif && (
            <span className="text-xs text-muted-foreground/70 truncate hidden md:inline">{formatExposure(photo.exif)}</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {actions}
          <Button
            size="sm"
            variant="ghost"
            className={cn("h-7 w-7 p-0 mr-2", comparing && "bg-foreground text-background")}
            {...compareProps}
          >
            <SplitSquareHorizontal className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={zoomOut}>
            <ZoomOut className="h-4 w-4" />
          </Button>
          <button
            onClick={reset}
            className="text-xs tabular-nums text-muted-foreground hover:text-foreground transition-colors min-w-[3rem] text-center"
            title="Back to 100%"
          >
            {zoomLabel}
          </button>
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={zoomIn}>
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={reset} title="Back to 100%">
            <Maximize2 className="h-4 w-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="p-1 text-muted-foreground hover:text-foreground transition-colors">
                <MoreHorizontal className="w-5 h-5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => router.push('/admin')}>
                <Settings className="w-4 h-4 mr-2" />
                Admin Panel
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-hidden flex items-center justify-center p-6 relative"
        style={containerStyle}
      >
        {originalBadge}
        {isInitialLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/50 z-10">
            <div className="w-6 h-6 border-2 border-muted-foreground border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-full object-contain"
          style={contentStyle}
        />
      </div>
    </div>
  )
}
