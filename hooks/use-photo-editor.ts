"use client"

import { useState, useCallback, useEffect, useRef } from "react"
import { type Photo, type PhotoSettings, defaultSettings } from "@/lib/types"
import { presetSettings } from "@/lib/preset-settings"
import { loadLUTFromUrl } from "@/lib/lut-parser"
import type { Preset } from "@/lib/presets"
import { readExif } from "@/lib/exif"
import { computeAutoStrength } from "@/lib/render/renderer"
import { deletePhotos, restoreSession, saveEdits, saveExtras, savePhoto } from "@/lib/session-store"

const AUTO_KEY = "colorama_auto_strength"
const SELECTED_KEY = "colorama_selected_photo"

const HISTORY_LIMIT = 100
/** Changes to the same slider closer together than this are one undo step. */
const COALESCE_MS = 1000
const SAVE_DELAY_MS = 400

interface HistoryEntry {
  /** Same key = same gesture (slider drag) or same batch. */
  key: string
  time: number
  changes: Map<string, { before: PhotoSettings; after: PhotoSettings }>
}

const THUMB_EDGE = 320

/** Small JPEG for the library strip, so the gallery never decodes full-size photos. */
async function makeThumbnail(file: File): Promise<Blob | null> {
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
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8))
  } catch {
    return null
  }
}

/** Settings a preset applies, with its LUT downloaded (cached per session). */
export async function presetToSettings(preset: Preset): Promise<Partial<PhotoSettings>> {
  if (preset.own) {
    const { crop: _, ...look } = preset.own
    return { ...look, lutAuto: false, lutAutoReason: undefined }
  }
  const lut = preset.lutPath ? await loadLUTFromUrl(preset.lutPath) : null
  return presetSettings(preset, lut ? lut.data : null)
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

/**
 * Settings holding only the LUT. Measuring with these keeps manual changes out
 * of auto strength, which would otherwise work against them.
 */
function bareLut(s: Partial<PhotoSettings>): PhotoSettings {
  return {
    ...defaultSettings,
    lutData: s.lutData ?? null,
    lutName: s.lutName ?? null,
    lutMaxIntensity: s.lutMaxIntensity,
  }
}

/** Everything a preset sets on this photo, with auto strength when enabled. */
export async function presetSettingsFor(
  photo: Pick<Photo, "id" | "file" | "exif">,
  preset: Preset,
  auto: boolean,
): Promise<Partial<PhotoSettings>> {
  const base = await presetToSettings(preset)
  if (!auto || !base.lutData) return base
  try {
    return { ...base, ...(await adaptStrength(photo, preset.own ? bareLut(base) : { ...defaultSettings, ...base })) }
  } catch (error) {
    console.error("Auto strength failed:", error)
    return base
  }
}

export function usePhotoEditor() {
  const [photos, setPhotos] = useState<Photo[]>([])
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null)
  // Always the newest list, also between renders: every change goes through mutate().
  const photosRef = useRef(photos)
  const mutate = useCallback((change: (prev: Photo[]) => Photo[]) => {
    photosRef.current = change(photosRef.current)
    setPhotos(photosRef.current)
  }, [])

  const selectedRef = useRef(selectedPhotoId)
  selectedRef.current = selectedPhotoId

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

  // ---- Autosave ----------------------------------------------------------

  const [saveFailed, setSaveFailed] = useState(false)
  const restoredRef = useRef(false)
  // Settings object last written for each photo.
  const savedRef = useRef(new Map<string, PhotoSettings>())

  // Photos whose file could not be stored (their sort order, for retrying).
  const unsavedRef = useRef(new Map<string, number>())

  const track = useCallback((job: Promise<unknown>) => {
    job.then(
      // A later small write may succeed while a photo is still missing.
      () => setSaveFailed(unsavedRef.current.size > 0),
      (error) => {
        console.error("Autosave failed:", error)
        setSaveFailed(true)
      },
    )
  }, [])

  const storePhoto = useCallback(
    (photo: Photo, order: number) => {
      track(
        savePhoto(photo, order).then(
          () => void unsavedRef.current.delete(photo.id),
          (error) => {
            if (photosRef.current.some((p) => p.id === photo.id)) unsavedRef.current.set(photo.id, order)
            throw error
          },
        ),
      )
    },
    [track],
  )

  const flushEdits = useCallback(() => {
    const dirty = photosRef.current.filter((p) => savedRef.current.get(p.id) !== p.settings)
    if (!dirty.length) return
    for (const p of dirty) savedRef.current.set(p.id, p.settings)
    const job = saveEdits(dirty)
    job.catch(() => {
      // Retry with the next change.
      for (const p of dirty) if (savedRef.current.get(p.id) === p.settings) savedRef.current.delete(p.id)
    })
    track(job)
  }, [track])

  useEffect(() => {
    const timer = setTimeout(flushEdits, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [photos, flushEdits])

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushEdits()
    }
    document.addEventListener("visibilitychange", onHide)
    window.addEventListener("pagehide", flushEdits)
    return () => {
      document.removeEventListener("visibilitychange", onHide)
      window.removeEventListener("pagehide", flushEdits)
    }
  }, [flushEdits])

  // Thumbnails and EXIF one at a time, so a big batch doesn't decode everything at once.
  const prepare = useCallback(
    async (added: Photo[]) => {
      const exists = (id: string) => photosRef.current.some((p) => p.id === id)
      for (const photo of added) {
        const exif = await readExif(photo.file)
        if (exif) mutate((prev) => prev.map((p) => (p.id === photo.id ? { ...p, exif } : p)))
        const thumb = await makeThumbnail(photo.file)
        // The photo may have been removed meanwhile.
        if (!thumb || !exists(photo.id)) continue
        const thumbUrl = URL.createObjectURL(thumb)
        mutate((prev) => prev.map((p) => (p.id === photo.id ? { ...p, thumbUrl } : p)))
        track(saveExtras({ id: photo.id, exif, thumb }))
      }
    },
    [mutate, track],
  )

  useEffect(() => {
    let cancelled = false
    restoreSession()
      .then((saved) => {
        if (cancelled) return
        const current = new Set(photosRef.current.map((p) => p.id))
        const restored: Photo[] = saved
          .filter((p) => !current.has(p.id))
          .map(({ thumb, ...p }) => ({
            ...p,
            url: URL.createObjectURL(p.file),
            thumbUrl: thumb ? URL.createObjectURL(thumb) : undefined,
          }))
        restoredRef.current = true
        if (!restored.length) return
        for (const p of restored) savedRef.current.set(p.id, p.settings)
        mutate((prev) => [...restored, ...prev])
        let last: string | null = null
        try {
          last = localStorage.getItem(SELECTED_KEY)
        } catch {}
        setSelectedPhotoId((id) => id ?? restored.find((p) => p.id === last)?.id ?? restored[0].id)
        void prepare(restored.filter((p) => !p.thumbUrl))
      })
      .catch((error) => {
        restoredRef.current = true
        // Private windows may not offer storage: the editor still works.
        console.error("Could not restore the last session:", error)
      })
    return () => {
      cancelled = true
    }
  }, [mutate, prepare])

  useEffect(() => {
    if (!restoredRef.current) return
    try {
      if (selectedPhotoId) localStorage.setItem(SELECTED_KEY, selectedPhotoId)
    } catch {}
  }, [selectedPhotoId])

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

    mutate((prev) => [...prev, ...newPhotos])
    setSelectedPhotoId((current) => current ?? newPhotos[0].id)
    const order = Date.now() * 1000
    newPhotos.forEach((photo, i) => storePhoto(photo, order + i))
    void prepare(newPhotos)
  }, [mutate, prepare, storePhoto])

  // ---- Undo / redo -------------------------------------------------------

  const undoRef = useRef<HistoryEntry[]>([])
  const redoRef = useRef<HistoryEntry[]>([])
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false })
  const syncHistory = useCallback(() => {
    setHistoryState({ canUndo: undoRef.current.length > 0, canRedo: redoRef.current.length > 0 })
  }, [])

  const removePhotos = useCallback(
    (ids: string[]) => {
      const gone = new Set(ids)
      for (const p of photosRef.current) {
        if (!gone.has(p.id)) continue
        URL.revokeObjectURL(p.url)
        if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl)
        savedRef.current.delete(p.id)
      }
      mutate((prev) => prev.filter((p) => !gone.has(p.id)))
      setSelectedPhotoId((current) => (current && gone.has(current) ? (photosRef.current[0]?.id ?? null) : current))
      const prune = (entries: HistoryEntry[]) => {
        for (const e of entries) for (const id of ids) e.changes.delete(id)
        return entries.filter((e) => e.changes.size > 0)
      }
      undoRef.current = prune(undoRef.current)
      redoRef.current = prune(redoRef.current)
      syncHistory()
      for (const id of ids) unsavedRef.current.delete(id)
      track(deletePhotos(ids))
      // Space was freed: try again with the photos that did not fit.
      for (const [id, order] of unsavedRef.current) {
        const photo = photosRef.current.find((p) => p.id === id)
        if (photo) storePhoto(photo, order)
      }
    },
    [mutate, storePhoto, syncHistory, track],
  )
  const removePhoto = useCallback((id: string) => removePhotos([id]), [removePhotos])
  const removeAllPhotos = useCallback(() => removePhotos(photosRef.current.map((p) => p.id)), [removePhotos])

  /**
   * Changes settings and records an undo step. Edits sharing `group` form one
   * step; without it, quick successive changes of the same slider do.
   */
  const updatePhotoSettings = useCallback(
    (id: string, settings: Partial<PhotoSettings>, group?: string) => {
      const photo = photosRef.current.find((p) => p.id === id)
      if (!photo) return
      const before = photo.settings
      const keys = Object.keys(settings) as (keyof PhotoSettings)[]
      if (keys.every((k) => Object.is(before[k], settings[k]))) return
      const after = { ...before, ...settings }
      mutate((prev) => prev.map((p) => (p.id === id ? { ...p, settings: after } : p)))

      const now = performance.now()
      const key = group ?? `${id}:${keys.sort().join()}`
      const last = undoRef.current.at(-1)
      // Picking a preset is always its own step, however fast the clicks.
      const joins =
        last?.key === key &&
        redoRef.current.length === 0 &&
        (group ? true : !("presetId" in settings) && now - last.time < COALESCE_MS)
      if (joins) {
        last.time = now
        const change = last.changes.get(id)
        if (change) change.after = after
        else last.changes.set(id, { before, after })
      } else {
        undoRef.current = [...undoRef.current, { key, time: now, changes: new Map([[id, { before, after }]]) }].slice(
          -HISTORY_LIMIT,
        )
        redoRef.current = []
        syncHistory()
      }
    },
    [mutate, syncHistory],
  )

  const step = useCallback(
    (from: typeof undoRef, to: typeof undoRef, side: "before" | "after") => {
      const entry = from.current.at(-1)
      if (!entry) return
      from.current = from.current.slice(0, -1)
      // time 0: a later drag of the same slider starts a new step.
      to.current = [...to.current, { ...entry, key: "", time: 0 }]
      mutate((prev) =>
        prev.map((p) => {
          const change = entry.changes.get(p.id)
          return change ? { ...p, settings: change[side] } : p
        }),
      )
      // Show the photo that changed, or the step would seem to do nothing.
      if (!selectedRef.current || !entry.changes.has(selectedRef.current)) {
        setSelectedPhotoId([...entry.changes.keys()][0])
      }
      syncHistory()
    },
    [mutate, syncHistory],
  )
  const undo = useCallback(() => step(undoRef, redoRef, "before"), [step])
  const redo = useCallback(() => step(redoRef, undoRef, "after"), [step])

  const applyLUTToAll = useCallback(
    (lutData: ImageData, lutName: string, extendedSettings?: Partial<PhotoSettings>) => {
      const group = crypto.randomUUID()
      for (const p of photosRef.current) {
        updatePhotoSettings(p.id, { presetId: null, lutData, lutName, ...(extendedSettings || {}) }, group)
      }
    },
    [updatePhotoSettings],
  )

  // The latest preset picked per photo. LUTs load at different speeds: one that
  // arrives late must not replace the preset picked after it.
  const pickRef = useRef(new Map<string, symbol>())

  const applyPresetToAll = useCallback(
    async (preset: Preset) => {
      try {
        // Batch: the look is the same, the strength adapts to every photo.
        const group = crypto.randomUUID()
        const pick = Symbol()
        const targets = photosRef.current
        for (const photo of targets) pickRef.current.set(photo.id, pick)
        for (const photo of targets) {
          const settings = await presetSettingsFor(photo, preset, autoRef.current)
          if (pickRef.current.get(photo.id) === pick) updatePhotoSettings(photo.id, settings, group)
        }
      } catch (error) {
        console.error("Failed to apply preset:", error)
      }
    },
    [updatePhotoSettings],
  )

  const applyPresetToSelected = useCallback(
    async (preset: Preset) => {
      const photo = photosRef.current.find((p) => p.id === selectedPhotoId)
      if (!photo) return
      const pick = Symbol()
      pickRef.current.set(photo.id, pick)
      try {
        const settings = await presetSettingsFor(photo, preset, autoRef.current)
        if (pickRef.current.get(photo.id) === pick) updatePhotoSettings(photo.id, settings)
      } catch (error) {
        console.error("Failed to apply preset:", error)
      }
    },
    [selectedPhotoId, updatePhotoSettings],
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

  /** Marks the photo as using a preset that was just saved from it. Not an edit, so not an undo step. */
  const linkPreset = useCallback(
    (id: string, presetId: string) => {
      mutate((prev) => prev.map((p) => (p.id === id ? { ...p, settings: { ...p.settings, presetId } } : p)))
    },
    [mutate],
  )

  /** Back to the unedited colours; the crop stays. */
  const resetLook = useCallback(
    (id: string) => {
      const crop = photosRef.current.find((p) => p.id === id)?.settings.crop
      updatePhotoSettings(id, { ...defaultSettings, crop })
    },
    [updatePhotoSettings],
  )

  // ---- Copying edits between photos ----------------------------------------

  const [copiedEdits, setCopiedEdits] = useState<Photo | null>(null)

  const copyEdits = useCallback(() => {
    const photo = photosRef.current.find((p) => p.id === selectedRef.current)
    if (photo) setCopiedEdits(photo)
  }, [])

  /** Gives the photos the copied edits as one undo step. Each keeps its own crop. */
  const pasteEdits = useCallback(
    async (ids: string[]) => {
      if (!copiedEdits) return
      const { crop: _, ...edits } = copiedEdits.settings
      const group = crypto.randomUUID()
      // An automatic strength was chosen for the copied photo, so it is scaled
      // by how much more or less of the bare LUT the other photo takes.
      const lutOnly = bareLut(edits)
      let reference: Promise<Partial<PhotoSettings>> | null = null
      for (const id of ids) {
        const photo = photosRef.current.find((p) => p.id === id)
        // Already has exactly these edits: the photo they were copied from.
        if (!photo || (Object.keys(edits) as (keyof typeof edits)[]).every((k) => Object.is(photo.settings[k], edits[k]))) {
          continue
        }
        let adapted: Partial<PhotoSettings> = {}
        if (edits.lutAuto) {
          try {
            reference ??= adaptStrength(copiedEdits, lutOnly)
            const [from, to] = await Promise.all([reference, adaptStrength(photo, lutOnly)])
            if (from.lutIntensity && to.lutIntensity !== undefined) {
              const scaled = Math.round((edits.lutIntensity * to.lutIntensity) / from.lutIntensity)
              adapted = { ...to, lutIntensity: Math.min(edits.lutMaxIntensity ?? 100, scaled) }
            }
          } catch (error) {
            console.error("Auto strength failed:", error)
          }
        }
        updatePhotoSettings(id, { ...edits, ...adapted }, group)
      }
    },
    [copiedEdits, updatePhotoSettings],
  )

  return {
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
    ...historyState,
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
    copiedFrom: copiedEdits?.name ?? null,
    copyEdits,
    pasteEdits,
  }
}
