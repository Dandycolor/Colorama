// Colorama Telegram bot: batch retouch with the presets from the admin.
//
// Per-chat settings (preset, auto strength) live in the bot's pinned
// "settings" message in that chat: its text ends with a machine-readable
// "#cfg" line and getChat returns it. No database needed.

import { getPublishedPresets } from "../preset-store"
import type { PresetMetadata } from "../preset-schema"
import { compactPresetName, presetDisplayName } from "../preset-names"
import { autoReason } from "./auto-reason"
import { renderContactSheets } from "./contact-sheet"
import { retouch } from "./retouch"
import fs from "fs/promises"
import path from "path"
import {
  downloadFile,
  MAX_DOWNLOAD,
  sendDocument,
  sendPhoto,
  tg,
  type TgCallbackQuery,
  type TgInlineButton,
  type TgMessage,
  type TgUpdate,
} from "./telegram"

interface ChatConfig {
  presetId: string | null
  auto: boolean
  page: number
  /** file_id of the last photo sent, for style previews. */
  lastFile: string | null
}

const DEFAULT_CONFIG: ChatConfig = { presetId: null, auto: true, page: 0, lastFile: null }
const PER_ROW = 2
const ROWS_PER_PAGE = 6
const PER_PAGE = PER_ROW * ROWS_PER_PAGE

/** "7 · Polaroid 690 muted", trimmed to fit a button. */
function buttonLabel(p: PresetMetadata, selected: boolean) {
  const name = compactPresetName(p)
  const text = name === p.shortName ? p.shortName : `${p.shortName} · ${name}`
  const short = text.length > 30 ? `${text.slice(0, 29)}…` : text
  return selected ? `✓ ${short}` : short
}

const IMAGE_EXT = /\.(jpe?g|png|webp|tiff?|avif)$/i

// ---- Access -------------------------------------------------------------

function allowedUsers(): Set<string> {
  const ids = [process.env.ADMIN_TELEGRAM_ID, ...(process.env.BOT_ALLOWED_USERS || "").split(/[,\s]+/)]
  return new Set(ids.filter((x): x is string => !!x && /^\d+$/.test(x)))
}

function isAllowed(userId: number | undefined) {
  if (!userId) return false
  if (process.env.BOT_PUBLIC === "1") return true
  return allowedUsers().has(String(userId))
}

// ---- Settings message ---------------------------------------------------

// Settings are stored in an invisible link on the message's first emoji
// (older messages had a visible "#cfg ..." line; still understood).
const SITE = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || "v0-colorama.vercel.app"}`
const CFG_MARK = "#cfg="

function parseConfig(msg: TgMessage | undefined): ChatConfig | null {
  let raw: string | null = null
  const link = msg?.entities?.find((e) => e.type === "text_link" && e.url?.includes(CFG_MARK))
  if (link?.url) raw = decodeURIComponent(link.url.slice(link.url.indexOf(CFG_MARK) + CFG_MARK.length))
  else raw = msg?.text?.split("\n").find((l) => l.startsWith("#cfg "))?.slice(5) ?? null
  if (raw === null) return null
  const cfg: ChatConfig = { ...DEFAULT_CONFIG }
  for (const part of raw.split(";")) {
    const [k, v] = part.split("=")
    if (k === "p") cfg.presetId = v || null
    if (k === "a") cfg.auto = v !== "0"
    if (k === "pg") cfg.page = Math.max(0, Number(v) || 0)
    if (k === "l") cfg.lastFile = v || null
  }
  return cfg
}

async function readConfig(chatId: number): Promise<{ cfg: ChatConfig; messageId: number | null }> {
  const chat = await tg<{ pinned_message?: TgMessage }>("getChat", { chat_id: chatId })
  const pinned = chat.pinned_message
  const cfg = pinned?.from?.is_bot ? parseConfig(pinned) : null
  return cfg ? { cfg, messageId: pinned!.message_id } : { cfg: { ...DEFAULT_CONFIG }, messageId: null }
}

function settingsView(cfg: ChatConfig, presets: PresetMetadata[]) {
  const current = presets.find((p) => p.id === cfg.presetId)
  const pages = Math.max(1, Math.ceil(presets.length / PER_PAGE))
  const page = Math.min(cfg.page, pages - 1)

  const text = [
    "🎞 Colorama — настройки",
    "",
    `Пресет: ${current ? `${current.shortName} · ${presetDisplayName(current)}` : "не выбран"}`,
    `Сила: ${cfg.auto ? "авто — подбирается под каждое фото" : "как в пресете"}`,
    "",
    "Пришли фото — лучше файлом (без сжатия), можно сразу пачкой.",
    "В подписи к фото можно указать другой пресет и силу: «S2» или «S2 70».",
    "«Превью стилей» покажет все стили на твоём последнем фото.",
  ].join("\n")
  const raw = `p=${cfg.presetId ?? ""};a=${cfg.auto ? 1 : 0};pg=${page};l=${cfg.lastFile ?? ""}`
  // The leading "🎞" (2 UTF-16 units) carries the settings as a link.
  const entities = [{ type: "text_link", offset: 0, length: 2, url: `${SITE}/${CFG_MARK}${encodeURIComponent(raw)}` }]

  const slice = presets.slice(page * PER_PAGE, (page + 1) * PER_PAGE)
  const rows: TgInlineButton[][] = []
  for (let i = 0; i < slice.length; i += PER_ROW) {
    rows.push(
      slice.slice(i, i + PER_ROW).map((p) => ({
        text: buttonLabel(p, p.id === cfg.presetId),
        callback_data: `p:${p.id}`.slice(0, 64),
      })),
    )
  }
  if (pages > 1) {
    rows.push([
      { text: "◀", callback_data: `pg:${(page - 1 + pages) % pages}` },
      { text: `${page + 1}/${pages}`, callback_data: "noop" },
      { text: "▶", callback_data: `pg:${(page + 1) % pages}` },
    ])
  }
  rows.push([
    { text: "🖼 Превью стилей", callback_data: "sheet" },
    { text: cfg.auto ? "Авто-сила: вкл ✓" : "Авто-сила: выкл", callback_data: `a:${cfg.auto ? 0 : 1}` },
  ])
  return { text, entities, link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: rows } }
}

async function enabledPresets() {
  return (await getPublishedPresets()).filter((p) => p.enabled !== false)
}

async function sendSettings(chatId: number, cfg: ChatConfig) {
  const view = settingsView(cfg, await enabledPresets())
  const msg = await tg<TgMessage>("sendMessage", { chat_id: chatId, ...view })
  await tg("pinChatMessage", { chat_id: chatId, message_id: msg.message_id, disable_notification: true }).catch(() => {})
}

// ---- Handlers -----------------------------------------------------------

/** Saves settings into the pinned settings message (or posts a new one). */
async function saveConfig(chatId: number, cfg: ChatConfig, messageId: number | null) {
  const view = settingsView(cfg, await enabledPresets())
  if (messageId) {
    try {
      await tg("editMessageText", { chat_id: chatId, message_id: messageId, ...view })
      return
    } catch (err) {
      if (String(err).includes("not modified")) return
      // Message gone or too old to edit: fall through and post a fresh one.
    }
  }
  await sendSettings(chatId, cfg)
}

const TEST_PHOTO = path.join(process.cwd(), "public/test-photo.webp")

/** Contact sheets of all styles on the chat's last photo (or the bundled sample). */
async function sendStyleSheets(chatId: number, cfg: ChatConfig) {
  await tg("sendChatAction", { chat_id: chatId, action: "upload_photo" }).catch(() => {})
  let input: Buffer | null = null
  if (cfg.lastFile) input = await downloadFile(cfg.lastFile).catch(() => null)
  const sample = !input
  if (!input) input = await fs.readFile(TEST_PHOTO)

  const presets = await enabledPresets()
  const sheets = await renderContactSheets(input, presets, { auto: cfg.auto })
  for (const [i, sheet] of sheets.entries()) {
    const keyboard: TgInlineButton[][] = []
    for (let j = 0; j < sheet.presets.length; j += 3) {
      keyboard.push(
        sheet.presets.slice(j, j + 3).map((p) => ({
          text: p.id === cfg.presetId ? `✓ ${p.shortName}` : p.shortName,
          callback_data: `p:${p.id}`.slice(0, 64),
        })),
      )
    }
    const from = i * 12 + 1
    await sendPhoto(chatId, sheet.jpeg, {
      caption:
        `Стили ${from}–${from + sheet.presets.length - 1} из ${presets.length}` +
        (sample ? " · на примере (пришли своё фото, чтобы увидеть на нём)" : " · на твоём последнем фото") +
        "\nНажми код, чтобы выбрать стиль.",
      reply_markup: { inline_keyboard: keyboard },
    })
  }
}

async function onCallback(q: TgCallbackQuery) {
  const msg = q.message
  if (!msg || !isAllowed(q.from.id)) {
    await tg("answerCallbackQuery", { callback_query_id: q.id, text: "Нет доступа" })
    return
  }
  const chatId = msg.chat.id
  // Buttons live on the settings message itself, or on a style sheet (then the pinned settings are used).
  const own = parseConfig(msg)
  const { cfg, messageId } = own ? { cfg: own, messageId: msg.message_id } : await readConfig(chatId)
  const [kind, value] = (q.data ?? "").split(/:(.*)/)

  if (kind === "sheet") {
    await tg("answerCallbackQuery", { callback_query_id: q.id, text: "Готовлю превью…" })
    try {
      await sendStyleSheets(chatId, cfg)
    } catch (err) {
      console.error("Style sheet failed", err)
      await tg("sendMessage", { chat_id: chatId, text: "Не получилось собрать превью стилей." }).catch(() => {})
    }
    return
  }

  let toast = ""
  if (kind === "p") {
    cfg.presetId = value
    const p = (await enabledPresets()).find((x) => x.id === value)
    toast = p ? `Выбран ${p.shortName} · ${presetDisplayName(p)}` : "Пресет выбран"
  } else if (kind === "a") {
    cfg.auto = value === "1"
    toast = cfg.auto ? "Авто-сила включена" : "Авто-сила выключена"
  } else if (kind === "pg") {
    cfg.page = Number(value) || 0
  } else {
    await tg("answerCallbackQuery", { callback_query_id: q.id })
    return
  }
  await saveConfig(chatId, cfg, messageId)
  if (messageId) {
    // Whatever settings message was tapped becomes the one the bot reads.
    await tg("pinChatMessage", { chat_id: chatId, message_id: messageId, disable_notification: true }).catch(() => {})
  }
  await tg("answerCallbackQuery", { callback_query_id: q.id, text: toast.slice(0, 190) || undefined })
}

function pickFile(msg: TgMessage): { fileId: string; size?: number; name: string; compressed: boolean } | null {
  const doc = msg.document
  if (doc && (doc.mime_type?.startsWith("image/") || IMAGE_EXT.test(doc.file_name ?? ""))) {
    return { fileId: doc.file_id, size: doc.file_size, name: doc.file_name ?? "photo.jpg", compressed: false }
  }
  if (msg.photo?.length) {
    const largest = msg.photo[msg.photo.length - 1]
    return { fileId: largest.file_id, size: largest.file_size, name: `photo_${msg.message_id}.jpg`, compressed: true }
  }
  return null
}

/** Caption like "S2" or "s2 70" picks a preset (and manual strength) for this photo only. */
function captionOverride(caption: string | undefined, presets: PresetMetadata[]) {
  const m = caption?.trim().match(/^(\S+)(?:\s+(\d{1,3})%?)?$/)
  if (!m) return null
  const preset = presets.find((p) => p.shortName.toLowerCase() === m[1].toLowerCase())
  if (!preset) return null
  const strength = m[2] !== undefined ? Math.max(0, Math.min(100, Number(m[2]))) : undefined
  return { preset, strength }
}

async function onPhoto(msg: TgMessage) {
  const chatId = msg.chat.id
  const file = pickFile(msg)
  if (!file) return
  const reply = (text: string) =>
    tg("sendMessage", { chat_id: chatId, text, reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } })

  if (file.size && file.size > MAX_DOWNLOAD) {
    await reply("Файл больше 20 МБ — Telegram не отдаёт ботам такие файлы. Пришли JPEG поменьше.")
    return
  }

  const [{ cfg, messageId }, presets] = await Promise.all([readConfig(chatId), enabledPresets()])
  const override = captionOverride(msg.caption, presets)
  const preset = override?.preset ?? presets.find((p) => p.id === cfg.presetId)
  if (!preset) {
    await reply("Сначала выбери пресет 👇")
    await sendSettings(chatId, cfg)
    return
  }

  await tg("sendChatAction", { chat_id: chatId, action: "upload_document" }).catch(() => {})
  const input = await downloadFile(file.fileId)
  const manual = override?.strength
  const result = await retouch(
    input,
    manual !== undefined ? { ...preset, intensity: manual } : preset,
    { auto: manual === undefined && cfg.auto },
  )

  const strengthText =
    result.strength === null
      ? ""
      : manual !== undefined
        ? ` · сила ${result.strength}%`
        : cfg.auto
          ? ` · сила ${result.strength}% (авто${result.autoReason && result.autoReason !== "none" ? `: ${autoReason(result.autoReason)}` : ""})`
          : ` · сила ${result.strength}%`
  const hint = file.compressed ? "\nФото пришло сжатым — для полного качества отправляй файлом." : ""
  const base = file.name.replace(/\.[^.]+$/, "")
  const name = presetDisplayName(preset)
  await sendDocument(chatId, result.jpeg, `${base}_${preset.shortName}.jpg`, {
    caption: `${preset.shortName}${name !== preset.shortName ? ` · ${name}` : ""}${strengthText}${hint}`,
    reply_to_message_id: msg.message_id,
  })
  // Remember it for "Превью стилей".
  if (messageId && cfg.lastFile !== file.fileId) {
    await saveConfig(chatId, { ...cfg, lastFile: file.fileId }, messageId).catch(() => {})
  }
}

async function onMessage(msg: TgMessage) {
  const chatId = msg.chat.id
  if (!isAllowed(msg.from?.id)) {
    await tg("sendMessage", {
      chat_id: chatId,
      text: `Это закрытый бот. Твой Telegram ID: ${msg.from?.id ?? "?"} — передай его владельцу, чтобы получить доступ.`,
    })
    return
  }
  const text = msg.text?.trim() ?? ""
  if (/^\/(start|help|settings|presets)\b/.test(text)) {
    const { cfg } = await readConfig(chatId)
    await sendSettings(chatId, cfg)
    return
  }
  if (msg.photo || msg.document) {
    try {
      await onPhoto(msg)
    } catch (err) {
      console.error("Retouch failed", err)
      await tg("sendMessage", {
        chat_id: chatId,
        text: "Не получилось обработать это фото. Поддерживаются JPEG, PNG, WebP и TIFF (HEIC пока нет).",
        reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
      }).catch(() => {})
    }
    return
  }
  if (text) {
    await tg("sendMessage", { chat_id: chatId, text: "Пришли фото или открой настройки: /settings" })
  }
}

export async function handleUpdate(update: TgUpdate) {
  try {
    if (update.callback_query) await onCallback(update.callback_query)
    else if (update.message) await onMessage(update.message)
  } catch (err) {
    console.error("Bot update failed", update.update_id, err)
  }
}
