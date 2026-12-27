"use client"

import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type RefObject } from "react"
import { defaultVignette, type PhotoSettings } from "@/lib/types"
import { vignetteRadius } from "@/lib/render/vignette"
import { cn } from "@/lib/utils"

type Change = (changes: Partial<PhotoSettings>) => void

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** Strength used when point mode is switched on with the vignette still at zero. */
const START_STRENGTH = 60

interface RowProps {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
}

/** Vignette strength, the Frame / Point switch and the point's reach. */
export function VignetteControls({
  settings,
  onChange,
  Row,
  className,
}: {
  settings: PhotoSettings
  onChange: Change
  Row: ComponentType<RowProps>
  /** Padding of the parts that are not slider rows. */
  className?: string
}) {
  const mode = settings.vignetteMode ?? defaultVignette.vignetteMode
  const setMode = (next: "frame" | "point") => {
    if (next === mode) return
    onChange({
      vignetteMode: next,
      ...(next === "point" && !settings.vignette ? { vignette: START_STRENGTH } : {}),
    })
  }
  return (
    <>
      <Row label="Vignette" value={settings.vignette} onChange={(v) => onChange({ vignette: v })} min={0} />
      <div className={cn("flex items-center gap-3 py-1.5", className)}>
        <span className="text-xs text-muted-foreground w-20 shrink-0">Darken from</span>
        <div className="flex-1 flex gap-1">
          {(["frame", "point"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              title={m === "frame" ? "Darken towards the corners" : "Darken away from a point you place on the photo"}
              className={cn(
                "flex-1 h-7 rounded text-xs transition-colors",
                mode === m ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
              )}
            >
              {m === "frame" ? "Center" : "Point"}
            </button>
          ))}
        </div>
      </div>
      {mode === "point" && (
        <>
          <Row
            label="Spread"
            value={settings.vignetteSpread ?? defaultVignette.vignetteSpread}
            onChange={(v) => onChange({ vignetteSpread: v })}
            min={0}
          />
          <p className={cn("text-[11px] text-muted-foreground", className)}>Drag the point on the photo.</p>
        </>
      )}
    </>
  )
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** The draggable point over the preview. It lies in the zoom container, right on the canvas. */
export function VignettePoint({
  canvasRef,
  style,
  zoom,
  settings,
  onChange,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  /** The canvas's zoom and pan transform. */
  style: CSSProperties
  zoom: number
  settings: PhotoSettings
  onChange: Change
}) {
  const [box, setBox] = useState<Box | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  /** Distance from the pointer to the point when it was grabbed. */
  const grab = useRef<{ x: number; y: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const measure = () =>
      setBox({ left: canvas.offsetLeft, top: canvas.offsetTop, width: canvas.offsetWidth, height: canvas.offsetHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    if (canvas.parentElement) observer.observe(canvas.parentElement)
    return () => observer.disconnect()
  }, [canvasRef])

  if (!box) return null
  const x = settings.vignetteX ?? defaultVignette.vignetteX
  const y = settings.vignetteY ?? defaultVignette.vignetteY
  const move = (nx: number, ny: number) => onChange({ vignetteX: clamp01(nx), vignetteY: clamp01(ny) })
  const at = (e: React.PointerEvent) => {
    const r = boxRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }
  const release = () => {
    grab.current = null
    setDragging(false)
  }
  const radius = (vignetteRadius(settings.vignetteSpread) * Math.hypot(box.width, box.height)) / 2

  return (
    <div ref={boxRef} className="absolute z-10 overflow-hidden pointer-events-none" style={{ ...box, ...style }}>
      {/* Where the darkness reaches its full strength. */}
      <div
        className={cn(
          "absolute rounded-full border-dashed border-white/60 -translate-x-1/2 -translate-y-1/2 transition-opacity",
          dragging ? "opacity-100" : "opacity-40",
        )}
        style={{
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          width: radius * 2,
          height: radius * 2,
          borderWidth: 1 / zoom,
        }}
      />
      <button
        aria-label="Vignette point"
        title="Drag to move the bright point"
        className="group absolute w-11 h-11 flex items-center justify-center pointer-events-auto touch-none cursor-move outline-none"
        style={{
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          transform: `translate(-50%, -50%) scale(${1 / zoom})`,
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const p = at(e)
          grab.current = { x: x - p.x, y: y - p.y }
          setDragging(true)
        }}
        onPointerMove={(e) => {
          if (!grab.current) return
          const p = at(e)
          move(p.x + grab.current.x, p.y + grab.current.y)
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={(e) => {
          const dx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0
          const dy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0
          if ((!dx && !dy) || e.ctrlKey || e.metaKey || e.altKey) return
          // Handled here, so the arrows don't switch photos.
          e.preventDefault()
          const step = e.shiftKey ? 0.05 : 0.01
          move(x + dx * step, y + dy * step)
        }}
      >
        <span className="w-5 h-5 rounded-full border-2 border-white bg-white/20 shadow-[0_0_0_1px_rgba(0,0,0,0.5),0_1px_4px_rgba(0,0,0,0.6)] flex items-center justify-center group-focus-visible:ring-2 group-focus-visible:ring-white">
          <span className="w-1 h-1 rounded-full bg-white" />
        </span>
      </button>
    </div>
  )
}
