import { NextResponse } from 'next/server'
import { getPublishedPresets } from '@/lib/preset-store'

export type { PresetMetadata } from '@/lib/preset-schema'

// Browsers always revalidate; only the Vercel CDN keeps a short copy, so
// admin changes show up in the editor within a minute.
const HEADERS = {
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'CDN-Cache-Control': 'max-age=60, stale-while-revalidate=600',
}

// Public endpoint - enabled presets for the editor
export async function GET() {
  try {
    const presets = (await getPublishedPresets()).filter((p) => p.enabled !== false)
    return NextResponse.json({ presets }, { headers: HEADERS })
  } catch (error) {
    console.error('Error fetching presets:', error)
    return NextResponse.json({ presets: [] })
  }
}
