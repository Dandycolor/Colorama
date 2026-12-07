import { get } from '@vercel/blob'
import { type NextRequest, NextResponse } from 'next/server'

// LUTs are ~1 MB and rarely change: let the browser and the Vercel CDN cache
// them, revalidating with the blob ETag after that.
const CACHE_CONTROL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'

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
    const result = await get(pathname, {
      access: 'private',
      ifNoneMatch: request.headers.get('if-none-match') ?? undefined,
    })

    if (!result) {
      return new NextResponse('Not found', { status: 404 })
    }

    if (result.statusCode === 304) {
      return new NextResponse(null, {
        status: 304,
        headers: { ETag: result.blob.etag, 'Cache-Control': CACHE_CONTROL },
      })
    }

    return new NextResponse(result.stream, {
      headers: {
        'Content-Type': result.blob.contentType || 'application/octet-stream',
        ETag: result.blob.etag,
        'Cache-Control': CACHE_CONTROL,
      },
    })
  } catch (error) {
    console.error('Error serving LUT file:', error)
    return NextResponse.json({ error: 'Failed to serve file' }, { status: 500 })
  }
}
