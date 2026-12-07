import { put } from '@vercel/blob'
import { NextResponse, type NextRequest } from 'next/server'
import { verifyAdminToken } from '@/lib/auth'

// Route segment config to increase body size limit (50MB)
export const runtime = 'nodejs'
export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const authHeader = request.headers.get('authorization')
    const token = authHeader?.replace('Bearer ', '')
    
    if (!token || !verifyAdminToken(token)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    
    const formData = await request.formData()
    const file = formData.get('file') as File
    const pathname = formData.get('pathname') as string
    
    if (!file || !pathname) {
      return NextResponse.json({ error: 'Missing file or pathname' }, { status: 400 })
    }
    
    // Upload to Vercel Blob (private store)
    const blob = await put(pathname, file, {
      access: 'private',
      contentType: file.type || 'application/octet-stream',
    })
    
    // Return pathname for private blob access
    return NextResponse.json({ url: blob.url, pathname: blob.pathname })
  } catch (error) {
    console.error('Upload error:', error)
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 }
    )
  }
}
