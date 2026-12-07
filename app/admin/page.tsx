'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { upload } from '@vercel/blob/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ArrowLeft, Upload, Trash2, LogOut, Plus, GripVertical, Pencil, Check, X } from 'lucide-react'
import type { PresetMetadata } from '@/app/api/presets/route'

const CATEGORIES = ['A', 'C', 'F', 'G', 'M', 'P', 'HB', 'KE', 'NC']

export default function AdminPage() {
  const router = useRouter()
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [presets, setPresets] = useState<PresetMetadata[]>([])
  const [showUploadForm, setShowUploadForm] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savingOrder, setSavingOrder] = useState(false)

  // Upload form state
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [shortName, setShortName] = useState('')
  const [category, setCategory] = useState('A')
  const [description, setDescription] = useState('')

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editShortName, setEditShortName] = useState('')
  const [editCategory, setEditCategory] = useState('A')
  const [editDescription, setEditDescription] = useState('')

  // Drag state
  const dragIndex = useRef<number | null>(null)
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)

  const getToken = () => localStorage.getItem('admin_token')

  useEffect(() => {
    const token = getToken()
    console.log('[v0] Init: checking token:', !!token)
    if (token) {
      setIsAuthenticated(true)
      fetchPresets()
    }
    setIsLoading(false)
  }, [])

  const fetchPresets = useCallback(async (skipCache = false, retryCount = 0) => {
    const token = getToken()
    if (!token) return
    try {
      const url = new URL('/api/admin/presets', window.location.origin)
      if (skipCache) {
        url.searchParams.set('t', Date.now().toString())
      }
      const res = await fetch(url.toString(), {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.ok) {
        const data = await res.json()
        setPresets(data.presets || [])
        console.log('[v0] Presets fetched, count:', data.presets?.length)
      }
    } catch (err) {
      console.error('Failed to fetch presets:', err)
    }
  }, [])

  const fetchPresetsWithRetry = useCallback(async (expectedNewCount?: number) => {
    const token = getToken()
    if (!token) return
    
    let retryAttempt = 0
    const maxRetries = 4
    
    const attemptFetch = async () => {
      retryAttempt++
      const url = new URL('/api/admin/presets', window.location.origin)
      url.searchParams.set('t', Date.now().toString())
      
      try {
        const res = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (res.ok) {
          const data = await res.json()
          const newCount = data.presets?.length || 0
          
          console.log(`[v0] Attempt ${retryAttempt}: got ${newCount} presets`)
          
          setPresets(data.presets || [])
          
          // If we got the expected count or maxed retries, stop
          if (!expectedNewCount || newCount >= expectedNewCount || retryAttempt >= maxRetries) {
            console.log('[v0] Stopping retry')
            return
          }
          
          // Otherwise retry
          const delay = Math.pow(2, retryAttempt) * 500
          console.log(`[v0] Retrying in ${delay}ms...`)
          setTimeout(attemptFetch, delay)
        }
      } catch (err) {
        console.error('[v0] Fetch error on retry:', err)
        if (retryAttempt < maxRetries) {
          const delay = Math.pow(2, retryAttempt) * 500
          setTimeout(attemptFetch, delay)
        }
      }
    }
    
    attemptFetch()
  }, [])

  const handleLogout = () => {
    localStorage.removeItem('admin_token')
    localStorage.removeItem('admin_user')
    setIsAuthenticated(false)
    router.push('/')
  }

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file || !name || !shortName) return
    setUploading(true)
    setError(null)
    try {
      const id = `preset_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
      const fileName = `presets/luts/${id}_${file.name}`
      console.log('[v0] Starting LUT upload:', { fileName, fileSize: file.size, fileType: file.type })
      
      const blob = await upload(fileName, file, {
        access: 'private',
        handleUploadUrl: '/api/admin/upload-token',
        clientPayload: JSON.stringify({ token: getToken() }),
      })
      console.log('[v0] File uploaded to blob:', blob)
      
      console.log('[v0] Saving preset metadata:', { name, shortName, category, lutPath: blob.pathname })
      const metaRes = await fetch('/api/admin/presets', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, shortName, category, description, lutPath: blob.pathname }),
      })
      
      console.log('[v0] Metadata response status:', metaRes.status)
      if (!metaRes.ok) {
        const errorData = await metaRes.json()
        console.error('[v0] Metadata error response:', errorData)
        throw new Error(errorData.error || 'Failed to save preset metadata')
      }
      
      console.log('[v0] Preset saved successfully, clearing form')
      setFile(null); setName(''); setShortName(''); setDescription('')
      setShowUploadForm(false)
      
      // Use retry logic to wait for Blob store consistency
      console.log('[v0] Starting retry logic to fetch updated presets...')
      const newExpectedCount = presets.length + 1
      setTimeout(() => {
        fetchPresetsWithRetry(newExpectedCount)
      }, 1000)
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Upload failed'
      console.error('[v0] Upload error:', errorMessage, err)
      setError(errorMessage)
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this preset?')) return
    try {
      const res = await fetch('/api/admin/presets', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ id }),
      })
      if (res.ok) fetchPresets()
    } catch (err) {
      console.error('Failed to delete preset:', err)
    }
  }

  const startEditing = (preset: PresetMetadata) => {
    setEditingId(preset.id)
    setEditName(preset.name)
    setEditShortName(preset.shortName)
    setEditCategory(preset.category)
    setEditDescription(preset.description || '')
  }

  const cancelEditing = () => setEditingId(null)

  const saveEditing = async (id: string) => {
    try {
      const res = await fetch('/api/admin/presets', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, name: editName, shortName: editShortName, category: editCategory, description: editDescription }),
      })
      if (res.ok) { setEditingId(null); fetchPresets() }
    } catch (err) {
      console.error('Failed to update preset:', err)
    }
  }

  // Drag handlers
  const handleDragStart = (e: React.DragEvent, index: number) => {
    dragIndex.current = index
    setDraggingIndex(index)
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDragEnter = (index: number) => {
    if (dragIndex.current === null || dragIndex.current === index) return
    setPresets(prev => {
      const updated = [...prev]
      const dragged = updated.splice(dragIndex.current!, 1)[0]
      updated.splice(index, 0, dragged)
      dragIndex.current = index
      return updated
    })
    setDraggingIndex(index)
  }

  const handleDragEnd = async () => {
    setDraggingIndex(null)
    dragIndex.current = null
    setSavingOrder(true)
    try {
      await fetch('/api/admin/presets', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ presets }),
      })
    } catch (err) {
      console.error('Failed to save order:', err)
    } finally {
      setSavingOrder(false)
    }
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
        <div id="telegram-login-container" className="mt-4">
          <TelegramLoginButton onAuth={() => { setIsAuthenticated(true); fetchPresets() }} />
        </div>
        <Button variant="ghost" onClick={() => router.push('/')} className="mt-4">
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Editor
        </Button>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push('/')}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <h1 className="text-xl font-semibold">Admin Panel</h1>
        </div>
        <Button variant="ghost" onClick={handleLogout}>
          <LogOut className="w-4 h-4 mr-2" />
          Logout
        </Button>
      </header>

      <main className="p-6 max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-medium">Presets ({presets.length})</h2>
            {savingOrder && <span className="text-xs text-muted-foreground">Saving order...</span>}
          </div>
          <Button onClick={() => { setShowUploadForm(!showUploadForm); setError(null) }}>
            <Plus className="w-4 h-4 mr-2" />
            Add Preset
          </Button>
        </div>

        {/* Upload Form */}
        {showUploadForm && (
          <form onSubmit={handleUpload} className="mb-6 p-6 border border-border rounded-lg bg-card">
            <h3 className="font-medium mb-4">Upload New Preset</h3>
            {error && (
              <div className="mb-4 p-3 bg-destructive/10 text-destructive rounded-md text-sm">{error}</div>
            )}
            <div className="grid gap-4">
              <div>
                <label className="block text-sm text-muted-foreground mb-1">LUT File (.cube, .3dl)</label>
                <Input type="file" accept=".cube,.3dl" onChange={(e) => setFile(e.target.files?.[0] || null)} required />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm text-muted-foreground mb-1">Name</label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fuji FP 100C" required />
                </div>
                <div>
                  <label className="block text-sm text-muted-foreground mb-1">Short Name (for grid)</label>
                  <Input value={shortName} onChange={(e) => setShortName(e.target.value)} placeholder="e.g. F1" maxLength={4} required />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm text-muted-foreground mb-1">Category</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full h-10 px-3 rounded-md border border-input bg-background text-foreground text-sm">
                    {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm text-muted-foreground mb-1">Description (optional)</label>
                  <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Classic instant film look" />
                </div>
              </div>
              <div className="flex gap-2 justify-end">
                <Button type="button" variant="ghost" onClick={() => setShowUploadForm(false)}>Cancel</Button>
                <Button type="submit" disabled={uploading || !file}>
                  <Upload className="w-4 h-4 mr-2" />
                  {uploading ? 'Uploading...' : 'Upload Preset'}
                </Button>
              </div>
            </div>
          </form>
        )}

        {/* Presets List */}
        {presets.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            No presets yet. Click "Add Preset" to upload your first LUT file.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {presets.map((preset, index) => (
              <div
                key={preset.id}
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragEnter={() => handleDragEnter(index)}
                onDragEnd={handleDragEnd}
                onDragOver={(e) => e.preventDefault()}
                className={`border border-border rounded-lg bg-card transition-opacity ${draggingIndex === index ? 'opacity-40' : 'opacity-100'}`}
              >
                {editingId === preset.id ? (
                  <div className="p-4 grid gap-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">Name</label>
                        <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-8 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">Short Name</label>
                        <Input value={editShortName} onChange={(e) => setEditShortName(e.target.value)} maxLength={4} className="h-8 text-sm" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">Category</label>
                        <select value={editCategory} onChange={(e) => setEditCategory(e.target.value)} className="w-full h-8 px-3 rounded-md border border-input bg-background text-foreground text-sm">
                          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">Description</label>
                        <Input value={editDescription} onChange={(e) => setEditDescription(e.target.value)} className="h-8 text-sm" />
                      </div>
                    </div>
                    <div className="flex gap-2 justify-end">
                      <Button type="button" variant="ghost" size="sm" onClick={cancelEditing}>
                        <X className="w-3.5 h-3.5 mr-1" /> Cancel
                      </Button>
                      <Button type="button" size="sm" onClick={() => saveEditing(preset.id)}>
                        <Check className="w-3.5 h-3.5 mr-1" /> Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 px-4 py-3">
                    <GripVertical className="w-4 h-4 text-muted-foreground cursor-grab active:cursor-grabbing flex-shrink-0" />
                    <div className="w-10 h-10 rounded bg-muted flex items-center justify-center font-mono text-xs font-semibold flex-shrink-0">
                      {preset.shortName}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm">{preset.name}</div>
                      <div className="text-xs text-muted-foreground">
                        Category: {preset.category}{preset.description ? ` — ${preset.description}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <Button
                        variant="ghost" size="icon"
                        className="w-8 h-8 text-muted-foreground hover:text-foreground"
                        onClick={() => startEditing(preset)}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost" size="icon"
                        className="w-8 h-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={() => handleDelete(preset.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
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
          localStorage.setItem('admin_token', data.token)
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
    return () => { script.remove() }
  }, [onAuth])

  return <div id="telegram-widget" />
}
