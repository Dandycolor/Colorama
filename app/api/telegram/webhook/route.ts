import { after, type NextRequest, NextResponse } from 'next/server'
import { handleUpdate } from '@/lib/server/bot'
import { botConfigured, webhookSecret, type TgUpdate } from '@/lib/server/telegram'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// A full-size photo: download + decode + render + encode + upload.
export const maxDuration = 60

export async function POST(request: NextRequest) {
  if (!botConfigured()) return NextResponse.json({ error: 'Bot not configured' }, { status: 503 })
  if (request.headers.get('x-telegram-bot-api-secret-token') !== webhookSecret()) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const update = (await request.json()) as TgUpdate
  // Answer Telegram right away (it retries slow webhooks); work continues after the response.
  after(() => handleUpdate(update))
  return NextResponse.json({ ok: true })
}
