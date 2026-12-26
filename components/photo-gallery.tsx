"use client"

import type React from "react"

import { useCallback, useEffect, useRef } from "react"
import type { Photo } from "@/lib/types"
import { Check, ChevronLeft, ChevronRight, Plus, X, ImageIcon } from "lucide-react"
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

/** The library: a filmstrip under the photo. */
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

  const index = photos.findIndex((p) => p.id === selectedPhotoId)
  const step = (by: number) => {
    const next = photos[index + by]
    if (next) onSelectPhoto(next.id)
  }

  // Keeps the current photo in view, also when it changes from outside.
  const stripRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = stripRef.current
    const item = strip?.querySelector<HTMLElement>("[data-current=true]")
    if (!strip || !item) return
    const left = item.offsetLeft - strip.offsetLeft
    const margin = item.offsetWidth
    // No smooth scrolling: it can't keep up with a held arrow key.
    if (left - margin < strip.scrollLeft) strip.scrollLeft = left - margin
    else if (left + 2 * margin > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = left + 2 * margin - strip.clientWidth
  }, [selectedPhotoId, photos.length])

  const arrow =
    "p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-30 disabled:pointer-events-none"

  return (
    <div
      className="shrink-0 min-w-0 bg-sidebar border-t border-border"
      onDrop={handleDrop}
      onDragOver={(e) => e.preventDefault()}
    >
      <div className="flex items-center gap-3 h-9 px-3">
        <span className="text-[11px] text-muted-foreground font-mono tabular-nums whitespace-nowrap">
          {index >= 0 ? `${index + 1} / ${photos.length}` : `${photos.length} photo${photos.length !== 1 ? "s" : ""}`}
        </span>
        {photos.length > 0 && <CopyEditsBar {...copyEdits} />}
        {saveFailed && (
          <span className="text-[11px] text-destructive truncate">Not saved: browser storage is full or off</span>
        )}
        <div className="ml-auto flex items-center gap-1 shrink-0">
          {photos.length > 0 && (
            <>
              <button
                onClick={onClear}
                className="px-1.5 py-1 mr-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap"
              >
                Clear all
              </button>
              <button className={arrow} disabled={index <= 0} onClick={() => step(-1)} aria-label="Previous photo" title="Previous photo (←)">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                className={arrow}
                disabled={index < 0 || index >= photos.length - 1}
                onClick={() => step(1)}
                aria-label="Next photo"
                title="Next photo (→)"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}
          <label className={cn(arrow, "cursor-pointer")} title="Add photos">
            <input type="file" accept="image/*" multiple onChange={handleFileSelect} className="hidden" />
            <Plus className="w-4 h-4" />
          </label>
        </div>
      </div>

      {photos.length === 0 ? (
        <div className="h-[84px] mx-3 mb-3 border border-dashed border-muted-foreground/20 rounded flex items-center justify-center gap-2 text-muted-foreground">
          <ImageIcon className="w-5 h-5 opacity-50" />
          <p className="text-xs">Drop photos here</p>
        </div>
      ) : (
        <div
          ref={stripRef}
          className="flex gap-2 px-3 pt-1 pb-2 overflow-x-auto"
          // A mouse wheel scrolls the strip sideways.
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
          }}
        >
          {photos.map((photo) => {
            const current = selectedPhotoId === photo.id
            return (
              <div
                key={photo.id}
                data-current={current}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey) onMarkPhoto(photo.id, e.shiftKey ? "range" : "add")
                  else onSelectPhoto(photo.id)
                }}
                title={photo.name}
                className={cn(
                  "group w-24 shrink-0 cursor-pointer select-none transition-opacity",
                  !current && "opacity-70 hover:opacity-100",
                )}
              >
                <div className={cn("relative h-16 rounded overflow-hidden", current && "ring-2 ring-foreground/60")}>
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
                    aria-label="Remove photo"
                    className="absolute top-1 right-1 p-0.5 bg-background/70 rounded-full opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-destructive hover:text-destructive-foreground"
                  >
                    <X className="w-3 h-3" />
                  </button>
                  {photo.settings.lutName && (
                    <div
                      className="absolute bottom-1 right-1 w-2 h-2 rounded-full bg-foreground/60"
                      title={photo.settings.lutName}
                    />
                  )}
                </div>
                <p className={cn("mt-1 text-[10px] truncate", current ? "text-foreground" : "text-muted-foreground")}>
                  {photo.name}
                </p>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
