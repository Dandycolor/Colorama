import { type NextRequest, NextResponse } from 'next/server'
import { verifyAdminToken } from '@/lib/auth'
import { botConfigured, tg, webhookSecret } from '@/lib/server/telegram'

export const dynamic = 'force-dynamic'

function authorized(request: NextRequest) {
  const token = request.headers.get('authorization')?.replace('Bearer ', '')
  return !!token && verifyAdminToken(token)
}

function webhookUrl(request: NextRequest) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  return `https://${host}/api/telegram/webhook`
}

interface WebhookInfo {
  url: string
  pending_update_count: number
  last_error_message?: string
  last_error_date?: number
}

// GET - bot and webhook status
export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!botConfigured()) return NextResponse.json({ configured: false })
  try {
    const [me, hook] = await Promise.all([
      tg<{ username: string }>('getMe'),
      tg<WebhookInfo>('getWebhookInfo'),
    ])
    return NextResponse.json({
      configured: true,
      username: me.username,
      webhook: hook.url,
      expected: webhookUrl(request),
      connected: hook.url === webhookUrl(request),
      pending: hook.pending_update_count,
      lastError: hook.last_error_message,
      allowed: [process.env.ADMIN_TELEGRAM_ID, process.env.BOT_ALLOWED_USERS].filter(Boolean).join(', '),
      public: process.env.BOT_PUBLIC === '1',
    })
  } catch (error) {
    return NextResponse.json({ configured: true, error: (error as Error).message }, { status: 502 })
  }
}

// POST - point the bot's webhook at this deployment
export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!botConfigured()) return NextResponse.json({ error: 'TELEGRAM_BOT_TOKEN is not set' }, { status: 400 })
  if (request.headers.get('host')?.startsWith('localhost')) {
    return NextResponse.json({ error: 'Telegram cannot reach localhost — connect from the deployed site' }, { status: 400 })
  }
  try {
    await tg('setWebhook', {
      url: webhookUrl(request),
      secret_token: webhookSecret(),
      allowed_updates: ['message', 'callback_query'],
      max_connections: 10,
    })
    await tg('setMyCommands', {
      commands: [
        { command: 'settings', description: 'Пресет и сила' },
        { command: 'help', description: 'Как пользоваться' },
      ],
    })
    return NextResponse.json({ ok: true })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 502 })
  }
}
