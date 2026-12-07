// Object storage used by the API routes: Vercel Blob in production, and a
// folder on disk (.data/blob) during local development when no
// BLOB_READ_WRITE_TOKEN is configured.

import { del, get, list, put } from "@vercel/blob"
import { promises as fs } from "fs"
import path from "path"

export interface StoredObject {
  stream: ReadableStream<Uint8Array>
  contentType: string
  etag: string
}

export interface ListedObject {
  pathname: string
  uploadedAt: Date
}

interface Storage {
  put(pathname: string, body: Blob | Buffer | string, contentType: string): Promise<void>
  /** Returns "not-modified" when ifNoneMatch matches the current ETag. */
  get(pathname: string, ifNoneMatch?: string): Promise<StoredObject | "not-modified" | null>
  list(prefix: string): Promise<ListedObject[]>
  delete(pathnames: string[]): Promise<void>
}

const blobStorage: Storage = {
  async put(pathname, body, contentType) {
    await put(pathname, body, {
      access: "private",
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
    })
  },
  async get(pathname, ifNoneMatch) {
    const result = await get(pathname, { access: "private", ifNoneMatch })
    if (!result) return null
    if (result.statusCode === 304) return "not-modified"
    return {
      stream: result.stream as ReadableStream<Uint8Array>,
      contentType: result.blob.contentType || "application/octet-stream",
      etag: result.blob.etag,
    }
  },
  async list(prefix) {
    const out: ListedObject[] = []
    let cursor: string | undefined
    do {
      const page = await list({ prefix, cursor })
      for (const b of page.blobs) out.push({ pathname: b.pathname, uploadedAt: new Date(b.uploadedAt) })
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor)
    return out
  },
  async delete(pathnames) {
    if (pathnames.length) await del(pathnames)
  },
}

const LOCAL_ROOT = path.join(process.cwd(), ".data", "blob")

function localPath(pathname: string) {
  const resolved = path.resolve(LOCAL_ROOT, pathname)
  if (!resolved.startsWith(LOCAL_ROOT)) throw new Error("Invalid path")
  return resolved
}

const diskStorage: Storage = {
  async put(pathname, body, contentType) {
    const file = localPath(pathname)
    await fs.mkdir(path.dirname(file), { recursive: true })
    const data = body instanceof Blob ? Buffer.from(await body.arrayBuffer()) : body
    await fs.writeFile(file, data)
    await fs.writeFile(`${file}.type`, contentType)
  },
  async get(pathname) {
    const file = localPath(pathname)
    try {
      const data = await fs.readFile(file)
      const contentType = await fs.readFile(`${file}.type`, "utf8").catch(() => "application/octet-stream")
      return { stream: new Blob([data]).stream(), contentType, etag: `"${data.length}"` }
    } catch {
      return null
    }
  },
  async list(prefix) {
    const out: ListedObject[] = []
    const walk = async (dir: string) => {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const e of entries) {
        const full = path.join(dir, e.name)
        if (e.isDirectory()) await walk(full)
        else if (!e.name.endsWith(".type")) {
          const pathname = path.relative(LOCAL_ROOT, full).split(path.sep).join("/")
          if (pathname.startsWith(prefix)) out.push({ pathname, uploadedAt: (await fs.stat(full)).mtime })
        }
      }
    }
    await walk(LOCAL_ROOT)
    return out
  },
  async delete(pathnames) {
    for (const p of pathnames) {
      await fs.rm(localPath(p), { force: true })
      await fs.rm(`${localPath(p)}.type`, { force: true })
    }
  },
}

export const storage: Storage =
  !process.env.BLOB_READ_WRITE_TOKEN && process.env.NODE_ENV === "development" ? diskStorage : blobStorage
