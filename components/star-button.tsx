import { Star } from "lucide-react"
import { cn } from "@/lib/utils"

export function StarButton({ on, onToggle, className }: { on: boolean; onToggle: () => void; className?: string }) {
  const label = on ? "Remove from favourites" : "Add to favourites"
  return (
    <button onClick={onToggle} aria-label={label} aria-pressed={on} title={label} className={cn("p-1.5", className)}>
      <Star className={cn("w-3.5 h-3.5", on && "fill-[#d9ae8c] text-[#d9ae8c]")} />
    </button>
  )
}
