"use client"

import type React from "react"

import { useCallback, useEffect, useRef } from "react"
import type { Photo } from "@/lib/types"
import { Check, ChevronLeft, ChevronRight, Plus, X, ImageIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { useAutoHide } from "@/hooks/use-auto-hide"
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
  /** Lies over the preset grid instead of the photo. */
  overGrid: boolean
}

/** Over the grid only the very edge calls the strip up: the tiles above it are there to be clicked. */
const GRID_REVEAL_ZONE = 32

/** The library: a filmstrip over the photo or the preset grid, hidden while it is not in use. */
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
  overGrid,
}: PhotoGalleryProps) {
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

  // Stays while there is something to finish: no photo open, photos being
  // picked, or edits that could not be saved.
  const rootRef = useRef<HTMLDivElement>(null)
  const shown = useAutoHide(
    rootRef,
    `${selectedPhotoId} ${photos.length} ${copyEdits.copiedFrom}`,
    index >= 0 && marked.length === 0 && !saveFailed,
    overGrid ? GRID_REVEAL_ZONE : undefined,
  )

  const arrow =
    "p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-30 disabled:pointer-events-none"

  return (
    <div
      ref={rootRef}
      // Only the controls and thumbnails catch the pointer; the photo around
      // them can still be dragged and zoomed.
      className={cn(
        "group/strip absolute inset-x-0 bottom-0 z-10 pointer-events-none transition-opacity [--muted-foreground:rgb(255_255_255/0.75)]",
        shown ? "duration-150" : "opacity-0 duration-300 has-[:focus-visible]:opacity-100",
        // Thumbnails over thumbnails need something between them.
        overGrid && "pt-8 bg-gradient-to-t from-background from-60% to-transparent",
      )}
    >
      <div
        className={cn(
          // The shadow keeps it readable on any photo without a backing.
          "flex items-center gap-2 h-6 px-3 transition-opacity [filter:drop-shadow(0_1px_2px_rgb(0_0_0/0.9))]",
          shown && "*:pointer-events-auto",
          // Stays in the background until it is needed.
          !saveFailed && "opacity-80 group-hover/strip:opacity-100 focus-within:opacity-100",
        )}
      >
        <span className="text-[10px] text-muted-foreground font-mono tabular-nums whitespace-nowrap">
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
                className="px-1.5 mr-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap"
              >
                Clear all
              </button>
              <button className={arrow} disabled={index <= 0} onClick={() => step(-1)} aria-label="Previous photo" title="Previous photo (←)">
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                className={arrow}
                disabled={index < 0 || index >= photos.length - 1}
                onClick={() => step(1)}
                aria-label="Next photo"
                title="Next photo (→)"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <label className={cn(arrow, "cursor-pointer")} title="Add photos">
            <input type="file" accept="image/*" multiple onChange={handleFileSelect} className="hidden" />
            <Plus className="w-3.5 h-3.5" />
          </label>
        </div>
      </div>

      {photos.length === 0 ? (
        <div className="h-14 flex items-center justify-center gap-2 text-muted-foreground/70">
          <ImageIcon className="w-4 h-4 opacity-60" />
          <p className="text-xs">Drop photos here</p>
        </div>
      ) : (
        <div
          ref={stripRef}
          className={cn(
            "w-fit max-w-full flex gap-1.5 px-3 pt-0.5 pb-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            shown && "pointer-events-auto",
          )}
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
                  "group w-[84px] shrink-0 cursor-pointer select-none transition",
                  !current && "brightness-75 hover:brightness-100",
                )}
              >
                <div className={cn("relative h-14 rounded-[3px] overflow-hidden", current && "ring-1 ring-foreground/70")}>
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
                        "absolute top-0.5 left-0.5 w-4 h-4 rounded-full border flex items-center justify-center transition-opacity",
                        marked.includes(photo.id)
                          ? "bg-foreground border-foreground text-background"
                          : "bg-black/40 border-white/70 text-transparent opacity-0 group-hover:opacity-100",
                        marked.length > 0 && "opacity-100",
                      )}
                    >
                      <Check className="w-2.5 h-2.5" />
                    </button>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onRemovePhoto(photo.id)
                    }}
                    aria-label="Remove photo"
                    className="absolute top-0.5 right-0.5 p-0.5 bg-background/70 rounded-full opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-destructive hover:text-destructive-foreground"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                  {photo.settings.lutName && (
                    <div
                      className="absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full bg-foreground/60"
                      title={photo.settings.lutName}
                    />
                  )}
                </div>
                <p
                  className={cn(
                    "mt-0.5 text-[9px] leading-3 truncate [filter:drop-shadow(0_1px_2px_rgb(0_0_0/0.9))]",
                    current ? "text-foreground" : "text-muted-foreground",
                  )}
                >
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
