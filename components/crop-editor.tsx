"use client"

import type React from "react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { FlipHorizontal2, RectangleHorizontal, RectangleVertical, RotateCcw, RotateCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { createPreviewScheduler, loadPreviewSource } from "@/lib/render/renderer"
import {
  clampCentre,
  croppedSize,
  fitCrop,
  flipCrop,
  fromFrame,
  FULL_CROP,
  MAX_ANGLE,
  normalizeCrop,
  orientedSize,
  resizeFrame,
  toFrame,
  turnCrop,
  withAspect,
  type Crop,
  type Frame,
  type Handle,
  type Size,
} from "@/lib/crop"
import type { Photo } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Long side / short side; null = free, 0 = the photo's own proportions. */
const ASPECTS: { label: string; ratio: number | null }[] = [
  { label: "Free", ratio: null },
  { label: "Original", ratio: 0 },
  { label: "1:1", ratio: 1 },
  { label: "4:5", ratio: 5 / 4 },
  { label: "3:4", ratio: 4 / 3 },
  { label: "2:3", ratio: 3 / 2 },
  { label: "9:16", ratio: 16 / 9 },
]

const HANDLES: { x: Handle["x"]; y: Handle["y"]; cursor: string }[] = [
  { x: 0, y: -1, cursor: "ns-resize" },
  { x: 0, y: 1, cursor: "ns-resize" },
  { x: -1, y: 0, cursor: "ew-resize" },
  { x: 1, y: 0, cursor: "ew-resize" },
  // Corners last: they lie on top where they overlap the sides.
  { x: -1, y: -1, cursor: "nwse-resize" },
  { x: 1, y: 1, cursor: "nwse-resize" },
  { x: 1, y: -1, cursor: "nesw-resize" },
  { x: -1, y: 1, cursor: "nesw-resize" },
]

/** Free space around the photo, so the handles stay reachable. */
const STAGE_PADDING = 24
const MIN_FRAME_PX = 48

interface Props {
  photo: Photo
  onApply: (crop: Crop | null, raw: Size) => void
  onCancel: () => void
}

/** Full-screen crop mode: nothing changes on the photo until Done. */
export function CropEditor({ photo, onApply, onCancel }: Props) {
  const [crop, setCrop] = useState<Crop>(photo.settings.crop ?? FULL_CROP)
  // The crop before straightening: turning the angle back restores its size.
  const baseRef = useRef(crop)
  const [aspect, setAspect] = useState<{ label: string; value: number | null }>({ label: "Free", value: null })
  const [raw, setRaw] = useState<Size | null>(null)
  const [failed, setFailed] = useState(false)

  const change = useCallback((next: Crop) => {
    baseRef.current = next
    setCrop(next)
  }, [])

  // ---- The whole photo with its look ------------------------------------

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const settingsRef = useRef(photo.settings)
  useEffect(() => {
    let cancelled = false
    const id = `crop:${photo.id}`
    const scheduler = createPreviewScheduler((frame) => {
      const canvas = canvasRef.current
      if (canvas) {
        canvas.width = frame.width
        canvas.height = frame.height
        canvas.getContext("2d")!.drawImage(frame, 0, 0)
      }
      if ("close" in frame) frame.close()
    })
    loadPreviewSource(id, photo.file)
      .then((size) => {
        if (cancelled || !size) return
        setRaw(size.full)
        // The vignette belongs to the finished frame, not to the whole photo.
        scheduler.render(id, { ...settingsRef.current, vignette: 0 })
      })
      .catch((error) => {
        console.error("Failed to decode photo:", error)
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
      scheduler.dispose()
    }
  }, [photo.id, photo.file])

  // ---- Layout -----------------------------------------------------------

  const stageRef = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Size>({ width: 0, height: 0 })
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const observer = new ResizeObserver(() => setStage({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const size = useMemo(() => (raw ? orientedSize(raw, crop.turns) : null), [raw, crop.turns])
  // Screen pixels per photo pixel, with room for the corners of a tilted photo.
  const scale = useMemo(() => {
    if (!size || !stage.width || !stage.height) return 0
    const a = (Math.abs(crop.angle) * Math.PI) / 180
    const w = size.width * Math.cos(a) + size.height * Math.sin(a)
    const h = size.width * Math.sin(a) + size.height * Math.cos(a)
    return Math.max(0, Math.min((stage.width - 2 * STAGE_PADDING) / w, (stage.height - 2 * STAGE_PADDING) / h))
  }, [size, stage, crop.angle])

  // ---- Dragging ---------------------------------------------------------

  const dragRef = useRef<{ id: number; x: number; y: number; frame: Frame; handle: Handle | null } | null>(null)

  const startDrag = (e: React.PointerEvent, handle: Handle | null) => {
    if (!size || dragRef.current || e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, frame: toFrame(crop, size), handle }
  }
  const moveDrag = (e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag || drag.id !== e.pointerId || !size || !scale) return
    const dx = (e.clientX - drag.x) / scale
    const dy = (e.clientY - drag.y) / scale
    const { l, t, r, b } = drag.frame
    if (drag.handle) {
      const min = Math.min(MIN_FRAME_PX / scale, r - l, b - t)
      change(fromFrame(resizeFrame(drag.frame, drag.handle, dx, dy, aspect.value, min, crop.angle, size), crop, size))
    } else {
      change(clampCentre(fromFrame({ l: l + dx, t: t + dy, r: r + dx, b: b + dy }, crop, size), size))
    }
  }
  const endDrag = (e: React.PointerEvent) => {
    if (dragRef.current?.id === e.pointerId) dragRef.current = null
  }
  const dragProps = (handle: Handle | null) => ({
    onPointerDown: (e: React.PointerEvent) => startDrag(e, handle),
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
  })

  // ---- Actions ----------------------------------------------------------

  const setAngle = (angle: number) => {
    if (size) setCrop(fitCrop({ ...baseRef.current, angle }, size))
  }

  const pickAspect = ({ label, ratio }: (typeof ASPECTS)[number]) => {
    if (!size) return
    if (ratio === null) return setAspect({ label, value: null })
    const landscape = crop.w * size.width > crop.h * size.height
    const value = ratio === 0 ? size.width / size.height : landscape ? ratio : 1 / ratio
    setAspect({ label, value })
    change(withAspect(crop, size, value))
  }

  const swapAspect = () => {
    if (!size || !aspect.value) return
    const value = 1 / aspect.value
    setAspect({ ...aspect, value })
    change(withAspect(crop, size, value))
  }

  const turn = (clockwise: boolean) => {
    baseRef.current = turnCrop(baseRef.current, clockwise)
    setCrop(turnCrop(crop, clockwise))
    if (aspect.value) setAspect({ ...aspect, value: 1 / aspect.value })
  }

  const flip = () => {
    baseRef.current = flipCrop(baseRef.current)
    setCrop(flipCrop(crop))
  }

  const reset = () => {
    change(FULL_CROP)
    setAspect({ label: "Free", value: null })
  }

  const apply = () => raw && onApply(normalizeCrop(crop), raw)

  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => rootRef.current?.focus(), [])
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onCancel()
    // Enter on a focused button presses that button.
    else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) apply()
    else return
    e.preventDefault()
  }

  // ---- View -------------------------------------------------------------

  const frame = size && toFrame(crop, size)
  const out = raw && croppedSize(raw, crop)
  const angleLabel = `${crop.angle > 0 ? "+" : ""}${crop.angle.toFixed(1)}°`
  const iconButton = "h-9 w-9 p-0"

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Crop"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-40 flex flex-col bg-background outline-none select-none"
    >
      <div className="h-12 shrink-0 flex items-center justify-between px-3 border-b border-border">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">{out && `${out.width} × ${out.height}`}</span>
        <Button size="sm" onClick={apply} disabled={!raw}>
          Done
        </Button>
      </div>

      <div ref={stageRef} className="relative flex-1 min-h-0 overflow-hidden">
        {!raw && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            {failed ? "This photo could not be opened" : "Loading…"}
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="absolute left-1/2 top-1/2 max-w-none"
          style={
            raw
              ? {
                  width: raw.width * scale,
                  height: raw.height * scale,
                  transform: `translate(-50%, -50%) rotate(${crop.angle}deg) scaleX(${crop.flip ? -1 : 1}) rotate(${crop.turns * 90}deg)`,
                }
              : { visibility: "hidden" }
          }
        />
        {frame && scale > 0 && (
          <div
            data-crop-frame
            {...dragProps(null)}
            className="absolute border border-white/90 cursor-move"
            style={{
              left: stage.width / 2 + frame.l * scale,
              top: stage.height / 2 + frame.t * scale,
              width: (frame.r - frame.l) * scale,
              height: (frame.b - frame.t) * scale,
              boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.65)",
              touchAction: "none",
            }}
          >
            {/* Rule of thirds */}
            <div className="absolute inset-y-0 left-1/3 right-1/3 border-x border-white/30 pointer-events-none" />
            <div className="absolute inset-x-0 top-1/3 bottom-1/3 border-y border-white/30 pointer-events-none" />
            {HANDLES.map(({ x, y, cursor }) => {
              const corner = x !== 0 && y !== 0
              return (
                <div
                  key={`${x},${y}`}
                  data-handle={`${x},${y}`}
                  {...dragProps({ x, y })}
                  className="absolute flex items-center justify-center"
                  style={{
                    cursor,
                    touchAction: "none",
                    width: x === 0 ? "100%" : 32,
                    height: y === 0 ? "100%" : 32,
                    left: x === 0 ? 0 : x < 0 ? -16 : undefined,
                    right: x > 0 ? -16 : undefined,
                    top: y === 0 ? 0 : y < 0 ? -16 : undefined,
                    bottom: y > 0 ? -16 : undefined,
                  }}
                >
                  <div
                    className="bg-white rounded-sm"
                    style={corner ? { width: 10, height: 10 } : x === 0 ? { width: 22, height: 4 } : { width: 4, height: 22 }}
                  />
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-border bg-sidebar px-3 pt-3 pb-4 space-y-3">
        <div className="flex items-center gap-3 max-w-xl mx-auto">
          <span className="text-xs text-muted-foreground">Straighten</span>
          <div className="relative flex-1 h-6 flex items-center">
            <div className="absolute inset-x-0 h-[2px] bg-[#4a4a4a] rounded-full" />
            <div className="absolute left-1/2 w-px h-2.5 bg-muted-foreground" />
            <input
              type="range"
              aria-label="Straighten"
              min={-MAX_ANGLE}
              max={MAX_ANGLE}
              step={0.1}
              value={crop.angle}
              disabled={!raw}
              onChange={(e) => setAngle(Number(e.target.value))}
              onDoubleClick={() => setAngle(0)}
              className="slider-input absolute inset-0 w-full"
            />
          </div>
          <button
            onClick={() => setAngle(0)}
            className="w-12 text-right text-xs font-mono tabular-nums hover:text-muted-foreground"
            title="Back to 0°"
          >
            {angleLabel}
          </button>
        </div>

        <div className="overflow-x-auto scrollbar-hide">
          <div className="flex items-center gap-1 w-max mx-auto">
            {ASPECTS.map((a) => (
              <button
                key={a.label}
                onClick={() => pickAspect(a)}
                aria-pressed={aspect.label === a.label}
                className={cn(
                  "px-3 py-1.5 rounded text-xs font-medium transition-colors",
                  aspect.label === a.label ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-center gap-1">
          <Button variant="ghost" className={iconButton} onClick={() => turn(false)} disabled={!raw} title="Turn left" aria-label="Turn left">
            <RotateCcw className="w-4 h-4" />
          </Button>
          <Button variant="ghost" className={iconButton} onClick={() => turn(true)} disabled={!raw} title="Turn right" aria-label="Turn right">
            <RotateCw className="w-4 h-4" />
          </Button>
          <Button variant="ghost" className={iconButton} onClick={flip} disabled={!raw} title="Mirror" aria-label="Mirror">
            <FlipHorizontal2 className="w-4 h-4" />
          </Button>
          <Button
            variant="ghost"
            className={iconButton}
            onClick={swapAspect}
            disabled={!aspect.value || Math.abs(aspect.value - 1) < 1e-6}
            title="Portrait / landscape frame"
            aria-label="Portrait / landscape frame"
          >
            {aspect.value && aspect.value > 1 ? (
              <RectangleVertical className="w-4 h-4" />
            ) : (
              <RectangleHorizontal className="w-4 h-4" />
            )}
          </Button>
          <Button variant="ghost" size="sm" onClick={reset} disabled={!raw} className="text-xs text-muted-foreground">
            Reset
          </Button>
        </div>
      </div>
    </div>
  )
}
