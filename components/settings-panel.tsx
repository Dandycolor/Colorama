"use client"

import type React from "react"
import { Crop, Check, ChevronDown, Upload, X, Trash2, Circle, LayoutGrid, Rows3, SlidersHorizontal, Share } from "lucide-react"
import { useState, useCallback, useMemo, useEffect, useRef } from "react"
import { DEFAULT_GRAIN_SIZE, defaultLight, type Photo, type PhotoSettings, type LoadedLUT } from "@/lib/types"
import type { Preset } from "@/lib/presets"
import { parseXMPPreset } from "@/lib/xmp-parser"
import { parseLUT } from "@/lib/lut-parser"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ColorMixer, CurvesEditor } from "./color-tools"
import { OWN_CATEGORY } from "@/lib/own-presets"
import { favouritesFirst, groupByCategory } from "@/lib/preset-groups"
import { StarButton } from "./star-button"
import { VignetteControls } from "./vignette-point"
import { OwnPresetTools, SavePresetButton, type OwnPresetActions } from "./own-preset-controls"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

interface LoadedXMPPreset {
  name: string
  settings: Partial<PhotoSettings>
}

interface SettingsPanelProps {
  photo: Photo | null
  onUpdateSettings: (id: string, settings: Partial<PhotoSettings>) => void
  onLoadLUT: (data: ImageData, name: string) => void
  onApplyToAll?: (lutData: ImageData, lutName: string, extendedSettings?: Partial<PhotoSettings>) => void
  onApplyPresetToAll: (preset: Preset) => void
  onApplyPresetToSelected?: (preset: Preset) => void
  onResetSettings?: (id: string) => void
  onExportAll?: () => void
  onExportCurrent?: () => void
  loadedLuts: LoadedLUT[]
  loadedXMPPresets: LoadedXMPPreset[]
  onLoadXMPPreset: (preset: LoadedXMPPreset) => void
  onRemoveLUT: (index: number) => void
  onRemoveXMPPreset: (index: number) => void
  onApplyXMPToAll?: (index: number) => void
  presets: Preset[]
  categories?: { id: string; name: string }[]
  ownPresets: OwnPresetActions
  favourites: ReadonlySet<string>
  onToggleFavourite: (id: string) => void
  showPresetGrid?: boolean
  /** Tells whether the Effects tab is open: the preview shows its handles only then. */
  onEffectsOpen?: (open: boolean) => void
  onTogglePresetGrid?: () => void
  onCrop?: () => void
  autoStrength?: boolean
  onAutoStrengthChange?: (on: boolean) => void
  onAutoStrengthNow?: () => void
}

/** Human text for why auto strength stopped below the preset's maximum. */
export function autoReasonText(reason?: string) {
  switch (reason) {
    case "darkening":
      return "kept from darkening the photo"
    case "brightening":
      return "kept from washing it out"
    case "color":
      return "kept from shifting colours too far"
    case "shadows":
      return "kept from crushing shadows"
    case "highlights":
      return "kept from blowing highlights"
    default:
      return "full preset strength fits this photo"
  }
}

interface SliderRowProps {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
}

function SliderRow({ label, value, onChange, min = -100, max = 100, step = 1, disabled = false }: SliderRowProps) {
  const percentage = ((value - min) / (max - min)) * 100
  const isCenter = min < 0 && max > 0
  const centerPercent = isCenter ? ((0 - min) / (max - min)) * 100 : 0

  // Calculate fill position and width
  const fillLeft = isCenter ? (value >= 0 ? centerPercent : percentage) : 0
  const fillWidth = isCenter ? Math.abs(percentage - centerPercent) : percentage

  return (
    <div className={cn("flex items-center gap-3 py-1.5", disabled && "opacity-40")}>
      <span className="text-xs text-muted-foreground w-20 shrink-0">{label}</span>
      <div className="flex-1 relative h-5 flex items-center">
        {/* Background track */}
        <div className="absolute inset-x-0 h-[2px] bg-[#4a4a4a] rounded-full" />
        {/* Fill indicator */}
        <div
          className="absolute h-[2px] bg-[#a87c5a] rounded-full pointer-events-none"
          style={{
            left: `${fillLeft}%`,
            width: `${fillWidth}%`,
          }}
        />
        {/* Native range input */}
        <input
          type="range"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          aria-label={label}
          className="slider-input absolute inset-0 w-full"
        />
      </div>
      <span className="text-xs text-foreground w-8 text-right font-mono tabular-nums">
        {disabled ? "–" : value > 0 ? `+${value}` : value}
      </span>
    </div>
  )
}

interface SectionProps {
  title: string
  children: React.ReactNode
  defaultOpen?: boolean
  /** Extra control shown in the header, next to the collapse chevron. */
  action?: React.ReactNode
}

function Section({ title, children, defaultOpen = true, action }: SectionProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen)

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className="border-b border-border">
      <div className="flex items-center hover:bg-muted/30 transition-colors">
        <CollapsibleTrigger className="flex items-center justify-between flex-1 py-3 pl-4 pr-2">
          <span className="text-sm font-medium text-foreground">{title}</span>
          {!action && (
            <ChevronDown className={cn("w-4 h-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
          )}
        </CollapsibleTrigger>
        {action && (
          <div className="flex items-center gap-1 pr-3">
            {action}
            <CollapsibleTrigger className="p-1">
              <ChevronDown className={cn("w-4 h-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
            </CollapsibleTrigger>
          </div>
        )}
      </div>
      <CollapsibleContent>
        <div className="px-4 pb-4">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function SettingsPanel({
  photo,
  onUpdateSettings,
  loadedLuts,
  loadedXMPPresets,
  onLoadLUT,
  onLoadXMPPreset,
  onRemoveLUT,
  onRemoveXMPPreset,
  onApplyToAll,
  onApplyPresetToAll,
  onApplyPresetToSelected,
  presets,
  categories = [{ id: 'all', name: 'All' }],
  ownPresets,
  favourites,
  onToggleFavourite,
  onExportAll,
  onExportCurrent,
  onResetSettings,
  onCrop,
  showPresetGrid = false,
  onEffectsOpen,
  onTogglePresetGrid,
  autoStrength = true,
  onAutoStrengthChange,
  onAutoStrengthNow,
}: SettingsPanelProps) {
  const [selectedLutIndex, setSelectedLutIndex] = useState<number | null>(null)
  const [selectedXMPIndex, setSelectedXMPIndex] = useState<number | null>(null)
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<"gallery" | "adjust" | "effects">("gallery")

  useEffect(() => onEffectsOpen?.(activeTab === "effects"), [activeTab, onEffectsOpen])

  // Presets can also be applied from the grid view: follow the photo's preset.
  const photoPresetId = photo?.settings.presetId ?? null
  useEffect(() => setSelectedPresetId(photoPresetId), [photoPresetId])

  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files
      if (!files) return

      for (const file of Array.from(files)) {
        const extension = file.name.toLowerCase().split(".").pop()

        try {
          if (extension === "xmp") {
            // Handle XMP preset
            const xmpPreset = await parseXMPPreset(file)
            onLoadXMPPreset(xmpPreset)
          } else if (extension === "cube" || extension === "3dl") {
            // Handle LUT files (.cube and .3dl)
            const lutResult = await parseLUT(file)
            onLoadLUT(lutResult.data, lutResult.name)
          }
        } catch (error) {
          console.error("Failed to parse LUT:", error)
        }
      }

      e.target.value = ""
    },
    [onLoadLUT, onLoadXMPPreset],
  )

  const handleSelectXMPPreset = useCallback(
    (index: number) => {
      if (!photo) return
      setSelectedXMPIndex(index)
      setSelectedLutIndex(null)
      setSelectedPresetId(null)

      const xmpPreset = loadedXMPPresets[index]
      onUpdateSettings(photo.id, xmpPreset.settings)
    },
    [photo, loadedXMPPresets, onUpdateSettings],
  )

  const handleApplyXMPToAll = useCallback(
    (index: number) => {
      const xmpPreset = loadedXMPPresets[index]
      const pseudoPreset: Preset = {
        id: `xmp-${index}`,
        name: xmpPreset.name,
        category: "xmp",
        description: "Imported XMP preset",
        adjustments: {
          exposure: xmpPreset.settings.exposure || 0,
          contrast: xmpPreset.settings.contrast || 0,
          highlights: xmpPreset.settings.highlights || 0,
          shadows: xmpPreset.settings.shadows || 0,
          whites: xmpPreset.settings.whites || 0,
          blacks: xmpPreset.settings.blacks || 0,
          temperature: xmpPreset.settings.temperature || 0,
          tint: xmpPreset.settings.tint || 0,
          vibrance: xmpPreset.settings.vibrance || 0,
          saturation: xmpPreset.settings.saturation || 0,
          clarity: xmpPreset.settings.clarity || 0,
          fade: xmpPreset.settings.fade || 0,
          grain: xmpPreset.settings.grain || 0,
        },
        curves: xmpPreset.settings.curves,
        hsl: xmpPreset.settings.hsl,
        splitToning: xmpPreset.settings.splitToning,
      }
      onApplyPresetToAll(pseudoPreset)
    },
    [loadedXMPPresets, onApplyPresetToAll],
  )

  const handleSelectLUT = useCallback(
    (index: number) => {
      if (!photo) return
      setSelectedLutIndex(index)
      setSelectedPresetId(null)
      setSelectedXMPIndex(null)
      const lut = loadedLuts[index]

      const settings: Partial<PhotoSettings> = {
        presetId: null,
        lutData: lut.data,
        lutName: lut.name,
      }

      if (lut.curves) {
        settings.curves = lut.curves
      }
      if (lut.hsl) {
        settings.hsl = { ...photo.settings.hsl, ...lut.hsl }
      }
      if (lut.splitToning) {
        settings.splitToning = { ...photo.settings.splitToning, ...lut.splitToning }
      }
      if (lut.adjustments) {
        Object.assign(settings, lut.adjustments)
      }

      onUpdateSettings(photo.id, settings)
    },
    [photo, loadedLuts, onUpdateSettings],
  )

  const handleSelectPreset = useCallback(
    (preset: Preset) => {
      if (!photo) return
      setSelectedPresetId(preset.id)
      setSelectedLutIndex(null)
      setSelectedXMPIndex(null)
      // LUT download + parse is cached per preset, so re-selecting is instant.
      onApplyPresetToSelected?.(preset)
    },
    [photo, onApplyPresetToSelected],
  )

  const updateSetting = useCallback(
    (key: keyof PhotoSettings, value: number) => {
      if (!photo) return
      onUpdateSettings(photo.id, { [key]: value })
    },
    [photo, onUpdateSettings],
  )

  const currentLut = useMemo(() => {
    if (selectedLutIndex === null) return null
    return loadedLuts[selectedLutIndex] || null
  }, [selectedLutIndex, loadedLuts])

  const currentXMP = useMemo(() => {
    if (selectedXMPIndex === null) return null
    return loadedXMPPresets[selectedXMPIndex] || null
  }, [selectedXMPIndex, loadedXMPPresets])

  if (!photo) {
    return (
      <div className="w-[340px] h-full min-h-0 bg-card border-l border-border flex items-center justify-center">
        <p className="text-sm text-muted-foreground">Select a photo</p>
      </div>
    )
  }

  const tabs = [
    { id: "gallery" as const, title: "Presets", icon: Rows3 },
    { id: "adjust" as const, title: "Adjust", icon: SlidersHorizontal },
    { id: "effects" as const, title: "Effects", icon: Circle },
  ]
  const selectedPreset = presets.find((p) => p.id === selectedPresetId) ?? null
  const filterTitle = selectedPreset
    ? [selectedPreset.name, selectedPreset.title].filter((t, i, all) => t && all.indexOf(t) === i).join(" · ")
    : currentXMP?.name || photo.settings.lutName || "No filter"
  const activeTitle = tabs.find((t) => t.id === activeTab)?.title ?? ""

  return (
    <div className="w-[340px] h-full min-h-0 bg-card border-l border-border flex">
      <div className="flex-1 min-w-0 flex flex-col">
      <div className="flex items-center justify-between h-14 pl-5 pr-3 shrink-0">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">{activeTitle}</h2>
        {activeTab === "gallery" && (
          <div className="flex items-center gap-1">
            {onAutoStrengthChange && (
              <button
                onClick={() => onAutoStrengthChange(!autoStrength)}
                className={cn(
                  "px-2 py-1 rounded text-xs transition-colors",
                  autoStrength
                    ? "bg-[#a87c5a]/25 text-[#d9ae8c]"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted",
                )}
                title="Pick each preset's strength from the photo itself"
              >
                Auto
              </button>
            )}
            {onTogglePresetGrid && (
              <button
                onClick={onTogglePresetGrid}
                className={cn(
                  "p-1.5 rounded transition-colors",
                  showPresetGrid
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted",
                )}
                title={showPresetGrid ? "Back to photo" : "Compare all presets on this photo"}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Presets tab */}
        {activeTab === "gallery" && (
          <div className="pb-2">
            <SavePresetButton onSave={ownPresets.onSave} className="px-5 pb-4" />
            <PresetList
              favourites={favourites}
              onToggleFavourite={onToggleFavourite}
              presets={presets}
              categories={categories}
              selectedId={selectedPresetId}
              onSelect={handleSelectPreset}
            />

            <Section title="Your files" defaultOpen={loadedLuts.length + loadedXMPPresets.length > 0}>
              <label className="cursor-pointer block mb-3">
                <input
                  type="file"
                  accept=".cube,.CUBE,.3dl,.3DL,.xmp,.XMP"
                  multiple
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <div className="flex items-center justify-center gap-2 px-3 py-2 border border-dashed border-muted-foreground/30 rounded hover:border-muted-foreground/50 transition-colors">
                  <Upload className="w-4 h-4 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">Upload .cube, .3dl or .xmp files</span>
                </div>
              </label>

              {/* XMP Presets */}
              {loadedXMPPresets.length > 0 && (
                <div className="mb-3">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-2">XMP Presets</p>
                  <div className="space-y-1">
                    {loadedXMPPresets.map((xmp, index) => (
                      <div
                        key={index}
                        className={cn(
                          "group flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors",
                          selectedXMPIndex === index ? "bg-muted" : "hover:bg-muted/50",
                        )}
                        onClick={() => handleSelectXMPPreset(index)}
                      >
                        <span className="flex-1 text-xs truncate">{xmp.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 bg-orange-500/20 text-orange-400 rounded">XMP</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            onRemoveXMPPreset(index)
                            if (selectedXMPIndex === index) setSelectedXMPIndex(null)
                          }}
                          className="p-1 opacity-0 group-hover:opacity-100 hover:bg-destructive/20 rounded transition-all"
                          title="Remove"
                        >
                          <Trash2 className="w-3 h-3 text-muted-foreground hover:text-destructive" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* LUT Files */}
              {loadedLuts.length > 0 && (
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-2">LUT Files</p>
                  <div className="space-y-1">
                    {loadedLuts.map((lut, index) => (
                      <div
                        key={index}
                        className={cn(
                          "group flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors",
                          selectedLutIndex === index ? "bg-muted" : "hover:bg-muted/50",
                        )}
                        onClick={() => handleSelectLUT(index)}
                      >
                        <span className="flex-1 text-xs truncate">{lut.name}</span>
                        {(lut.curves || lut.hsl || lut.splitToning || lut.adjustments) && (
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-500" title="Has extended settings" />
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            onRemoveLUT(index)
                            if (selectedLutIndex === index) setSelectedLutIndex(null)
                          }}
                          className="p-1 opacity-0 group-hover:opacity-100 hover:bg-destructive/20 rounded transition-all"
                          title="Remove"
                        >
                          <Trash2 className="w-3 h-3 text-muted-foreground hover:text-destructive" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Selected LUT/XMP actions */}
              {(currentLut || currentXMP) && (
                <div className="mt-3 pt-3 border-t border-border flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (currentLut) {
                        onRemoveLUT(selectedLutIndex!)
                        setSelectedLutIndex(null)
                      } else if (currentXMP) {
                        onRemoveXMPPreset(selectedXMPIndex!)
                        setSelectedXMPIndex(null)
                      }
                    }}
                    className="flex-1 h-7 text-xs"
                  >
                    <X className="w-3 h-3 mr-1" />
                    Remove
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (currentLut && onApplyToAll) {
                        onApplyToAll(currentLut.data, currentLut.name)
                      } else if (currentXMP) {
                        handleApplyXMPToAll(selectedXMPIndex!)
                      }
                    }}
                    className="flex-1 h-7 text-xs"
                  >
                    <Check className="w-3 h-3 mr-1" />
                    Apply to All
                  </Button>
                </div>
              )}
            </Section>
          </div>
        )}

        {/* Adjustments Tab */}
        {activeTab === "adjust" && (
          <div className="py-2">
            {photo.settings.lutData && (
              <Section title={`Filter · ${photo.settings.lutName ?? "LUT"}`} defaultOpen={true}>
                <SliderRow
                  label="Strength"
                  value={photo.settings.lutIntensity}
                  onChange={(v) => onUpdateSettings(photo.id, { lutIntensity: v, lutAuto: false })}
                  min={0}
                />
                <div className="flex items-center gap-2 pl-[92px]">
                  <span className="flex-1 text-[11px] text-muted-foreground">
                    {photo.settings.lutAuto ? `Auto · ${autoReasonText(photo.settings.lutAutoReason)}` : "Manual"}
                  </span>
                  {onAutoStrengthNow && (
                    <button
                      onClick={onAutoStrengthNow}
                      className="text-[11px] px-2 py-0.5 rounded bg-muted text-muted-foreground hover:text-foreground"
                      title="Pick the strength from this photo"
                    >
                      Auto
                    </button>
                  )}
                </div>
              </Section>
            )}
            <Section title="Light" defaultOpen={true}>
              <SliderRow
                label="Exposure"
                value={photo.settings.exposure}
                onChange={(v) => updateSetting("exposure", v)}
              />
              <SliderRow
                label="Contrast"
                value={photo.settings.contrast}
                onChange={(v) => updateSetting("contrast", v)}
              />
              <SliderRow
                label="Highlights"
                value={photo.settings.highlights}
                onChange={(v) => updateSetting("highlights", v)}
              />
              <SliderRow label="Shadows" value={photo.settings.shadows} onChange={(v) => updateSetting("shadows", v)} />
              <SliderRow label="Whites" value={photo.settings.whites} onChange={(v) => updateSetting("whites", v)} />
              <SliderRow label="Blacks" value={photo.settings.blacks} onChange={(v) => updateSetting("blacks", v)} />
            </Section>

            <Section title="Color" defaultOpen={false}>
              <SliderRow
                label="Temperature"
                value={photo.settings.temperature}
                onChange={(v) => updateSetting("temperature", v)}
              />
              <SliderRow label="Tint" value={photo.settings.tint} onChange={(v) => updateSetting("tint", v)} />
              <SliderRow
                label="Vibrance"
                value={photo.settings.vibrance}
                onChange={(v) => updateSetting("vibrance", v)}
              />
              <SliderRow
                label="Saturation"
                value={photo.settings.saturation}
                onChange={(v) => updateSetting("saturation", v)}
              />
            </Section>

            <Section title="Curves" defaultOpen={false}>
              <CurvesEditor
                key={photo.id}
                value={photo.settings.userCurves}
                onChange={(userCurves) => onUpdateSettings(photo.id, { userCurves })}
              />
            </Section>

            <Section title="Color mixer" defaultOpen={false}>
              <ColorMixer
                value={photo.settings.userHsl}
                onChange={(userHsl) => onUpdateSettings(photo.id, { userHsl })}
                Row={SliderRow}
              />
            </Section>

            <Section title="Detail" defaultOpen={false}>
              <SliderRow label="Clarity" value={photo.settings.clarity} onChange={(v) => updateSetting("clarity", v)} />
              <SliderRow
                label="Sharpness"
                value={photo.settings.sharpen}
                onChange={(v) => updateSetting("sharpen", v)}
                min={0}
              />
            </Section>
          </div>
        )}

        {/* Effects Tab */}
        {activeTab === "effects" && (
          <div className="py-2">
            <Section title="Film" defaultOpen={true}>
              <SliderRow
                label="Halation"
                value={photo.settings.halation ?? 0}
                onChange={(v) => updateSetting("halation", v)}
                min={0}
              />
              <SliderRow
                label="Film grain"
                value={photo.settings.filmGrain ?? 0}
                onChange={(v) => updateSetting("filmGrain", v)}
                min={0}
              />
              <SliderRow
                label="Grain size"
                value={photo.settings.filmGrainSize ?? DEFAULT_GRAIN_SIZE}
                onChange={(v) => updateSetting("filmGrainSize", v)}
                min={0}
              />
            </Section>
            <Section title="Light" defaultOpen={true}>
              <SliderRow
                label="Bloom"
                value={photo.settings.bloom ?? defaultLight.bloom}
                onChange={(v) => updateSetting("bloom", v)}
                min={0}
              />
              <SliderRow
                label="Streaks"
                value={photo.settings.streaks ?? defaultLight.streaks}
                onChange={(v) => updateSetting("streaks", v)}
                min={0}
              />
              <SliderRow
                label="Threshold"
                value={photo.settings.lightThreshold ?? defaultLight.lightThreshold}
                onChange={(v) => updateSetting("lightThreshold", v)}
                min={0}
              />
              <SliderRow
                label="Streak length"
                value={photo.settings.streakLength ?? defaultLight.streakLength}
                onChange={(v) => updateSetting("streakLength", v)}
                min={0}
              />
              <SliderRow
                label="Streak color"
                value={photo.settings.streakTemperature ?? defaultLight.streakTemperature}
                onChange={(v) => updateSetting("streakTemperature", v)}
              />
            </Section>
            <Section title="Effects" defaultOpen={true}>
              <SliderRow label="Fade" value={photo.settings.fade} onChange={(v) => updateSetting("fade", v)} min={0} />
              <SliderRow
                label="Grain"
                value={photo.settings.grain}
                onChange={(v) => updateSetting("grain", v)}
                min={0}
              />
              <VignetteControls
                settings={photo.settings}
                onChange={(changes) => onUpdateSettings(photo.id, changes)}
                Row={SliderRow}
              />
            </Section>
          </div>
        )}
      </div>

      {/* Fixed footer: the filter's settings under the preset list, export elsewhere */}
      {activeTab === "gallery" ? (
        <FilterSettings
          preset={selectedPreset}
          title={filterTitle}
          settings={photo.settings}
          onChange={(changes) => onUpdateSettings(photo.id, changes)}
          onApplyToAll={selectedPreset ? () => onApplyPresetToAll(selectedPreset) : undefined}
          onAutoNow={onAutoStrengthNow}
          onReset={onResetSettings && (() => onResetSettings(photo.id))}
          ownPresets={ownPresets}
        />
      ) : (
      <div className="p-3 border-t border-border space-y-2 shrink-0">
        {onResetSettings && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onResetSettings(photo.id)}
            className="w-full h-8 text-xs text-muted-foreground"
          >
            Reset All
          </Button>
        )}
        <div className="flex gap-2">
          {onExportCurrent && (
            <Button variant="outline" size="sm" onClick={onExportCurrent} className="flex-1 h-8 text-xs bg-transparent">
              Export
            </Button>
          )}
          {onExportAll && (
            <Button variant="secondary" size="sm" onClick={onExportAll} className="flex-1 h-8 text-xs">
              Export All
            </Button>
          )}
        </div>
      </div>
      )}
      </div>

      {/* Vertical tab rail */}
      <nav className="w-12 shrink-0 border-l border-border flex flex-col items-center gap-1 py-3">
        {tabs.map(({ id, title, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={cn(
              "w-9 h-9 flex items-center justify-center rounded-md transition-colors",
              activeTab === id
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
            )}
            title={title}
            aria-label={title}
            aria-pressed={activeTab === id}
          >
            <Icon className="w-[18px] h-[18px]" />
          </button>
        ))}
        {onCrop && (
          <button
            onClick={onCrop}
            className={cn(
              "w-9 h-9 flex items-center justify-center rounded-md hover:text-foreground hover:bg-muted/50",
              photo.settings.crop ? "text-foreground" : "text-muted-foreground",
            )}
            title="Crop and straighten"
            aria-label="Crop and straighten"
          >
            <Crop className="w-[18px] h-[18px]" />
          </button>
        )}
        {onExportCurrent && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="w-9 h-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50"
                title="Export"
                aria-label="Export"
              >
                <Share className="w-[18px] h-[18px]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="left" align="start">
              <DropdownMenuItem onClick={onExportCurrent}>Export this photo</DropdownMenuItem>
              {onExportAll && <DropdownMenuItem onClick={onExportAll}>Export all photos</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </nav>
    </div>
  )
}

// ---- Preset list ------------------------------------------------------------

/** Chip colour per group: one hue family per category, shades per preset. */
const GROUP_HUES = [8, 24, 44, 150, 200, 265, 330, 90]

function chipColor(groupIndex: number, itemIndex: number) {
  const hue = GROUP_HUES[groupIndex % GROUP_HUES.length]
  const light = 62 + ((itemIndex * 7) % 15) - 7
  return `hsl(${hue} 62% ${light}%)`
}

interface PresetListProps {
  presets: Preset[]
  categories: { id: string; name: string }[]
  selectedId: string | null
  onSelect: (preset: Preset) => void
  favourites: ReadonlySet<string>
  onToggleFavourite: (id: string) => void
}

/** While a key is held, wait this long between presets so the photo can keep up. */
const KEY_REPEAT_MS = 120

/** Up / down pick the previous / next preset of the list, while the list is on screen. */
function usePresetKeys(
  rootRef: React.RefObject<HTMLDivElement | null>,
  groups: { items: Preset[] }[],
  selectedId: string | null,
  onSelect: (preset: Preset) => void,
) {
  const state = useRef({ groups, selectedId, onSelect })
  state.current = { groups, selectedId, onSelect }

  useEffect(() => {
    let last = 0
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const root = rootRef.current
      // Crop mode makes the page behind it inert.
      if (!root || root.closest("[inert]")) return
      const target = e.target instanceof Element ? e.target : null
      // Sliders on this tab keep left / right; every other field or menu keeps all its keys.
      const slider = target?.matches("input[type=range]")
      if (!slider && target?.closest("input, textarea, select, [contenteditable], [role]")) return
      e.preventDefault()
      if (e.repeat && e.timeStamp - last < KEY_REPEAT_MS) return
      last = e.timeStamp

      const { groups, selectedId, onSelect } = state.current
      const list = groups.flatMap((g) => g.items)
      const at = list.findIndex((p) => p.id === selectedId)
      const next = at < 0 ? list[0] : list[at + (e.key === "ArrowUp" ? -1 : 1)]
      if (!next) return
      onSelect(next)
      const row = root.querySelector<HTMLElement>(`[data-preset="${CSS.escape(next.id)}"]`)
      row?.scrollIntoView({ block: "nearest" })
      // Enter or Space must not press the row that was clicked before.
      if (target?.closest("[data-preset]")) row?.focus({ preventScroll: true })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [rootRef])
}

function PresetList({
  presets,
  categories,
  selectedId,
  onSelect,
  favourites,
  onToggleFavourite,
}: PresetListProps) {
  const { groups, colors } = useMemo(() => {
    const all = groupByCategory(presets, categories)
    // Colours come from the home group, so starring a preset never recolours the
    // list. The user's own group has a colour apart and doesn't count.
    const colors = new Map<string, string>()
    all
      .filter((g) => g.id !== OWN_CATEGORY)
      .forEach((g, gi) => g.items.forEach((p, i) => colors.set(p.id, chipColor(gi, i))))
    const groups = favouritesFirst(presets, all, favourites)
    return { groups, colors }
  }, [presets, categories, favourites])

  const rootRef = useRef<HTMLDivElement>(null)
  usePresetKeys(rootRef, groups, selectedId, onSelect)

  if (!presets.length) {
    return <p className="px-5 py-6 text-xs text-muted-foreground">No presets yet — add them in the admin.</p>
  }

  return (
    <div ref={rootRef} className="pl-5 pr-3">
      {groups.map((group) => (
        <section key={group.id} className="pb-4">
          {groups.length > 1 && (
            <h3 className="text-[13px] font-semibold text-foreground pt-1 pb-2">{group.name}</h3>
          )}
          <ul className="space-y-1">
            {group.items.map((preset) => {
              const selected = preset.id === selectedId
              const color = colors.get(preset.id) ?? "hsl(40 12% 82%)"
              return (
                <li key={preset.id}>
                  <div className="flex items-center group/row">
                  <button
                    data-preset={preset.id}
                    onClick={() => onSelect(preset)}
                    className="flex-1 min-w-0 flex items-center gap-3 py-1 text-left group rounded outline-none focus-visible:bg-muted/60 scroll-my-12"
                    title={preset.description}
                  >
                    <span
                      className={cn(
                        "min-w-[52px] h-[22px] px-2 rounded-full flex items-center justify-center text-[11px] font-bold tracking-wide transition-shadow",
                        selected ? "ring-2 ring-foreground ring-offset-2 ring-offset-card" : "",
                      )}
                      style={{ background: color, color: "#141414" }}
                    >
                      {preset.name}
                    </span>
                    <span
                      className={cn(
                        "flex-1 truncate text-[13px] transition-colors",
                        selected ? "text-foreground font-medium" : "text-muted-foreground group-hover:text-foreground",
                      )}
                    >
                      {preset.title || preset.name}
                    </span>
                  </button>
                  <StarButton
                    on={favourites.has(preset.id)}
                    onToggle={() => onToggleFavourite(preset.id)}
                    className={cn(
                      "text-muted-foreground hover:text-foreground transition-opacity focus-visible:opacity-100",
                      !favourites.has(preset.id) && !selected && "opacity-0 group-hover/row:opacity-100",
                    )}
                  />
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

/**
 * Settings of the chosen filter, pinned below the list. The height never
 * changes, so clicking through presets doesn't move the list.
 */
function FilterSettings({
  preset,
  title,
  settings,
  onChange,
  onApplyToAll,
  onAutoNow,
  onReset,
  ownPresets,
}: {
  preset: Preset | null
  title: string
  settings: PhotoSettings
  onChange: (settings: Partial<PhotoSettings>) => void
  onApplyToAll?: () => void
  onAutoNow?: () => void
  onReset?: () => void
  ownPresets: OwnPresetActions
}) {
  const hasLut = !!settings.lutData
  const link = "text-[11px] text-muted-foreground hover:text-foreground transition-colors"
  return (
    <div className="shrink-0 border-t border-border pl-5 pr-3 pt-3 pb-2">
      <div className="flex items-center gap-3 h-5 mb-1">
        <span className="flex-1 truncate text-[13px] font-medium text-foreground">{title}</span>
        {onApplyToAll && (
          <button onClick={onApplyToAll} className={cn(link, "flex items-center gap-1 shrink-0")}>
            <Check className="w-3 h-3" />
            Apply to all photos
          </button>
        )}
      </div>
      <SliderRow
        label="Strength"
        value={hasLut ? Math.round(settings.lutIntensity) : 0}
        onChange={(v) => onChange({ lutIntensity: v, lutAuto: false })}
        min={0}
        disabled={!hasLut}
      />
      <div className="flex items-center gap-2 h-4 -mt-1 mb-1 pl-[92px]">
        {hasLut && (
          <>
            <span className="flex-1 text-[11px] text-muted-foreground truncate">
              {settings.lutAuto ? `Auto · ${autoReasonText(settings.lutAutoReason)}` : "Manual"}
            </span>
            {onAutoNow && !settings.lutAuto && (
              <button onClick={onAutoNow} className={link} title="Pick the strength from this photo">
                Auto
              </button>
            )}
          </>
        )}
      </div>
      <SliderRow label="Contrast" value={settings.contrast} onChange={(v) => onChange({ contrast: v })} />
      <SliderRow label="Color" value={settings.saturation} onChange={(v) => onChange({ saturation: v })} />
      <SliderRow label="Warmth" value={settings.temperature} onChange={(v) => onChange({ temperature: v })} />
      <div className="flex items-center gap-4 h-8">
        {preset?.own && <OwnPresetTools key={preset.id} preset={preset} actions={ownPresets} className="flex-1 min-w-0" />}
        {onReset && (
          <button onClick={onReset} className={cn(link, "ml-auto shrink-0")}>
            Reset all
          </button>
        )}
      </div>
    </div>
  )
}
