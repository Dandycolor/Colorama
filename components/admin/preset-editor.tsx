"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, RotateCcw, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { PRESET_ADJUSTMENTS, type PresetAdjustmentKey, type PresetMetadata } from "@/lib/preset-schema"
import { defaultSettings, type PhotoSettings } from "@/lib/types"
import { apiPresetToInternal } from "@/hooks/use-presets"
import { presetToSettings } from "@/hooks/use-photo-editor"
import { PresetPreview, type TestPhoto } from "./preset-preview"

function Slider({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}) {
  const pct = ((value - min) / (max - min)) * 100
  const center = min < 0 ? ((0 - min) / (max - min)) * 100 : 0
  return (
    <div className="flex items-center gap-3 py-1" onDoubleClick={() => onChange(min < 0 ? 0 : min)}>
      <span className="text-xs text-muted-foreground w-24 shrink-0">{label}</span>
      <div className="flex-1 relative h-5 flex items-center">
        <div className="absolute inset-x-0 h-[2px] bg-[#4a4a4a] rounded-full" />
        <div
          className="absolute h-[2px] bg-[#a87c5a] rounded-full pointer-events-none"
          style={{ left: `${Math.min(pct, center)}%`, width: `${Math.abs(pct - center)}%` }}
        />
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="slider-input absolute inset-0 w-full"
        />
      </div>
      <span className="text-xs w-9 text-right font-mono tabular-nums">{value > 0 && min < 0 ? `+${value}` : value}</span>
    </div>
  )
}

interface Props {
  preset: PresetMetadata
  photo: TestPhoto
  categories: string[]
  saving: boolean
  onSave: (fields: Partial<PresetMetadata>) => void
  onDelete: () => void
}

export function PresetEditor({ preset, photo, categories, saving, onSave, onDelete }: Props) {
  const [draft, setDraft] = useState<PresetMetadata>(preset)
  const [settings, setSettings] = useState<PhotoSettings | null>(null)
  const [lutError, setLutError] = useState<string | null>(null)

  // New selection, or the saved copy came back from the server.
  useEffect(() => setDraft(preset), [preset])

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(preset), [draft, preset])

  // Preview settings exactly as the editor will apply them.
  useEffect(() => {
    let cancelled = false
    setLutError(null)
    presetToSettings(apiPresetToInternal(draft))
      .then((s) => !cancelled && setSettings({ ...defaultSettings, ...s }))
      .catch((err) => {
        if (cancelled) return
        setLutError(err instanceof Error ? err.message : "LUT failed to load")
        setSettings(null)
      })
    return () => {
      cancelled = true
    }
  }, [draft])

  const set = <K extends keyof PresetMetadata>(key: K, value: PresetMetadata[K]) =>
    setDraft((d) => ({ ...d, [key]: value }))

  const setAdj = (key: PresetAdjustmentKey, value: number) =>
    setDraft((d) => {
      const adjustments = { ...(d.adjustments ?? {}) }
      if (value === 0) delete adjustments[key]
      else adjustments[key] = value
      return { ...d, adjustments: Object.keys(adjustments).length ? adjustments : undefined }
    })

  const extras = [draft.curves && "Curves", draft.hsl && "HSL", draft.splitToning && "Split toning"].filter(Boolean)

  return (
    <div className="flex flex-col gap-4">
      <PresetPreview settings={settings} busy={!settings && !lutError} photo={photo} />
      {lutError && <p className="text-xs text-destructive">LUT: {lutError}</p>}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Switch checked={draft.enabled !== false} onCheckedChange={(v) => set("enabled", v)} id="preset-enabled" />
          <label htmlFor="preset-enabled" className="text-sm">
            {draft.enabled !== false ? "Shown in editor" : "Hidden"}
          </label>
        </div>
        <div className="text-[11px] text-muted-foreground">
          {draft.lutPath ? `LUT ${draft.lutSize ? `${draft.lutSize}³` : ""}` : "Adjustments only"}
          {extras.length > 0 && ` · ${extras.join(", ")}`}
        </div>
      </div>

      <div className="grid grid-cols-[1fr_88px] gap-2">
        <div>
          <label className="block text-xs text-muted-foreground mb-1">Name</label>
          <Input value={draft.name} onChange={(e) => set("name", e.target.value)} className="h-8 text-sm" />
        </div>
        <div>
          <label className="block text-xs text-muted-foreground mb-1">Short</label>
          <Input
            value={draft.shortName}
            maxLength={6}
            onChange={(e) => set("shortName", e.target.value)}
            className="h-8 text-sm font-mono"
          />
        </div>
      </div>
      <div className="grid grid-cols-[120px_1fr] gap-2">
        <div>
          <label className="block text-xs text-muted-foreground mb-1">Category</label>
          <Input
            value={draft.category}
            list="preset-categories"
            onChange={(e) => set("category", e.target.value)}
            className="h-8 text-sm"
          />
          <datalist id="preset-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <div>
          <label className="block text-xs text-muted-foreground mb-1">Description</label>
          <Input
            value={draft.description}
            onChange={(e) => set("description", e.target.value)}
            className="h-8 text-sm"
          />
        </div>
      </div>

      <div className="border-t border-border pt-3">
        {draft.lutPath && (
          <Slider
            label="LUT strength"
            value={draft.intensity ?? 100}
            min={0}
            max={100}
            onChange={(v) => set("intensity", v)}
          />
        )}
        {PRESET_ADJUSTMENTS.map(({ key, label, min, max }) => (
          <Slider
            key={key}
            label={label}
            value={draft.adjustments?.[key] ?? 0}
            min={min}
            max={max}
            onChange={(v) => setAdj(key, v)}
          />
        ))}
        <p className="text-[11px] text-muted-foreground mt-1">Double-click a slider to reset it.</p>
      </div>

      <div className="flex items-center gap-2 border-t border-border pt-3">
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive hover:bg-destructive/10"
          onClick={onDelete}
        >
          <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete
        </Button>
        <div className="flex-1" />
        <Button variant="ghost" size="sm" disabled={!dirty || saving} onClick={() => setDraft(preset)}>
          <RotateCcw className="w-3.5 h-3.5 mr-1" /> Revert
        </Button>
        <Button
          size="sm"
          disabled={!dirty || saving}
          onClick={() =>
            onSave({
              name: draft.name,
              shortName: draft.shortName,
              category: draft.category,
              description: draft.description,
              enabled: draft.enabled !== false,
              intensity: draft.intensity ?? 100,
              adjustments: draft.adjustments ?? {},
            })
          }
        >
          <Check className="w-3.5 h-3.5 mr-1" /> {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  )
}
