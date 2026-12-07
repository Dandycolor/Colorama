import { NextRequest, NextResponse } from 'next/server'
import { verifyAdminToken } from '@/lib/auth'

// GET - Get Blob upload token for direct browser uploads
export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization')
    const token = authHeader?.replace('Bearer ', '')
    
    if (!token || !verifyAdminToken(token)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    
    // Return token for direct Blob uploads
    const blobToken = process.env.BLOB_READ_WRITE_TOKEN
    if (!blobToken) {
      return NextResponse.json({ error: 'Blob token not configured' }, { status: 500 })
    }
    
    return NextResponse.json({ token: blobToken })
  } catch (error) {
    console.error('Error getting blob token:', error)
    return NextResponse.json({ error: 'Failed to get upload token' }, { status: 500 })
  }
}
