"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Grid2x2, Grid3x3, X } from "lucide-react"
import { PresetGrid, type PresetGridItem } from "./preset-grid"
import { presetSettingsFor } from "@/hooks/use-photo-editor"
import { defaultSettings, type Photo } from "@/lib/types"
import { cn } from "@/lib/utils"
import type { Preset } from "@/lib/presets"
import { favouritesFirst, groupByCategory } from "@/lib/preset-groups"

const ORIGINAL = "__original"

const GAP = 8
const PADDING = 12
/** Smallest tile, and the tile width before the user picks a size. */
const MIN_TILE = 100
const DEFAULT_TILE = { compact: 100, full: 150 }
const COLUMNS_KEY = { compact: "colorama_grid_columns_compact", full: "colorama_grid_columns" }

/** Number of columns: chosen by the user (remembered per browser) or fitted to the width. */
function useColumns(compact: boolean) {
  const mode = compact ? "compact" : "full"
  const scrollRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [chosen, setChosen] = useState<number | null>(null)

  useEffect(() => {
    try {
      setChosen(Number(localStorage.getItem(COLUMNS_KEY[mode])) || null)
    } catch {}
  }, [mode])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth - 2 * PADDING)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fit = (tile: number) => Math.max(1, Math.floor((width + GAP) / (tile + GAP)))
  const max = fit(MIN_TILE)
  const columns = Math.min(max, chosen ?? fit(DEFAULT_TILE[mode]))

  // Keep the tile the user is looking at in place while the grid reflows.
  const anchor = useRef<{ el: Element; top: number } | null>(null)
  const setColumns = useCallback(
    (next: number) => {
      const box = scrollRef.current?.getBoundingClientRect()
      if (box) {
        const seen = [...scrollRef.current!.querySelectorAll("[data-tile]")].filter((t) => {
          const r = t.getBoundingClientRect()
          return r.bottom > box.top + 20 && r.top < box.bottom - 20
        })
        const el = seen.find((t) => t.getAttribute("data-tile") === "active") ?? seen[0]
        anchor.current = el ? { el, top: el.getBoundingClientRect().top } : null
      }
      setChosen(next)
      try {
        localStorage.setItem(COLUMNS_KEY[mode], String(next))
      } catch {}
    },
    [mode],
  )
  useLayoutEffect(() => {
    const a = anchor.current
    anchor.current = null
    if (a && scrollRef.current) scrollRef.current.scrollTop += a.el.getBoundingClientRect().top - a.top
  }, [columns])

  // Ctrl + wheel, which is also what a trackpad pinch sends.
  const state = useRef({ columns, max, setColumns })
  state.current = { columns, max, setColumns }
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let travel = 0
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      travel += e.deltaY
      if (Math.abs(travel) < 40) return
      const s = state.current
      const next = Math.max(1, Math.min(s.max, s.columns + Math.sign(travel)))
      travel = 0
      if (next !== s.columns) s.setColumns(next)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  return { scrollRef, columns, max, setColumns, tileWidth: (width - GAP * (columns - 1)) / columns }
}

interface Props {
  photo: Photo | null
  presets: Preset[]
  categories: { id: string; name: string }[]
  favourites: ReadonlySet<string>
  onToggleFavourite: (id: string) => void
  onApply: (preset: Preset) => void
  onOriginal: () => void
  onClose: () => void
  compact?: boolean
  /** Render each preset at the strength auto picks for this photo. */
  autoStrength?: boolean
}

/** The current photo rendered with every preset; a click applies a tile, a double click also returns to the photo. */
export function EditorPresetGrid({ photo, presets, categories, favourites, onToggleFavourite, onApply, onOriginal, onClose, compact, autoStrength }: Props) {
  // Favourites come first, as they were when the grid opened: starring a tile
  // must not make it jump away from under the cursor.
  const [first] = useState(favourites)
  const ordered = useMemo(
    () => favouritesFirst(presets, groupByCategory(presets, categories), first).flatMap((g) => g.items),
    [presets, categories, first],
  )
  const { scrollRef, columns, max, setColumns, tileWidth } = useColumns(!!compact)
  const activeId = photo?.settings.presetId ?? null

  // Presets can be stepped through with the up / down keys: follow them. After a
  // click the grid stays put, or a double click would miss its tile.
  const byKey = useRef(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") byKey.current = true
    }
    const onPointer = () => {
      byKey.current = false
    }
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("pointerdown", onPointer, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("pointerdown", onPointer, true)
    }
  }, [])
  useEffect(() => {
    if (byKey.current) scrollRef.current?.querySelector('[data-tile="active"]')?.scrollIntoView({ block: "nearest" })
  }, [activeId, scrollRef])

  const items = useMemo<PresetGridItem[]>(
    () => [
      {
        id: ORIGINAL,
        label: "Original",
        settingsKey: "original",
        getSettings: async () => defaultSettings,
        active: !activeId,
      },
      ...ordered.map((p) => ({
        id: p.id,
        label: p.own ? (p.title ?? p.name) : p.name,
        sublabel: p.description,
        settingsKey: JSON.stringify([p, !!autoStrength]),
        getSettings: async () => {
          if (!photo) return defaultSettings
          return { ...defaultSettings, ...(await presetSettingsFor(photo, p, !!autoStrength)) }
        },
        active: p.id === activeId,
        showStrength: true,
        starred: favourites.has(p.id),
      })),
    ],
    [ordered, favourites, activeId, autoStrength, photo],
  )

  const select = (id: string) => {
    if (id === ORIGINAL) return onOriginal()
    const preset = presets.find((p) => p.id === id)
    if (preset) onApply(preset)
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-background">
      <div className="flex items-center justify-between gap-4 px-4 py-2 border-b border-border shrink-0">
        <span className="text-sm text-muted-foreground truncate flex-1">
          {photo ? `${presets.length} presets · ${photo.name}` : "Presets"}
        </span>
        {photo && max > 1 && (
          <div className="flex items-center gap-2 shrink-0 text-muted-foreground" title="Preview size (Ctrl + wheel)">
            <Grid3x3 className="w-3.5 h-3.5" />
            <div className="relative w-24 sm:w-32 h-5 flex items-center">
              <div className="absolute inset-x-0 h-[2px] bg-[#4a4a4a] rounded-full" />
              <input
                type="range"
                aria-label="Preview size"
                min={1}
                max={max}
                value={max + 1 - columns}
                onChange={(e) => setColumns(max + 1 - Number(e.target.value))}
                className="slider-input absolute inset-0 w-full"
              />
            </div>
            <Grid2x2 className="w-4 h-4" />
          </div>
        )}
        <button
          onClick={onClose}
          className="p-1 text-muted-foreground hover:text-foreground transition-colors"
          title="Back to photo"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div
        ref={scrollRef}
        // On desktop the filmstrip lies over the bottom edge: leave the last row room to clear it.
        className={cn("flex-1 min-h-0 overflow-y-auto p-3 [overflow-anchor:none]", !compact && "pb-28")}
      >
        <PresetGrid
          sourceId={photo ? `editor:${photo.id}` : "editor:none"}
          source={photo?.file ?? null}
          crop={photo?.settings.crop}
          items={items}
          onSelect={select}
          onOpen={onClose}
          onToggleStar={onToggleFavourite}
          columns={columns}
          tileWidth={tileWidth}
          emptyText="Select a photo to compare presets"
        />
      </div>
    </div>
  )
}
