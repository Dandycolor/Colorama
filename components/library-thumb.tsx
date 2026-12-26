"use client"

import { useEffect, useRef } from "react"
import { croppedSize, drawCropped } from "@/lib/crop"
import type { Photo } from "@/lib/types"

/** Library thumbnail, cropped and turned like the photo itself. */
export function LibraryThumb({ photo }: { photo: Photo }) {
  const { thumbUrl, name } = photo
  const crop = photo.settings.crop
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!thumbUrl || !crop) return
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      const canvas = canvasRef.current
      if (cancelled || !canvas) return
      const raw = { width: image.naturalWidth, height: image.naturalHeight }
      const size = croppedSize(raw, crop)
      canvas.width = size.width
      canvas.height = size.height
      drawCropped(canvas.getContext("2d")!, image, raw, crop)
    }
    image.src = thumbUrl
    return () => {
      cancelled = true
    }
  }, [thumbUrl, crop])

  if (!thumbUrl) return <div className="w-full h-full bg-muted animate-pulse" />
  if (crop) return <canvas ref={canvasRef} role="img" aria-label={name} className="w-full h-full object-cover" />
  return <img src={thumbUrl} alt={name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
}
