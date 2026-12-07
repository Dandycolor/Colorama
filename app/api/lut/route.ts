import { type NextRequest, NextResponse } from 'next/server'
import { storage } from '@/lib/storage'

// LUT files never change in place (each upload gets a new pathname), so the
// browser and the Vercel CDN may cache them; the ETag covers anything else.
const CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'

// Serve private LUT files to users
export async function GET(request: NextRequest) {
  const pathname = request.nextUrl.searchParams.get('pathname')
  if (!pathname) {
    return NextResponse.json({ error: 'Missing pathname' }, { status: 400 })
  }
  if (!pathname.startsWith('presets/luts/')) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  try {
    const result = await storage.get(pathname, request.headers.get('if-none-match') ?? undefined)
    if (!result) {
      return new NextResponse('Not found', { status: 404 })
    }
    if (result === 'not-modified') {
      return new NextResponse(null, { status: 304, headers: { 'Cache-Control': CACHE_CONTROL } })
    }
    return new NextResponse(result.stream, {
      headers: {
        'Content-Type': result.contentType,
        ETag: result.etag,
        'Cache-Control': CACHE_CONTROL,
      },
    })
  } catch (error) {
    console.error('Error serving LUT file:', error)
    return NextResponse.json({ error: 'Failed to serve file' }, { status: 500 })
  }
}
