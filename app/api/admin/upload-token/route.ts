import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { NextResponse, type NextRequest } from 'next/server'
import { verifyAdminToken } from '@/lib/auth'

export async function POST(request: NextRequest) {
  console.log('[v0] upload-token POST called')
  const body = await request.json() as HandleUploadBody
  console.log('[v0] body type:', body.type)

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        console.log('[v0] onBeforeGenerateToken called, pathname:', pathname)
        // Verify admin token from client payload
        const payload = clientPayload ? JSON.parse(clientPayload) : {}
        const token = payload.token
        
        console.log('[v0] Token present:', !!token)
        
        if (!token || !verifyAdminToken(token)) {
          console.log('[v0] Unauthorized')
          throw new Error('Unauthorized')
        }
        
        // Validate pathname starts with presets/luts/
        if (!pathname.startsWith('presets/luts/')) {
          throw new Error('Invalid upload path')
        }
        
        console.log('[v0] Token verified, returning config')
        
        return {
          allowedContentTypes: [
            'application/octet-stream',
            'text/plain',
            'application/x-cube',
          ],
          maximumSizeInBytes: 50 * 1024 * 1024, // 50MB
        }
      },
      onUploadCompleted: async ({ blob }) => {
        console.log('[v0] Upload completed:', blob.pathname)
      },
    })
    
    console.log('[v0] handleUpload returned:', jsonResponse)

    return NextResponse.json(jsonResponse)
  } catch (error) {
    console.error('Upload token error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Upload failed' },
      { status: 400 }
    )
  }
}
