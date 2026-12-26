"use client"

// Presets the user saves from the editor. They live in this browser, in their
// own database, so clearing the photo library never touches them.

import type { Preset } from "./presets"
import { defaultSettings, type PhotoSettings } from "./types"

export const OWN_CATEGORY = "own"

const DB_NAME = "colorama-presets"
const STORE = "presets"

interface OwnPresetRecord {
  id: string
  name: string
  createdAt: number
  settings: Omit<PhotoSettings, "lutData" | "crop">
  lut: { width: number; height: number; data: Uint8ClampedArray } | null
}

export interface OwnPreset {
  id: string
  name: string
  createdAt: number
  /** The whole look; never has a crop. */
  settings: PhotoSettings
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = work(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error("Save aborted"))
    })
  } finally {
    db.close()
  }
}

export async function loadOwnPresets(): Promise<OwnPreset[]> {
  const records = await run<OwnPresetRecord[]>("readonly", (s) => s.getAll())
  return records
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(({ id, name, createdAt, settings, lut }) => ({
      id,
      name,
      createdAt,
      settings: {
        ...defaultSettings,
        ...settings,
        lutData: lut && new ImageData(new Uint8ClampedArray(lut.data), lut.width, lut.height),
      },
    }))
}

export async function storeOwnPreset({ id, name, createdAt, settings }: OwnPreset): Promise<void> {
  const { lutData, crop: _, ...rest } = settings
  const record: OwnPresetRecord = {
    id,
    name,
    createdAt,
    settings: rest,
    lut: lutData && { width: lutData.width, height: lutData.height, data: lutData.data },
  }
  await run("readwrite", (s) => s.put(record))
}

export async function deleteOwnPreset(id: string): Promise<void> {
  await run("readwrite", (s) => s.delete(id))
}

/** The look of a photo as preset settings. */
export function lookOf(settings: PhotoSettings, presetId: string): PhotoSettings {
  return {
    ...settings,
    crop: null,
    presetId,
    // A strength set by hand is the most this preset may use; an automatic one
    // was chosen for that photo only, so the original maximum stays.
    lutMaxIntensity: settings.lutAuto ? settings.lutMaxIntensity : settings.lutIntensity,
  }
}

/** Short code for the chip: initials, or the start of a single word. */
function shortCode(name: string): string {
  const words = name.split(/[\s_-]+/).filter(Boolean)
  const code = words.length > 1 ? words.slice(0, 4).map((w) => [...w][0]).join("") : [...name].slice(0, 4).join("")
  return code.toUpperCase()
}

/** The form preset lists and grids work with. */
export function ownToPreset({ id, name, settings }: OwnPreset): Preset {
  return {
    id,
    name: shortCode(name),
    title: name,
    description: "",
    category: OWN_CATEGORY,
    adjustments: {},
    own: settings,
  }
}
