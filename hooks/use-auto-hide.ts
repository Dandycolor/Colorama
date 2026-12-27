"use client"

import { type RefObject, useEffect, useRef, useState } from "react"
import { useMediaQuery } from "@/hooks/use-media-query"

/** Height of the zone at the bottom edge that brings the bar up, and that keeps it there. */
const REVEAL_ZONE = 120
const HIDE_DELAY_MS = 350
const PEEK_MS = 1600

/**
 * Visibility of a bar at the bottom of its parent element: it shows while the
 * pointer is near the bottom edge, hides otherwise, and peeks out for a moment
 * whenever `peekKey` changes. Dragging or zooming the photo keeps it away.
 * A smaller `revealZone` leaves more of the area usable without calling the bar up.
 */
export function useAutoHide(ref: RefObject<HTMLElement | null>, peekKey: string, enabled: boolean, revealZone = REVEAL_ZONE): boolean {
  // Without a mouse there is nothing to hover with, so the bar stays.
  const canHover = useMediaQuery("(hover: hover)")
  const active = enabled && canHover
  const [near, setNear] = useState(false)
  const [peeking, setPeeking] = useState(true)
  const peekTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    setPeeking(true)
    peekTimer.current = setTimeout(() => setPeeking(false), PEEK_MS)
    return () => clearTimeout(peekTimer.current)
  }, [peekKey, active])

  useEffect(() => {
    const bar = ref.current
    const area = bar?.parentElement
    if (!active || !bar || !area) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let up = false
    const show = () => {
      up = true
      clearTimeout(timer)
      timer = undefined
      setNear(true)
    }
    const hide = (delay: number) => {
      if (!delay) clearTimeout(timer)
      else if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        up = false
        setNear(false)
      }, delay)
    }
    const onMove = (e: PointerEvent) => {
      const close = area.getBoundingClientRect().bottom - e.clientY < (up ? REVEAL_ZONE : revealZone)
      // A pressed button means the photo is being dragged.
      if (close && !e.buttons) show()
      else if (!bar.contains(e.target as Node)) hide(HIDE_DELAY_MS)
    }
    const onLeave = () => hide(HIDE_DELAY_MS)
    const onWheel = (e: WheelEvent) => {
      if (bar.contains(e.target as Node)) return
      clearTimeout(peekTimer.current)
      setPeeking(false)
      hide(0)
    }
    area.addEventListener("pointermove", onMove)
    area.addEventListener("pointerleave", onLeave)
    area.addEventListener("wheel", onWheel, { passive: true })
    return () => {
      clearTimeout(timer)
      setNear(false)
      area.removeEventListener("pointermove", onMove)
      area.removeEventListener("pointerleave", onLeave)
      area.removeEventListener("wheel", onWheel)
    }
  }, [ref, active, revealZone])

  return !active || near || peeking
}
