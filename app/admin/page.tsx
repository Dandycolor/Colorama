'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ArrowLeft, LogOut, GripVertical, Trash2, Upload, Zap, Loader2, Search, LayoutGrid, SlidersHorizontal, Bot } from 'lucide-react'
import type { PresetMetadata } from '@/lib/preset-schema'
import { cn } from '@/lib/utils'
import {
  adminApi,
  AuthError,
  convertLegacyLUT,
  getToken,
  isCompactLUT,
  isImportable,
  makeDrafts,
  TOKEN_KEY,
  type ImportDraft,
} from '@/components/admin/admin-api'
import { ImportPanel } from '@/components/admin/import-panel'
import { PresetEditor } from '@/components/admin/preset-editor'
import { AdminGallery } from '@/components/admin/admin-gallery'
import { useTestPhoto } from '@/components/admin/preset-preview'
import { BotPanel } from '@/components/admin/bot-panel'
import { needsName, presetDisplayName } from '@/lib/preset-names'

type Filter = 'all' | 'on' | 'off'

export default function AdminPage() {
  const router = useRouter()
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [presets, setPresets] = useState<PresetMetadata[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [drafts, setDrafts] = useState<ImportDraft[] | null>(null)
  const [category, setCategory] = useState<string>('all')
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [converting, setConverting] = useState<string | null>(null)
  const [view, setView] = useState<'gallery' | 'editor'>('gallery')
  const [showBot, setShowBot] = useState(false)
  const testPhoto = useTestPhoto()
  const fileInput = useRef<HTMLInputElement>(null)

  // Drag state
  const dragIndex = useRef<number | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)

  const handleError = useCallback((err: unknown) => {
    if (err instanceof AuthError) {
      try {
        localStorage.removeItem(TOKEN_KEY)
      } catch {}
      setIsAuthenticated(false)
    }
    setError(err instanceof Error ? err.message : 'Something went wrong')
  }, [])

  // Mutations run one at a time: each is a read-modify-write of the preset
  // list on the server, so overlapping requests could drop each other's edits.
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  /** Runs a mutation that returns the full list, and shows the result. */
  const mutate = useCallback(
    (fn: () => Promise<{ presets: PresetMetadata[] }>) => {
      const run = queue.current.then(async () => {
        setError(null)
        try {
          const { presets } = await fn()
          setPresets(presets)
          return presets
        } catch (err) {
          handleError(err)
          return null
        }
      })
      queue.current = run
      return run
    },
    [handleError],
  )

  const fetchPresets = useCallback(() => mutate(adminApi.list), [mutate])

  useEffect(() => {
    if (getToken()) {
      setIsAuthenticated(true)
      void fetchPresets()
    }
    setIsLoading(false)
  }, [fetchPresets])

  const categories = useMemo(() => [...new Set(presets.map((p) => p.category))].sort(), [presets])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return presets.filter(
      (p) =>
        (category === 'all' || p.category === category) &&
        (filter === 'all' || (filter === 'on') === (p.enabled !== false)) &&
        (!q || p.name.toLowerCase().includes(q) || p.shortName.toLowerCase().includes(q)),
    )
  }, [presets, category, filter, query])

  // Only what is on screen: a hidden preset is never part of a bulk action.
  const picked = visible.filter((p) => checked.has(p.id))
  const selected = presets.find((p) => p.id === selectedId) ?? null
  const legacy = presets.filter((p) => p.lutPath && !isCompactLUT(p))
  const unnamed = presets.filter(needsName)
  const enabledCount = presets.filter((p) => p.enabled !== false).length

  const handleLogout = () => {
    try {
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem('admin_user')
    } catch {}
    setIsAuthenticated(false)
    router.push('/')
  }

  const pickFiles = (files: FileList | null) => {
    if (!files) return
    const list = Array.from(files).filter(isImportable)
    if (list.length === 0) {
      setError('No .cube, .3dl or .xmp files selected')
      return
    }
    setDrafts(makeDrafts(list, category === 'all' ? 'A' : category))
  }

  const toggle = (p: PresetMetadata, enabled: boolean) => {
    // Optimistic: flip immediately, the server answer replaces the list.
    setPresets((list) => list.map((x) => (x.id === p.id ? { ...x, enabled } : x)))
    void mutate(() => adminApi.update(p.id, { enabled }))
  }

  const setEnabled = (list: PresetMetadata[], enabled: boolean) => {
    const ids = list.filter((p) => (p.enabled !== false) !== enabled).map((p) => p.id)
    if (ids.length === 0) return
    const set = new Set(ids)
    setPresets((all) => all.map((x) => (set.has(x.id) ? { ...x, enabled } : x)))
    void mutate(() => adminApi.updateMany(ids, { enabled }))
  }

  const check = (id: string, on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const removePicked = async () => {
    const groups = [...new Set(picked.map((p) => p.category))].sort()
    const count = `${picked.length} preset${picked.length > 1 ? 's' : ''}`
    const where = `from group${groups.length > 1 ? 's' : ''} ${groups.join(', ')}`
    if (!confirm(`Delete ${count} ${where}? Their LUT files are deleted too. This can't be undone.`)) return
    const ids = picked.map((p) => p.id)
    setDeleting(true)
    const list = await mutate(() => adminApi.removeMany(ids))
    setDeleting(false)
    if (!list) return
    setChecked(new Set())
    if (selectedId && ids.includes(selectedId)) setSelectedId(null)
    // The group is gone: don't leave an empty list behind.
    if (!list.some((p) => p.category === category)) setCategory('all')
  }

  const save = async (fields: Partial<PresetMetadata>) => {
    if (!selected) return
    setSaving(true)
    await mutate(() => adminApi.update(selected.id, fields))
    setSaving(false)
  }

  const remove = async (p: PresetMetadata) => {
    if (!confirm(`Delete preset "${p.name}"? Its LUT file is deleted too.`)) return
    const list = await mutate(() => adminApi.remove(p.id))
    if (list && selectedId === p.id) setSelectedId(null)
  }

  const convertAll = async () => {
    for (const p of legacy) {
      setConverting(p.id)
      try {
        const fields = await convertLegacyLUT(p)
        await mutate(() => adminApi.update(p.id, fields))
      } catch (err) {
        handleError(err)
        break
      }
    }
    setConverting(null)
  }

  // Drag handlers (reorder within the full list)
  const handleDragStart = (e: React.DragEvent, id: string) => {
    dragIndex.current = presets.findIndex((p) => p.id === id)
    setDraggingId(id)
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDragEnter = (id: string) => {
    const to = presets.findIndex((p) => p.id === id)
    const from = dragIndex.current
    if (from === null || from === to || to < 0) return
    setPresets((prev) => {
      const updated = [...prev]
      const [moved] = updated.splice(from, 1)
      updated.splice(to, 0, moved)
      return updated
    })
    dragIndex.current = to
  }

  const handleDragEnd = () => {
    setDraggingId(null)
    dragIndex.current = null
    const order = presets.map((p) => p.id)
    void mutate(() => adminApi.reorder(order))
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-muted-foreground">Loading...</div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-6 p-4">
        <h1 className="text-2xl font-semibold text-foreground">Admin Access</h1>
        <p className="text-muted-foreground text-center max-w-md">
          Please login with Telegram to access the admin panel.
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div id="telegram-login-container" className="mt-4">
          <TelegramLoginButton
            onAuth={() => {
              setIsAuthenticated(true)
              void fetchPresets()
            }}
          />
        </div>
        <Button variant="ghost" onClick={() => router.push('/')} className="mt-4">
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Editor
        </Button>
      </div>
    )
  }

  return (
    <div className="h-[100dvh] flex flex-col bg-background">
      <header className="border-b border-border px-4 py-3 flex items-center gap-3 shrink-0">
        <Button variant="ghost" size="icon" onClick={() => router.push('/')}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <h1 className="text-lg font-semibold flex-1">Presets</h1>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".cube,.CUBE,.3dl,.3DL,.xmp,.XMP"
          className="hidden"
          onChange={(e) => {
            pickFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <Button variant={showBot ? 'secondary' : 'ghost'} size="sm" onClick={() => setShowBot((v) => !v)}>
          <Bot className="w-4 h-4 sm:mr-2" />
          <span className="hidden sm:inline">Bot</span>
        </Button>
        <Button size="sm" onClick={() => fileInput.current?.click()}>
          <Upload className="w-4 h-4 mr-2" />
          Import files
        </Button>
        <Button variant="ghost" size="sm" onClick={handleLogout}>
          <LogOut className="w-4 h-4 sm:mr-2" />
          <span className="hidden sm:inline">Logout</span>
        </Button>
      </header>
      {showBot && <BotPanel onClose={() => setShowBot(false)} />}

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* List */}
        <section className="lg:w-[460px] lg:border-r border-border flex flex-col min-h-0 shrink-0 max-h-[45vh] lg:max-h-none">
          <div className="p-3 space-y-2 border-b border-border">
            {error && <div className="p-2 bg-destructive/10 text-destructive rounded text-xs">{error}</div>}
            {legacy.length > 0 && (
              <div className="flex items-center gap-2 p-2 rounded bg-muted/50 text-xs">
                <span className="flex-1">
                  {legacy.length} preset{legacy.length > 1 ? 's use' : ' uses'} a full-size text LUT (slow to load in the
                  editor).
                </span>
                <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={convertAll} disabled={!!converting}>
                  {converting ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Zap className="w-3 h-3 mr-1" />}
                  Optimize
                </Button>
              </div>
            )}
            {unnamed.length > 0 && (
              <div className="flex items-center gap-2 p-2 rounded bg-muted/50 text-xs">
                <span className="flex-1">
                  {unnamed.length} preset{unnamed.length > 1 ? 's have' : ' has'} only a number as a name (e.g. “
                  {unnamed[0].name}” → “{presetDisplayName(unnamed[0])}”).
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 text-xs"
                  onClick={() =>
                    mutate(() => adminApi.updateEach(unnamed.map((p) => ({ id: p.id, fields: { name: presetDisplayName(p) } }))))
                  }
                >
                  Name from LUT files
                </Button>
              </div>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                className="h-8 text-sm pl-8"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {['all', ...categories].map((c) => (
                <button
                  key={c}
                  onClick={() => setCategory(c)}
                  className={cn(
                    'px-2 py-0.5 text-xs rounded',
                    category === c ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {c === 'all' ? 'All' : c}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 text-xs">
              {(['all', 'on', 'off'] as Filter[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    'px-2 py-0.5 rounded',
                    filter === f ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {f === 'all' ? `All ${presets.length}` : f === 'on' ? `On ${enabledCount}` : `Off ${presets.length - enabledCount}`}
                </button>
              ))}
              <div className="flex-1" />
            </div>
            {visible.length > 0 && (
              <div className="flex items-center gap-2 h-7 text-xs">
                <label className="flex items-center gap-2 cursor-pointer select-none pl-2">
                  <Checkbox
                    checked={picked.length === visible.length ? true : picked.length > 0 ? 'indeterminate' : false}
                    onCheckedChange={(v) => setChecked(v === true ? new Set(visible.map((p) => p.id)) : new Set())}
                  />
                  {picked.length > 0
                    ? `${picked.length} selected`
                    : `Select all ${visible.length}${category === 'all' ? '' : ` in ${category}`}`}
                </label>
                <div className="flex-1" />
                {picked.length > 0 && (
                  <>
                    <button className="text-muted-foreground hover:text-foreground px-1" onClick={() => setEnabled(picked, true)}>
                      Enable
                    </button>
                    <button className="text-muted-foreground hover:text-foreground px-1" onClick={() => setEnabled(picked, false)}>
                      Disable
                    </button>
                    <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={removePicked} disabled={deleting}>
                      {deleting ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Trash2 className="w-3 h-3 mr-1" />}
                      Delete {picked.length}
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-2">
            {drafts && (
              <ImportPanel
                drafts={drafts}
                onChange={setDrafts}
                onCancel={() => setDrafts(null)}
                onImport={async (created) => {
                  const list = await mutate(() => adminApi.create(created))
                  if (!list) throw new Error('Saving failed')
                }}
              />
            )}
            {presets.length === 0 && !drafts ? (
              <div className="text-center py-12 text-sm text-muted-foreground">
                No presets yet. Use “Import files” to add .cube, .3dl or .xmp files.
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {visible.map((p) => (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, p.id)}
                    onDragEnter={() => handleDragEnter(p.id)}
                    onDragEnd={handleDragEnd}
                    onDragOver={(e) => e.preventDefault()}
                    onClick={() => {
                      setSelectedId(p.id)
                      setView('editor')
                    }}
                    className={cn(
                      'flex items-center gap-2 px-2 py-2 rounded-md cursor-pointer transition-colors',
                      selectedId === p.id ? 'bg-muted' : 'hover:bg-muted/50',
                      draggingId === p.id && 'opacity-40',
                      p.enabled === false && 'opacity-60',
                    )}
                  >
                    <Checkbox
                      checked={checked.has(p.id)}
                      onCheckedChange={(v) => check(p.id, v === true)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Select ${p.name}`}
                    />
                    <GripVertical className="w-4 h-4 text-muted-foreground cursor-grab shrink-0" />
                    <div className="w-9 h-9 rounded bg-background border border-border flex items-center justify-center font-mono text-[11px] font-semibold shrink-0">
                      {p.shortName}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm truncate">{p.name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {p.category}
                        {p.lutPath ? ` · LUT${p.lutSize ? ` ${p.lutSize}³` : ''}` : ' · XMP'}
                        {p.lutPath && !isCompactLUT(p) && ' · legacy'}
                        {p.intensity !== undefined && p.intensity !== 100 && ` · ${p.intensity}%`}
                        {p.adjustments && ` · ${Object.keys(p.adjustments).length} adj`}
                        {converting === p.id && ' · optimizing…'}
                      </div>
                    </div>
                    <Switch
                      checked={p.enabled !== false}
                      onCheckedChange={(v) => toggle(p, v)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={p.enabled !== false ? 'Disable preset' : 'Enable preset'}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Gallery / editor */}
        <section className="flex-1 min-h-0 flex flex-col border-t lg:border-t-0 border-border">
          <div className="flex items-center gap-1 px-3 py-2 border-b border-border shrink-0">
            <button
              onClick={() => setView('gallery')}
              className={cn(
                'flex items-center gap-1.5 px-2.5 py-1 rounded text-xs',
                view === 'gallery' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Gallery
            </button>
            <button
              onClick={() => setView('editor')}
              className={cn(
                'flex items-center gap-1.5 px-2.5 py-1 rounded text-xs',
                view === 'editor' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> {selected ? selected.shortName : 'Edit'}
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {view === 'gallery' ? (
              <AdminGallery presets={visible} photo={testPhoto} onToggle={(p) => toggle(p, p.enabled === false)} />
            ) : selected ? (
              <div className="max-w-2xl mx-auto p-4">
                <PresetEditor
                  preset={selected}
                  photo={testPhoto}
                  categories={categories}
                  saving={saving}
                  onSave={save}
                  onDelete={() => remove(selected)}
                />
              </div>
            ) : (
              <div className="h-full min-h-[200px] flex items-center justify-center text-sm text-muted-foreground p-6 text-center">
                Select a preset in the list to preview and tune it.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

function TelegramLoginButton({ onAuth }: { onAuth: () => void }) {
  useEffect(() => {
    const script = document.createElement('script')
    script.src = 'https://telegram.org/js/telegram-widget.js?22'
    script.setAttribute('data-telegram-login', process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME || 'your_bot')
    script.setAttribute('data-size', 'large')
    script.setAttribute('data-radius', '8')
    script.setAttribute('data-onauth', 'onTelegramAuth(user)')
    script.setAttribute('data-request-access', 'write')
    script.async = true

    ;(window as unknown as { onTelegramAuth: (user: unknown) => void }).onTelegramAuth = async (user: unknown) => {
      try {
        const res = await fetch('/api/auth/telegram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(user),
        })
        if (res.ok) {
          const data = await res.json()
          localStorage.setItem(TOKEN_KEY, data.token)
          localStorage.setItem('admin_user', JSON.stringify(data.user))
          onAuth()
        } else {
          const data = await res.json()
          alert(data.error || 'Authentication failed')
        }
      } catch {
        alert('Authentication failed')
      }
    }

    const container = document.getElementById('telegram-login-container')
    container?.appendChild(script)
    return () => {
      script.remove()
    }
  }, [onAuth])

  return <div id="telegram-widget" />
}
