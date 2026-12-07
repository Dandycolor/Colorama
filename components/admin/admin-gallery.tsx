"use client"

import { useMemo } from "react"
import { PresetGrid, type PresetGridItem } from "@/components/preset-grid"
import { apiPresetToInternal } from "@/hooks/use-presets"
import { presetToSettings } from "@/hooks/use-photo-editor"
import { defaultSettings } from "@/lib/types"
import type { PresetMetadata } from "@/lib/preset-schema"
import { TestPhotoControls, type TestPhoto } from "./preset-preview"

interface Props {
  presets: PresetMetadata[]
  photo: TestPhoto
  onToggle: (preset: PresetMetadata) => void
}

/** Every preset applied to the test photo; clicking a version shows/hides it in the editor. */
export function AdminGallery({ presets, photo, onToggle }: Props) {
  const items = useMemo<PresetGridItem[]>(
    () =>
      presets.map((p) => {
        const internal = apiPresetToInternal(p)
        const on = p.enabled !== false
        return {
          id: p.id,
          label: p.shortName,
          sublabel: p.name,
          // Only the look matters for re-rendering, not name or on/off.
          settingsKey: JSON.stringify([p.lutPath, p.intensity, p.adjustments, p.curves, p.hsl, p.splitToning]),
          getSettings: async () => ({ ...defaultSettings, ...(await presetToSettings(internal)) }),
          dimmed: !on,
          badge: on ? undefined : "OFF",
        }
      }),
    [presets],
  )

  const enabled = presets.filter((p) => p.enabled !== false).length

  return (
    <div className="p-3">
      <div className="flex items-center gap-2 mb-3">
        <p className="text-xs text-muted-foreground flex-1">
          Click a version to show or hide it in the editor · {enabled} of {presets.length} shown
        </p>
        <TestPhotoControls photo={photo} />
      </div>
      <PresetGrid
        sourceId={`admin-gallery:${photo.version}`}
        source={photo.blob}
        items={items}
        onSelect={(id) => {
          const p = presets.find((x) => x.id === id)
          if (p) onToggle(p)
        }}
        className="grid-cols-[repeat(auto-fill,minmax(170px,1fr))]"
        emptyText="Loading test photo…"
      />
    </div>
  )
}
