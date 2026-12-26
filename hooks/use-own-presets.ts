"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { deleteOwnPreset, loadOwnPresets, lookOf, ownToPreset, storeOwnPreset, type OwnPreset } from "@/lib/own-presets"
import type { PhotoSettings } from "@/lib/types"

const STORAGE_ERROR = "Could not save: browser storage is full or off."

/** The user's presets. Changes appear only once they are really stored. */
export function useOwnPresets() {
  const [list, setList] = useState<OwnPreset[]>([])
  const listRef = useRef(list)
  listRef.current = list

  useEffect(() => {
    let cancelled = false
    loadOwnPresets()
      .then((saved) => {
        // Keep anything saved while loading.
        if (!cancelled) setList((now) => [...saved, ...now.filter((p) => !saved.some((s) => s.id === p.id))])
      })
      .catch((error) => console.error("Could not load your presets:", error))
    return () => {
      cancelled = true
    }
  }, [])

  const store = useCallback(async (preset: OwnPreset): Promise<boolean> => {
    try {
      await storeOwnPreset(preset)
    } catch (error) {
      console.error("Could not save the preset:", error)
      window.alert(STORAGE_ERROR)
      return false
    }
    setList((now) => (now.some((p) => p.id === preset.id) ? now.map((p) => (p.id === preset.id ? preset : p)) : [...now, preset]))
    return true
  }, [])

  /** Resolves to the new preset's id, or null when it could not be stored. */
  const create = useCallback(
    async (name: string, settings: PhotoSettings): Promise<string | null> => {
      // Ask the browser not to evict the data when the disk runs low.
      void navigator.storage?.persist?.().catch(() => {})
      const id = `own-${crypto.randomUUID()}`
      return (await store({ id, name, createdAt: Date.now(), settings: lookOf(settings, id) })) ? id : null
    },
    [store],
  )

  const rename = useCallback(
    async (id: string, name: string) => {
      const preset = listRef.current.find((p) => p.id === id)
      if (preset) await store({ ...preset, name })
    },
    [store],
  )

  const update = useCallback(
    async (id: string, settings: PhotoSettings) => {
      const preset = listRef.current.find((p) => p.id === id)
      return !!preset && (await store({ ...preset, settings: lookOf(settings, id) }))
    },
    [store],
  )

  const remove = useCallback(async (id: string) => {
    try {
      await deleteOwnPreset(id)
      setList((now) => now.filter((p) => p.id !== id))
    } catch (error) {
      console.error("Could not delete the preset:", error)
    }
  }, [])

  const presets = useMemo(() => list.map(ownToPreset), [list])
  return { presets, create, rename, update, remove }
}
