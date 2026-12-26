import { type NextRequest, NextResponse } from 'next/server'
import { verifyAdminToken } from '@/lib/auth'
import { getPresets, updatePresets } from '@/lib/preset-store'
import { newPresetId, sanitizePresetFields, type PresetMetadata } from '@/lib/preset-schema'
import { storage } from '@/lib/storage'

// Every mutation answers with the full, updated list so the admin UI never
// has to re-read (and possibly get a stale copy).

function authorized(request: NextRequest) {
  const token = request.headers.get('authorization')?.replace('Bearer ', '')
  return !!token && verifyAdminToken(token)
}

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

function fail(error: unknown, message: string) {
  console.error(message, error)
  return NextResponse.json({ error: message }, { status: 500 })
}

function createPreset(input: Record<string, unknown>): PresetMetadata | null {
  const fields = sanitizePresetFields(input)
  if (!fields.name) return null
  return {
    id: newPresetId(),
    name: fields.name,
    shortName: fields.shortName || fields.name.slice(0, 3).toUpperCase(),
    category: fields.category || 'A',
    description: fields.description || '',
    createdAt: new Date().toISOString(),
    enabled: true,
    intensity: 100,
    ...fields,
  }
}

// GET - all presets, including disabled ones
export async function GET(request: NextRequest) {
  if (!authorized(request)) return unauthorized()
  try {
    return NextResponse.json({ presets: await getPresets() })
  } catch (error) {
    return fail(error, 'Failed to list presets')
  }
}

// POST - add one preset ({...fields}) or many ({ presets: [...] })
export async function POST(request: NextRequest) {
  if (!authorized(request)) return unauthorized()
  try {
    const body = await request.json()
    const inputs: Record<string, unknown>[] = Array.isArray(body?.presets) ? body.presets : [body]
    const created = inputs.map(createPreset).filter((p): p is PresetMetadata => !!p)
    if (created.length === 0) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }
    const presets = await updatePresets((list) => [...list, ...created])
    return NextResponse.json({ presets, created })
  } catch (error) {
    return fail(error, 'Failed to save preset')
  }
}

// PATCH - edit one preset: { id, ...fields }; several with the same fields: { ids, fields };
// or several with their own fields: { updates: [{ id, fields }] } (one write either way)
export async function PATCH(request: NextRequest) {
  if (!authorized(request)) return unauthorized()
  try {
    const body = await request.json()
    if (Array.isArray(body?.updates)) {
      const byId = new Map<string, Record<string, unknown>>(
        body.updates.filter((u: { id?: unknown }) => typeof u?.id === 'string').map((u: { id: string; fields?: Record<string, unknown> }) => [u.id, u.fields ?? {}]),
      )
      const presets = await updatePresets((list) =>
        list.map((p) => {
          const input = byId.get(p.id)
          if (!input) return p
          const { lutPath: _lutPath, ...fields } = sanitizePresetFields(input, p)
          return { ...p, ...fields }
        }),
      )
      return NextResponse.json({ presets })
    }
    if (Array.isArray(body?.ids)) {
      const ids = new Set<string>(body.ids)
      const presets = await updatePresets((list) =>
        list.map((p) => {
          if (!ids.has(p.id)) return p
          // Bulk edits can't swap LUT files.
          const { lutPath: _lutPath, ...fields } = sanitizePresetFields(body.fields ?? {}, p)
          return { ...p, ...fields }
        }),
      )
      return NextResponse.json({ presets })
    }
    const { id, ...input } = body
    if (!id) return NextResponse.json({ error: 'Missing preset ID' }, { status: 400 })
    let found = false
    let replacedLut: string | undefined
    const presets = await updatePresets((list) =>
      list.map((p) => {
        if (p.id !== id) return p
        found = true
        const next = { ...p, ...sanitizePresetFields(input, p) }
        if (p.lutPath && next.lutPath !== p.lutPath) replacedLut = p.lutPath
        return next
      }),
    )
    if (!found) return NextResponse.json({ error: 'Preset not found' }, { status: 404 })
    // LUT swapped (e.g. converted to the compact format): drop the old file if nothing uses it.
    const oldLut = replacedLut
    if (oldLut && !presets.some((p) => p.lutPath === oldLut)) {
      await storage.delete([oldLut]).catch(() => {})
    }
    return NextResponse.json({ presets })
  } catch (error) {
    return fail(error, 'Failed to update preset')
  }
}

// PUT - reorder: { order: [id, ...] }. Ids not listed keep their relative order at the end.
export async function PUT(request: NextRequest) {
  if (!authorized(request)) return unauthorized()
  try {
    const { order } = await request.json()
    if (!Array.isArray(order)) return NextResponse.json({ error: 'Invalid order' }, { status: 400 })
    const rank = new Map<string, number>(order.map((id: string, i: number) => [id, i]))
    const presets = await updatePresets((list) =>
      [...list].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity)),
    )
    return NextResponse.json({ presets })
  } catch (error) {
    return fail(error, 'Failed to reorder presets')
  }
}

// DELETE - remove presets and their LUT files: { id } or { ids: [...] } (one write)
export async function DELETE(request: NextRequest) {
  if (!authorized(request)) return unauthorized()
  try {
    const body = await request.json()
    const ids = new Set<unknown>(Array.isArray(body?.ids) ? body.ids : body?.id ? [body.id] : [])
    if (ids.size === 0) return NextResponse.json({ error: 'Missing preset ID' }, { status: 400 })
    let removed: PresetMetadata[] = []
    const presets = await updatePresets((list) => {
      removed = list.filter((p) => ids.has(p.id))
      return list.filter((p) => !ids.has(p.id))
    })
    if (removed.length === 0) return NextResponse.json({ error: 'Preset not found' }, { status: 404 })
    const inUse = new Set(presets.map((p) => p.lutPath))
    const files = [...new Set(removed.map((p) => p.lutPath))].filter((f): f is string => !!f && !inUse.has(f))
    if (files.length) await storage.delete(files).catch((err) => console.error('LUT cleanup failed', err))
    return NextResponse.json({ presets })
  } catch (error) {
    return fail(error, 'Failed to delete presets')
  }
}
