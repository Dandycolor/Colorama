"use client"

import { useState, useCallback } from "react"
import { type Photo, type PhotoSettings, defaultSettings, defaultCurve, defaultHSL } from "@/lib/types"
import { parseCubeLUT } from "@/lib/lut-parser"
import type { Preset } from "@/lib/presets"

export function usePhotoEditor() {
  const [photos, setPhotos] = useState<Photo[]>([])
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null)
  const [globalLut, setGlobalLut] = useState<{ data: ImageData; name: string } | null>(null)

  const selectedPhoto = photos.find((p) => p.id === selectedPhotoId) || null

  const addPhotos = useCallback(
    (files: FileList | File[]) => {
      const newPhotos: Photo[] = Array.from(files).map((file) => ({
        id: crypto.randomUUID(),
        file,
        url: URL.createObjectURL(file),
        name: file.name,
        settings: { ...defaultSettings },
      }))

      setPhotos((prev) => [...prev, ...newPhotos])

      if (!selectedPhotoId && newPhotos.length > 0) {
        setSelectedPhotoId(newPhotos[0].id)
      }
    },
    [selectedPhotoId],
  )

  const removePhoto = useCallback(
    (id: string) => {
      setPhotos((prev) => {
        const updated = prev.filter((p) => p.id !== id)
        if (selectedPhotoId === id && updated.length > 0) {
          setSelectedPhotoId(updated[0].id)
        } else if (updated.length === 0) {
          setSelectedPhotoId(null)
        }
        return updated
      })
    },
    [selectedPhotoId],
  )

  const updatePhotoSettings = useCallback((id: string, settings: Partial<PhotoSettings>) => {
    setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, settings: { ...p.settings, ...settings } } : p)))
  }, [])

  const loadLUT = useCallback(async (file: File) => {
    try {
      const lut = await parseCubeLUT(file)
      setGlobalLut(lut)
      return lut
    } catch (error) {
      console.error("Failed to parse LUT:", error)
      return null
    }
  }, [])

  const applyLUTToSelected = useCallback(
    (lutData: ImageData, lutName: string) => {
      if (selectedPhotoId) {
        updatePhotoSettings(selectedPhotoId, { lutData, lutName })
      }
    },
    [selectedPhotoId, updatePhotoSettings],
  )

  const applyLUTToAll = useCallback(
    (lutData: ImageData, lutName: string, extendedSettings?: Partial<PhotoSettings>) => {
      setPhotos((prev) =>
        prev.map((p) => ({
          ...p,
          settings: {
            ...p.settings,
            lutData,
            lutName,
            // Apply extended settings if provided
            ...(extendedSettings || {}),
          },
        })),
      )
    },
    [],
  )

  const applyPresetToAll = useCallback((preset: Preset) => {
    setPhotos((prev) =>
      prev.map((p) => ({
        ...p,
        settings: {
          ...p.settings,
          lutData: null,
          lutName: null,
          exposure: preset.adjustments.exposure ?? 0,
          contrast: preset.adjustments.contrast ?? 0,
          highlights: preset.adjustments.highlights ?? 0,
          shadows: preset.adjustments.shadows ?? 0,
          whites: preset.adjustments.whites ?? 0,
          blacks: preset.adjustments.blacks ?? 0,
          temperature: preset.adjustments.temperature ?? 0,
          tint: preset.adjustments.tint ?? 0,
          saturation: preset.adjustments.saturation ?? 0,
          vibrance: preset.adjustments.vibrance ?? 0,
          clarity: preset.adjustments.clarity ?? 0,
          fade: preset.adjustments.fade ?? 0,
          grain: preset.adjustments.grain ?? 0,
          vignette: preset.adjustments.vignette ?? 0,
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
        },
      })),
    )
  }, [])

  const applyPresetToSelected = useCallback(
    (preset: Preset) => {
      if (!selectedPhotoId) return

      updatePhotoSettings(selectedPhotoId, {
        lutData: null,
        lutName: null,
        exposure: preset.adjustments.exposure ?? 0,
        contrast: preset.adjustments.contrast ?? 0,
        highlights: preset.adjustments.highlights ?? 0,
        shadows: preset.adjustments.shadows ?? 0,
        whites: preset.adjustments.whites ?? 0,
        blacks: preset.adjustments.blacks ?? 0,
        temperature: preset.adjustments.temperature ?? 0,
        tint: preset.adjustments.tint ?? 0,
        saturation: preset.adjustments.saturation ?? 0,
        vibrance: preset.adjustments.vibrance ?? 0,
        clarity: preset.adjustments.clarity ?? 0,
        fade: preset.adjustments.fade ?? 0,
        grain: preset.adjustments.grain ?? 0,
        vignette: preset.adjustments.vignette ?? 0,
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
      })
    },
    [selectedPhotoId, updatePhotoSettings],
  )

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
    globalLut,
    setSelectedPhotoId,
    addPhotos,
    removePhoto,
    updatePhotoSettings,
    loadLUT,
    applyLUTToSelected,
    applyLUTToAll,
    applyPresetToAll,
    applyPresetToSelected,
    resetSettings,
  }
}
