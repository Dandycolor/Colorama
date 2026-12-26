import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** True for fields where typing should win over keyboard shortcuts (sliders don't count). */
export function isTextField(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target.tagName === "TEXTAREA") return true
  return target instanceof HTMLInputElement && !["range", "checkbox", "radio", "button", "file"].includes(target.type)
}
