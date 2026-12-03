import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadState, saveState } from './storage'
import type { CurationState, Item, Sheet, Source } from './types'

export type SaveStatus = { kind: 'idle' | 'saved' | 'error'; at?: string }

export interface Index {
  byId: Map<string, Item> // items with edits applied
  original: Map<string, Item> // items as in the source table
  sheetOf: Map<string, Sheet>
  memberOf: Map<string, string> // itemId -> groupId
  dupsOf: Map<string, string[]> // mainId -> dupIds
}

export function nameOf(it: Item, sh: Sheet | undefined) {
  return (sh?.nameColumn && it.cells[sh.nameColumn]) || it.tweakId || it.id
}

/** Columns that can be edited: every column except COMMAND (it holds the TweakDB ID). */
export function editableColumns(sh: Sheet) {
  return sh.columns.filter((c) => c !== 'COMMAND')
}

/** Source with manual edits applied. Unedited items and sheets keep their identity. */
export function applyEdits(src: Source, edits: CurationState['edits']): Source {
  if (!Object.keys(edits).length) return src
  return {
    ...src,
    sheets: src.sheets.map((sh) => {
      let changed = false
      const items = sh.items.map((it) => {
        const e = edits[it.id]
        if (!e) return it
        changed = true
        const cat = e[sh.categoryColumn]
        return {
          ...it,
          cells: { ...it.cells, ...e },
          category: cat === undefined ? it.category : cat.trim() || '—',
          _s: undefined,
        }
      })
      if (!changed) return sh
      const extra = [...new Set(items.map((it) => it.category))].filter((c) => !sh.categories.includes(c))
      return { ...sh, items, categories: [...sh.categories, ...extra] }
    }),
  }
}

/** Load the source, keep the changes in localStorage with an undo stack. */
export function useCuration() {
  const [rawSource, setSource] = useState<Source | null>(null)
  const [state, setState] = useState<CurationState>(loadState)
  const [undoDepth, setUndoDepth] = useState(0)
  const [status, setStatus] = useState<SaveStatus>(() => ({ kind: 'idle', at: loadState().updatedAt }))
  const [error, setError] = useState<string | null>(null)
  const undoStack = useRef<CurationState[]>([])
  const stateRef = useRef<CurationState>(state)

  useEffect(() => {
    fetch('/data/source.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<Source>
      })
      .then(setSource)
      .catch((e) => setError(String(e)))
  }, [])

  const original = useMemo(() => {
    const m = new Map<string, Item>()
    if (rawSource) for (const sh of rawSource.sheets) for (const it of sh.items) m.set(it.id, it)
    return m
  }, [rawSource])

  const source = useMemo(() => (rawSource ? applyEdits(rawSource, state.edits ?? {}) : null), [rawSource, state.edits])

  const base = useMemo(() => {
    if (!source) return null
    const byId = new Map<string, Item>()
    const sheetOf = new Map<string, Sheet>()
    for (const sh of source.sheets) for (const it of sh.items) { byId.set(it.id, it); sheetOf.set(it.id, sh) }
    return { byId, sheetOf }
  }, [source])

  const index: Index | null = useMemo(() => {
    if (!base) return null
    const memberOf = new Map<string, string>()
    for (const [gid, g] of Object.entries(state.groups)) for (const m of g.members) memberOf.set(m, gid)
    const dupsOf = new Map<string, string[]>()
    for (const [d, m] of Object.entries(state.duplicates)) {
      if (!dupsOf.has(m)) dupsOf.set(m, [])
      dupsOf.get(m)!.push(d)
    }
    return { ...base, original, memberOf, dupsOf }
  }, [base, original, state])

  const commit = useCallback((next: CurationState, pushUndo: boolean) => {
    if (pushUndo) {
      undoStack.current.push(stateRef.current)
      if (undoStack.current.length > 100) undoStack.current.shift()
    }
    setUndoDepth(undoStack.current.length)
    const stamped = { ...next, updatedAt: new Date().toISOString() }
    stateRef.current = stamped
    setState(stamped)
    setStatus(saveState(stamped) ? { kind: 'saved', at: stamped.updatedAt } : { kind: 'error' })
  }, [])

  /** Apply a change to a copy of the state. Groups with < 2 members are removed. */
  const mutate = useCallback(
    (fn: (draft: CurationState) => void) => {
      const draft: CurationState = structuredClone(stateRef.current)
      draft.edits ??= {}
      draft.stores ??= {}
      draft.storeOf ??= {}
      fn(draft)
      for (const [id, sid] of Object.entries(draft.storeOf)) if (!draft.stores[sid] || !original.has(id)) delete draft.storeOf[id]
      draft.tags ??= {}
      draft.tagsOf ??= {}
      for (const [id, tids] of Object.entries(draft.tagsOf)) {
        const ok = [...new Set(tids)].filter((t) => draft.tags[t])
        if (!ok.length || !original.has(id)) delete draft.tagsOf[id]
        else draft.tagsOf[id] = ok
      }
      for (const [gid, g] of Object.entries(draft.groups)) {
        g.members = [...new Set(g.members)].filter((m) => original.has(m))
        if (g.members.length < 2) delete draft.groups[gid]
      }
      // drop edits equal to the source value
      for (const [id, cols] of Object.entries(draft.edits)) {
        const orig = original.get(id)
        for (const [c, v] of Object.entries(cols)) if (!orig || (orig.cells[c] ?? '') === v) delete cols[c]
        if (!Object.keys(cols).length) delete draft.edits[id]
      }
      commit(draft, true)
    },
    [original, commit],
  )

  /** Replace the whole state (import). Can be undone. */
  const replace = useCallback((next: CurationState) => commit(next, true), [commit])

  const undo = useCallback(() => {
    const prev = undoStack.current.pop()
    if (prev) commit(prev, false)
  }, [commit])

  // keep tabs in sync: another tab of the tool wrote to localStorage
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'agis-curation:v1') return
      const next = loadState()
      stateRef.current = next
      setState(next)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return { source, state, index, mutate, replace, undo, canUndo: undoDepth > 0, status, error }
}

export function newGroupId() {
  return 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

/** Longest shared name prefix, used as the default group name. */
export function commonName(names: string[]) {
  let p = names[0] ?? ''
  for (const n of names) while (p && !n.startsWith(p)) p = p.slice(0, -1)
  p = p.replace(/[\s\-–([]+$/, '').trim()
  return p.length >= 3 ? p : (names[0] ?? '')
}

export function newStoreId() {
  return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

/** Item ids per store. */
export function storeMembers(st: CurationState) {
  const m = new Map<string, string[]>()
  for (const [id, sid] of Object.entries(st.storeOf ?? {})) {
    if (!m.has(sid)) m.set(sid, [])
    m.get(sid)!.push(id)
  }
  return m
}

export interface StoreCategory { sheet: string; category: string; count: number }

/** The store category comes from its items: each sheet / sub-category with its item count. */
export function storeCategories(ids: string[], idx: Index): StoreCategory[] {
  const m = new Map<string, StoreCategory>()
  for (const id of ids) {
    const it = idx.byId.get(id), sh = idx.sheetOf.get(id)
    if (!it || !sh) continue
    const k = `${sh.name}|${it.category}`
    const c = m.get(k) ?? { sheet: sh.name, category: it.category, count: 0 }
    c.count++
    m.set(k, c)
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.sheet.localeCompare(b.sheet))
}

/** Short label of a store category: "WEAPONS", "WEAPONS / Pistol" or "Mixed: WEAPONS, MODS". */
export function storeCategoryLabel(cats: StoreCategory[]) {
  if (!cats.length) return '—'
  const sheets = [...new Set(cats.map((c) => c.sheet))]
  if (sheets.length > 1) return `Mixed: ${sheets.join(', ')}`
  if (cats.length === 1) return `${cats[0].sheet} / ${cats[0].category}`
  return sheets[0]
}

export function newTagId() {
  return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}
