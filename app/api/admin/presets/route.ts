import { put, del, list, get } from '@vercel/blob'
import { type NextRequest, NextResponse } from 'next/server'
import { verifyAdminToken } from '@/lib/auth'
import type { PresetMetadata } from '@/app/api/presets/route'

// Helper to get current presets
async function getPresets(): Promise<PresetMetadata[]> {
  try {
    // First check if file exists using list()
    const { blobs } = await list({ prefix: 'presets/presets.json' })
    
    if (blobs.length === 0) {
      return []
    }
    
    // File exists, get it
    const result = await get('presets/presets.json', { access: 'private' })
    
    if (result && result.stream) {
      const text = await new Response(result.stream).text()
      return JSON.parse(text) as PresetMetadata[]
    }
  } catch (error) {
    console.error('Error reading presets:', error)
  }
  return []
}

// Helper to save presets
async function savePresets(presets: PresetMetadata[]): Promise<void> {
  await put('presets/presets.json', JSON.stringify(presets, null, 2), {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
  })
}

// GET - List all presets (admin view with more details)
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  const token = authHeader?.replace('Bearer ', '')
  
  console.log('[v0] GET /api/admin/presets called')
  
  if (!token || !verifyAdminToken(token)) {
    console.log('[v0] Unauthorized')
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  
  try {
    const presets = await getPresets()
    console.log('[v0] Returning presets count:', presets.length)
    return NextResponse.json({ presets })
  } catch (error) {
    console.error('[v0] Error listing presets:', error)
    return NextResponse.json({ error: 'Failed to list presets' }, { status: 500 })
  }
}

// POST - Save preset metadata (file already uploaded to Blob directly)
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization')
    const token = authHeader?.replace('Bearer ', '')
    
    console.log('[v0] POST /api/admin/presets called')
    
    if (!token || !verifyAdminToken(token)) {
      console.log('[v0] Unauthorized')
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    
    const body = await request.json()
    const { name, shortName, category, description, lutPath } = body
    
    console.log('[v0] Preset data received:', { name, shortName, category, lutPath: `${lutPath?.slice(0, 50)}...` })
    
    if (!name || !shortName || !category || !lutPath) {
      console.log('[v0] Missing required fields')
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }
    
    // Generate unique ID
    const id = `preset_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    
    // Create preset metadata
    const preset: PresetMetadata = {
      id,
      name,
      shortName,
      category,
      description: description || '',
      lutPath,
      createdAt: new Date().toISOString(),
    }
    
    console.log('[v0] Created preset object:', preset)
    
    // Update presets list
    console.log('[v0] Fetching existing presets...')
    const presets = await getPresets()
    console.log('[v0] Current presets count:', presets.length)
    
    presets.push(preset)
    console.log('[v0] Saving presets...')
    await savePresets(presets)
    console.log('[v0] Presets saved successfully')
    
    return NextResponse.json({ preset })
  } catch (error) {
    console.error('[v0] Error saving preset metadata:', error)
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    return NextResponse.json({ error: `Failed to save preset: ${errorMessage}` }, { status: 500 })
  }
}

// PATCH - Edit preset metadata
export async function PATCH(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  const token = authHeader?.replace('Bearer ', '')

  if (!token || !verifyAdminToken(token)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { id, name, shortName, category, description } = await request.json()

    if (!id) {
      return NextResponse.json({ error: 'Missing preset ID' }, { status: 400 })
    }

    const presets = await getPresets()
    const index = presets.findIndex(p => p.id === id)

    if (index === -1) {
      return NextResponse.json({ error: 'Preset not found' }, { status: 404 })
    }

    presets[index] = {
      ...presets[index],
      ...(name !== undefined && { name }),
      ...(shortName !== undefined && { shortName }),
      ...(category !== undefined && { category }),
      ...(description !== undefined && { description }),
    }

    await savePresets(presets)
    return NextResponse.json({ preset: presets[index] })
  } catch (error) {
    console.error('Error updating preset:', error)
    return NextResponse.json({ error: 'Failed to update preset' }, { status: 500 })
  }
}

// PUT - Reorder presets
export async function PUT(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  const token = authHeader?.replace('Bearer ', '')

  if (!token || !verifyAdminToken(token)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { presets } = await request.json()

    if (!Array.isArray(presets)) {
      return NextResponse.json({ error: 'Invalid presets array' }, { status: 400 })
    }

    await savePresets(presets)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error reordering presets:', error)
    return NextResponse.json({ error: 'Failed to reorder presets' }, { status: 500 })
  }
}

// DELETE - Remove preset
export async function DELETE(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  const token = authHeader?.replace('Bearer ', '')
  
  if (!token || !verifyAdminToken(token)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  
  try {
    const { id } = await request.json()
    
    if (!id) {
      return NextResponse.json({ error: 'Missing preset ID' }, { status: 400 })
    }
    
    const presets = await getPresets()
    const preset = presets.find(p => p.id === id)
    
    if (!preset) {
      return NextResponse.json({ error: 'Preset not found' }, { status: 404 })
    }
    
    // Delete LUT file
    if (preset.lutPath) {
      await del(preset.lutPath).catch(() => {})
    }
    
    // Update presets list
    const updatedPresets = presets.filter(p => p.id !== id)
    await savePresets(updatedPresets)
    
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting preset:', error)
    return NextResponse.json({ error: 'Failed to delete preset' }, { status: 500 })
  }
}
