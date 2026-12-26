"use client"

import { useEffect, useRef, useState } from "react"
import { Check, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react"
import type { Preset } from "@/lib/presets"
import { cn } from "@/lib/utils"

export interface OwnPresetActions {
  onSave: (name: string) => void
  onRename: (id: string, name: string) => void
  /** Replaces the preset's look with the current photo's. */
  onUpdate: (id: string) => Promise<boolean>
  onDelete: (id: string) => void
}

const MAX_NAME = 40
const linkButton = "flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"

function NameField({
  initial,
  onSubmit,
  onClose,
}: {
  initial: string
  onSubmit: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initial)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.select(), [])
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        onSubmit(name.trim())
        onClose()
      }}
    >
      <input
        ref={ref}
        autoFocus
        type="text"
        value={name}
        maxLength={MAX_NAME}
        placeholder="Preset name"
        aria-label="Preset name"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        // 16px on phones: iOS zooms the page into smaller fields.
        className="flex-1 min-w-0 h-8 px-2 rounded border border-border bg-background text-base md:text-xs outline-none focus:border-foreground/40"
      />
      <button type="submit" disabled={!name.trim()} className="h-8 px-3 rounded bg-foreground text-background text-xs disabled:opacity-40">
        Save
      </button>
      <button type="button" onClick={onClose} className="text-xs text-muted-foreground hover:text-foreground">
        Cancel
      </button>
    </form>
  )
}

/** "Save as preset", which turns into a name field. */
export function SavePresetButton({ onSave, className }: { onSave: (name: string) => void; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={className}>
      {open ? (
        <NameField initial="" onSubmit={onSave} onClose={() => setOpen(false)} />
      ) : (
        <button
          onClick={() => setOpen(true)}
          title="Save this photo's look, without the crop"
          className="w-full h-8 flex items-center justify-center gap-1.5 rounded border border-dashed border-muted-foreground/30 text-xs text-muted-foreground hover:text-foreground hover:border-muted-foreground/50 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Save as preset
        </button>
      )}
    </div>
  )
}

/** Update, rename and delete for one of the user's presets. */
export function OwnPresetTools({
  preset,
  actions,
  className,
}: {
  preset: Preset
  actions: OwnPresetActions
  className?: string
}) {
  const [renaming, setRenaming] = useState(false)
  const [updated, setUpdated] = useState(false)
  useEffect(() => {
    if (!updated) return
    const timer = setTimeout(() => setUpdated(false), 1500)
    return () => clearTimeout(timer)
  }, [updated])

  const title = preset.title ?? preset.name
  return (
    <div className={className}>
      {renaming ? (
        <NameField initial={title} onSubmit={(name) => actions.onRename(preset.id, name)} onClose={() => setRenaming(false)} />
      ) : (
        <div className={cn("flex items-center gap-4 h-8")}>
          <button
            className={linkButton}
            onClick={async () => setUpdated(await actions.onUpdate(preset.id))}
            title="Replace this preset with the look the photo has now"
          >
            {updated ? <Check className="w-3 h-3" /> : <RefreshCw className="w-3 h-3" />}
            {updated ? "Updated" : "Update"}
          </button>
          <button className={linkButton} onClick={() => setRenaming(true)}>
            <Pencil className="w-3 h-3" />
            Rename
          </button>
          <button
            className={cn(linkButton, "hover:text-destructive")}
            onClick={() => {
              if (window.confirm(`Delete the preset "${title}"? Photos that use it keep their look.`)) actions.onDelete(preset.id)
            }}
          >
            <Trash2 className="w-3 h-3" />
            Delete
          </button>
        </div>
      )}
    </div>
  )
}
