"use client"

import { useEffect, useState } from "react"
import { Check, ClipboardPaste, Copy, Images } from "lucide-react"
import { cn } from "@/lib/utils"

export interface CopyEditsProps {
  /** Name of the photo the edits were copied from; null = nothing copied yet. */
  copiedFrom: string | null
  hasSelection: boolean
  photoCount: number
  /** Photos picked for pasting, besides plain selection; 0 = just the current one. */
  markedCount: number
  onCopy: () => void
  onPaste: () => void
  onPasteAll: () => void
}

/** Copy the look of one photo to others. The crop is never copied. */
export function CopyEditsBar({
  copiedFrom,
  hasSelection,
  photoCount,
  markedCount,
  onCopy,
  onPaste,
  onPasteAll,
  className,
}: CopyEditsProps & { className?: string }) {
  // Copying changes nothing on the photo, so the button itself confirms it.
  const [copied, setCopied] = useState(0)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(0), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  const button =
    "flex items-center gap-1 px-1.5 py-1 rounded text-[11px] whitespace-nowrap text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-40 disabled:pointer-events-none"

  return (
    <div className={cn("flex items-center", className)}>
      <button
        className={button}
        disabled={!hasSelection}
        onClick={() => {
          onCopy()
          setCopied((n) => n + 1)
        }}
        title="Copy this photo's edits, without the crop (Ctrl+C)"
      >
        {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
        {copied ? "Copied" : "Copy"}
      </button>
      {copiedFrom !== null && (
        <>
          <button
            className={button}
            disabled={!hasSelection}
            onClick={onPaste}
            title={`Paste the edits of ${copiedFrom} (Ctrl+V). Ctrl+click or Shift+click photos to pick several.`}
          >
            <ClipboardPaste className="w-3 h-3" />
            {markedCount ? `Paste (${markedCount})` : "Paste"}
          </button>
          <button
            className={button}
            disabled={photoCount < 2}
            onClick={onPasteAll}
            title={`Paste the edits of ${copiedFrom} to all photos (Ctrl+Shift+V)`}
          >
            <Images className="w-3 h-3" />
            To all
          </button>
        </>
      )}
    </div>
  )
}
