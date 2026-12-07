"use client"

import { useState, useCallback, useEffect, useRef } from "react"
import { type Photo, type PhotoSettings, defaultSettings, defaultCurve, defaultHSL } from "@/lib/types"
import { loadLUTFromUrl } from "@/lib/lut-parser"
import type { Preset } from "@/lib/presets"
import { readExif } from "@/lib/exif"
import { computeAutoStrength } from "@/lib/render/renderer"

const AUTO_KEY = "colorama_auto_strength"

const THUMB_EDGE = 320

/** Small JPEG for the library strip, so the gallery never decodes full-size photos. */
async function makeThumbnail(file: File): Promise<string | null> {
  try {
    const full = await createImageBitmap(file)
    const scale = Math.min(1, THUMB_EDGE / Math.max(full.width, full.height))
    const w = Math.max(1, Math.round(full.width * scale))
    const h = Math.max(1, Math.round(full.height * scale))
    const canvas = document.createElement("canvas")
    canvas.width = w
    canvas.height = h
    canvas.getContext("2d")!.drawImage(full, 0, 0, w, h)
    full.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8))
    return blob ? URL.createObjectURL(blob) : null
  } catch {
    return null
  }
}

/**
 * Settings a preset applies: its LUT (if any) at the preset's strength plus
 * its own adjustments. Like a Lightroom preset, it replaces every tonal
 * setting, so switching presets never stacks the previous one's tweaks.
 */
export async function presetToSettings(preset: Preset): Promise<Partial<PhotoSettings>> {
  const lut = preset.lutPath ? await loadLUTFromUrl(preset.lutPath) : null
  const a = preset.adjustments
  return {
    presetId: preset.id,
    lutData: lut ? lut.data : null,
    lutName: lut ? preset.name : null,
    lutIntensity: preset.intensity ?? 100,
    lutMaxIntensity: preset.intensity ?? 100,
    lutAuto: false,
    lutAutoReason: undefined,
    exposure: a.exposure ?? 0,
    contrast: a.contrast ?? 0,
    highlights: a.highlights ?? 0,
    shadows: a.shadows ?? 0,
    whites: a.whites ?? 0,
    blacks: a.blacks ?? 0,
    temperature: a.temperature ?? 0,
    tint: a.tint ?? 0,
    saturation: a.saturation ?? 0,
    vibrance: a.vibrance ?? 0,
    clarity: a.clarity ?? 0,
    fade: a.fade ?? 0,
    grain: a.grain ?? 0,
    vignette: a.vignette ?? 0,
    curves: {
      rgb: preset.curves?.rgb ?? [...defaultCurve],
      red: preset.curves?.red ?? [...defaultCurve],
      green: preset.curves?.green ?? [...defaultCurve],
      blue: preset.curves?.blue ?? [...defaultCurve],
    },
    hsl: {
      red: preset.hsl?.red ?? { ...defaultHSL },
      orange: preset.hsl?.orange ?? { ...defaultHSL },
      yellow: preset.hsl?.yellow ?? { ...defaultHSL },
      green: preset.hsl?.green ?? { ...defaultHSL },
      aqua: preset.hsl?.aqua ?? { ...defaultHSL },
      blue: preset.hsl?.blue ?? { ...defaultHSL },
      purple: preset.hsl?.purple ?? { ...defaultHSL },
      magenta: preset.hsl?.magenta ?? { ...defaultHSL },
    },
    splitToning: {
      highlightHue: preset.splitToning?.highlightHue ?? 0,
      highlightSaturation: preset.splitToning?.highlightSaturation ?? 0,
      shadowHue: preset.splitToning?.shadowHue ?? 0,
      shadowSaturation: preset.splitToning?.shadowSaturation ?? 0,
      balance: preset.splitToning?.balance ?? 0,
    },
  }
}

/**
 * Picks the LUT strength for this particular photo (see auto-strength.ts):
 * the strongest value up to the preset's own that keeps brightness, colour
 * and clipping within limits. EXIF (scene brightness, ISO) tightens limits.
 */
export async function adaptStrength(
  photo: Pick<Photo, "id" | "file" | "exif">,
  settings: PhotoSettings,
): Promise<Partial<PhotoSettings>> {
  if (!settings.lutData) return {}
  const max = settings.lutMaxIntensity ?? 100
  const result = await computeAutoStrength(photo.id, photo.file, { ...settings, lutIntensity: max }, {
    ev100: photo.exif?.ev100,
    iso: photo.exif?.iso,
  })
  if (!result) return {}
  return { lutIntensity: result.strength, lutAuto: true, lutAutoReason: result.limitedBy }
}

export function usePhotoEditor() {
  const [photos, setPhotos] = useState<Photo[]>([])
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null)
  const photosRef = useRef(photos)
  photosRef.current = photos

  const selectedPhoto = photos.find((p) => p.id === selectedPhotoId) || null

  // Auto strength on by default; remembered per browser.
  const [autoStrength, setAutoStrengthState] = useState(true)
  useEffect(() => {
    try {
      if (localStorage.getItem(AUTO_KEY) === "0") setAutoStrengthState(false)
    } catch {}
  }, [])
  const setAutoStrength = useCallback((on: boolean) => {
    setAutoStrengthState(on)
    try {
      localStorage.setItem(AUTO_KEY, on ? "1" : "0")
    } catch {}
  }, [])
  const autoRef = useRef(autoStrength)
  autoRef.current = autoStrength

  // Release object URLs when the editor unmounts.
  useEffect(() => {
    return () => {
      for (const p of photosRef.current) {
        URL.revokeObjectURL(p.url)
        if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl)
      }
    }
  }, [])

  const addPhotos = useCallback((files: FileList | File[]) => {
    const images = Array.from(files).filter((f) => !f.type || f.type.startsWith("image/"))
    if (images.length === 0) return
    const newPhotos: Photo[] = images.map((file) => ({
      id: crypto.randomUUID(),
      file,
      url: URL.createObjectURL(file),
      name: file.name,
      settings: { ...defaultSettings },
    }))

    setPhotos((prev) => [...prev, ...newPhotos])
    setSelectedPhotoId((current) => current ?? newPhotos[0].id)

    // Thumbnails and EXIF one at a time, so a big batch doesn't decode everything at once.
    void (async () => {
      for (const photo of newPhotos) {
        const exif = await readExif(photo.file)
        if (exif) setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, exif } : p)))
        const thumbUrl = await makeThumbnail(photo.file)
        if (!thumbUrl) continue
        setPhotos((prev) => {
          if (!prev.some((p) => p.id === photo.id)) {
            // Photo was removed while its thumbnail was being made.
            URL.revokeObjectURL(thumbUrl)
            return prev
          }
          return prev.map((p) => (p.id === photo.id ? { ...p, thumbUrl } : p))
        })
      }
    })()
  }, [])

  const removePhoto = useCallback((id: string) => {
    setPhotos((prev) => {
      const removed = prev.find((p) => p.id === id)
      if (removed) {
        URL.revokeObjectURL(removed.url)
        if (removed.thumbUrl) URL.revokeObjectURL(removed.thumbUrl)
      }
      const updated = prev.filter((p) => p.id !== id)
      setSelectedPhotoId((current) => (current === id ? (updated[0]?.id ?? null) : current))
      return updated
    })
  }, [])

  const updatePhotoSettings = useCallback((id: string, settings: Partial<PhotoSettings>) => {
    setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, settings: { ...p.settings, ...settings } } : p)))
  }, [])

  const applyLUTToAll = useCallback(
    (lutData: ImageData, lutName: string, extendedSettings?: Partial<PhotoSettings>) => {
      setPhotos((prev) =>
        prev.map((p) => ({
          ...p,
          settings: { ...p.settings, lutData, lutName, ...(extendedSettings || {}) },
        })),
      )
    },
    [],
  )

  /** Preset settings for one photo, with auto strength when enabled. */
  const settingsFor = useCallback(async (photo: Photo, base: Partial<PhotoSettings>) => {
    if (!autoRef.current || !base.lutData) return base
    try {
      return { ...base, ...(await adaptStrength(photo, { ...photo.settings, ...base } as PhotoSettings)) }
    } catch (error) {
      console.error("Auto strength failed:", error)
      return base
    }
  }, [])

  const applyPresetToAll = useCallback(
    async (preset: Preset) => {
      try {
        const base = await presetToSettings(preset)
        // Batch: the look is the same, the strength adapts to every photo.
        for (const photo of photosRef.current) {
          updatePhotoSettings(photo.id, await settingsFor(photo, base))
        }
      } catch (error) {
        console.error("Failed to apply preset:", error)
      }
    },
    [settingsFor, updatePhotoSettings],
  )

  const applyPresetToSelected = useCallback(
    async (preset: Preset) => {
      const photo = photosRef.current.find((p) => p.id === selectedPhotoId)
      if (!photo) return
      try {
        updatePhotoSettings(photo.id, await settingsFor(photo, await presetToSettings(preset)))
      } catch (error) {
        console.error("Failed to apply preset:", error)
      }
    },
    [selectedPhotoId, settingsFor, updatePhotoSettings],
  )

  /** "Auto" button next to the strength slider. */
  const autoStrengthSelected = useCallback(async () => {
    const photo = photosRef.current.find((p) => p.id === selectedPhotoId)
    if (!photo?.settings.lutData) return
    try {
      updatePhotoSettings(photo.id, await adaptStrength(photo, photo.settings))
    } catch (error) {
      console.error("Auto strength failed:", error)
    }
  }, [selectedPhotoId, updatePhotoSettings])

  const resetSettings = useCallback(
    (id: string) => {
      updatePhotoSettings(id, { ...defaultSettings })
    },
    [updatePhotoSettings],
  )

  return {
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
  }
}
