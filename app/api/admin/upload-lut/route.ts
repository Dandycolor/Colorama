import { NextResponse, type NextRequest } from 'next/server'
import { verifyAdminToken } from '@/lib/auth'
import { storage } from '@/lib/storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Compact LUTs (.clut, gzip) are well under 1 MB, far below the 4.5 MB
// function body limit, so they go through this route instead of a
// client-side Blob upload.
const MAX_BYTES = 4 * 1024 * 1024

export async function POST(request: NextRequest): Promise<NextResponse> {
  const token = request.headers.get('authorization')?.replace('Bearer ', '')
  if (!token || !verifyAdminToken(token)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const formData = await request.formData()
    const file = formData.get('file')
    const pathname = formData.get('pathname')

    if (!(file instanceof Blob) || typeof pathname !== 'string') {
      return NextResponse.json({ error: 'Missing file or pathname' }, { status: 400 })
    }
    if (!/^presets\/luts\/[\w.\- ]+$/.test(pathname)) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'LUT file too large' }, { status: 413 })
    }

    await storage.put(pathname, file, 'application/octet-stream')
    return NextResponse.json({ pathname })
  } catch (error) {
    console.error('Upload error:', error)
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
  }
}
