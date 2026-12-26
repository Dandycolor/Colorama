"use client"

import { useCallback, useEffect, useState } from "react"

const KEY = "colorama_favourites"

/** Preset ids the user starred, remembered in this browser. */
export function useFavourites() {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]")
      if (Array.isArray(saved)) setIds(new Set(saved.filter((id) => typeof id === "string")))
    } catch {}
  }, [])

  const toggle = useCallback((id: string, on?: boolean) => {
    setIds((prev) => {
      const next = new Set(prev)
      if (on ?? !prev.has(id)) next.add(id)
      else next.delete(id)
      try {
        localStorage.setItem(KEY, JSON.stringify([...next]))
      } catch {}
      return next
    })
  }, [])

  return { ids, toggle }
}
