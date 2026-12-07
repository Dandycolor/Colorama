"use client"

import type React from "react"

import { useEffect, useRef, useState, useMemo, useCallback } from "react"
import type { Photo } from "@/lib/types"
import { MoreHorizontal, ZoomIn, ZoomOut, Maximize2, Settings } from "lucide-react"
import { useRouter } from "next/navigation"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { applyLUT } from "@/lib/lut-parser"
import { applyBasicAdjustments } from "@/lib/image-processor"

interface PhotoPreviewProps {
  photo: Photo | null
  compact?: boolean
}

export function PhotoPreview({ photo, compact = false }: PhotoPreviewProps) {
  const router = useRouter()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const originalImageRef = useRef<HTMLImageElement | null>(null)
  const lastPhotoUrlRef = useRef<string | null>(null)
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null)
  const lastSettingsRef = useRef<string>("")

  const [isInitialLoading, setIsInitialLoading] = useState(false)

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 })

  const settingsKey = useMemo(() => {
    if (!photo) return ""
    return JSON.stringify(photo.settings)
  }, [photo])

  useEffect(() => {
    if (photo) {
      setZoom(1)
      setPan({ x: 0, y: 0 })
    }
  }, [photo])

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => Math.min(prev * 1.2, 5))
  }, [])

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => Math.max(prev / 1.2, 0.1))
  }, [])

  const handleResetZoom = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [])

  const handleWheel = useCallback((e: WheelEvent) => {
    e.preventDefault()
    const delta = e.deltaY > 0 ? 0.9 : 1.1
    setZoom((prev) => Math.max(0.1, Math.min(5, prev * delta)))
  }, [])

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (zoom > 1) {
        setIsDragging(true)
        setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y })
      }
    },
    [zoom, pan],
  )

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (isDragging) {
        setPan({
          x: e.clientX - dragStart.x,
          y: e.clientY - dragStart.y,
        })
      }
    },
    [isDragging, dragStart],
  )

  const handleMouseUp = useCallback(() => {
    setIsDragging(false)
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    container.addEventListener("wheel", handleWheel, { passive: false })
    return () => container.removeEventListener("wheel", handleWheel)
  }, [handleWheel])

  useEffect(() => {
    if (!photo || !canvasRef.current) return

    // Only reload image if URL changed
    if (lastPhotoUrlRef.current === photo.url && originalImageRef.current) {
      return
    }

    lastPhotoUrlRef.current = photo.url
    setIsInitialLoading(true)

    const canvas = canvasRef.current
    const img = new Image()
    img.crossOrigin = "anonymous"

    img.onload = () => {
      originalImageRef.current = img
      canvas.width = img.width
      canvas.height = img.height
      setIsInitialLoading(false)
      lastSettingsRef.current = "" // Force reprocess
    }

    img.src = photo.url
  }, [photo])

  useEffect(() => {
    if (!photo || !canvasRef.current || !originalImageRef.current) return
    if (isInitialLoading) return

    // Skip if settings haven't changed
    if (lastSettingsRef.current === settingsKey) return
    lastSettingsRef.current = settingsKey

    // Clear previous debounce
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }

    debounceTimerRef.current = setTimeout(() => {
      const canvas = canvasRef.current!
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!
      const img = originalImageRef.current!

      // Draw original image
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

      let imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)

      // Apply LUT if present
      if (photo.settings.lutData) {
        imageData = applyLUT(imageData, photo.settings.lutData, photo.settings.lutIntensity)
      }

      // Apply all adjustments
      imageData = applyBasicAdjustments(imageData, photo.settings)

      // Apply grain
      if (photo.settings.grain > 0) {
        const grainIntensity = photo.settings.grain / 100
        for (let i = 0; i < imageData.data.length; i += 4) {
          const noise = (Math.random() - 0.5) * grainIntensity * 60
          imageData.data[i] = Math.max(0, Math.min(255, imageData.data[i] + noise))
          imageData.data[i + 1] = Math.max(0, Math.min(255, imageData.data[i + 1] + noise))
          imageData.data[i + 2] = Math.max(0, Math.min(255, imageData.data[i + 2] + noise))
        }
      }

      ctx.putImageData(imageData, 0, 0)

      // Apply vignette
      if (photo.settings.vignette > 0) {
        const centerX = canvas.width / 2
        const centerY = canvas.height / 2
        const maxDist = Math.sqrt(centerX * centerX + centerY * centerY)
        const vignetteStrength = photo.settings.vignette / 100

        const vignetteData = ctx.getImageData(0, 0, canvas.width, canvas.height)
        for (let y = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4
            const dist = Math.sqrt((x - centerX) ** 2 + (y - centerY) ** 2)
            const vignette = 1 - (dist / maxDist) * vignetteStrength * 0.8

            vignetteData.data[i] = Math.max(0, vignetteData.data[i] * vignette)
            vignetteData.data[i + 1] = Math.max(0, vignetteData.data[i + 1] * vignette)
            vignetteData.data[i + 2] = Math.max(0, vignetteData.data[i + 2] * vignette)
          }
        }
        ctx.putImageData(vignetteData, 0, 0)
      }
    }, 50)

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [photo, settingsKey, isInitialLoading])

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
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        style={{ cursor: zoom > 1 ? (isDragging ? "grabbing" : "grab") : "default" }}
      >
        {isInitialLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/50 z-10">
            <div className="w-6 h-6 border-2 border-muted-foreground border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        <div className="absolute top-2 right-2 flex gap-1 z-20">
          <Button size="sm" variant="secondary" className="h-7 w-7 p-0" onClick={handleZoomIn}>
            <ZoomIn className="h-3 w-3" />
          </Button>
          <Button size="sm" variant="secondary" className="h-7 w-7 p-0" onClick={handleZoomOut}>
            <ZoomOut className="h-3 w-3" />
          </Button>
          <Button size="sm" variant="secondary" className="h-7 w-7 p-0" onClick={handleResetZoom}>
            <Maximize2 className="h-3 w-3" />
          </Button>
        </div>
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-full object-contain"
          style={{
            width: "auto",
            height: "auto",
            maxWidth: "100%",
            maxHeight: "100%",
            transform: `scale(${zoom}) translate(${pan.x / zoom}px, ${pan.y / zoom}px)`,
            transformOrigin: "center",
            transition: isDragging ? "none" : "transform 0.1s ease-out",
          }}
        />
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col bg-background overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-border">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-muted-foreground/30" />
          <span className="text-sm text-muted-foreground">untitled</span>
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={handleZoomOut}>
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="text-xs text-muted-foreground min-w-[3rem] text-center">{Math.round(zoom * 100)}%</span>
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={handleZoomIn}>
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={handleResetZoom}>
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
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        style={{ cursor: zoom > 1 ? (isDragging ? "grabbing" : "grab") : "default" }}
      >
        {isInitialLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/50 z-10">
            <div className="w-6 h-6 border-2 border-muted-foreground border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-full object-contain"
          style={{
            transform: `scale(${zoom}) translate(${pan.x / zoom}px, ${pan.y / zoom}px)`,
            transformOrigin: "center",
            transition: isDragging ? "none" : "transform 0.1s ease-out",
          }}
        />
      </div>
    </div>
  )
}
