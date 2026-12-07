"use client"

import type React from "react"
import { useCallback, useRef } from "react"
import type { Photo } from "@/lib/types"
import { Plus } from 'lucide-react'
import { cn } from "@/lib/utils"

interface MobileGalleryProps {
  photos: Photo[]
  selectedPhotoId: string | null
  onSelectPhoto: (id: string) => void
  onAddPhotos: (files: FileList | File[]) => void
}

export function MobileGallery({
  photos,
  selectedPhotoId,
  onSelectPhoto,
  onAddPhotos,
}: MobileGalleryProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files
      if (files && files.length > 0) {
        onAddPhotos(files)
      }
    },
    [onAddPhotos],
  )

  return (
    <div className="border-t border-border bg-sidebar">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="text-xs text-muted-foreground uppercase tracking-wider">Library</span>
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
              <button
                key={photo.id}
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
            ))
          )}
        </div>
      </div>
    </div>
  )
}
