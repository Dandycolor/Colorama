"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Redo2, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { isTextField } from "@/lib/utils"
import { usePhotoEditor } from "@/hooks/use-photo-editor"
import { PhotoGallery, type MarkMode } from "./photo-gallery"
import { PhotoPreview } from "./photo-preview"
import { CropEditor } from "./crop-editor"
import { EditorPresetGrid } from "./editor-preset-grid"
import { SettingsPanel } from "./settings-panel"
import { MobileGallery } from "./mobile-gallery"
import { MobileSettings } from "./mobile-settings"
import { exportImage } from "@/lib/render/renderer"
import { vignetteAfterCrop } from "@/lib/render/vignette"
import type { LoadedLUT, Photo, PhotoSettings } from "@/lib/types"
import { usePresets } from "@/hooks/use-presets"
import { useFavourites } from "@/hooks/use-favourites"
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
    pasteEdits,
  } = usePhotoEditor()

  const [loadedLuts, setLoadedLuts] = useState<LoadedLUT[]>([])
  const [loadedXMPPresets, setLoadedXMPPresets] = useState<LoadedXMPPreset[]>([])
  const { presets: sharedPresets, categories: sharedCategories } = usePresets()
  const own = useOwnPresets()
  const { ids: favourites, toggle: toggleFavourite } = useFavourites()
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
    onDelete: (id) => {
      void own.remove(id)
      toggleFavourite(id, false)
    },
  }

  const isMobile = useMediaQuery("(max-width: 768px)")
  const [showPresetGrid, setShowPresetGrid] = useState(false)
  const togglePresetGrid = useCallback(() => setShowPresetGrid((v) => !v), [])

  // Photos picked together (Ctrl / Shift + click, "Select" on phones) for pasting edits.
  const [picked, setPicked] = useState<string[]>([])
  const marked = useMemo(() => picked.filter((id) => photos.some((p) => p.id === id)), [picked, photos])
  const selectPhoto = useCallback(
    (id: string) => {
      setPicked([])
      setSelectedPhotoId(id)
    },
    [setSelectedPhotoId],
  )
  /**
   * "toggle" adds or removes just this photo (check marks). "add" is Ctrl+click,
   * which also takes in the current photo; "range" is Shift+click, everything
   * from the current photo to this one.
   */
  const markPhoto = useCallback(
    (id: string, mode: MarkMode) => {
      const order = photos.map((p) => p.id)
      const current = selectedPhotoId ? order.indexOf(selectedPhotoId) : -1
      const base = mode === "toggle" || marked.length || current < 0 ? marked : [order[current]]
      if (mode === "range" && current >= 0) {
        const to = order.indexOf(id)
        setPicked([...new Set([...base, ...order.slice(Math.min(current, to), Math.max(current, to) + 1)])])
      } else {
        setPicked(base.includes(id) ? base.filter((m) => m !== id) : [...base, id])
      }
    },
    [photos, selectedPhotoId, marked],
  )
  const clearMarks = useCallback(() => setPicked([]), [])
  const pasteHere = useCallback(() => {
    void pasteEdits(marked.length ? marked : selectedPhotoId ? [selectedPhotoId] : [])
    setPicked([])
  }, [pasteEdits, marked, selectedPhotoId])
  const pasteToAll = useCallback(() => {
    void pasteEdits(photos.map((p) => p.id))
    setPicked([])
  }, [pasteEdits, photos])

  // The vignette point can be dragged on the preview while its settings are open.
  const [effectsOpen, setEffectsOpen] = useState(false)
  const editVignette = useCallback(
    (changes: Partial<PhotoSettings>) => {
      if (selectedPhotoId) updatePhotoSettings(selectedPhotoId, changes)
    },
    [selectedPhotoId, updatePhotoSettings],
  )
  const onVignetteChange = effectsOpen ? editVignette : undefined

  const [cropOpen, setCropOpen] = useState(false)
  const openCrop = useCallback(() => setCropOpen(true), [])
  const cropping = cropOpen && !!selectedPhoto

  useEffect(() => {
    // Crop mode has its own Cancel; undoing underneath it would be invisible.
    if (cropping) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isTextField(e.target)) setPicked([])
      // Left / right step through the library, unless a slider or menu has the focus.
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)) {
        if (e.defaultPrevented || (e.target instanceof Element && e.target.closest("input, textarea, select, [role]"))) return
        const at = photos.findIndex((p) => p.id === selectedPhotoId)
        const next = at < 0 ? undefined : photos[at + (e.key === "ArrowLeft" ? -1 : 1)]
        if (!next) return
        selectPhoto(next.id)
        e.preventDefault()
        return
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextField(e.target)) return
      // On non-Latin layouts `key` is a local letter, so fall back to the physical key.
      const key = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.replace("Key", "").toLowerCase()
      if (key === "z") (e.shiftKey ? redo : undo)()
      else if (key === "y" && !e.shiftKey) redo()
      // Selected text on the page keeps its normal copy.
      else if (key === "c" && !e.shiftKey && selectedPhotoId && !window.getSelection()?.toString()) copyEdits()
      else if (key === "v" && copiedFrom !== null) (e.shiftKey ? pasteToAll : pasteHere)()
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [undo, redo, cropping, photos, selectPhoto, selectedPhotoId, copiedFrom, copyEdits, pasteHere, pasteToAll])

  const copyProps = {
    copiedFrom,
    hasSelection: !!selectedPhoto,
    photoCount: photos.length,
    markedCount: marked.length,
    onCopy: copyEdits,
    onPaste: pasteHere,
    onPasteAll: pasteToAll,
  }

  const cropEditor = cropping && (
    <CropEditor
      key={selectedPhoto.id}
      photo={selectedPhoto}
      onApply={(crop, raw) => {
        updatePhotoSettings(selectedPhoto.id, { crop, ...vignetteAfterCrop(selectedPhoto.settings, raw, crop) })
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
      categories={categories}
      favourites={favourites}
      onToggleFavourite={toggleFavourite}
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
              <PhotoPreview photo={selectedPhoto} compact onVignetteChange={onVignetteChange} />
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
            onSelectPhoto={selectPhoto}
            marked={marked}
            onMarkPhoto={markPhoto}
            onClearMarks={clearMarks}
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
            favourites={favourites}
            onToggleFavourite={toggleFavourite}
            showPresetGrid={showPresetGrid}
            onEffectsOpen={setEffectsOpen}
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
      <div
        className="relative flex-1 min-w-0 flex flex-col"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          if (e.dataTransfer.files.length > 0) addPhotos(e.dataTransfer.files)
        }}
      >
        {showPresetGrid ? (
          presetGrid()
        ) : cropping ? (
          <div className="flex-1" />
        ) : (
          <PhotoPreview photo={selectedPhoto} actions={historyButtons} onVignetteChange={onVignetteChange} />
        )}

        <PhotoGallery
          photos={photos}
          selectedPhotoId={selectedPhotoId}
          onSelectPhoto={selectPhoto}
          marked={marked}
          onMarkPhoto={markPhoto}
          onAddPhotos={addPhotos}
          onRemovePhoto={removePhoto}
          onClear={clearLibrary}
          saveFailed={saveFailed}
          copyEdits={copyProps}
          floating={!showPresetGrid}
        />
      </div>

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
        favourites={favourites}
        onToggleFavourite={toggleFavourite}
        showPresetGrid={showPresetGrid}
        onEffectsOpen={setEffectsOpen}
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
