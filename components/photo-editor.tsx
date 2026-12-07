"use client"

import { useCallback, useState } from "react"
import { usePhotoEditor } from "@/hooks/use-photo-editor"
import { PhotoGallery } from "./photo-gallery"
import { PhotoPreview } from "./photo-preview"
import { SettingsPanel } from "./settings-panel"
import { MobileGallery } from "./mobile-gallery"
import { MobileSettings } from "./mobile-settings"
import { processImage } from "@/lib/image-processor"
import type { LoadedLUT, PhotoSettings } from "@/lib/types"
import { usePresets } from "@/hooks/use-presets"
import JSZip from "jszip"
import { useMediaQuery } from "@/hooks/use-media-query"

interface LoadedXMPPreset {
  name: string
  settings: Partial<PhotoSettings>
}

export function PhotoEditor() {
  const {
    photos,
    selectedPhoto,
    selectedPhotoId,
    globalLut,
    setSelectedPhotoId,
    addPhotos,
    removePhoto,
    updatePhotoSettings,
    loadLUT,
    applyLUTToAll,
    applyPresetToAll,
    applyPresetToSelected,
    resetSettings,
  } = usePhotoEditor()

  const [loadedLuts, setLoadedLuts] = useState<LoadedLUT[]>([])
  const [loadedXMPPresets, setLoadedXMPPresets] = useState<LoadedXMPPreset[]>([])
  const { presets, categories } = usePresets()

  const isMobile = useMediaQuery("(max-width: 768px)")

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

  const exportPhoto = useCallback(async (photo: typeof selectedPhoto) => {
    if (!photo) return null

    const processedUrl = await processImage(photo.url, photo.settings)

    const response = await fetch(processedUrl)
    const blob = await response.blob()

    return { blob, name: photo.name }
  }, [])

  const handleExportCurrent = useCallback(async () => {
    if (!selectedPhoto) return

    const result = await exportPhoto(selectedPhoto)
    if (!result) return

    const url = URL.createObjectURL(result.blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `edited_${result.name}`
    a.click()
    URL.revokeObjectURL(url)
  }, [selectedPhoto, exportPhoto])

  const handleExportAll = useCallback(async () => {
    if (photos.length === 0) return

    const zip = new JSZip()

    for (const photo of photos) {
      const result = await exportPhoto(photo)
      if (result) {
        zip.file(`edited_${result.name}`, result.blob)
      }
    }

    const content = await zip.generateAsync({ type: "blob" })
    const url = URL.createObjectURL(content)
    const a = document.createElement("a")
    a.href = url
    a.download = "edited_photos.zip"
    a.click()
    URL.revokeObjectURL(url)
  }, [photos, exportPhoto])

  if (isMobile) {
    return (
      <div className="h-[100dvh] flex flex-col bg-background overflow-hidden">
        {/* Header - fixed */}
        <header className="h-10 flex items-center justify-between px-4 border-b border-border shrink-0 bg-sidebar">
          <span className="text-sm text-muted-foreground">untitled</span>
          <div className="w-6 h-6" />
        </header>

        <div className="h-[35vh] shrink-0 bg-background overflow-hidden">
          <div className="w-full h-full flex items-center justify-center p-2">
            {selectedPhoto ? (
              <PhotoPreview photo={selectedPhoto} compact />
            ) : (
              <div className="text-muted-foreground text-sm">Select or add a photo</div>
            )}
          </div>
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

      <PhotoPreview photo={selectedPhoto} />

      <SettingsPanel
        photo={selectedPhoto}
        globalLut={globalLut}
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
      />
    </div>
  )
}
