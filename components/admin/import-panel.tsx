"use client"

import { useState } from "react"
import { Loader2, Upload, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { PresetMetadata } from "@/lib/preset-schema"
import { importDraft, type ImportDraft } from "./admin-api"

interface Props {
  drafts: ImportDraft[]
  onChange: (drafts: ImportDraft[]) => void
  onCancel: () => void
  /** Receives the converted presets; resolves once they are saved. */
  onImport: (presets: Partial<PresetMetadata>[]) => Promise<void>
}

export function ImportPanel({ drafts, onChange, onCancel, onImport }: Props) {
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const selected = drafts.filter((d) => d.include)
  const update = (key: string, patch: Partial<ImportDraft>) =>
    onChange(drafts.map((d) => (d.key === key ? { ...d, ...patch } : d)))

  const run = async () => {
    setRunning(true)
    setDone(0)
    setErrors({})
    const results: (Partial<PresetMetadata> | undefined)[] = new Array(selected.length)
    const failed: Record<string, string> = {}
    // Two at a time: parsing a 64³ .cube is CPU heavy, uploads are small.
    let next = 0
    const worker = async () => {
      while (next < selected.length) {
        const i = next++
        const d = selected[i]
        try {
          results[i] = await importDraft(d)
        } catch (err) {
          failed[d.key] = err instanceof Error ? err.message : "Failed"
        }
        setDone((n) => n + 1)
      }
    }
    await Promise.all([worker(), worker()])
    const created = results.filter((r): r is Partial<PresetMetadata> => !!r) // keeps file order
    setErrors(failed)
    try {
      if (created.length) await onImport(created)
      if (Object.keys(failed).length === 0) onCancel()
      else onChange(drafts.filter((d) => failed[d.key]))
    } catch (err) {
      setErrors({ _: err instanceof Error ? err.message : "Saving failed" })
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="mb-6 border border-border rounded-lg bg-card">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
        <h3 className="font-medium text-sm flex-1">
          Import {selected.length} of {drafts.length} files
        </h3>
        <Button variant="ghost" size="sm" onClick={() => onChange(drafts.map((d) => ({ ...d, include: true })))}>
          All
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onChange(drafts.map((d) => ({ ...d, include: false })))}>
          None
        </Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onCancel} disabled={running}>
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="max-h-[50vh] overflow-y-auto divide-y divide-border">
        {drafts.map((d) => (
          <div key={d.key} className={`flex items-center gap-2 px-4 py-2 ${d.include ? "" : "opacity-50"}`}>
            <input
              type="checkbox"
              checked={d.include}
              onChange={(e) => update(d.key, { include: e.target.checked })}
              className="accent-foreground"
            />
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                d.kind === "xmp" ? "bg-orange-500/20 text-orange-400" : "bg-muted text-muted-foreground"
              }`}
            >
              {d.kind === "xmp" ? "XMP" : d.file.name.split(".").pop()?.toUpperCase()}
            </span>
            <Input
              value={d.name}
              onChange={(e) => update(d.key, { name: e.target.value })}
              className="h-7 text-xs flex-1 min-w-0"
            />
            <Input
              value={d.shortName}
              maxLength={6}
              onChange={(e) => update(d.key, { shortName: e.target.value })}
              className="h-7 text-xs w-16 font-mono"
            />
            <Input
              value={d.category}
              onChange={(e) => update(d.key, { category: e.target.value })}
              className="h-7 text-xs w-16"
              title="Category"
            />
            {(errors[d.key] || d.note) && (
              <span className={`text-[10px] max-w-[160px] truncate ${errors[d.key] ? "text-destructive" : "text-muted-foreground"}`} title={errors[d.key] || d.note}>
                {errors[d.key] || d.note}
              </span>
            )}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-3 px-4 py-3 border-t border-border">
        <p className="text-xs text-muted-foreground flex-1">
          {running
            ? `Converting and uploading… ${done}/${selected.length}`
            : errors._
              ? <span className="text-destructive">{errors._}</span>
              : "LUTs are converted to a compact format before upload. XMP files become adjustment presets."}
        </p>
        <Button size="sm" onClick={run} disabled={running || selected.length === 0}>
          {running ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Upload className="w-3.5 h-3.5 mr-1" />}
          Import {selected.length}
        </Button>
      </div>
    </div>
  )
}
