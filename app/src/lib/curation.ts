import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadState, saveState } from './storage'
import type { CurationState, Item, Sheet, Source } from './types'

export type SaveStatus = { kind: 'idle' | 'saved' | 'error'; at?: string }

export interface Index {
  byId: Map<string, Item>
  sheetOf: Map<string, Sheet>
  memberOf: Map<string, string> // itemId -> groupId
  dupsOf: Map<string, string[]> // mainId -> dupIds
}

export function nameOf(it: Item, sh: Sheet | undefined) {
  return (sh?.nameColumn && it.cells[sh.nameColumn]) || it.tweakId || it.id
}

/** Load the source, keep the changes in localStorage with an undo stack. */
export function useCuration() {
  const [source, setSource] = useState<Source | null>(null)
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
    return { ...base, memberOf, dupsOf }
  }, [base, state])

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
      fn(draft)
      for (const [gid, g] of Object.entries(draft.groups)) {
        g.members = [...new Set(g.members)].filter((m) => base?.byId.has(m))
        if (g.members.length < 2) delete draft.groups[gid]
      }
      commit(draft, true)
    },
    [base, commit],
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
