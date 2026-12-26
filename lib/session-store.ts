"use client"

// Keeps the editing session (photos, their edits and LUTs) in IndexedDB, so a
// reload or a mobile browser dropping the tab doesn't lose work. Everything
// stays in this browser; nothing is uploaded.

import type { ExifInfo } from "./exif"
import { defaultSettings, type PhotoSettings } from "./types"

const DB_NAME = "colorama-session"

type StoredSettings = Omit<PhotoSettings, "lutData">

interface PhotoRecord {
  id: string
  /** Sorts photos in the order they were added. */
  order: number
  name: string
  file: File
}
interface EditRecord {
  id: string
  settings: StoredSettings
  lutKey: string | null
}
/** Derived data, kept apart so that writing it never rewrites the photo. */
interface ExtraRecord {
  id: string
  exif?: ExifInfo | null
  thumb?: Blob
}
interface LutRecord {
  key: string
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface RestoredPhoto {
  id: string
  name: string
  file: File
  settings: PhotoSettings
  exif?: ExifInfo | null
  thumb?: Blob
}

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        db.createObjectStore("photos", { keyPath: "id" })
        db.createObjectStore("edits", { keyPath: "id" })
        db.createObjectStore("extras", { keyPath: "id" })
        db.createObjectStore("luts", { keyPath: "key" })
      }
      req.onsuccess = () => {
        req.result.onclose = () => (dbPromise = null)
        resolve(req.result)
      }
      req.onerror = () => reject(req.error)
    })
    dbPromise.catch(() => (dbPromise = null))
  }
  return dbPromise
}

const STORES = ["photos", "edits", "extras", "luts"]

/** Runs `work` in one transaction; resolves once it is committed. */
async function write(work: (tx: IDBTransaction) => void): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORES, "readwrite")
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error("Save aborted"))
    work(tx)
  })
}

// Writes run strictly in order, so a removal can't be overtaken by a save.
let queue: Promise<unknown> = Promise.resolve()
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const result = queue.then(job)
  queue = result.catch(() => {})
  return result
}

// LUT tables are shared by many photos (and are ~1 MB each): store each once.
const lutKeys = new WeakMap<ImageData, string>()
function lutKeyFor(lut: ImageData): string {
  let key = lutKeys.get(lut)
  if (!key) {
    key = crypto.randomUUID()
    lutKeys.set(lut, key)
  }
  return key
}

export function savePhoto(photo: { id: string; name: string; file: File }, order: number) {
  return enqueue(() =>
    write((tx) => {
      const record: PhotoRecord = { id: photo.id, name: photo.name, file: photo.file, order }
      tx.objectStore("photos").put(record)
    }),
  )
}

export function saveExtras(record: ExtraRecord) {
  return enqueue(() => write((tx) => void tx.objectStore("extras").put(record)))
}

export function saveEdits(photos: { id: string; settings: PhotoSettings }[]) {
  return enqueue(() =>
    write((tx) => {
      const luts = tx.objectStore("luts")
      const checked = new Set<string>()
      for (const { id, settings } of photos) {
        const { lutData, ...rest } = settings
        const lutKey = lutData ? lutKeyFor(lutData) : null
        if (lutData && lutKey && !checked.has(lutKey)) {
          checked.add(lutKey)
          const has = luts.count(lutKey)
          has.onsuccess = () => {
            if (has.result) return
            const record: LutRecord = { key: lutKey, width: lutData.width, height: lutData.height, data: lutData.data }
            luts.put(record)
          }
        }
        const record: EditRecord = { id, settings: rest, lutKey }
        tx.objectStore("edits").put(record)
      }
    }),
  )
}

export function deletePhotos(ids: string[]) {
  return enqueue(() =>
    write((tx) => {
      for (const id of ids) {
        for (const store of ["photos", "edits", "extras"]) tx.objectStore(store).delete(id)
      }
    }),
  )
}

/** Loads the saved session and drops leftovers (LUTs and edits nothing refers to). */
export function restoreSession(): Promise<RestoredPhoto[]> {
  return enqueue(async () => {
    const result: RestoredPhoto[] = []
    await write((tx) => {
      const photosReq = tx.objectStore("photos").getAll() as IDBRequest<PhotoRecord[]>
      const editsReq = tx.objectStore("edits").getAll() as IDBRequest<EditRecord[]>
      const extrasReq = tx.objectStore("extras").getAll() as IDBRequest<ExtraRecord[]>
      const lutsReq = tx.objectStore("luts").getAll() as IDBRequest<LutRecord[]>
      // Requests finish in order, so the last one means all four are ready.
      lutsReq.onsuccess = () => {
        const photos = photosReq.result.sort((a, b) => a.order - b.order)
        const known = new Set(photos.map((p) => p.id))
        const edits = new Map(editsReq.result.map((e) => [e.id, e]))
        const extras = new Map(extrasReq.result.map((e) => [e.id, e]))
        const usedLuts = new Set<string>()
        for (const [id, e] of edits) {
          if (known.has(id)) {
            if (e.lutKey) usedLuts.add(e.lutKey)
          } else {
            tx.objectStore("edits").delete(id)
          }
        }
        for (const id of extras.keys()) if (!known.has(id)) tx.objectStore("extras").delete(id)

        const luts = new Map<string, ImageData>()
        for (const l of lutsReq.result) {
          if (!usedLuts.has(l.key)) {
            tx.objectStore("luts").delete(l.key)
            continue
          }
          const image = new ImageData(new Uint8ClampedArray(l.data), l.width, l.height)
          lutKeys.set(image, l.key)
          luts.set(l.key, image)
        }

        for (const p of photos) {
          const edit = edits.get(p.id)
          const extra = extras.get(p.id)
          result.push({
            id: p.id,
            name: p.name,
            file: p.file,
            settings: {
              ...defaultSettings,
              ...edit?.settings,
              lutData: (edit?.lutKey && luts.get(edit.lutKey)) || null,
            },
            exif: extra?.exif,
            thumb: extra?.thumb,
          })
        }
      }
    })
    return result
  })
}
