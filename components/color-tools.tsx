"use client"

import type React from "react"
import { useMemo, useRef, useState } from "react"
import type { CurvePoint, HSLAdjustment, HSLSettings, ToneCurves } from "@/lib/types"
import {
  curveTable,
  isLinear,
  LINEAR_CURVE,
  MIXER_CHANNELS,
  NEUTRAL_CURVES,
  NEUTRAL_MIXER,
  normalizeCurves,
  normalizeMixer,
  type CurveChannel,
} from "@/lib/user-color"
import { cn } from "@/lib/utils"

const smallButton = "text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:pointer-events-none"

// ---- Curves ---------------------------------------------------------------

const CHANNELS: { key: CurveChannel; label: string; color: string }[] = [
  { key: "rgb", label: "RGB", color: "#e5e5e5" },
  { key: "red", label: "Red", color: "#ef4444" },
  { key: "green", label: "Green", color: "#22c55e" },
  { key: "blue", label: "Blue", color: "#60a5fa" },
]

/** Screen distance at which a point is grabbed instead of added; fingers need more. */
const GRAB_PX = { mouse: 14, touch: 24 }
/** Dragging this far outside the square, in screen pixels, takes the point away. */
const DROP_PX = 30
const MAX_POINTS = 12
const DOUBLE_TAP_MS = 350

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export function CurvesEditor({
  value,
  onChange,
}: {
  value: ToneCurves | null | undefined
  onChange: (value: ToneCurves | null) => void
}) {
  const curves = value ?? NEUTRAL_CURVES
  const [channel, setChannel] = useState<CurveChannel>("rgb")
  const points = curves[channel]
  const color = CHANNELS.find((c) => c.key === channel)!.color

  const setPoints = (next: CurvePoint[]) => onChange(normalizeCurves({ ...curves, [channel]: next }))

  const dragRef = useRef<{ id: number; index: number; rest: CurvePoint[] } | null>(null)
  const lastTap = useRef({ time: 0, x: 0 })
  const [active, setActive] = useState<number | null>(null)

  const toCurve = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * 255,
      y: 255 - ((e.clientY - rect.top) / rect.height) * 255,
      /** Curve units per screen pixel. */
      unit: 255 / rect.width,
    }
  }

  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current || e.button !== 0) return
    e.preventDefault()
    const at = toCurve(e)
    let index = -1
    const grab = (e.pointerType === "touch" ? GRAB_PX.touch : GRAB_PX.mouse) * at.unit
    let best = grab
    points.forEach((p, i) => {
      const d = Math.hypot(p.x - at.x, p.y - at.y)
      if (d < best) {
        best = d
        index = i
      }
    })
    const isEnd = index === 0 || index === points.length - 1
    // Counted by hand: iOS Safari does not send dblclick for taps.
    const again = e.timeStamp - lastTap.current.time < DOUBLE_TAP_MS && Math.abs(at.x - lastTap.current.x) < grab
    lastTap.current = { time: again ? 0 : e.timeStamp, x: at.x }
    if (again && index > 0 && !isEnd) {
      setPoints(points.filter((_, i) => i !== index))
      setActive(null)
      return
    }
    let list = points
    if (index < 0) {
      const x = Math.round(clamp(at.x, 0, 255))
      // Between the ends, not right on top of another point.
      if (points.length >= MAX_POINTS || x <= points[0].x + 2 || x >= points[points.length - 1].x - 2) return
      if (points.some((p) => Math.abs(p.x - x) < 3)) return
      list = [...points, { x, y: Math.round(clamp(at.y, 0, 255)) }].sort((a, b) => a.x - b.x)
      index = list.findIndex((p) => p.x === x)
      setPoints(list)
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { id: e.pointerId, index, rest: list }
    setActive(index)
  }

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current
    if (!drag || drag.id !== e.pointerId) return
    const at = toCurve(e)
    const { index, rest } = drag
    const last = rest.length - 1
    const outside = Math.max(-at.x, at.x - 255, -at.y, at.y - 255)
    if (index > 0 && index < last && outside > DROP_PX * at.unit) {
      setPoints(rest.filter((_, i) => i !== index))
      setActive(null)
      return
    }
    setActive(index)
    const lo = index === 0 ? 0 : rest[index - 1].x + 3
    const hi = index === last ? 255 : rest[index + 1].x - 3
    const next = [...rest]
    next[index] = { x: Math.round(clamp(at.x, lo, hi)), y: Math.round(clamp(at.y, 0, 255)) }
    setPoints(next)
  }

  const up = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current?.id !== e.pointerId) return
    dragRef.current = null
    setActive(null)
  }

  const path = useMemo(() => {
    const table = curveTable(points)
    let d = ""
    for (let x = 0; x < 256; x += 3) d += `${x ? "L" : "M"}${x} ${(255 - table[x]).toFixed(1)}`
    return d
  }, [points])

  return (
    <div>
      <div className="flex items-center gap-1 mb-2">
        {CHANNELS.map((c) => (
          <button
            key={c.key}
            onClick={() => setChannel(c.key)}
            aria-pressed={channel === c.key}
            className={cn(
              "px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors",
              channel === c.key ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {c.label}
            {!isLinear(curves[c.key]) && <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.color }} />}
          </button>
        ))}
        <button className={cn(smallButton, "ml-auto")} disabled={isLinear(points)} onClick={() => setPoints(LINEAR_CURVE)}>
          Reset
        </button>
      </div>
      <svg
        viewBox="0 0 255 255"
        role="application"
        aria-label="Tone curve"
        className="block w-full max-w-[180px] md:max-w-[260px] mx-auto aspect-square overflow-visible bg-black/30 rounded cursor-crosshair select-none"
        style={{ touchAction: "none" }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onLostPointerCapture={up}
      >
        <g stroke="currentColor" strokeOpacity="0.12">
          {[64, 128, 191].map((v) => (
            <path key={v} d={`M${v} 0V255M0 ${v}H255`} />
          ))}
          <path d="M0 255L255 0" strokeDasharray="4 4" strokeOpacity="0.25" />
        </g>
        <path d={path} fill="none" stroke={color} strokeWidth="2" />
        {points.map((p, i) => (
          <circle key={i} cx={p.x} cy={255 - p.y} r={i === active ? 7 : 5} fill={color} stroke="#000" strokeWidth="1.5" />
        ))}
      </svg>
      <p className="mt-2 text-[11px] text-muted-foreground text-center">
        Click the curve to add a point; double-click it or drag it out to remove
      </p>
    </div>
  )
}

// ---- Colour mixer -----------------------------------------------------------

/** Slider row of the panel this is shown in (desktop and mobile look different). */
type Row = React.ComponentType<{ label: string; value: number; onChange: (value: number) => void }>

export function ColorMixer({
  value,
  onChange,
  Row,
}: {
  value: HSLSettings | null | undefined
  onChange: (value: HSLSettings | null) => void
  Row: Row
}) {
  const mixer = value ?? NEUTRAL_MIXER
  const [channel, setChannel] = useState<keyof HSLSettings>("orange")
  const adj = mixer[channel]
  const label = MIXER_CHANNELS.find((c) => c.key === channel)!.label
  const changed = (a: HSLAdjustment) => !!(a.hue || a.saturation || a.luminance)
  const set = (change: Partial<HSLAdjustment>) =>
    onChange(normalizeMixer({ ...mixer, [channel]: { ...adj, ...change } }))

  return (
    <div>
      <div className="flex items-center justify-between mb-2 px-1">
        {MIXER_CHANNELS.map((c) => (
          <button
            key={c.key}
            onClick={() => setChannel(c.key)}
            aria-label={c.label}
            aria-pressed={channel === c.key}
            title={c.label}
            className="p-1 flex flex-col items-center gap-1"
          >
            <span
              className={cn(
                "w-5 h-5 rounded-full transition-shadow",
                channel === c.key && "ring-2 ring-foreground ring-offset-2 ring-offset-card",
              )}
              style={{ background: `hsl(${c.hue} 75% 52%)` }}
            />
            <span className={cn("w-1 h-1 rounded-full", changed(mixer[c.key]) && "bg-foreground")} />
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between mb-1 px-1">
        <span className="text-xs text-foreground">{label}</span>
        <button
          className={smallButton}
          disabled={!changed(adj)}
          onClick={() => set({ hue: 0, saturation: 0, luminance: 0 })}
        >
          Reset
        </button>
      </div>
      <Row label="Hue" value={adj.hue} onChange={(hue) => set({ hue })} />
      <Row label="Saturation" value={adj.saturation} onChange={(saturation) => set({ saturation })} />
      <Row label="Brightness" value={adj.luminance} onChange={(luminance) => set({ luminance })} />
    </div>
  )
}
