"use client"

import { useCallback, useEffect, useState } from "react"
import { Bot, Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { getToken } from "./admin-api"

interface Status {
  configured: boolean
  username?: string
  webhook?: string
  expected?: string
  connected?: boolean
  pending?: number
  lastError?: string
  allowed?: string
  public?: boolean
  error?: string
}

async function call(method: "GET" | "POST") {
  const res = await fetch("/api/admin/telegram", {
    method,
    headers: { Authorization: `Bearer ${getToken() ?? ""}` },
    cache: "no-store",
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok && method === "POST") throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

/** Telegram bot status and a one-click webhook connection. */
export function BotPanel({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setStatus(await call("GET"))
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const connect = async () => {
    const replacing = status?.webhook && !status.connected
    if (replacing && !confirm(`The bot currently sends updates to:\n${status!.webhook}\n\nRedirect it to this site?`)) return
    setBusy(true)
    setError(null)
    try {
      await call("POST")
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="border-b border-border bg-card px-4 py-3 text-sm">
      <div className="flex items-center gap-2 mb-2">
        <Bot className="w-4 h-4" />
        <span className="font-medium flex-1">Telegram bot</span>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      </div>
      {!status ? (
        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
      ) : !status.configured ? (
        <p className="text-muted-foreground">TELEGRAM_BOT_TOKEN is not set in the Vercel project.</p>
      ) : (
        <div className="space-y-1.5 text-xs">
          {status.username && (
            <p>
              Bot:{" "}
              <a className="underline" href={`https://t.me/${status.username}`} target="_blank" rel="noreferrer">
                @{status.username}
              </a>
            </p>
          )}
          <p>
            Status:{" "}
            {status.connected ? (
              <span className="text-green-500">connected to this site</span>
            ) : status.webhook ? (
              <span className="text-amber-500">sends updates elsewhere ({status.webhook})</span>
            ) : (
              <span className="text-muted-foreground">not connected</span>
            )}
            {!!status.pending && ` · ${status.pending} pending`}
          </p>
          {status.lastError && <p className="text-destructive">Last error: {status.lastError}</p>}
          <p className="text-muted-foreground">
            Access: {status.public ? "everyone (BOT_PUBLIC=1)" : `only ${status.allowed || "ADMIN_TELEGRAM_ID"}`} — add
            more Telegram IDs to BOT_ALLOWED_USERS (comma separated) in Vercel.
          </p>
          {status.error && <p className="text-destructive">{status.error}</p>}
          {error && <p className="text-destructive">{error}</p>}
          {!status.connected && (
            <Button size="sm" className="h-7 text-xs mt-1" onClick={connect} disabled={busy}>
              {busy && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
              Connect bot to this site
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
