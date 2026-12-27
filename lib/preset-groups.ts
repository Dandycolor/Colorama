import type { Preset } from "./presets"

export interface PresetGroup {
  id: string
  name: string
  items: Preset[]
}

/** Presets by category, in the order of `categories`; unknown categories go last. */
export function groupByCategory(presets: Preset[], categories: { id: string; name: string }[]): PresetGroup[] {
  const order = categories.filter((c) => c.id !== "all")
  const byCat = new Map<string, Preset[]>()
  for (const p of presets) {
    const list = byCat.get(p.category) ?? []
    list.push(p)
    byCat.set(p.category, list)
  }
  const known = order.filter((c) => byCat.has(c.id)).map((c) => ({ ...c, items: byCat.get(c.id)! }))
  const rest = [...byCat.keys()]
    .filter((id) => !order.some((c) => c.id === id))
    .map((id) => ({ id, name: id, items: byCat.get(id)! }))
  return [...known, ...rest]
}

/** The same groups with the favourites taken out into a group of their own, on top. */
export function favouritesFirst(presets: Preset[], groups: PresetGroup[], favourites: ReadonlySet<string>): PresetGroup[] {
  const rest = groups
    .map((g) => ({ ...g, items: g.items.filter((p) => !favourites.has(p.id)) }))
    .filter((g) => g.items.length > 0)
  const starred = presets.filter((p) => favourites.has(p.id))
  return starred.length ? [{ id: "favourites", name: "Favourites", items: starred }, ...rest] : rest
}
