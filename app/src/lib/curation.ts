import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { itemKeys, matchKeys, referencedIds, remapState, type UpdateReport } from './sourceUpdate'
import { loadState, saveState } from './storage'
import {
  REVISION_KEY, backupLocal, fetchServerState, hasChanges, loadRevision, putServerState, sameChanges, saveRevision,
} from './serverState'
import type { CurationState, Item, Sheet, Source } from './types'

/** saved: in the database (or in the browser when there is no server database); local: only in the browser. */
export type SaveStatus = { kind: 'idle' | 'saved' | 'local' | 'error'; at?: string; server?: boolean; note?: string }

/** The changes were made for another source version and have been re-mapped to the loaded one. */
export interface Rebind {
  from: { file: string; sha256: string }
  to: { file: string; sha256: string }
  kept: number
  moved: number // same item, other row or sheet
  lost: string[] // old ids of items not found in the loaded version
}

export interface Index {
  byId: Map<string, Item> // items with edits applied
  original: Map<string, Item> // items as in the source table
  sheetOf: Map<string, Sheet>
  memberOf: Map<string, string> // itemId -> groupId
  dupsOf: Map<string, string[]> // mainId -> dupIds
  updateOf: Map<string, 'added' | 'updated'> // items added or changed by the last source update
}

export function nameOf(it: Item, sh: Sheet | undefined) {
  const real = sh?.virtual?.get(it.id) ?? sh
  return (real?.nameColumn && it.cells[real.nameColumn]) || it.tweakId || it.id
}

/** The own sheet of an item and the column key in it. Only a store table (sheet.virtual) mixes sheets. */
export function realOf(it: Item, key: string, sh: Sheet): [Sheet, string] {
  const real = sh.virtual?.get(it.id)
  if (!real) return [sh, key]
  if (key === sh.categoryColumn) return [real, real.categoryColumn]
  if (key === sh.nameColumn && real.nameColumn) return [real, real.nameColumn]
  return [real, key]
}

/** One table for the items of a store that come from several sheets. */
export function mixedSheet(sheets: Sheet[]): Sheet {
  const virtual = new Map<string, Sheet>()
  const items: Item[] = []
  for (const s of sheets) for (const it of s.items) { virtual.set(it.id, s); items.push(it) }
  const columns = ['CATEGORY', 'NAME']
  for (const s of sheets) for (const c of s.columns) if (c !== s.categoryColumn && c !== s.nameColumn && !columns.includes(c)) columns.push(c)
  const categories = [...new Set(sheets.flatMap((s) => s.categories))]
  return { name: '@store', columns, categoryColumn: 'CATEGORY', nameColumn: 'NAME', categories, items, virtual }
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
  const [noSource, setNoSource] = useState(false) // the server has no source table yet
  const [rebind, setRebind] = useState<Rebind | null>(null)
  const [lastUpdate, setLastUpdate] = useState<UpdateReport | null>(null)
  const undoStack = useRef<CurationState[]>([])
  const stateRef = useRef<CurationState>(state)
  const keysRef = useRef<{ sha: string; file: string; keys: Map<string, string> } | null>(null)
  // the database of the server (data/agis.db). on: false = the server has none, the browser copy is the only copy
  const server = useRef({ on: false, rev: 0, busy: false, next: null as CurationState | null, failed: null as CurationState | null })

  /** Take the state of the server. A different browser copy is kept as a backup first. */
  const takeServer = useCallback((st: CurationState, rev: number, note?: string) => {
    if (hasChanges(stateRef.current) && !sameChanges(stateRef.current, st)) backupLocal(stateRef.current)
    server.current.rev = rev
    saveRevision(rev)
    undoStack.current = []
    setUndoDepth(0)
    stateRef.current = st
    setState(st)
    saveState(st)
    setStatus({ kind: 'saved', at: st.updatedAt, server: true, note })
  }, [])

  /** Send the saves to the server one at a time. A save made meanwhile replaces the waiting one. */
  const drain = useCallback(async () => {
    const s = server.current
    if (s.busy) return
    s.busy = true
    while (s.next) {
      const st = s.next
      s.next = null
      const res = await putServerState(st, s.rev)
      if (res.kind === 'ok') {
        s.rev = res.revision
        s.failed = null
        saveRevision(res.revision)
        if (!s.next) setStatus({ kind: 'saved', at: res.updatedAt, server: true })
      } else if (res.kind === 'conflict') {
        // another tab or device saved first: load its state (ours is kept as the backup)
        s.next = null
        const srv = await fetchServerState()
        if (srv?.state) {
          if (keysRef.current && srv.state.source?.sha256 !== keysRef.current.sha) { location.reload(); return }
          takeServer(srv.state, srv.revision, 'Changed in another window: loaded the newest data. Your last change is in the browser backup.')
        }
      } else {
        s.failed = s.next ?? st
        s.next = null
        setStatus({ kind: 'local', at: st.updatedAt, note: res.kind === 'error' ? res.message : 'Server not available' })
      }
    }
    s.busy = false
  }, [takeServer])

  const push = useCallback((st: CurationState) => {
    if (!server.current.on) return
    server.current.next = st
    void drain()
  }, [drain])

  useEffect(() => {
    let stop = false
    ;(async () => {
      // the changes first: the source effect below re-maps them when needed
      const srv = await fetchServerState()
      if (stop) return
      if (srv) {
        server.current.on = true
        if (srv.state && srv.revision > 0) takeServer(srv.state, srv.revision)
        else server.current.rev = srv.revision // empty database: the browser copy is sent after the source is loaded
      }
      fetch('/data/source.json', { cache: 'no-store' })
      .then((r) => {
        if (r.status === 404) { setNoSource(true); return null }
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<Source>
      })
      .then((s) => { if (s) setSource(s) })
      .catch((e) => setError(String(e)))
    })()
    fetch('/data/source-update.json', { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<UpdateReport>) : null))
      .then(setLastUpdate)
      .catch(() => {})
    return () => { stop = true }
  }, [takeServer])

  // a window that comes back to the front loads the changes saved in other windows meanwhile
  useEffect(() => {
    const onFocus = async () => {
      const s = server.current
      if (!s.on || s.busy || document.visibilityState !== 'visible') return
      if (s.failed) { s.next = s.failed; s.failed = null; void drain(); return }
      const srv = await fetchServerState()
      if (!srv?.state || srv.revision <= s.rev || s.busy || s.next) return
      if (keysRef.current && srv.state.source?.sha256 !== keysRef.current.sha) { location.reload(); return }
      takeServer(srv.state, srv.revision)
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => { window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus) }
  }, [drain, takeServer])

  const setKeys = (src: Source) => {
    keysRef.current = { sha: src.meta.sha256, file: src.meta.file, keys: itemKeys(src) }
  }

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

  const updateOf = useMemo(() => {
    const m = new Map<string, 'added' | 'updated'>()
    if (lastUpdate && rawSource && lastUpdate.to.sha256 === rawSource.meta.sha256) {
      for (const e of lastUpdate.updated) m.set(e.id, 'updated')
      for (const e of lastUpdate.added) m.set(e.id, 'added')
    }
    return m
  }, [lastUpdate, rawSource])

  const index: Index | null = useMemo(() => {
    if (!base) return null
    const memberOf = new Map<string, string>()
    for (const [gid, g] of Object.entries(state.groups)) for (const m of g.members) memberOf.set(m, gid)
    const dupsOf = new Map<string, string[]>()
    for (const [d, m] of Object.entries(state.duplicates)) {
      if (!dupsOf.has(m)) dupsOf.set(m, [])
      dupsOf.get(m)!.push(d)
    }
    return { ...base, original, memberOf, dupsOf, updateOf }
  }, [base, original, state, updateOf])

  const commit = useCallback((next: CurationState, pushUndo: boolean) => {
    if (pushUndo) {
      undoStack.current.push(stateRef.current)
      if (undoStack.current.length > 100) undoStack.current.shift()
    }
    setUndoDepth(undoStack.current.length)
    // bind the changes to the source version: its hash and the key of every referenced item
    const k = keysRef.current
    const keys: Record<string, string> = {}
    if (k) for (const id of referencedIds(next)) { const key = k.keys.get(id); if (key) keys[id] = key }
    const stamped: CurationState = {
      ...next, updatedAt: new Date().toISOString(),
      ...(k ? { source: { file: k.file, sha256: k.sha }, keys } : {}),
    }
    stateRef.current = stamped
    setState(stamped)
    const local = saveState(stamped)
    if (server.current.on) push(stamped)
    else setStatus(local ? { kind: 'saved', at: stamped.updatedAt } : { kind: 'error' })
  }, [push])

  /** Apply a change to a copy of the state. Groups with < 2 members are removed. */
  const mutate = useCallback(
    (fn: (draft: CurationState) => void) => {
      const draft: CurationState = structuredClone(stateRef.current)
      draft.edits ??= {}
      draft.stores ??= {}
      draft.storeOf ??= {}
      fn(draft)
      for (const [id, sid] of Object.entries(draft.storeOf)) if (!draft.stores[sid] || !original.has(id)) delete draft.storeOf[id]
      // a duplicate is always in the store of its main item (no store when the main has none)
      for (const [dup, main] of Object.entries(draft.duplicates)) {
        const sid = draft.storeOf[main]
        if (sid) draft.storeOf[dup] = sid
        else delete draft.storeOf[dup]
      }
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

  // When the loaded source is not the version the changes were made for (git pull brought a new
  // .xlsx, or a source update in another tab), re-map the ids by item key.
  useEffect(() => {
    if (!rawSource) return
    setKeys(rawSource)
    const st = stateRef.current
    if (st.source?.sha256 === rawSource.meta.sha256) {
      // first start with the database: the changes of this browser go into it
      if (server.current.on && server.current.rev === 0 && hasChanges(st)) push(st)
      return
    }
    if (!st.source || !st.keys) { // changes from before versions were tracked: they belong to this one
      if (referencedIds(st).size || Object.keys(st.stores ?? {}).length) commit(st, false)
      return
    }
    const oldKeys = st.keys
    const match = matchKeys(Object.values(oldKeys), keysRef.current!.keys)
    let kept = 0, moved = 0
    const lost: string[] = []
    const seen = new Map<string, string | null>()
    const next = remapState(st, (id) => {
      if (seen.has(id)) return seen.get(id)!
      const out = match.get(oldKeys[id] ?? '') ?? null
      if (!out) lost.push(id)
      else if (out === id) kept++
      else moved++
      seen.set(id, out)
      return out
    })
    undoStack.current = [] // undo steps hold ids of the other version
    commit(next, false)
    setRebind({ from: st.source, to: { file: rawSource.meta.file, sha256: rawSource.meta.sha256 }, kept, moved, lost })
  }, [rawSource, commit, push])

  /** Switch to a new source version with the changes already re-mapped to it. Clears undo. */
  const applySource = useCallback((src: Source, next: CurationState, report: UpdateReport | null) => {
    setKeys(src)
    if (report) setLastUpdate(report)
    undoStack.current = []
    commit(next, false)
    setNoSource(false)
    setSource(src)
  }, [commit])

  const undo = useCallback(() => {
    const prev = undoStack.current.pop()
    if (prev) commit(prev, false)
  }, [commit])

  // keep tabs in sync: another tab of the tool wrote to localStorage
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === REVISION_KEY) { server.current.rev = Math.max(server.current.rev, loadRevision()); return }
      if (e.key !== 'agis-curation:v1') return
      const next = loadState()
      // another tab switched the source version: this tab still holds the old table, so reload it
      if (next.source && keysRef.current && next.source.sha256 !== keysRef.current.sha) { location.reload(); return }
      stateRef.current = next
      setState(next)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return {
    rawSource, source, state, index, mutate, replace, undo, canUndo: undoDepth > 0, status, error,
    noSource, rebind, clearRebind: () => setRebind(null), applySource, lastUpdate,
    /** First source table: changes already in this browser are bound or re-mapped to it. */
    loadSource: (src: Source) => { setNoSource(false); setSource(src) },
  }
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
