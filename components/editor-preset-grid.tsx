"use client"

import { useMemo, useState } from "react"
import { X } from "lucide-react"
import { PresetGrid, type PresetGridItem } from "./preset-grid"
import { presetSettingsFor } from "@/hooks/use-photo-editor"
import { defaultSettings, type Photo } from "@/lib/types"
import type { Preset } from "@/lib/presets"

const ORIGINAL = "__original"

interface Props {
  photo: Photo | null
  presets: Preset[]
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
export function EditorPresetGrid({ photo, presets, favourites, onToggleFavourite, onApply, onOriginal, onClose, compact, autoStrength }: Props) {
  // Favourites come first, as they were when the grid opened: starring a tile
  // must not make it jump away from under the cursor.
  const [first] = useState(favourites)
  const ordered = useMemo(
    () => [...presets.filter((p) => first.has(p.id)), ...presets.filter((p) => !first.has(p.id))],
    [presets, first],
  )
  const activeId = photo?.settings.presetId ?? null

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
      <div className="flex items-center justify-between px-4 py-2 border-b border-border shrink-0">
        <span className="text-sm text-muted-foreground truncate">
          {photo ? `${presets.length} presets · ${photo.name}` : "Presets"}
        </span>
        <button
          onClick={onClose}
          className="p-1 text-muted-foreground hover:text-foreground transition-colors"
          title="Back to photo"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        <PresetGrid
          sourceId={photo ? `editor:${photo.id}` : "editor:none"}
          source={photo?.file ?? null}
          crop={photo?.settings.crop}
          items={items}
          onSelect={select}
          onOpen={onClose}
          onToggleStar={onToggleFavourite}
          className={compact ? "grid-cols-[repeat(auto-fill,minmax(100px,1fr))]" : undefined}
          emptyText="Select a photo to compare presets"
        />
      </div>
    </div>
  )
}
