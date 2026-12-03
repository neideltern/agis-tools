import { useCallback, useState } from 'react'
import type { UiPrefs } from './types'

const KEY = 'agis-ui:v1'
const DEFAULTS: UiPrefs = {
  sheet: null, cat: {}, showHidden: false, showDups: false,
  iconic: 'all', hideStored: false, sort: null, expandedGroups: {}, filters: {},
  page: 'items', columns: {}, widths: {},
}

/** View preferences (tab, filters, sort), kept per browser in localStorage. */
export function usePrefs() {
  const [prefs, setPrefs] = useState<UiPrefs>(() => {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return DEFAULTS }
  })
  const update = useCallback((patch: Partial<UiPrefs> | ((p: UiPrefs) => Partial<UiPrefs>)) => {
    setPrefs((p) => {
      const next = { ...p, ...(typeof patch === 'function' ? patch(p) : patch) }
      try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode */ }
      return next
    })
  }, [])
  return [prefs, update] as const
}
