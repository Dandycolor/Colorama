import { type NextRequest, NextResponse } from 'next/server'
import { verifyTelegramAuth, isAdmin, createAdminToken, type TelegramUser } from '@/lib/auth'

export async function POST(request: NextRequest) {
  try {
    const data: TelegramUser = await request.json()
    
    // Verify Telegram auth data
    if (!verifyTelegramAuth(data)) {
      return NextResponse.json({ error: 'Invalid authentication data' }, { status: 401 })
    }
    
    // Check if user is admin
    if (!isAdmin(data.id)) {
      return NextResponse.json({ error: 'Access denied. You are not an admin.' }, { status: 403 })
    }
    
    // Create admin token
    const token = createAdminToken(data.id)
    
    return NextResponse.json({
      token,
      user: {
        id: data.id,
        firstName: data.first_name,
        lastName: data.last_name,
        username: data.username,
        photoUrl: data.photo_url,
      },
    })
  } catch (error) {
    console.error('Auth error:', error)
    return NextResponse.json({ error: 'Authentication failed' }, { status: 500 })
  }
}
