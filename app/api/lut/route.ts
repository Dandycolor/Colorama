import { get } from '@vercel/blob'
import { type NextRequest, NextResponse } from 'next/server'

// Serve private LUT files to users
export async function GET(request: NextRequest) {
  try {
    const pathname = request.nextUrl.searchParams.get('pathname')
    
    console.log('[v0] GET /api/lut called with pathname:', pathname)
    
    if (!pathname) {
      console.log('[v0] Missing pathname')
      return NextResponse.json({ error: 'Missing pathname' }, { status: 400 })
    }
    
    console.log('[v0] Fetching from Blob with access: private')
    const result = await get(pathname, {
      access: 'private',
      ifNoneMatch: request.headers.get('if-none-match') ?? undefined,
    })
    
    if (!result) {
      console.log('[v0] Result is null/undefined')
      return new NextResponse('Not found', { status: 404 })
    }
    
    console.log('[v0] Got result, statusCode:', result.statusCode, 'contentType:', result.blob.contentType)
    
    // Blob hasn't changed — use cached copy
    if (result.statusCode === 304) {
      console.log('[v0] Returning 304 Not Modified')
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: result.blob.etag,
          'Cache-Control': 'private, no-cache',
        },
      })
    }
    
    console.log('[v0] Streaming LUT file')
    return new NextResponse(result.stream, {
      headers: {
        'Content-Type': result.blob.contentType || 'application/octet-stream',
        ETag: result.blob.etag,
        'Cache-Control': 'private, no-cache',
      },
    })
  } catch (error) {
    console.error('[v0] Error serving LUT file:', error)
    return NextResponse.json({ error: `Failed to serve file: ${error instanceof Error ? error.message : 'Unknown'}` }, { status: 500 })
  }
}
