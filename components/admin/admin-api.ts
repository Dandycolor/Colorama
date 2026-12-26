"use client"

// Admin API client + LUT import helpers used by the preset constructor.

import type { PresetMetadata } from "@/lib/preset-schema"
import { sanitizeAdjustments } from "@/lib/preset-schema"
import { parseLUT, loadLUTFromUrl } from "@/lib/lut-parser"
import { COMPACT_LUT_EXT, encodeCompactLUT } from "@/lib/lut-binary"
import { parseXMPPreset } from "@/lib/xmp-parser"

export const TOKEN_KEY = "admin_token"

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export class AuthError extends Error {}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${getToken() ?? ""}`,
      ...(body !== undefined && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    cache: "no-store",
  })
  if (res.status === 401) throw new AuthError("Session expired — log in again")
  const data = await res.json().catch(() => null)
  // Our routes always answer JSON; a bare 403 is Vercel's Security Checkpoint
  // (browser check), which expires and needs a page reload to pass again.
  if (res.status === 403 && !data) {
    throw new Error("Vercel security check expired — reload the page (F5) and try again")
  }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`)
  return data as T
}

type ListResponse = { presets: PresetMetadata[] }

export const adminApi = {
  list: () => call<ListResponse>("GET", "/api/admin/presets"),
  create: (presets: Partial<PresetMetadata>[]) => call<ListResponse>("POST", "/api/admin/presets", { presets }),
  update: (id: string, fields: Partial<PresetMetadata>) =>
    call<ListResponse>("PATCH", "/api/admin/presets", { id, ...fields }),
  updateEach: (updates: { id: string; fields: Partial<PresetMetadata> }[]) =>
    call<ListResponse>("PATCH", "/api/admin/presets", { updates }),
  updateMany: (ids: string[], fields: Partial<PresetMetadata>) =>
    call<ListResponse>("PATCH", "/api/admin/presets", { ids, fields }),
  reorder: (order: string[]) => call<ListResponse>("PUT", "/api/admin/presets", { order }),
  remove: (id: string) => call<ListResponse>("DELETE", "/api/admin/presets", { id }),
  removeMany: (ids: string[]) => call<ListResponse>("DELETE", "/api/admin/presets", { ids }),
}

function safeFileName(name: string) {
  return name.replace(/\.[^.]+$/, "").replace(/[^\w.\- ]+/g, "_").slice(0, 80)
}

/** Converts a parsed LUT table to the compact format and uploads it. */
export async function uploadCompactLUT(table: ImageData, baseName: string): Promise<string> {
  const bytes = await encodeCompactLUT(table)
  const pathname = `presets/luts/${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${safeFileName(baseName)}${COMPACT_LUT_EXT}`
  const form = new FormData()
  form.append("file", new Blob([bytes as BlobPart], { type: "application/octet-stream" }))
  form.append("pathname", pathname)
  await call("POST", "/api/admin/upload-lut", form)
  return pathname
}

export function isCompactLUT(p: PresetMetadata) {
  return !!p.lutPath && p.lutPath.toLowerCase().endsWith(COMPACT_LUT_EXT)
}

/** Re-encodes a legacy .cube/.3dl preset LUT into the compact format. */
export async function convertLegacyLUT(p: PresetMetadata): Promise<Partial<PresetMetadata>> {
  if (!p.lutPath) throw new Error("No LUT")
  const lut = await loadLUTFromUrl(`/api/lut?pathname=${encodeURIComponent(p.lutPath)}`)
  const lutPath = await uploadCompactLUT(lut.data, p.lutPath.split("/").pop() || p.name)
  return { lutPath, lutSize: lut.data.height }
}

// ---- Import drafts ------------------------------------------------------

export interface ImportDraft {
  key: string
  file: File
  kind: "lut" | "xmp"
  include: boolean
  name: string
  shortName: string
  category: string
  note?: string
}

const LUT_EXT = /\.(cube|3dl)$/i
const XMP_EXT = /\.xmp$/i

export function isImportable(file: File) {
  return LUT_EXT.test(file.name) || XMP_EXT.test(file.name)
}

/** Human name from a file name: drops the extension and colour-space suffixes. */
function displayName(fileName: string) {
  return fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[_ ](sRGB|DisplayP3|Rec709|P3)$/i, "")
    .replace(/_/g, " ")
    .trim()
}

/** "VSCO Cam S - Bright and Clean - S2" -> "S2"; "classic chrome" -> "CC"; "GLEB RUBY PRESETS - 3" -> "GRP3". */
function guessShortName(name: string) {
  const code = name.match(/(?:^|[\s-])([A-Z]{1,3}\d{1,2})$/)
  if (code) return code[1]
  const digits = name.match(/(\d{1,2})$/)?.[1] ?? ""
  const words = name
    .replace(/\d+$/, "")
    .split(/[\s\-_]+/)
    .filter((w) => w && !/^\d+$/.test(w))
  // One word ("astia") -> "AST"; several ("classic chrome") -> initials "CC".
  const letters = words.length === 1 ? words[0].slice(0, 3) : words.map((w) => w[0]).join("")
  return (letters.toUpperCase().slice(0, 4 - digits.length) + digits) || name.slice(0, 3).toUpperCase()
}

function guessCategory(shortName: string, fallback: string) {
  return shortName.match(/^([A-Z]{1,3})\d/)?.[1] ?? fallback
}

export function makeDrafts(files: File[], defaultCategory: string): ImportDraft[] {
  const names = new Set(files.map((f) => f.name.toLowerCase()))
  return files.filter(isImportable).map((file, i) => {
    const name = displayName(file.name)
    const shortName = guessShortName(name)
    // Prefer the sRGB twin of Display P3 LUTs: the editor renders in sRGB.
    const p3Twin =
      /_DisplayP3\./i.test(file.name) && names.has(file.name.replace(/_DisplayP3\./i, "_sRGB.").toLowerCase())
    return {
      key: `${i}-${file.name}`,
      file,
      kind: XMP_EXT.test(file.name) ? "xmp" : "lut",
      include: !p3Twin,
      name,
      shortName,
      category: guessCategory(shortName, defaultCategory),
      note: p3Twin ? "Display P3 — sRGB version selected instead" : undefined,
    }
  })
}

/** Parses, converts and uploads one draft; returns the preset fields to create. */
export async function importDraft(draft: ImportDraft): Promise<Partial<PresetMetadata>> {
  const base = { name: draft.name, shortName: draft.shortName, category: draft.category, description: "" }
  if (draft.kind === "xmp") {
    const { settings } = await parseXMPPreset(draft.file)
    return {
      ...base,
      adjustments: sanitizeAdjustments(settings),
      curves: settings.curves,
      hsl: settings.hsl,
      splitToning: settings.splitToning,
    }
  }
  const lut = await parseLUT(draft.file)
  if (!lut.data.height || lut.data.height < 2) throw new Error("Empty or unsupported LUT")
  const lutPath = await uploadCompactLUT(lut.data, draft.file.name)
  return { ...base, lutPath, lutSize: lut.data.height }
}
