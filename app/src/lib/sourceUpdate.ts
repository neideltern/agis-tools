import type { CurationState, Item, Sheet, Source } from './types'

/*
 * Item keys: a stable name for an item that does not depend on its Excel row.
 *
 *   SHEET|<TweakDB ID>#<n>         most items
 *   SHEET|n:<name>:<hash>#<n>      items without a TweakDB ID (scripts, multi-id commands);
 *                                  the hash is taken from the COMMAND cell
 *
 * <n> counts rows of the sheet with the same identity (1, 2, …): VEHICLES lists every
 * vehicle twice, so both rows keep their own key.
 */

/** cyrb53: small fast string hash, enough to tell commands apart. */
function hash(s: string) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

function identity(it: Item, sh: Sheet) {
  if (it.tweakId) return it.tweakId
  const name = (sh.nameColumn && it.cells[sh.nameColumn]) || ''
  return `n:${name}:${hash(it.cells.COMMAND ?? JSON.stringify(it.cells))}`
}

/** id -> key for every item of the source. */
export function itemKeys(src: Source): Map<string, string> {
  const out = new Map<string, string>()
  for (const sh of src.sheets) {
    const seen = new Map<string, number>()
    for (const it of sh.items) {
      const ident = identity(it, sh)
      const n = (seen.get(ident) ?? 0) + 1
      seen.set(ident, n)
      out.set(it.id, `${sh.name}|${ident}#${n}`)
    }
  }
  return out
}

function parseKey(key: string) {
  const bar = key.indexOf('|'), hashAt = key.lastIndexOf('#')
  return { sheet: key.slice(0, bar), ident: key.slice(bar + 1, hashAt), n: key.slice(hashAt + 1) }
}

/**
 * Find the items of the old keys in a new source.
 * 1. Same key.
 * 2. Item without a TweakDB ID whose command changed: the only unclaimed item of the sheet with the same name.
 * 3. Same TweakDB ID in another sheet: the item moved.
 * Returns old key -> new id (missing = removed).
 */
export function matchKeys(oldKeys: Iterable<string>, newKeys: Map<string, string>): Map<string, string> {
  const byKey = new Map<string, string>() // new key -> new id
  for (const [id, k] of newKeys) byKey.set(k, id)
  const out = new Map<string, string>()
  const claimed = new Set<string>()
  const rest: string[] = []
  for (const k of oldKeys) {
    const id = byKey.get(k)
    if (id) { out.set(k, id); claimed.add(id) } else rest.push(k)
  }
  if (!rest.length) return out

  const namePrefix = (sheet: string, ident: string) => `${sheet}|${ident.slice(0, ident.lastIndexOf(':') + 1)}`
  const byName = new Map<string, string[]>() // "SHEET|n:<name>:" -> unclaimed new ids
  const byTweak = new Map<string, string[]>() // "<tweakId>#n" -> new ids in any sheet
  for (const [id, k] of newKeys) {
    if (claimed.has(id)) continue
    const p = parseKey(k)
    if (p.ident.startsWith('n:')) {
      const np = namePrefix(p.sheet, p.ident)
      byName.set(np, [...(byName.get(np) ?? []), id])
    } else {
      const t = `${p.ident}#${p.n}`
      byTweak.set(t, [...(byTweak.get(t) ?? []), id])
    }
  }
  for (const k of rest) {
    const p = parseKey(k)
    let hit: string | undefined
    if (p.ident.startsWith('n:')) {
      const c = byName.get(namePrefix(p.sheet, p.ident))
      if (c?.length === 1 && !claimed.has(c[0])) hit = c[0]
    } else {
      const c = (byTweak.get(`${p.ident}#${p.n}`) ?? []).filter((id) => !claimed.has(id))
      if (c.length === 1) hit = c[0]
    }
    if (hit) { out.set(k, hit); claimed.add(hit) }
  }
  return out
}

/* ---------- re-map the changes ---------- */

/** Every item id the changes point to. */
export function referencedIds(st: CurationState) {
  const ids = new Set<string>([...Object.keys(st.hidden), ...Object.keys(st.edits ?? {}), ...Object.keys(st.storeOf ?? {}), ...Object.keys(st.tagsOf ?? {})])
  for (const [d, m] of Object.entries(st.duplicates)) { ids.add(d); ids.add(m) }
  for (const g of Object.values(st.groups)) g.members.forEach((m) => ids.add(m))
  return ids
}

/**
 * Rewrite the item ids of the changes with resolve(oldId) -> newId | null.
 * Items that cannot be resolved are dropped; groups keep only members of their own sheet.
 */
export function remapState(src: CurationState, resolve: (id: string) => string | null): CurationState {
  const st: CurationState = {
    version: 1, hidden: {}, groups: {}, duplicates: {}, edits: {},
    stores: structuredClone(src.stores ?? {}), storeOf: {},
    tags: structuredClone(src.tags ?? {}), tagsOf: {},
  }
  for (const [id, tids] of Object.entries(src.tagsOf ?? {})) {
    const r = resolve(id)
    const ok = (tids ?? []).filter((t) => st.tags[t])
    if (r && ok.length) st.tagsOf[r] = [...new Set([...(st.tagsOf[r] ?? []), ...ok])]
  }
  for (const id of Object.keys(src.hidden ?? {})) {
    const r = resolve(id)
    if (r) st.hidden[r] = 1
  }
  for (const [d, m] of Object.entries(src.duplicates ?? {})) {
    const rd = resolve(d), rm = resolve(m)
    if (rd && rm && rd !== rm) st.duplicates[rd] = rm
  }
  for (const [id, cols] of Object.entries(src.edits ?? {})) {
    const r = resolve(id)
    if (r) st.edits[r] = { ...cols }
  }
  for (const [id, sid] of Object.entries(src.storeOf ?? {})) {
    const r = resolve(id)
    if (r && st.stores[sid]) st.storeOf[r] = sid
  }
  for (const [gid, g] of Object.entries(src.groups ?? {})) {
    const members = g.members.map(resolve).filter((x): x is string => !!x && x.startsWith(g.sheet + ':'))
    if (members.length >= 2) st.groups[gid] = { ...g, members: [...new Set(members)] }
  }
  return st
}

/* ---------- difference between two source versions ---------- */

export interface ReportItem {
  key: string
  sheet: string
  name: string
  tweakId: string
  id: string // id in the new source (for removed items: in the old one)
  fromSheet?: string // moved items
  changes?: Record<string, [string, string]> // column -> [old, new]
}

/** What changed between two source versions. Kept in data/source-update.json after an update. */
export interface UpdateReport {
  from: { file: string; sha256: string } | null
  to: { file: string; sha256: string }
  appliedAt: string
  counts: { added: number; removed: number; updated: number; moved: number; same: number }
  added: ReportItem[]
  removed: ReportItem[]
  updated: ReportItem[] // includes moved items whose cells changed
  moved: ReportItem[]
}

const clip = (s: string) => (s.length > 160 ? s.slice(0, 157) + '…' : s)

export function diffSources(oldSrc: Source, newSrc: Source): { report: UpdateReport; resolve: (oldId: string) => string | null } {
  const oldKeys = itemKeys(oldSrc), newKeys = itemKeys(newSrc)
  const match = matchKeys(oldKeys.values(), newKeys)
  const oldItems = new Map<string, [Item, Sheet]>(), newItems = new Map<string, [Item, Sheet]>()
  for (const sh of oldSrc.sheets) for (const it of sh.items) oldItems.set(it.id, [it, sh])
  for (const sh of newSrc.sheets) for (const it of sh.items) newItems.set(it.id, [it, sh])
  const nameOf = (it: Item, sh: Sheet) => (sh.nameColumn && it.cells[sh.nameColumn]) || it.tweakId || it.id
  const entry = (id: string, [it, sh]: [Item, Sheet], key: string): ReportItem =>
    ({ key, sheet: sh.name, name: nameOf(it, sh), tweakId: it.tweakId, id })

  const added: ReportItem[] = [], removed: ReportItem[] = [], updated: ReportItem[] = [], moved: ReportItem[] = []
  const hit = new Set<string>()
  let same = 0
  for (const [oldId, key] of oldKeys) {
    const newId = match.get(key)
    const o = oldItems.get(oldId)!
    if (!newId) { removed.push(entry(oldId, o, key)); continue }
    hit.add(newId)
    const n = newItems.get(newId)!
    const e = entry(newId, n, newKeys.get(newId)!)
    if (o[1].name !== n[1].name) moved.push({ ...e, fromSheet: o[1].name })
    const changes: Record<string, [string, string]> = {}
    for (const c of new Set([...Object.keys(o[0].cells), ...Object.keys(n[0].cells)])) {
      if (o[1].name !== n[1].name && !n[1].columns.includes(c)) continue // column of the old sheet only
      const a = o[0].cells[c] ?? '', b = n[0].cells[c] ?? ''
      if (a !== b) changes[c] = [clip(a), clip(b)]
    }
    if (Object.keys(changes).length) updated.push({ ...e, changes })
    else if (o[1].name === n[1].name) same++
  }
  for (const [newId, key] of newKeys) if (!hit.has(newId)) added.push(entry(newId, newItems.get(newId)!, key))

  const oldIdOf = new Map<string, string>() // old id -> new id
  for (const [oldId, key] of oldKeys) { const n = match.get(key); if (n) oldIdOf.set(oldId, n) }
  return {
    report: {
      from: { file: oldSrc.meta.file, sha256: oldSrc.meta.sha256 },
      to: { file: newSrc.meta.file, sha256: newSrc.meta.sha256 },
      appliedAt: new Date().toISOString(),
      counts: { added: added.length, removed: removed.length, updated: updated.length, moved: moved.length, same },
      added, removed, updated, moved,
    },
    resolve: (id) => oldIdOf.get(id) ?? null,
  }
}

/** A field edited by hand whose source value changed in the new version. */
export interface Conflict {
  oldId: string
  newId: string
  sheet: string
  name: string
  column: string
  mine: string
  was: string // old source value
  now: string // new source value
}

export function findConflicts(st: CurationState, oldSrc: Source, newSrc: Source, resolve: (id: string) => string | null): Conflict[] {
  const oldById = new Map<string, Item>(), newById = new Map<string, [Item, Sheet]>()
  for (const sh of oldSrc.sheets) for (const it of sh.items) oldById.set(it.id, it)
  for (const sh of newSrc.sheets) for (const it of sh.items) newById.set(it.id, [it, sh])
  const out: Conflict[] = []
  for (const [oldId, cols] of Object.entries(st.edits ?? {})) {
    const newId = resolve(oldId), o = oldById.get(oldId)
    if (!newId || !o) continue
    const [n, sh] = newById.get(newId)!
    for (const [column, mine] of Object.entries(cols)) {
      const was = o.cells[column] ?? '', now = n.cells[column] ?? ''
      if (was !== now && mine !== now) {
        out.push({ oldId, newId, sheet: sh.name, column, mine, was, now, name: (sh.nameColumn && n.cells[sh.nameColumn]) || n.tweakId || newId })
      }
    }
  }
  return out
}

/** Changes that point to items removed in the new version, by kind. */
export function lostChanges(st: CurationState, resolve: (id: string) => string | null) {
  const lost = { hidden: 0, groups: 0, duplicates: 0, edits: 0, stores: 0, tags: 0, items: [] as string[] }
  const ids = new Set<string>()
  const miss = (id: string) => { const m = !resolve(id); if (m) ids.add(id); return m }
  for (const id of Object.keys(st.hidden)) if (miss(id)) lost.hidden++
  for (const g of Object.values(st.groups)) for (const m of g.members) if (miss(m)) lost.groups++
  for (const [d, m] of Object.entries(st.duplicates)) if (miss(d) || miss(m)) lost.duplicates++
  for (const id of Object.keys(st.edits ?? {})) if (miss(id)) lost.edits++
  for (const id of Object.keys(st.storeOf ?? {})) if (miss(id)) lost.stores++
  for (const id of Object.keys(st.tagsOf ?? {})) if (miss(id)) lost.tags++
  lost.items = [...ids]
  return lost
}
