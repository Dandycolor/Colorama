"use client"

import { useMemo } from "react"
import { X } from "lucide-react"
import { PresetGrid, type PresetGridItem } from "./preset-grid"
import { adaptStrength, presetToSettings } from "@/hooks/use-photo-editor"
import { defaultSettings, type Photo } from "@/lib/types"
import type { Preset } from "@/lib/presets"

const ORIGINAL = "__original"

interface Props {
  photo: Photo | null
  presets: Preset[]
  onApply: (preset: Preset) => void
  onOriginal: () => void
  onClose: () => void
  compact?: boolean
  /** Render each preset at the strength auto picks for this photo. */
  autoStrength?: boolean
}

/** The current photo rendered with every preset; a click applies a tile, a double click also returns to the photo. */
export function EditorPresetGrid({ photo, presets, onApply, onOriginal, onClose, compact, autoStrength }: Props) {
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
      ...presets.map((p) => ({
        id: p.id,
        label: p.name,
        sublabel: p.description,
        settingsKey: JSON.stringify([p, !!autoStrength]),
        getSettings: async () => {
          const s = { ...defaultSettings, ...(await presetToSettings(p)) }
          return autoStrength && photo ? { ...s, ...(await adaptStrength(photo, s)) } : s
        },
        active: p.id === activeId,
        showStrength: true,
      })),
    ],
    [presets, activeId, autoStrength, photo],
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
          className={compact ? "grid-cols-[repeat(auto-fill,minmax(100px,1fr))]" : undefined}
          emptyText="Select a photo to compare presets"
        />
      </div>
    </div>
  )
}
