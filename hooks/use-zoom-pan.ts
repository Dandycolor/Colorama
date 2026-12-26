"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/** 1 = the photo fitted to the screen, shown as 100%. */
const MIN_ZOOM = 1
const MAX_ZOOM = 8
const DOUBLE_TAP_ZOOM = 2.5
const DOUBLE_TAP_MS = 320
/** Movement (px) below which a press still counts as a tap. */
const TAP_SLOP = 8
/** Pressing this long without moving counts as holding the photo. */
const HOLD_MS = 250

interface View {
  zoom: number
  x: number
  y: number
}

const FIT: View = { zoom: 1, x: 0, y: 0 }

/**
 * Centre of the unzoomed photo, measured from the container's centre. Not zero
 * when the container has uneven padding (room for the filmstrip).
 */
function restOffset(container: HTMLElement, el: HTMLElement | null) {
  if (!el) return { x: 0, y: 0 }
  return {
    x: el.offsetLeft + el.offsetWidth / 2 - container.clientWidth / 2,
    y: el.offsetTop + el.offsetHeight / 2 - container.clientHeight / 2,
  }
}

/**
 * Zoom and pan for a photo centred in a container: wheel / trackpad pinch,
 * two-finger pinch, one-pointer drag, and double click / double tap to toggle
 * between 100% and a close-up. Pressing and holding reports `holding`. Zoom keeps the point under the cursor in place.
 */
export function useZoomPan(resetKey: string | null) {
  // Callback ref as state: the container only exists once a photo is open,
  // so the listeners must attach whenever it appears.
  const [container, containerRef] = useState<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<View>(FIT)
  const viewRef = useRef(view)
  const [gesturing, setGesturing] = useState(false)
  const [holding, setHolding] = useState(false)

  const apply = useCallback(
    (next: View) => {
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next.zoom))
      const el = contentRef.current
      const clamped = { zoom, x: 0, y: 0 }
      if (el && container) {
        // Keep the photo from being dragged out of sight. Its bottom edge may
        // come up to the padding, so nothing stays hidden under the filmstrip.
        const rest = restOffset(container, el)
        const padBottom = parseFloat(getComputedStyle(container).paddingBottom) || 0
        const spareX = (el.offsetWidth * zoom - container.clientWidth) / 2
        const spareY = (el.offsetHeight * zoom - container.clientHeight) / 2
        clamped.x = Math.max(Math.min(0, -spareX - rest.x), Math.min(Math.max(0, spareX - rest.x), next.x))
        clamped.y = Math.max(Math.min(0, -spareY - rest.y - padBottom), Math.min(Math.max(0, spareY - rest.y), next.y))
      }
      viewRef.current = clamped
      setView(clamped)
    },
    [container],
  )

  /** Zooms so that the point (px, py), measured from the unzoomed photo's centre, stays put. */
  const zoomAt = useCallback(
    (target: number, px = 0, py = 0) => {
      const v = viewRef.current
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, target))
      const k = zoom / v.zoom
      apply({ zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k })
    },
    [apply],
  )

  const reset = useCallback(() => apply(FIT), [apply])
  const zoomIn = useCallback(() => zoomAt(viewRef.current.zoom * 1.25), [zoomAt])
  const zoomOut = useCallback(() => zoomAt(viewRef.current.zoom / 1.25), [zoomAt])

  useEffect(() => {
    viewRef.current = FIT
    setView(FIT)
  }, [resetKey])

  useEffect(() => {
    if (!container) return
    const pointers = new Map<number, { x: number; y: number }>()
    let moved = 0
    let multiTouch = false
    let held = false
    let holdTimer: ReturnType<typeof setTimeout> | undefined
    let lastTap = { time: 0, x: 0, y: 0 }

    const fromCentre = (clientX: number, clientY: number) => {
      const r = container.getBoundingClientRect()
      const rest = restOffset(container, contentRef.current)
      return { x: clientX - r.left - r.width / 2 - rest.x, y: clientY - r.top - r.height / 2 - rest.y }
    }
    const stopHold = () => {
      clearTimeout(holdTimer)
      setHolding(false)
    }
    // A long press on a touch screen would open the system menu over the photo.
    const onContextMenu = (e: Event) => {
      if (pointers.size > 0) e.preventDefault()
    }
    const onControl = (e: Event) => !!(e.target as Element).closest("button")

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1
      // Trackpad pinches arrive as ctrl+wheel with small deltas.
      const delta = Math.max(-300, Math.min(300, e.deltaY * unit)) * (e.ctrlKey ? 0.01 : 0.0015)
      const p = fromCentre(e.clientX, e.clientY)
      zoomAt(viewRef.current.zoom * Math.exp(-delta), p.x, p.y)
    }

    const onDown = (e: PointerEvent) => {
      if (onControl(e) || (e.pointerType === "mouse" && e.button !== 0)) return
      if (pointers.size === 0) {
        moved = 0
        multiTouch = false
        held = false
        holdTimer = setTimeout(() => {
          held = true
          setHolding(true)
        }, HOLD_MS)
      }
      pointers.set(e.pointerId, fromCentre(e.clientX, e.clientY))
      if (pointers.size > 1) {
        multiTouch = true
        stopHold()
      }
      try {
        container.setPointerCapture(e.pointerId)
      } catch {
        // The pointer is already gone; its up/cancel event still cleans up.
      }
      setGesturing(true)
    }

    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      const now = fromCentre(e.clientX, e.clientY)
      const v = viewRef.current
      if (pointers.size === 1) {
        moved += Math.hypot(now.x - prev.x, now.y - prev.y)
        // Dragging is panning; once held, small movements don't end the comparison.
        if (moved > TAP_SLOP && !held) clearTimeout(holdTimer)
        if (v.zoom > 1) apply({ zoom: v.zoom, x: v.x + now.x - prev.x, y: v.y + now.y - prev.y })
      } else if (pointers.size === 2) {
        const other = [...pointers].find(([id]) => id !== e.pointerId)![1]
        const before = Math.hypot(prev.x - other.x, prev.y - other.y)
        const after = Math.hypot(now.x - other.x, now.y - other.y)
        const from = { x: (prev.x + other.x) / 2, y: (prev.y + other.y) / 2 }
        const to = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 }
        const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, before > 0 ? (v.zoom * after) / before : v.zoom))
        const k = zoom / v.zoom
        apply({ zoom, x: to.x - (from.x - v.x) * k, y: to.y - (from.y - v.y) * k })
      }
      pointers.set(e.pointerId, now)
    }

    const onEnd = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId)
      if (!p) return
      pointers.delete(e.pointerId)
      if (pointers.size > 0) return
      setGesturing(false)
      stopHold()
      if (e.type !== "pointerup" || multiTouch || held || moved > TAP_SLOP) {
        lastTap.time = 0
        return
      }
      const isDouble = e.timeStamp - lastTap.time < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30
      if (isDouble) {
        lastTap.time = 0
        if (viewRef.current.zoom > 1) apply(FIT)
        else zoomAt(DOUBLE_TAP_ZOOM, p.x, p.y)
      } else {
        lastTap = { time: e.timeStamp, x: p.x, y: p.y }
      }
    }

    // React attaches wheel listeners as passive, so this one is added by hand.
    container.addEventListener("wheel", onWheel, { passive: false })
    container.addEventListener("pointerdown", onDown)
    container.addEventListener("pointermove", onMove)
    container.addEventListener("pointerup", onEnd)
    container.addEventListener("pointercancel", onEnd)
    container.addEventListener("contextmenu", onContextMenu)
    return () => {
      stopHold()
      container.removeEventListener("wheel", onWheel)
      container.removeEventListener("pointerdown", onDown)
      container.removeEventListener("pointermove", onMove)
      container.removeEventListener("pointerup", onEnd)
      container.removeEventListener("pointercancel", onEnd)
      container.removeEventListener("contextmenu", onContextMenu)
    }
  }, [container, apply, zoomAt])

  return {
    zoom: view.zoom,
    holding,
    containerRef,
    contentRef,
    containerStyle: {
      touchAction: "none",
      userSelect: "none",
      WebkitUserSelect: "none",
      WebkitTouchCallout: "none",
      cursor: view.zoom > 1 ? (gesturing ? "grabbing" : "grab") : "default",
    } as const,
    contentStyle: {
      transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
      transformOrigin: "center",
      transition: gesturing ? "none" : "transform 0.1s ease-out",
    } as const,
    zoomIn,
    zoomOut,
    reset,
  }
}
