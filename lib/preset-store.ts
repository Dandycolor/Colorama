// Preset list persistence.
//
// Each save writes a NEW file (presets/index/<timestamp>.json) instead of
// overwriting presets.json: overwritten blobs can be served stale from cache
// for a while, which made quick consecutive edits overwrite each other.
// The newest file wins; a few older versions are kept as backups.

import { storage } from "./storage"
import type { PresetMetadata } from "./preset-schema"

const INDEX_PREFIX = "presets/index/"
const LEGACY_PATH = "presets/presets.json"
const KEEP_VERSIONS = 10

async function readJson(pathname: string): Promise<PresetMetadata[] | null> {
  const obj = await storage.get(pathname)
  if (!obj || obj === "not-modified") return null
  const text = await new Response(obj.stream).text()
  const data = JSON.parse(text)
  return Array.isArray(data) ? (data as PresetMetadata[]) : null
}

async function versions() {
  const files = await storage.list(INDEX_PREFIX)
  return files.map((f) => f.pathname).sort() // zero-padded timestamps sort chronologically
}

export async function getPresets(): Promise<PresetMetadata[]> {
  const all = await versions()
  for (let i = all.length - 1; i >= 0; i--) {
    try {
      const data = await readJson(all[i])
      if (data) return data
    } catch (err) {
      console.error("Unreadable preset index", all[i], err)
    }
  }
  // Data written before versioning.
  try {
    return (await readJson(LEGACY_PATH)) ?? []
  } catch {
    return []
  }
}

/**
 * For the public editor endpoint: one plain read of the snapshot that every
 * save also writes (Blob list() calls are a scarce "advanced operation").
 * May lag a save by up to a minute, which is fine for viewers.
 */
export async function getPublishedPresets(): Promise<PresetMetadata[]> {
  try {
    const snapshot = await readJson(LEGACY_PATH)
    if (snapshot) return snapshot
  } catch (err) {
    console.error("Unreadable preset snapshot", err)
  }
  return getPresets()
}

export async function savePresets(presets: PresetMetadata[]): Promise<void> {
  const stamp = String(Date.now()).padStart(15, "0")
  const suffix = Math.random().toString(36).slice(2, 6)
  const json = JSON.stringify(presets, null, 2)
  await storage.put(`${INDEX_PREFIX}${stamp}-${suffix}.json`, json, "application/json")
  await storage.put(LEGACY_PATH, json, "application/json")

  const all = await versions()
  const stale = all.slice(0, Math.max(0, all.length - KEEP_VERSIONS))
  if (stale.length) await storage.delete(stale).catch((err) => console.error("Prune failed", err))
}

/** Read-modify-write helper. */
export async function updatePresets(
  fn: (presets: PresetMetadata[]) => PresetMetadata[] | Promise<PresetMetadata[]>,
): Promise<PresetMetadata[]> {
  const next = await fn(await getPresets())
  await savePresets(next)
  return next
}
