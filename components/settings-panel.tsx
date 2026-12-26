"use client"

import type React from "react"
import { Crop, Check, ChevronDown, Upload, X, Trash2, Circle, LayoutGrid, Rows3, SlidersHorizontal, Share } from "lucide-react"
import { useState, useCallback, useMemo, useEffect } from "react"
import type { Photo, PhotoSettings, LoadedLUT, HSLSettings, CurvePoint } from "@/lib/types"
import type { Preset } from "@/lib/presets"
import { parseXMPPreset } from "@/lib/xmp-parser"
import { parseLUT } from "@/lib/lut-parser"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { OWN_CATEGORY } from "@/lib/own-presets"
import { OwnPresetTools, SavePresetButton, type OwnPresetActions } from "./own-preset-controls"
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
  showPresetGrid?: boolean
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
}

function SliderRow({ label, value, onChange, min = -100, max = 100, step = 1 }: SliderRowProps) {
  const percentage = ((value - min) / (max - min)) * 100
  const isCenter = min < 0 && max > 0
  const centerPercent = isCenter ? ((0 - min) / (max - min)) * 100 : 0

  // Calculate fill position and width
  const fillLeft = isCenter ? (value >= 0 ? centerPercent : percentage) : 0
  const fillWidth = isCenter ? Math.abs(percentage - centerPercent) : percentage

  return (
    <div className="flex items-center gap-3 py-1.5">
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
          className="slider-input absolute inset-0 w-full"
        />
      </div>
      <span className="text-xs text-foreground w-8 text-right font-mono tabular-nums">
        {value > 0 ? `+${value}` : value}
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

function CurveEditor({
  curve,
  onChange,
  color = "white",
}: {
  curve: CurvePoint[]
  onChange: (curve: CurvePoint[]) => void
  color?: string
}) {
  const [dragging, setDragging] = useState<number | null>(null)

  const handleMouseDown = (index: number) => {
    setDragging(index)
  }

  const handleMouseUp = () => {
    setDragging(null)
  }

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragging === null || dragging === 0 || dragging === curve.length - 1) return

    const svg = e.currentTarget
    const rect = svg.getBoundingClientRect()
    const x = Math.max(0, Math.min(255, ((e.clientX - rect.left) / rect.width) * 255))
    const y = Math.max(0, Math.min(255, 255 - ((e.clientY - rect.top) / rect.height) * 255))

    const newCurve = [...curve]
    newCurve[dragging] = { x: Math.round(x), y: Math.round(y) }
    onChange(newCurve)
  }

  const pathData = curve
    .map((p, i) => `${i === 0 ? "M" : "L"} ${(p.x / 255) * 100} ${100 - (p.y / 255) * 100}`)
    .join(" ")

  return (
    <svg
      viewBox="0 0 100 100"
      className="w-full aspect-square bg-black/30 rounded border border-border cursor-crosshair"
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Grid */}
      <line x1="25" y1="0" x2="25" y2="100" stroke="currentColor" strokeOpacity="0.1" />
      <line x1="50" y1="0" x2="50" y2="100" stroke="currentColor" strokeOpacity="0.1" />
      <line x1="75" y1="0" x2="75" y2="100" stroke="currentColor" strokeOpacity="0.1" />
      <line x1="0" y1="25" x2="100" y2="25" stroke="currentColor" strokeOpacity="0.1" />
      <line x1="0" y1="50" x2="100" y2="50" stroke="currentColor" strokeOpacity="0.1" />
      <line x1="0" y1="75" x2="100" y2="75" stroke="currentColor" strokeOpacity="0.1" />

      {/* Diagonal reference */}
      <line x1="0" y1="100" x2="100" y2="0" stroke="currentColor" strokeOpacity="0.2" strokeDasharray="2 2" />

      {/* Curve */}
      <path d={pathData} fill="none" stroke={color} strokeWidth="1.5" />

      {/* Points */}
      {curve.map((p, i) => (
        <circle
          key={i}
          cx={(p.x / 255) * 100}
          cy={100 - (p.y / 255) * 100}
          r={i === dragging ? 4 : 3}
          fill={color}
          stroke="black"
          strokeWidth="1"
          className={cn("cursor-pointer", i === 0 || i === curve.length - 1 ? "opacity-50" : "")}
          onMouseDown={() => handleMouseDown(i)}
        />
      ))}
    </svg>
  )
}

const hslChannels = [
  { key: "red", label: "R", color: "#ef4444" },
  { key: "orange", label: "O", color: "#f97316" },
  { key: "yellow", label: "Y", color: "#eab308" },
  { key: "green", label: "G", color: "#22c55e" },
  { key: "aqua", label: "A", color: "#06b6d4" },
  { key: "blue", label: "B", color: "#3b82f6" },
  { key: "purple", label: "P", color: "#a855f7" },
  { key: "magenta", label: "M", color: "#ec4899" },
] as const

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
  onExportAll,
  onExportCurrent,
  onResetSettings,
  onCrop,
  showPresetGrid = false,
  onTogglePresetGrid,
  autoStrength = true,
  onAutoStrengthChange,
  onAutoStrengthNow,
}: SettingsPanelProps) {
  const [selectedLutIndex, setSelectedLutIndex] = useState<number | null>(null)
  const [selectedXMPIndex, setSelectedXMPIndex] = useState<number | null>(null)
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<"gallery" | "adjust" | "effects">("gallery")
  const [editingLutSettings, setEditingLutSettings] = useState(false)
  const [activeCurveChannel, setActiveCurveChannel] = useState<"rgb" | "red" | "green" | "blue">("rgb")
  const [activeHslChannel, setActiveHslChannel] = useState<keyof HSLSettings>("red")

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
      setEditingLutSettings(false)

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
      setEditingLutSettings(false)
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
              ownPresets={ownPresets}
              presets={presets}
              categories={categories}
              selectedId={selectedPresetId}
              settings={photo.settings}
              onSelect={handleSelectPreset}
              onChange={(s) => onUpdateSettings(photo.id, s)}
              onApplyToAll={onApplyPresetToAll}
              onAutoNow={onAutoStrengthNow}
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
            <Section title="Effects" defaultOpen={true}>
              <SliderRow label="Fade" value={photo.settings.fade} onChange={(v) => updateSetting("fade", v)} min={0} />
              <SliderRow
                label="Grain"
                value={photo.settings.grain}
                onChange={(v) => updateSetting("grain", v)}
                min={0}
              />
              <SliderRow
                label="Vignette"
                value={photo.settings.vignette}
                onChange={(v) => updateSetting("vignette", v)}
                min={0}
              />
            </Section>
          </div>
        )}
      </div>

      {/* Footer buttons - fixed, no shrink */}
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
          <button
            onClick={onExportCurrent}
            className="w-9 h-9 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50"
            title="Export"
            aria-label="Export"
          >
            <Share className="w-[18px] h-[18px]" />
          </button>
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
  settings: PhotoSettings
  onSelect: (preset: Preset) => void
  onChange: (settings: Partial<PhotoSettings>) => void
  onApplyToAll: (preset: Preset) => void
  onAutoNow?: () => void
  ownPresets: OwnPresetActions
}

function PresetList({
  presets,
  categories,
  selectedId,
  settings,
  onSelect,
  onChange,
  onApplyToAll,
  onAutoNow,
  ownPresets,
}: PresetListProps) {
  const groups = useMemo(() => {
    const order = categories.filter((c) => c.id !== "all")
    const byCat = new Map<string, Preset[]>()
    for (const p of presets) {
      const list = byCat.get(p.category) ?? []
      list.push(p)
      byCat.set(p.category, list)
    }
    const known = order.filter((c) => byCat.has(c.id)).map((c) => ({ ...c, items: byCat.get(c.id)! }))
    const rest = [...byCat.keys()]
      .filter((id) => !order.some((c) => c.id === id))
      .map((id) => ({ id, name: id, items: byCat.get(id)! }))
    return [...known, ...rest]
  }, [presets, categories])

  if (!presets.length) {
    return <p className="px-5 py-6 text-xs text-muted-foreground">No presets yet — add them in the admin.</p>
  }

  // The user's group has its own colour, so adding it leaves the others as they were.
  const colorOffset = groups.some((g) => g.id === OWN_CATEGORY) ? 1 : 0

  return (
    <div className="pl-5 pr-3">
      {groups.map((group, gi) => (
        <section key={group.id} className="pb-4">
          {groups.length > 1 && (
            <h3 className="text-[13px] font-semibold text-foreground pt-1 pb-2">{group.name}</h3>
          )}
          <ul className="space-y-1">
            {group.items.map((preset, i) => {
              const selected = preset.id === selectedId
              const color = preset.own ? "hsl(40 12% 82%)" : chipColor(gi - colorOffset, i)
              return (
                <li key={preset.id}>
                  <button
                    onClick={() => onSelect(preset)}
                    className="w-full flex items-center gap-3 py-1 text-left group"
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
                  {selected && (
                    <PresetControls
                      preset={preset}
                      settings={settings}
                      onChange={onChange}
                      onApplyToAll={() => onApplyToAll(preset)}
                      onAutoNow={onAutoNow}
                      ownPresets={ownPresets}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

function PresetControls({
  preset,
  settings,
  onChange,
  onApplyToAll,
  onAutoNow,
  ownPresets,
}: {
  preset: Preset
  settings: PhotoSettings
  onChange: (settings: Partial<PhotoSettings>) => void
  onApplyToAll: () => void
  onAutoNow?: () => void
  ownPresets: OwnPresetActions
}) {
  const hasLut = !!(preset.own ? preset.own.lutData : preset.lutPath)
  return (
    <div className="pt-1 pb-3">
      {hasLut && (
        <>
          <SliderRow
            label="Strength"
            value={Math.round(settings.lutIntensity)}
            onChange={(v) => onChange({ lutIntensity: v, lutAuto: false })}
            min={0}
          />
          <div className="flex items-center gap-2 -mt-1 mb-1 pl-[92px]">
            <span className="flex-1 text-[11px] text-muted-foreground truncate">
              {settings.lutAuto ? `Auto · ${autoReasonText(settings.lutAutoReason)}` : "Manual"}
            </span>
            {onAutoNow && !settings.lutAuto && (
              <button onClick={onAutoNow} className="text-[11px] text-muted-foreground hover:text-foreground">
                Auto
              </button>
            )}
          </div>
        </>
      )}
      <SliderRow label="Contrast" value={settings.contrast} onChange={(v) => onChange({ contrast: v })} />
      <SliderRow label="Color" value={settings.saturation} onChange={(v) => onChange({ saturation: v })} />
      <SliderRow label="Warmth" value={settings.temperature} onChange={(v) => onChange({ temperature: v })} />
      <button
        onClick={onApplyToAll}
        className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
      >
        <Check className="w-3 h-3" />
        Apply to all photos
      </button>
      {preset.own && <OwnPresetTools preset={preset} actions={ownPresets} className="mt-1" />}
    </div>
  )
}
