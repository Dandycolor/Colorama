"use client"

// Grid of one photo rendered with many presets (VSCO-style contact sheet).
// Thumbnails render lazily as tiles scroll into view, two at a time, in the
// render worker; a tile re-renders only when its settingsKey changes.

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react"
import { Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { loadThumbSource, renderThumb, THUMB_EDGES } from "@/lib/render/renderer"
import type { PhotoSettings } from "@/lib/types"
import { StarButton } from "./star-button"
import { cropKey, type Crop } from "@/lib/crop"

export interface PresetGridItem {
  id: string
  label: string
  sublabel?: string
  /** Changes whenever the look changes; triggers a re-render of the tile. */
  settingsKey: string
  getSettings: () => Promise<PhotoSettings>
  active?: boolean
  dimmed?: boolean
  badge?: string
  /** Show the LUT strength the tile was rendered with (e.g. picked by auto strength). */
  showStrength?: boolean
  /** Shows a star on the tile; undefined = no star. */
  starred?: boolean
}

interface Props {
  sourceId: string
  source: Blob | null
  crop?: Crop | null
  items: PresetGridItem[]
  onSelect: (id: string) => void
  /** Double click / double tap on a tile (the first click has already selected it). */
  onOpen?: (id: string) => void
  onToggleStar?: (id: string) => void
  className?: string
  emptyText?: string
  /** Fixed number of columns; without it the grid fills itself (see className). */
  columns?: number
  /** Width of a tile in CSS px, to render large tiles at a higher resolution. */
  tileWidth?: number
}

const DOUBLE_CLICK_MS = 400

type Limiter = <T>(job: () => Promise<T>) => Promise<T>

function createLimiter(concurrency: number): Limiter {
  let active = 0
  const waiting: (() => void)[] = []
  return async (job) => {
    if (active >= concurrency) await new Promise<void>((r) => waiting.push(r))
    active++
    try {
      return await job()
    } finally {
      active--
      waiting.shift()?.()
    }
  }
}

const GridContext = createContext<{ photoId: string; sourceId: string; edge: number; ready: boolean; aspect: number; limit: Limiter } | null>(null)

export function PresetGrid({ sourceId: baseId, source, crop, items, onSelect, onOpen, onToggleStar, className, emptyText, columns, tileWidth = 0 }: Props) {
  const photoId = baseId + cropKey(crop)
  const cropRef = useRef(crop)
  cropRef.current = crop
  const [ready, setReady] = useState(false)
  const [aspect, setAspect] = useState(3 / 4)
  const limit = useMemo(() => createLimiter(2), [])
  const needed = tileWidth * Math.max(1, 1 / aspect) * (typeof window === "undefined" ? 1 : window.devicePixelRatio)
  const edge = THUMB_EDGES.find((e) => e >= needed) ?? THUMB_EDGES[THUMB_EDGES.length - 1]
  const sourceId = `${photoId}@${edge}`

  // Counted from clicks, not dblclick: iOS Safari does not send dblclick for taps.
  const lastClick = useRef({ id: "", time: 0 })
  const handleClick = (id: string) => {
    const now = performance.now()
    const isDouble = lastClick.current.id === id && now - lastClick.current.time < DOUBLE_CLICK_MS
    lastClick.current = { id, time: isDouble ? 0 : now }
    if (isDouble && onOpen) onOpen(id)
    else onSelect(id)
  }

  useEffect(() => {
    if (!source) return
    let cancelled = false
    setReady(false)
    loadThumbSource(sourceId, source, cropRef.current, edge)
      .then((size) => {
        if (cancelled || !size) return
        setAspect(size.width / size.height)
        setReady(true)
      })
      .catch((err) => console.error("Failed to decode grid photo:", err))
    return () => {
      cancelled = true
    }
  }, [sourceId, source, edge])

  const ctx = useMemo(
    () => ({ photoId, sourceId, edge, ready, aspect, limit }),
    [photoId, sourceId, edge, ready, aspect, limit],
  )

  if (!source) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground p-6">
        {emptyText ?? "Add a photo to preview presets"}
      </div>
    )
  }

  return (
    <GridContext.Provider value={ctx}>
      <div
        className={cn("grid gap-2 grid-cols-[repeat(auto-fill,minmax(150px,1fr))]", className)}
        style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
      >
        {items.map((item) => (
          <Tile key={item.id} item={item} onSelect={handleClick} onToggleStar={onToggleStar} />
        ))}
      </div>
    </GridContext.Provider>
  )
}

function Tile({
  item,
  onSelect,
  onToggleStar,
}: {
  item: PresetGridItem
  onSelect: (id: string) => void
  onToggleStar?: (id: string) => void
}) {
  const grid = useContext(GridContext)!
  const ref = useRef<HTMLButtonElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [rendered, setRendered] = useState<string | null>(null)
  /** The look on the canvas, whatever its resolution: it stays up while a sharper one renders. */
  const [shown, setShown] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [strength, setStrength] = useState<number | null>(null)
  const getSettings = useRef(item.getSettings)
  getSettings.current = item.getSettings

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "300px" })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const look = `${grid.photoId}|${item.settingsKey}`
  const key = `${grid.sourceId}|${item.settingsKey}`

  // Large tiles take several MB each: free the ones scrolled out of view.
  useEffect(() => {
    if (visible || !rendered || grid.edge === THUMB_EDGES[0]) return
    if (canvasRef.current) canvasRef.current.width = canvasRef.current.height = 0
    setRendered(null)
    setShown(null)
  }, [visible, rendered, grid.edge])

  useEffect(() => {
    if (!visible || !grid.ready || rendered === key) return
    let cancelled = false
    void grid.limit(async () => {
      if (cancelled) return
      try {
        const settings = await getSettings.current()
        if (cancelled) return
        setStrength(settings.lutData ? Math.round(settings.lutIntensity) : null)
        const bmp = await renderThumb(grid.sourceId, settings)
        const canvas = canvasRef.current
        if (bmp && canvas && !cancelled) {
          canvas.width = bmp.width
          canvas.height = bmp.height
          canvas.getContext("2d")!.drawImage(bmp, 0, 0)
          setRendered(key)
          setShown(look)
          setError(false)
        }
        bmp?.close()
      } catch (err) {
        console.error(`Preview failed for ${item.label}:`, err)
        if (!cancelled) setError(true)
      }
    })
    return () => {
      cancelled = true
    }
  }, [visible, grid, key, look, rendered, item.label])

  const tile = (
    <button
      ref={ref}
      onClick={() => onSelect(item.id)}
      className={cn(
        "group relative w-full touch-manipulation rounded-md overflow-hidden bg-muted/40 text-left transition-all",
        item.active ? "ring-2 ring-foreground" : "hover:ring-1 hover:ring-foreground/40",
      )}
      title={item.sublabel ? `${item.label} — ${item.sublabel}` : item.label}
    >
      <div className="relative w-full" style={{ aspectRatio: grid.aspect }}>
        <canvas
          ref={canvasRef}
          className={cn("absolute inset-0 w-full h-full object-cover transition-opacity", item.dimmed && "opacity-30 grayscale")}
        />
        {shown !== look && !error && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center text-[10px] text-destructive">failed</div>
        )}
        {item.showStrength && strength !== null && shown === look && (
          <span className="absolute bottom-1.5 left-1.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/70">
            {strength}%
          </span>
        )}
        {item.badge && (
          <span className="absolute top-1.5 right-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-black/70">
            {item.badge}
          </span>
        )}
      </div>
      <div className="px-2 py-1.5 flex items-baseline gap-1.5 min-w-0">
        <span className="text-xs font-mono font-semibold shrink-0">{item.label}</span>
        {item.sublabel && <span className="text-[10px] text-muted-foreground truncate">{item.sublabel}</span>}
      </div>
    </button>
  )
  // The star is a button of its own, so it sits beside the tile, not inside it.
  return (
    <div className="relative" data-tile={item.active ? "active" : ""}>
      {tile}
      {onToggleStar && item.starred !== undefined && (
        <StarButton
          on={item.starred}
          onToggle={() => onToggleStar(item.id)}
          className="absolute top-1 right-1 rounded-full bg-black/50 text-white/80 hover:text-white"
        />
      )}
    </div>
  )
}
