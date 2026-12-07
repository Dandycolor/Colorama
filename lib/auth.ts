import crypto from 'crypto'

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production'
const ADMIN_TELEGRAM_ID = process.env.ADMIN_TELEGRAM_ID || ''
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || ''

export interface TelegramUser {
  id: number
  first_name: string
  last_name?: string
  username?: string
  photo_url?: string
  auth_date: number
  hash: string
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(String(a))
  const bb = Buffer.from(String(b))
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb)
}

// Verify Telegram Login Widget data
export function verifyTelegramAuth(data: TelegramUser): boolean {
  if (!TELEGRAM_BOT_TOKEN) {
    console.error('TELEGRAM_BOT_TOKEN not set')
    return false
  }
  
  const { hash, ...userData } = data
  
  // Create data check string
  const dataCheckArr = Object.entries(userData)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
  const dataCheckString = dataCheckArr.join('\n')
  
  // Create secret key from bot token
  const secretKey = crypto.createHash('sha256').update(TELEGRAM_BOT_TOKEN).digest()
  
  // Calculate hash
  const calculatedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex')
  
  // Verify hash matches
  if (!safeEqual(calculatedHash, hash)) {
    return false
  }
  
  // Check auth_date is not too old (24 hours)
  const authDate = data.auth_date * 1000
  const now = Date.now()
  if (now - authDate > 24 * 60 * 60 * 1000) {
    return false
  }
  
  return true
}

// Check if user is admin
export function isAdmin(telegramId: number): boolean {
  return telegramId.toString() === ADMIN_TELEGRAM_ID
}

// Create simple JWT-like token
export function createAdminToken(telegramId: number): string {
  const payload = {
    telegramId,
    isAdmin: true,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
  }
  const payloadStr = Buffer.from(JSON.stringify(payload)).toString('base64')
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(payloadStr)
    .digest('hex')
  return `${payloadStr}.${signature}`
}

// Verify admin token
export function verifyAdminToken(token: string): boolean {
  try {
    const [payloadStr, signature] = token.split('.')
    
    // Verify signature
    const expectedSignature = crypto
      .createHmac('sha256', JWT_SECRET)
      .update(payloadStr)
      .digest('hex')
    
    if (!safeEqual(signature, expectedSignature)) {
      return false
    }
    
    // Parse and check expiration
    const payload = JSON.parse(Buffer.from(payloadStr, 'base64').toString())
    
    if (!payload.isAdmin || payload.exp < Date.now()) {
      return false
    }
    
    return true
  } catch {
    return false
  }
}

// Decode token to get user info
export function decodeToken(token: string): { telegramId: number; isAdmin: boolean } | null {
  try {
    const [payloadStr] = token.split('.')
    const payload = JSON.parse(Buffer.from(payloadStr, 'base64').toString())
    return payload
  } catch {
    return null
  }
}
