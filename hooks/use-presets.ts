import { useState, useEffect, useCallback, useMemo } from 'react'
import type { Preset } from '@/lib/presets'
import type { PresetMetadata } from '@/lib/preset-schema'

// Convert API preset to internal Preset format
export function apiPresetToInternal(apiPreset: PresetMetadata): Preset {
  return {
    id: apiPreset.id,
    name: apiPreset.shortName,
    category: apiPreset.category,
    description: `${apiPreset.name}${apiPreset.description ? ' — ' + apiPreset.description : ''}`,
    lutPath: apiPreset.lutPath ? `/api/lut?pathname=${encodeURIComponent(apiPreset.lutPath)}` : undefined,
    intensity: apiPreset.intensity,
    adjustments: apiPreset.adjustments ?? {},
    curves: apiPreset.curves,
    hsl: apiPreset.hsl,
    splitToning: apiPreset.splitToning,
  }
}

export function usePresets() {
  const [apiPresets, setApiPresets] = useState<Preset[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchPresets = useCallback(async () => {
    try {
      // Always revalidate: a stale preset list would apply outdated settings.
      const res = await fetch('/api/presets', { cache: 'no-cache' })
      if (res.ok) {
        const data = await res.json()
        const converted = (data.presets || []).map(apiPresetToInternal)
        setApiPresets(converted)
      }
    } catch (err) {
      console.error('Failed to fetch presets:', err)
      setError('Failed to load presets')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchPresets()
  }, [fetchPresets])

  // Build categories dynamically from loaded presets
  const categories = useMemo(() => {
    const seen = new Set<string>()
    const cats = [{ id: 'all', name: 'All' }]
    for (const p of apiPresets) {
      if (p.category && !seen.has(p.category)) {
        seen.add(p.category)
        cats.push({ id: p.category, name: p.category })
      }
    }
    return cats
  }, [apiPresets])

  return {
    presets: apiPresets,
    categories,
    isLoading,
    error,
    refetch: fetchPresets,
  }
}
