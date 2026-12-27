"use client"

import type React from "react"
import { useState, useCallback, useMemo, useRef, useEffect } from "react"
import { Crop, Upload, Settings2, Circle, Download, ChevronDown, Trash2, LayoutGrid } from "lucide-react"
import { DEFAULT_GRAIN_SIZE, defaultLight, type Photo, type PhotoSettings, type LoadedLUT } from "@/lib/types"
import type { Preset } from "@/lib/presets"
import { parseXMPPreset } from "@/lib/xmp-parser"
import { parseLUT } from "@/lib/lut-parser"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ColorMixer, CurvesEditor } from "./color-tools"
import { StarButton } from "./star-button"
import { VignetteControls } from "./vignette-point"
import { OwnPresetTools, SavePresetButton, type OwnPresetActions } from "./own-preset-controls"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

interface LoadedXMPPreset {
  name: string
  settings: Partial<PhotoSettings>
}

interface MobileSettingsProps {
  photo: Photo | null
  photos: Photo[] // Added photos array for Export All
  onUpdateSettings: (id: string, settings: Partial<PhotoSettings>) => void
  onLoadLUT: (data: ImageData, name: string) => void
  loadedLuts: LoadedLUT[]
  loadedXMPPresets: LoadedXMPPreset[]
  onLoadXMPPreset: (preset: LoadedXMPPreset) => void
  onRemoveLUT: (index: number) => void
  onRemoveXMPPreset: (index: number) => void
  onApplyPresetToSelected?: (preset: Preset) => void
  onResetSettings?: (id: string) => void
  onExportCurrent?: () => void
  onExportAll?: () => void // Added Export All handler
  presets: Preset[]
  categories?: { id: string; name: string }[]
  ownPresets: OwnPresetActions
  favourites: ReadonlySet<string>
  onToggleFavourite: (id: string) => void
  showPresetGrid?: boolean
  onEffectsOpen?: (open: boolean) => void
  onTogglePresetGrid?: () => void
  onCrop?: () => void
  onAutoStrengthNow?: () => void
}

const FAVOURITES = "__favourites"

type MobileTab = "presets" | "adjust" | "effects"

function MobileSliderRow({
  label,
  value,
  onChange,
  min = -100,
  max = 100,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
}) {
  const percentage = ((value - min) / (max - min)) * 100
  const isCenter = min < 0 && max > 0
  const centerPercent = isCenter ? ((0 - min) / (max - min)) * 100 : 0
  const fillLeft = isCenter ? (value >= 0 ? centerPercent : percentage) : 0
  const fillWidth = isCenter ? Math.abs(percentage - centerPercent) : percentage

  return (
    <div className="px-4 py-2">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-xs text-foreground font-mono tabular-nums">{value > 0 ? `+${value}` : value}</span>
      </div>
      <div className="relative h-6 flex items-center">
        <div className="absolute inset-x-0 h-[3px] bg-[#4a4a4a] rounded-full" />
        <div
          className="absolute h-[3px] bg-[#a87c5a] rounded-full pointer-events-none"
          style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
        />
        <input
          type="range"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          min={min}
          max={max}
          className="slider-input absolute inset-0 w-full"
        />
      </div>
    </div>
  )
}

export function MobileSettings({
  photo,
  photos, // Added
  onUpdateSettings,
  onLoadLUT,
  loadedLuts,
  loadedXMPPresets,
  onLoadXMPPreset,
  onRemoveLUT,
  onRemoveXMPPreset,
  onApplyPresetToSelected,
  onResetSettings,
  onCrop,
  onExportCurrent,
  onExportAll, // Added
  presets,
  categories: categoriesProp = [{ id: 'all', name: 'All' }],
  ownPresets,
  favourites,
  onToggleFavourite,
  showPresetGrid = false,
  onEffectsOpen,
  onTogglePresetGrid,
  onAutoStrengthNow,
  }: MobileSettingsProps) {
  const [activeTab, setActiveTab] = useState<MobileTab>("presets")
  useEffect(() => onEffectsOpen?.(activeTab === "effects"), [activeTab, onEffectsOpen])
  const [selectedPresetCategory, setSelectedPresetCategory] = useState<string>("all")
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null)
  const [selectedLutIndex, setSelectedLutIndex] = useState<number | null>(null)
  const [selectedXmpIndex, setSelectedXmpIndex] = useState<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Presets can also be applied from the grid view: follow the photo's preset.
  const photoPresetId = photo?.settings.presetId ?? null
  useEffect(() => setSelectedPresetId(photoPresetId), [photoPresetId])

  const categories = useMemo(() => {
    if (!presets.some((p) => favourites.has(p.id))) return categoriesProp
    const [all, ...rest] = categoriesProp
    return [all, { id: FAVOURITES, name: "★" }, ...rest]
  }, [categoriesProp, presets, favourites])

  const filteredPresets = useMemo(() => {
    // "all" also covers a category that no longer exists (the last own preset was deleted).
    if (!categories.some((c) => c.id === selectedPresetCategory && c.id !== "all")) return presets
    if (selectedPresetCategory === FAVOURITES) return presets.filter((p) => favourites.has(p.id))
    return presets.filter((p) => p.category === selectedPresetCategory)
  }, [presets, selectedPresetCategory, categories, favourites])


  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files
      if (!files) return

      for (const file of Array.from(files)) {
        const ext = file.name.toLowerCase().split(".").pop()

        if (ext === "xmp") {
          try {
            onLoadXMPPreset(await parseXMPPreset(file))
          } catch (error) {
            console.error("Failed to parse XMP:", error)
          }
        } else if (ext === "cube" || ext === "3dl") {
          try {
            const lutResult = await parseLUT(file)
            onLoadLUT(lutResult.data, lutResult.name)
          } catch (error) {
            console.error("Failed to parse LUT:", error)
          }
        }
      }
      e.target.value = ""
    },
    [onLoadLUT, onLoadXMPPreset],
  )

  const handlePresetSelect = useCallback(
    (preset: Preset) => {
      if (!photo) return
      setSelectedPresetId(preset.id)
      setSelectedLutIndex(null)
      setSelectedXmpIndex(null)
      if (onApplyPresetToSelected) {
        onApplyPresetToSelected(preset)
      }
    },
    [photo, onApplyPresetToSelected],
  )

  const handleLutSelect = useCallback(
    (index: number) => {
      if (!photo) return
      const lut = loadedLuts[index]
      setSelectedLutIndex(index)
      setSelectedPresetId(null)
      setSelectedXmpIndex(null)
      onUpdateSettings(photo.id, {
        presetId: null,
        lutData: lut.data,
        lutName: lut.name,
        lutIntensity: 100,
      })
    },
    [photo, loadedLuts, onUpdateSettings],
  )

  const handleXmpSelect = useCallback(
    (index: number) => {
      if (!photo) return
      const xmp = loadedXMPPresets[index]
      setSelectedXmpIndex(index)
      setSelectedPresetId(null)
      setSelectedLutIndex(null)
      onUpdateSettings(photo.id, xmp.settings)
    },
    [photo, loadedXMPPresets, onUpdateSettings],
  )

  const updateSetting = useCallback(
    (key: keyof PhotoSettings, value: number) => {
      if (!photo) return
      onUpdateSettings(photo.id, { [key]: value })
    },
    [photo, onUpdateSettings],
  )

  const settings = photo?.settings
  const selectedPreset = presets.find((p) => p.id === selectedPresetId)

  return (
    <div className="h-full flex flex-col bg-sidebar border-t border-border">
      {/* Tab bar - fixed */}
      <div className="flex items-center justify-center gap-8 py-3 border-b border-border shrink-0">
        <button
          onClick={() => setActiveTab("presets")}
          className={cn(
            "p-2 rounded-lg transition-colors",
            activeTab === "presets" ? "bg-muted text-foreground" : "text-muted-foreground",
          )}
        >
          <Upload className="w-5 h-5" />
        </button>
        <button
          onClick={() => setActiveTab("adjust")}
          className={cn(
            "p-2 rounded-lg transition-colors",
            activeTab === "adjust" ? "bg-muted text-foreground" : "text-muted-foreground",
          )}
        >
          <Settings2 className="w-5 h-5" />
        </button>
        <button
          onClick={() => setActiveTab("effects")}
          className={cn(
            "p-2 rounded-lg transition-colors",
            activeTab === "effects" ? "bg-muted text-foreground" : "text-muted-foreground",
          )}
        >
          <Circle className="w-5 h-5" />
        </button>
        {onCrop && (
          <button
            onClick={onCrop}
            disabled={!photo}
            aria-label="Crop and straighten"
            className={cn(
              "p-2 rounded-lg transition-colors disabled:opacity-40",
              settings?.crop ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <Crop className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Content - scrollable */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {activeTab === "presets" && (
          <div className="py-2">
            {/* Preset categories - horizontal scroll */}
            <div className="flex items-center mb-3">
            <div className="overflow-x-auto scrollbar-hide flex-1">
              <div className="flex gap-1 px-3 min-w-max">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedPresetCategory(cat.id)}
                    className={cn(
                      "px-3 py-1.5 rounded text-xs font-medium transition-colors shrink-0",
                      selectedPresetCategory === cat.id
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>
            {onTogglePresetGrid && (
              <button
                onClick={onTogglePresetGrid}
                className={cn(
                  "mr-3 p-1.5 rounded shrink-0",
                  showPresetGrid ? "bg-foreground text-background" : "text-muted-foreground",
                )}
                title="Compare all presets on this photo"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            )}
            </div>

            {/* Presets - horizontal scroll */}
            <div className="overflow-x-auto scrollbar-hide mb-3">
              <div className="flex gap-2 px-3 min-w-max">
                {filteredPresets.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => handlePresetSelect(preset)}
                    className={cn(
                      "flex flex-col items-center gap-1 p-2 rounded-lg transition-colors shrink-0 min-w-[60px]",
                      selectedPresetId === preset.id ? "bg-muted ring-1 ring-foreground/30" : "hover:bg-muted/50",
                    )}
                  >
                    <span className="text-xs font-medium max-w-[120px] truncate">
                      {preset.own ? preset.title : preset.name}
                    </span>
                    {preset.curves && <div className="w-1.5 h-1.5 rounded-full bg-blue-400" />}
                  </button>
                ))}
              </div>
            </div>

            {photo && (
              <div className="px-3 mb-3 space-y-2">
                {selectedPreset && (
                  <div className="flex items-center gap-2">
                    <StarButton
                      on={favourites.has(selectedPreset.id)}
                      onToggle={() => onToggleFavourite(selectedPreset.id)}
                      className="-ml-1.5 p-2 text-muted-foreground"
                    />
                    {selectedPreset.own ? (
                      <OwnPresetTools
                        key={selectedPreset.id}
                        preset={selectedPreset}
                        actions={ownPresets}
                        className="flex-1 min-w-0"
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground truncate">
                        {selectedPreset.title || selectedPreset.name}
                      </span>
                    )}
                  </div>
                )}
                <SavePresetButton onSave={ownPresets.onSave} />
              </div>
            )}

            {/* LUT & XMP Files section */}
            <Collapsible defaultOpen className="border-t border-border">
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-3">
                <span className="text-xs text-muted-foreground uppercase tracking-wider">LUT & XMP Files</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="px-3 pb-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".cube,.CUBE,.3dl,.3DL,.xmp,.XMP"
                    multiple
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full mb-2 text-xs"
                  >
                    <Upload className="w-3 h-3 mr-1" />
                    Upload files
                  </Button>

                  {/* Loaded LUTs - horizontal scroll */}
                  {loadedLuts.length > 0 && (
                    <div className="overflow-x-auto scrollbar-hide mb-2">
                      <div className="flex gap-2 min-w-max py-1">
                        {loadedLuts.map((lut, index) => (
                          <div
                            key={index}
                            className={cn(
                              "flex items-center gap-1 px-2 py-1 rounded text-xs shrink-0 cursor-pointer",
                              selectedLutIndex === index
                                ? "bg-muted ring-1 ring-foreground/30"
                                : "bg-muted/50 hover:bg-muted",
                            )}
                          >
                            <span onClick={() => handleLutSelect(index)} className="truncate max-w-[100px]">
                              {lut.name}
                            </span>
                            <button onClick={() => onRemoveLUT(index)} className="p-0.5 hover:text-destructive">
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Loaded XMPs - horizontal scroll */}
                  {loadedXMPPresets.length > 0 && (
                    <div className="overflow-x-auto scrollbar-hide">
                      <div className="flex gap-2 min-w-max py-1">
                        {loadedXMPPresets.map((xmp, index) => (
                          <div
                            key={index}
                            className={cn(
                              "flex items-center gap-1 px-2 py-1 rounded text-xs shrink-0 cursor-pointer",
                              selectedXmpIndex === index
                                ? "bg-muted ring-1 ring-foreground/30"
                                : "bg-muted/50 hover:bg-muted",
                            )}
                          >
                            <span onClick={() => handleXmpSelect(index)} className="truncate max-w-[100px]">
                              {xmp.name}
                            </span>
                            <span className="text-[9px] px-1 py-0.5 bg-orange-600/80 rounded">XMP</span>
                            <button onClick={() => onRemoveXMPPreset(index)} className="p-0.5 hover:text-destructive">
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>
        )}

        {activeTab === "adjust" && photo && settings && (
          <div className="py-2">
            {settings.lutData && (
              <>
              <MobileSliderRow
                label={`Filter strength · ${settings.lutName ?? "LUT"}${settings.lutAuto ? " · Auto" : ""}`}
                value={settings.lutIntensity}
                onChange={(v) => photo && onUpdateSettings(photo.id, { lutIntensity: v, lutAuto: false })}
                min={0}
                max={100}
              />
              {onAutoStrengthNow && !settings.lutAuto && (
                <button onClick={onAutoStrengthNow} className="mx-4 mb-1 text-[11px] px-2 py-0.5 rounded bg-muted text-muted-foreground">
                  Auto strength
                </button>
              )}
              </>
            )}
            <Collapsible defaultOpen>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-4">
                <span className="text-sm font-medium">Light</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <MobileSliderRow
                  label="Exposure"
                  value={settings.exposure}
                  onChange={(v) => updateSetting("exposure", v)}
                />
                <MobileSliderRow
                  label="Contrast"
                  value={settings.contrast}
                  onChange={(v) => updateSetting("contrast", v)}
                />
                <MobileSliderRow
                  label="Highlights"
                  value={settings.highlights}
                  onChange={(v) => updateSetting("highlights", v)}
                />
                <MobileSliderRow
                  label="Shadows"
                  value={settings.shadows}
                  onChange={(v) => updateSetting("shadows", v)}
                />
                <MobileSliderRow label="Whites" value={settings.whites} onChange={(v) => updateSetting("whites", v)} />
                <MobileSliderRow label="Blacks" value={settings.blacks} onChange={(v) => updateSetting("blacks", v)} />
              </CollapsibleContent>
            </Collapsible>

            <Collapsible>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-4 border-t border-border">
                <span className="text-sm font-medium">Color</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <MobileSliderRow
                  label="Temperature"
                  value={settings.temperature}
                  onChange={(v) => updateSetting("temperature", v)}
                />
                <MobileSliderRow label="Tint" value={settings.tint} onChange={(v) => updateSetting("tint", v)} />
                <MobileSliderRow
                  label="Vibrance"
                  value={settings.vibrance}
                  onChange={(v) => updateSetting("vibrance", v)}
                />
                <MobileSliderRow
                  label="Saturation"
                  value={settings.saturation}
                  onChange={(v) => updateSetting("saturation", v)}
                />
              </CollapsibleContent>
            </Collapsible>

            <Collapsible>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-4 border-t border-border">
                <span className="text-sm font-medium">Curves</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="px-4 pb-3">
                  <CurvesEditor
                    key={photo.id}
                    value={settings.userCurves}
                    onChange={(userCurves) => onUpdateSettings(photo.id, { userCurves })}
                  />
                </div>
              </CollapsibleContent>
            </Collapsible>

            <Collapsible>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-4 border-t border-border">
                <span className="text-sm font-medium">Color mixer</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="px-3">
                  <ColorMixer
                    value={settings.userHsl}
                    onChange={(userHsl) => onUpdateSettings(photo.id, { userHsl })}
                    Row={MobileSliderRow}
                  />
                </div>
              </CollapsibleContent>
            </Collapsible>

            <Collapsible>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-4 border-t border-border">
                <span className="text-sm font-medium">Detail</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <MobileSliderRow
                  label="Clarity"
                  value={settings.clarity}
                  onChange={(v) => updateSetting("clarity", v)}
                />
                <MobileSliderRow
                  label="Sharpness"
                  value={settings.sharpen}
                  onChange={(v) => updateSetting("sharpen", v)}
                  min={0}
                />
              </CollapsibleContent>
            </Collapsible>
          </div>
        )}

        {activeTab === "effects" && settings && (
          <div className="py-2">
            <Collapsible defaultOpen>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-4">
                <span className="text-sm font-medium">Film</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <MobileSliderRow
                  label="Halation"
                  value={settings.halation ?? 0}
                  onChange={(v) => updateSetting("halation", v)}
                  min={0}
                />
                <MobileSliderRow
                  label="Film grain"
                  value={settings.filmGrain ?? 0}
                  onChange={(v) => updateSetting("filmGrain", v)}
                  min={0}
                />
                <MobileSliderRow
                  label="Grain size"
                  value={settings.filmGrainSize ?? DEFAULT_GRAIN_SIZE}
                  onChange={(v) => updateSetting("filmGrainSize", v)}
                  min={0}
                />
              </CollapsibleContent>
            </Collapsible>

            <Collapsible defaultOpen>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-4 border-t border-border">
                <span className="text-sm font-medium">Light</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <MobileSliderRow
                  label="Bloom"
                  value={settings.bloom ?? defaultLight.bloom}
                  onChange={(v) => updateSetting("bloom", v)}
                  min={0}
                />
                <MobileSliderRow
                  label="Streaks"
                  value={settings.streaks ?? defaultLight.streaks}
                  onChange={(v) => updateSetting("streaks", v)}
                  min={0}
                />
                <MobileSliderRow
                  label="Threshold"
                  value={settings.lightThreshold ?? defaultLight.lightThreshold}
                  onChange={(v) => updateSetting("lightThreshold", v)}
                  min={0}
                />
                <MobileSliderRow
                  label="Streak length"
                  value={settings.streakLength ?? defaultLight.streakLength}
                  onChange={(v) => updateSetting("streakLength", v)}
                  min={0}
                />
                <MobileSliderRow
                  label="Streak color"
                  value={settings.streakTemperature ?? defaultLight.streakTemperature}
                  onChange={(v) => updateSetting("streakTemperature", v)}
                />
              </CollapsibleContent>
            </Collapsible>

            <Collapsible defaultOpen>
              <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-4 border-t border-border">
                <span className="text-sm font-medium">Effects</span>
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <MobileSliderRow
                  label="Fade"
                  value={settings.fade}
                  onChange={(v) => updateSetting("fade", v)}
                  min={0}
                  max={100}
                />
                <MobileSliderRow
                  label="Grain"
                  value={settings.grain}
                  onChange={(v) => updateSetting("grain", v)}
                  min={0}
                  max={100}
                />
                <VignetteControls
                  settings={settings}
                  onChange={(changes) => photo && onUpdateSettings(photo.id, changes)}
                  Row={MobileSliderRow}
                  className="px-4"
                />
              </CollapsibleContent>
            </Collapsible>
          </div>
        )}
      </div>

      {/* Bottom actions - fixed */}
      <div className="flex items-center justify-between px-3 py-2 border-t border-border shrink-0 bg-sidebar">
        <Button variant="ghost" size="sm" onClick={() => photo && onResetSettings?.(photo.id)} className="text-xs h-8">
          Reset
        </Button>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onExportCurrent} className="text-xs h-8 bg-transparent">
            <Download className="w-3 h-3 mr-1" />
            Export
          </Button>
          {photos.length > 1 && (
            <Button size="sm" onClick={onExportAll} className="text-xs h-8">
              <Download className="w-3 h-3 mr-1" />
              All ({photos.length})
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
