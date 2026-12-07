"use client"

import { useCallback, useState } from "react"
import { usePhotoEditor } from "@/hooks/use-photo-editor"
import { PhotoGallery } from "./photo-gallery"
import { PhotoPreview } from "./photo-preview"
import { EditorPresetGrid } from "./editor-preset-grid"
import { SettingsPanel } from "./settings-panel"
import { MobileGallery } from "./mobile-gallery"
import { MobileSettings } from "./mobile-settings"
import { exportImage } from "@/lib/render/renderer"
import type { LoadedLUT, Photo, PhotoSettings } from "@/lib/types"
import { usePresets } from "@/hooks/use-presets"
import JSZip from "jszip"
import { useMediaQuery } from "@/hooks/use-media-query"

interface LoadedXMPPreset {
  name: string
  settings: Partial<PhotoSettings>
}

/** Exports are always JPEG, so give the file a matching extension. */
function exportName(photo: Photo) {
  return `edited_${photo.name.replace(/\.[^.]+$/, "")}.jpg`
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  // Revoking synchronously can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function PhotoEditor() {
  const {
    photos,
    selectedPhoto,
    selectedPhotoId,
    setSelectedPhotoId,
    addPhotos,
    removePhoto,
    updatePhotoSettings,
    applyLUTToAll,
    applyPresetToAll,
    applyPresetToSelected,
    autoStrengthSelected,
    autoStrength,
    setAutoStrength,
    resetSettings,
  } = usePhotoEditor()

  const [loadedLuts, setLoadedLuts] = useState<LoadedLUT[]>([])
  const [loadedXMPPresets, setLoadedXMPPresets] = useState<LoadedXMPPreset[]>([])
  const { presets, categories } = usePresets()

  const isMobile = useMediaQuery("(max-width: 768px)")
  const [showPresetGrid, setShowPresetGrid] = useState(false)
  const togglePresetGrid = useCallback(() => setShowPresetGrid((v) => !v), [])

  const presetGrid = (compact?: boolean) => (
    <EditorPresetGrid
      photo={selectedPhoto}
      presets={presets}
      onApply={applyPresetToSelected}
      onOriginal={() => selectedPhoto && resetSettings(selectedPhoto.id)}
      onClose={() => setShowPresetGrid(false)}
      compact={compact}
      autoStrength={autoStrength}
    />
  )

  const handleLoadLUT = useCallback((data: ImageData, name: string) => {
    const loadedLut: LoadedLUT = {
      data,
      name,
      curves: undefined,
      hsl: undefined,
      splitToning: undefined,
      adjustments: undefined,
    }
    setLoadedLuts((prev) => [...prev, loadedLut])
  }, [])

  const handleLoadXMPPreset = useCallback((preset: LoadedXMPPreset) => {
    setLoadedXMPPresets((prev) => [...prev, preset])
  }, [])

  const handleRemoveLUT = useCallback((index: number) => {
    setLoadedLuts((prev) => prev.filter((_, i) => i !== index))
  }, [])

  const handleRemoveXMPPreset = useCallback((index: number) => {
    setLoadedXMPPresets((prev) => prev.filter((_, i) => i !== index))
  }, [])

  const handleExportCurrent = useCallback(async () => {
    if (!selectedPhoto) return
    try {
      const blob = await exportImage(selectedPhoto.file, selectedPhoto.settings)
      downloadBlob(blob, exportName(selectedPhoto))
    } catch (error) {
      console.error("Export failed:", error)
    }
  }, [selectedPhoto])

  const handleExportAll = useCallback(async () => {
    if (photos.length === 0) return
    const zip = new JSZip()
    for (const photo of photos) {
      try {
        // Full-resolution render happens in the worker, one photo at a time.
        zip.file(exportName(photo), await exportImage(photo.file, photo.settings))
      } catch (error) {
        console.error(`Export failed for ${photo.name}:`, error)
      }
    }
    // JPEGs are already compressed — storing skips a slow, useless deflate pass.
    const content = await zip.generateAsync({ type: "blob", compression: "STORE" })
    downloadBlob(content, "edited_photos.zip")
  }, [photos])

  if (isMobile) {
    return (
      <div className="h-[100dvh] flex flex-col bg-background overflow-hidden">
        {/* Header - fixed */}
        <header className="h-10 flex items-center justify-between px-4 border-b border-border shrink-0 bg-sidebar">
          <span className="text-sm text-muted-foreground">untitled</span>
          <div className="w-6 h-6" />
        </header>

        <div className="h-[35vh] shrink-0 bg-background overflow-hidden flex flex-col">
          {showPresetGrid ? (
            presetGrid(true)
          ) : (
          <div className="w-full h-full flex items-center justify-center p-2">
            {selectedPhoto ? (
              <PhotoPreview photo={selectedPhoto} compact />
            ) : (
              <div className="text-muted-foreground text-sm">Select or add a photo</div>
            )}
          </div>
          )}
        </div>

        {/* Mobile Gallery - fixed height */}
        <div className="shrink-0">
          <MobileGallery
            photos={photos}
            selectedPhotoId={selectedPhotoId}
            onSelectPhoto={setSelectedPhotoId}
            onAddPhotos={addPhotos}
          />
        </div>

        {/* Mobile Settings Panel - takes remaining space with scroll */}
        <div className="flex-1 min-h-0 overflow-hidden">
          <MobileSettings
            photo={selectedPhoto}
            photos={photos}
            onUpdateSettings={updatePhotoSettings}
            onLoadLUT={handleLoadLUT}
            loadedLuts={loadedLuts}
            loadedXMPPresets={loadedXMPPresets}
            onLoadXMPPreset={handleLoadXMPPreset}
            onRemoveLUT={handleRemoveLUT}
            onRemoveXMPPreset={handleRemoveXMPPreset}
            onApplyPresetToSelected={applyPresetToSelected}
            onResetSettings={resetSettings}
            onExportCurrent={handleExportCurrent}
            onExportAll={handleExportAll}
            presets={presets}
            categories={categories}
            showPresetGrid={showPresetGrid}
            onTogglePresetGrid={togglePresetGrid}
            onAutoStrengthNow={autoStrengthSelected}
          />
        </div>
      </div>
    )
  }

  // Desktop layout
  return (
    <div className="h-screen flex overflow-hidden">
      <PhotoGallery
        photos={photos}
        selectedPhotoId={selectedPhotoId}
        onSelectPhoto={setSelectedPhotoId}
        onAddPhotos={addPhotos}
        onRemovePhoto={removePhoto}
      />

      {showPresetGrid ? presetGrid() : <PhotoPreview photo={selectedPhoto} />}

      <SettingsPanel
        photo={selectedPhoto}
        onUpdateSettings={updatePhotoSettings}
        onLoadLUT={handleLoadLUT}
        onLoadXMPPreset={handleLoadXMPPreset}
        loadedLuts={loadedLuts}
        loadedXMPPresets={loadedXMPPresets}
        onRemoveLUT={handleRemoveLUT}
        onRemoveXMPPreset={handleRemoveXMPPreset}
        onApplyToAll={applyLUTToAll}
        onApplyPresetToAll={applyPresetToAll}
        onApplyPresetToSelected={applyPresetToSelected}
        onResetSettings={resetSettings}
        onExportAll={handleExportAll}
        onExportCurrent={handleExportCurrent}
        presets={presets}
        categories={categories}
        showPresetGrid={showPresetGrid}
        onTogglePresetGrid={togglePresetGrid}
        autoStrength={autoStrength}
        onAutoStrengthChange={setAutoStrength}
        onAutoStrengthNow={autoStrengthSelected}
      />
    </div>
  )
}
