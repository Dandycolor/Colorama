// Minimal Telegram Bot API client (server only).

import crypto from "crypto"

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || ""
const API = `https://api.telegram.org/bot${TOKEN}`

export interface TgUser {
  id: number
  is_bot: boolean
  first_name: string
  username?: string
}

export interface TgPhotoSize {
  file_id: string
  width: number
  height: number
  file_size?: number
}

export interface TgDocument {
  file_id: string
  file_name?: string
  mime_type?: string
  file_size?: number
}

export interface TgInlineButton {
  text: string
  callback_data: string
}

export interface TgMessage {
  message_id: number
  from?: TgUser
  chat: { id: number; type: string }
  text?: string
  entities?: { type: string; offset: number; length: number; url?: string }[]
  caption?: string
  photo?: TgPhotoSize[]
  document?: TgDocument
  media_group_id?: string
  reply_markup?: { inline_keyboard: TgInlineButton[][] }
}

export interface TgCallbackQuery {
  id: string
  from: TgUser
  message?: TgMessage
  data?: string
}

export interface TgUpdate {
  update_id: number
  message?: TgMessage
  callback_query?: TgCallbackQuery
}

export function botConfigured() {
  return !!TOKEN
}

/** Secret Telegram echoes in X-Telegram-Bot-Api-Secret-Token; derived so no extra env var is needed. */
export function webhookSecret() {
  return crypto.createHash("sha256").update(`colorama-webhook:${TOKEN}`).digest("hex").slice(0, 48)
}

export async function tg<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  })
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string }
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description ?? res.status}`)
  return data.result as T
}

export async function sendDocument(
  chatId: number,
  file: Buffer,
  fileName: string,
  extra: { caption?: string; reply_to_message_id?: number } = {},
) {
  const form = new FormData()
  form.append("chat_id", String(chatId))
  form.append("document", new Blob([file as BlobPart], { type: "image/jpeg" }), fileName)
  if (extra.caption) form.append("caption", extra.caption)
  if (extra.reply_to_message_id) {
    form.append("reply_parameters", JSON.stringify({ message_id: extra.reply_to_message_id, allow_sending_without_reply: true }))
  }
  // Keep the file a file: no Telegram-side recompression.
  form.append("disable_content_type_detection", "true")
  const res = await fetch(`${API}/sendDocument`, { method: "POST", body: form })
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string }
  if (!data.ok) throw new Error(`Telegram sendDocument: ${data.description ?? res.status}`)
}

export async function sendPhoto(
  chatId: number,
  file: Buffer,
  extra: { caption?: string; reply_markup?: { inline_keyboard: TgInlineButton[][] } } = {},
) {
  const form = new FormData()
  form.append("chat_id", String(chatId))
  form.append("photo", new Blob([file as BlobPart], { type: "image/jpeg" }), "styles.jpg")
  if (extra.caption) form.append("caption", extra.caption)
  if (extra.reply_markup) form.append("reply_markup", JSON.stringify(extra.reply_markup))
  const res = await fetch(`${API}/sendPhoto`, { method: "POST", body: form })
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string }
  if (!data.ok) throw new Error(`Telegram sendPhoto: ${data.description ?? res.status}`)
}

/** Bots may download files up to 20 MB. */
export const MAX_DOWNLOAD = 20 * 1024 * 1024

export async function downloadFile(fileId: string): Promise<Buffer> {
  const file = await tg<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId })
  if (!file.file_path) throw new Error("File is not available")
  const res = await fetch(`https://api.telegram.org/file/bot${TOKEN}/${file.file_path}`)
  if (!res.ok) throw new Error(`Download failed: ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}
