"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Redo2, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { isTextField } from "@/lib/utils"
import { usePhotoEditor } from "@/hooks/use-photo-editor"
import { PhotoGallery } from "./photo-gallery"
import { PhotoPreview } from "./photo-preview"
import { CropEditor } from "./crop-editor"
import { EditorPresetGrid } from "./editor-preset-grid"
import { SettingsPanel } from "./settings-panel"
import { MobileGallery } from "./mobile-gallery"
import { MobileSettings } from "./mobile-settings"
import { exportImage } from "@/lib/render/renderer"
import type { LoadedLUT, Photo, PhotoSettings } from "@/lib/types"
import { usePresets } from "@/hooks/use-presets"
import { useOwnPresets } from "@/hooks/use-own-presets"
import { OWN_CATEGORY } from "@/lib/own-presets"
import type { OwnPresetActions } from "./own-preset-controls"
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
    removeAllPhotos,
    saveFailed,
    undo,
    redo,
    canUndo,
    canRedo,
    updatePhotoSettings,
    applyLUTToAll,
    applyPresetToAll,
    applyPresetToSelected,
    autoStrengthSelected,
    autoStrength,
    setAutoStrength,
    resetSettings,
    resetLook,
    linkPreset,
    copiedFrom,
    copyEdits,
    pasteEditsToSelected,
    pasteEditsToAll,
  } = usePhotoEditor()

  const [loadedLuts, setLoadedLuts] = useState<LoadedLUT[]>([])
  const [loadedXMPPresets, setLoadedXMPPresets] = useState<LoadedXMPPreset[]>([])
  const { presets: sharedPresets, categories: sharedCategories } = usePresets()
  const own = useOwnPresets()
  const presets = useMemo(() => [...own.presets, ...sharedPresets], [own.presets, sharedPresets])
  const categories = useMemo(() => {
    if (!own.presets.length) return sharedCategories
    const [all, ...rest] = sharedCategories
    return [all, { id: OWN_CATEGORY, name: "Yours" }, ...rest]
  }, [own.presets.length, sharedCategories])
  const ownActions: OwnPresetActions = {
    onSave: async (name) => {
      if (!selectedPhoto) return
      const id = await own.create(name, selectedPhoto.settings)
      if (id) linkPreset(selectedPhoto.id, id)
    },
    onRename: own.rename,
    onUpdate: async (id) => !!selectedPhoto && own.update(id, selectedPhoto.settings),
    onDelete: own.remove,
  }

  const isMobile = useMediaQuery("(max-width: 768px)")
  const [showPresetGrid, setShowPresetGrid] = useState(false)
  const togglePresetGrid = useCallback(() => setShowPresetGrid((v) => !v), [])

  const [cropOpen, setCropOpen] = useState(false)
  const openCrop = useCallback(() => setCropOpen(true), [])
  const cropping = cropOpen && !!selectedPhoto

  useEffect(() => {
    // Crop mode has its own Cancel; undoing underneath it would be invisible.
    if (cropping) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextField(e.target)) return
      // On non-Latin layouts `key` is a local letter, so fall back to the physical key.
      const key = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.replace("Key", "").toLowerCase()
      if (key === "z") (e.shiftKey ? redo : undo)()
      else if (key === "y" && !e.shiftKey) redo()
      // Selected text on the page keeps its normal copy.
      else if (key === "c" && !e.shiftKey && selectedPhotoId && !window.getSelection()?.toString()) copyEdits()
      else if (key === "v" && copiedFrom !== null) (e.shiftKey ? pasteEditsToAll : pasteEditsToSelected)()
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [undo, redo, cropping, selectedPhotoId, copiedFrom, copyEdits, pasteEditsToSelected, pasteEditsToAll])

  const copyProps = {
    copiedFrom,
    hasSelection: !!selectedPhoto,
    photoCount: photos.length,
    onCopy: copyEdits,
    onPaste: pasteEditsToSelected,
    onPasteAll: pasteEditsToAll,
  }

  const cropEditor = cropping && (
    <CropEditor
      key={selectedPhoto.id}
      photo={selectedPhoto}
      onApply={(crop) => {
        updatePhotoSettings(selectedPhoto.id, { crop })
        setCropOpen(false)
      }}
      onCancel={() => setCropOpen(false)}
    />
  )

  const historyButtons = (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 w-7 p-0"
        onClick={undo}
        disabled={!canUndo}
        title="Undo (Ctrl+Z)"
        aria-label="Undo"
      >
        <Undo2 className="h-4 w-4" />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 w-7 p-0"
        onClick={redo}
        disabled={!canRedo}
        title="Redo (Ctrl+Shift+Z)"
        aria-label="Redo"
      >
        <Redo2 className="h-4 w-4" />
      </Button>
    </>
  )

  const clearLibrary = useCallback(() => {
    if (window.confirm("Remove all photos and their edits from this browser? Your original files are not touched.")) {
      removeAllPhotos()
    }
  }, [removeAllPhotos])

  const presetGrid = (compact?: boolean) => (
    <EditorPresetGrid
      photo={selectedPhoto}
      presets={presets}
      onApply={applyPresetToSelected}
      onOriginal={() => selectedPhoto && resetLook(selectedPhoto.id)}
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
      <>
      {cropEditor}
      <div className="h-[100dvh] flex flex-col bg-background overflow-hidden" inert={cropping}>
        {/* Header - fixed */}
        <header className="h-10 flex items-center justify-between px-4 border-b border-border shrink-0 bg-sidebar">
          <span className="text-sm text-muted-foreground">untitled</span>
          <div className="flex items-center gap-1">{historyButtons}</div>
        </header>

        <div className="h-[35vh] shrink-0 bg-background overflow-hidden flex flex-col">
          {showPresetGrid ? (
            presetGrid(true)
          ) : (
          <div className="w-full h-full flex items-center justify-center p-2">
            {/* The renderer holds one photo at a time: crop mode takes it over. */}
            {cropping ? null : selectedPhoto ? (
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
            onRemovePhoto={removePhoto}
            onClear={clearLibrary}
            saveFailed={saveFailed}
            copyEdits={copyProps}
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
            ownPresets={ownActions}
            showPresetGrid={showPresetGrid}
            onTogglePresetGrid={togglePresetGrid}
        onCrop={openCrop}
            onAutoStrengthNow={autoStrengthSelected}
          />
        </div>
      </div>
      </>
    )
  }

  // Desktop layout
  return (
    <>
    {cropEditor}
    <div className="h-screen flex overflow-hidden" inert={cropping}>
      <PhotoGallery
        photos={photos}
        selectedPhotoId={selectedPhotoId}
        onSelectPhoto={setSelectedPhotoId}
        onAddPhotos={addPhotos}
        onRemovePhoto={removePhoto}
        onClear={clearLibrary}
        saveFailed={saveFailed}
        copyEdits={copyProps}
      />

      {showPresetGrid ? (
        presetGrid()
      ) : cropping ? (
        <div className="flex-1" />
      ) : (
        <PhotoPreview photo={selectedPhoto} actions={historyButtons} />
      )}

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
        ownPresets={ownActions}
        showPresetGrid={showPresetGrid}
        onTogglePresetGrid={togglePresetGrid}
        onCrop={openCrop}
        autoStrength={autoStrength}
        onAutoStrengthChange={setAutoStrength}
        onAutoStrengthNow={autoStrengthSelected}
      />
    </div>
    </>
  )
}
