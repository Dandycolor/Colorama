"use client"

import type React from "react"
import { useCallback, useRef } from "react"
import type { Photo } from "@/lib/types"
import { Plus, X } from 'lucide-react'
import { cn } from "@/lib/utils"
import { CopyEditsBar, type CopyEditsProps } from "./copy-edits-bar"

interface MobileGalleryProps {
  photos: Photo[]
  selectedPhotoId: string | null
  onSelectPhoto: (id: string) => void
  onAddPhotos: (files: FileList | File[]) => void
  onRemovePhoto: (id: string) => void
  onClear: () => void
  saveFailed: boolean
  copyEdits: CopyEditsProps
}

export function MobileGallery({
  photos,
  selectedPhotoId,
  onSelectPhoto,
  onAddPhotos,
  onRemovePhoto,
  onClear,
  saveFailed,
  copyEdits,
}: MobileGalleryProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)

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
    <div className="border-t border-border bg-sidebar">
      <div className="flex items-center justify-between px-3 py-2">
        {photos.length > 0 ? (
          <CopyEditsBar {...copyEdits} className="-ml-1.5" />
        ) : (
          <span className="text-xs text-muted-foreground uppercase tracking-wider">Library</span>
        )}
        <div className="flex items-center gap-2">
        {photos.length > 0 && (
          <button onClick={onClear} className="px-1 py-1 text-xs text-muted-foreground hover:text-foreground">
            Clear all
          </button>
        )}
        <label className="cursor-pointer">
          <input 
            ref={fileInputRef}
            type="file" 
            accept="image/*" 
            multiple 
            onChange={handleFileSelect} 
            className="hidden" 
          />
          <div className="p-1.5 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
            <Plus className="w-4 h-4" />
          </div>
        </label>
        </div>
      </div>

      {saveFailed && (
        <p className="px-3 pb-1.5 text-[10px] text-destructive">Not saved: storage is full or off</p>
      )}

      <div className="overflow-x-auto scrollbar-hide">
        <div className="flex gap-2 px-3 pb-3 min-w-max">
          {photos.length === 0 ? (
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-16 h-16 border border-dashed border-muted-foreground/30 rounded flex items-center justify-center text-muted-foreground hover:border-muted-foreground/50 transition-colors"
            >
              <Plus className="w-5 h-5" />
            </button>
          ) : (
            photos.map((photo) => (
              <div key={photo.id} className="relative shrink-0">
              <button
                onClick={() => onSelectPhoto(photo.id)}
                className={cn(
                  "w-16 h-16 rounded overflow-hidden shrink-0 transition-all",
                  selectedPhotoId === photo.id
                    ? "ring-2 ring-foreground/70 scale-105"
                    : "opacity-60 hover:opacity-100"
                )}
              >
                {photo.thumbUrl ? (
                  <img
                    src={photo.thumbUrl}
                    alt={photo.name}
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-muted animate-pulse" />
                )}
              </button>
              {selectedPhotoId === photo.id && (
                <button
                  onClick={() => {
                    if (window.confirm("Remove this photo and its edits?")) onRemovePhoto(photo.id)
                  }}
                  className="absolute top-0.5 right-0.5 p-1 rounded-full bg-black/70 text-white"
                  aria-label="Remove photo"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
