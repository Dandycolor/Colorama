import { list, get } from '@vercel/blob'
import { NextResponse } from 'next/server'

export interface PresetMetadata {
  id: string
  name: string
  shortName: string
  category: string
  description: string
  lutPath: string
  createdAt: string
}

// Short CDN cache: every editor visit hit Blob list() + get() before.
const CACHE_CONTROL = 'public, s-maxage=60, stale-while-revalidate=600'

// Public endpoint - returns all presets for the editor
export async function GET() {
  try {
    // First check if file exists using list()
    const { blobs } = await list({ prefix: 'presets/presets.json' })
    
    if (blobs.length === 0) {
      // File doesn't exist yet - return empty array
      return NextResponse.json({ presets: [] }, { headers: { 'Cache-Control': CACHE_CONTROL } })
    }
    
    // File exists, get it
    const result = await get('presets/presets.json', { access: 'private' })
    
    if (result && result.stream) {
      const text = await new Response(result.stream).text()
      const presets = JSON.parse(text) as PresetMetadata[]
      return NextResponse.json({ presets }, { headers: { 'Cache-Control': CACHE_CONTROL } })
    }
    
    return NextResponse.json({ presets: [] })
  } catch (error) {
    console.error('Error fetching presets:', error)
    return NextResponse.json({ presets: [] })
  }
}
