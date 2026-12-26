"use client"

import type React from "react"

import { useCallback } from "react"
import type { Photo } from "@/lib/types"
import { Check, Plus, X, ImageIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { LibraryThumb } from "./library-thumb"
import { CopyEditsBar, type CopyEditsProps } from "./copy-edits-bar"

export type MarkMode = "toggle" | "add" | "range"

interface PhotoGalleryProps {
  photos: Photo[]
  selectedPhotoId: string | null
  onSelectPhoto: (id: string) => void
  marked: string[]
  onMarkPhoto: (id: string, mode: MarkMode) => void
  onAddPhotos: (files: FileList | File[]) => void
  onRemovePhoto: (id: string) => void
  onClear: () => void
  /** Autosave is not working (usually: browser storage is full). */
  saveFailed: boolean
  copyEdits: CopyEditsProps
}

export function PhotoGallery({
  photos,
  selectedPhotoId,
  onSelectPhoto,
  marked,
  onMarkPhoto,
  onAddPhotos,
  onRemovePhoto,
  onClear,
  saveFailed,
  copyEdits,
}: PhotoGalleryProps) {
  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      const files = e.dataTransfer.files
      if (files.length > 0) {
        onAddPhotos(files)
      }
    },
    [onAddPhotos],
  )

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files
      if (files && files.length > 0) {
        onAddPhotos(files)
      }
      // Lets the same file be picked again after it was removed.
      e.target.value = ""
    },
    [onAddPhotos],
  )

  return (
    <div className="w-[200px] h-full min-h-0 flex flex-col bg-sidebar border-r border-border">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border shrink-0">
        <span className="text-xs text-muted-foreground uppercase tracking-wider">Library</span>
        <label className="cursor-pointer">
          <input type="file" accept="image/*" multiple onChange={handleFileSelect} className="hidden" />
          <div className="p-1.5 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
            <Plus className="w-4 h-4" />
          </div>
        </label>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {photos.length === 0 ? (
          <div
            onDrop={handleDrop}
            onDragOver={(e) => e.preventDefault()}
            className="h-48 m-3 border border-dashed border-muted-foreground/20 rounded flex flex-col items-center justify-center gap-2 text-muted-foreground hover:border-muted-foreground/40 transition-colors"
          >
            <ImageIcon className="w-8 h-8 opacity-50" />
            <p className="text-xs text-center px-3">Drop photos here</p>
          </div>
        ) : (
          <div className="p-2 space-y-1" onDrop={handleDrop} onDragOver={(e) => e.preventDefault()}>
            {photos.map((photo, index) => (
              <div
                key={photo.id}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey) onMarkPhoto(photo.id, e.shiftKey ? "range" : "add")
                  else onSelectPhoto(photo.id)
                }}
                className={cn(
                  "group relative aspect-[4/3] rounded overflow-hidden cursor-pointer transition-all",
                  selectedPhotoId === photo.id ? "ring-2 ring-foreground/50" : "opacity-70 hover:opacity-100",
                )}
              >
                <LibraryThumb photo={photo} />
                {(marked.length > 0 || copyEdits.copiedFrom !== null) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onMarkPhoto(photo.id, "toggle")
                    }}
                    aria-label="Pick this photo for pasting"
                    aria-pressed={marked.includes(photo.id)}
                    title="Pick several photos to paste to"
                    className={cn(
                      "absolute top-1 left-1 w-5 h-5 rounded-full border flex items-center justify-center transition-opacity",
                      marked.includes(photo.id)
                        ? "bg-foreground border-foreground text-background"
                        : "bg-black/40 border-white/70 text-transparent opacity-0 group-hover:opacity-100",
                      marked.length > 0 && "opacity-100",
                    )}
                  >
                    <Check className="w-3 h-3" />
                  </button>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    onRemovePhoto(photo.id)
                  }}
                  className="absolute top-1 right-1 p-0.5 bg-background/70 rounded-full opacity-0 group-hover:opacity-100 transition-opacity hover:bg-destructive hover:text-destructive-foreground"
                >
                  <X className="w-3 h-3" />
                </button>
                <div className="absolute bottom-1 left-1 text-[10px] text-foreground/80 font-mono">
                  {String(index + 1).padStart(2, "0")}
                </div>
                {photo.settings.lutName && (
                  <div
                    className="absolute bottom-1 right-1 w-2 h-2 rounded-full bg-foreground/60"
                    title={photo.settings.lutName}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="px-3 py-2 border-t border-border shrink-0">
        {photos.length > 0 && <CopyEditsBar {...copyEdits} className="justify-center mb-1.5" />}
        <p className="text-[10px] text-muted-foreground text-center">
          {photos.length} photo{photos.length !== 1 ? "s" : ""}
          {photos.length > 0 && (
            <>
              {" · "}
              <button onClick={onClear} className="hover:text-foreground transition-colors">
                Clear all
              </button>
            </>
          )}
        </p>
        {saveFailed && (
          <p className="text-[10px] text-destructive text-center mt-1">Not saved: browser storage is full or off</p>
        )}
      </div>
    </div>
  )
}
