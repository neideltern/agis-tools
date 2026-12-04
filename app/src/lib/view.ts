import { nameOf, type Index } from './curation'
import { makeMatcher, parseQuery, tierOf } from './filters'
import { EMPTY_FILTERS, type CurationState, type Item, type Sheet, type UiPrefs } from './types'

export interface Column {
  key: string
  label: string
  kind: 'num' | 'name' | 'tid' | 'tier' | 'cell' | 'cmd' | 'store' | 'tags' | 'status'
}

export const DEFAULT_WIDTH: Record<Column['kind'], number> = {
  num: 56, name: 290, tid: 300, tier: 130, cell: 150, cmd: 380, store: 170, tags: 220, status: 230,
}
export const MIN_WIDTH = 48
const HIDDEN_BY_DEFAULT = new Set(['COMMAND'])
const ALWAYS_SHOWN = new Set(['#name'])

export const canHideColumn = (key: string) => !ALWAYS_SHOWN.has(key)

export type DisplayRow =
  | { type: 'group'; gid: string; name: string; total: number; inView: number; memberIds: string[]; collapsed: boolean }
  | { type: 'item'; item: Item; inGroup: boolean; underMain: boolean }

/** Every column the sheet can show, in display order. */
export function allColumnsFor(sh: Sheet, prefs: UiPrefs): Column[] {
  const cur = prefs.cat[sh.name] ?? '*'
  const skip = new Set(['COMMAND', sh.nameColumn ?? ''])
  if (cur !== '*') skip.add(sh.categoryColumn)
  return [
    { key: '#num', label: '#', kind: 'num' },
    { key: '#name', label: sh.nameColumn ?? 'NAME', kind: 'name' },
    { key: '#tid', label: 'TWEAKDB ID', kind: 'tid' },
    { key: '#store', label: 'STORE', kind: 'store' },
    { key: '#tags', label: 'CUSTOM TAGS', kind: 'tags' },
    ...sh.columns.filter((c) => !skip.has(c)).map((c): Column => ({ key: c, label: c, kind: c === 'TIER' ? 'tier' : 'cell' })),
    { key: 'COMMAND', label: 'COMMAND', kind: 'cmd' },
    { key: '#status', label: 'STATUS', kind: 'status' },
  ]
}

export function isColumnShown(sh: Sheet, prefs: UiPrefs, key: string) {
  if (!canHideColumn(key)) return true
  return prefs.columns?.[sh.name]?.[key] ?? !HIDDEN_BY_DEFAULT.has(key)
}

/** Columns shown in the table (column settings applied). */
export function columnsFor(sh: Sheet, prefs: UiPrefs): Column[] {
  return allColumnsFor(sh, prefs).filter((c) => isColumnShown(sh, prefs, c.key))
}

export function columnWidth(sh: Sheet, prefs: UiPrefs, c: Column) {
  return prefs.widths?.[sh.name]?.[c.key] ?? DEFAULT_WIDTH[c.kind]
}

export function cellValue(it: Item, key: string, sh: Sheet, st: CurationState, idx: Index): string | number {
  switch (key) {
    case '#num': return it.num
    case '#name': return nameOf(it, sh)
    case '#tid': return it.tweakId || it.ids.join(' ')
    case '#tags': return (st.tagsOf?.[it.id] ?? []).map((t) => st.tags?.[t]?.name ?? '').sort().join(', ')
    case '#store': return st.stores?.[st.storeOf?.[it.id] ?? '']?.name ?? ''
    case '#status': return (st.hidden[it.id] ? 'a' : '') + (st.duplicates[it.id] ? 'b' : '') + (idx.memberOf.get(it.id) ?? '')
    default: return it.cells[key] ?? ''
  }
}

export interface ViewResult {
  rows: DisplayRow[]
  order: string[] // visible item ids, for shift-select and select-all
  stats: { active: number; hidden: number; dups: number; groups: number; matched: number }
}

/**
 * The two tests every item of the table goes through:
 * passes = search, sheet filters, iconic and "in a store" toggles; shown = hidden / duplicate display.
 * buildView and the tab counters use the same tests, so a counter equals what the tab shows.
 */
export function viewPredicates(
  sh: Sheet, st: CurationState, idx: Index, prefs: UiPrefs, query: string, expandedMains: Set<string>,
) {
  const filters = prefs.filters[sh.name] ?? EMPTY_FILTERS
  const match = makeMatcher(sh, filters, parseQuery(query, sh), st, idx)
  const iconic = prefs.iconic ?? 'all'
  const hideStored = hideStoredActive(prefs, filters)
  const passes = (it: Item) => {
    if (iconic !== 'all' && !!tierOf(it)?.iconic !== (iconic === 'only')) return false
    if (hideStored && st.storeOf?.[it.id]) return false
    return match(it)
  }
  const shown = (it: Item) => {
    if (st.hidden[it.id] && !prefs.showHidden) return false
    const main = st.duplicates[it.id]
    if (main && !prefs.showDups && !expandedMains.has(main)) return false
    return true
  }
  return { passes, shown }
}

/** Items the table would show for the sheet, in total and per category (tab counters). */
export function viewCounts(
  sh: Sheet, st: CurationState, idx: Index, prefs: UiPrefs, query: string, expandedMains: Set<string>,
) {
  const { passes, shown } = viewPredicates(sh, st, idx, prefs, query, expandedMains)
  let total = 0
  const byCat = new Map<string, number>()
  for (const it of sh.items) {
    if (!shown(it) || !passes(it)) continue
    total++
    byCat.set(it.category, (byCat.get(it.category) ?? 0) + 1)
  }
  return { total, byCat }
}

/** Filter, sort and nest the items of one sheet into display rows. */
export function buildView(
  sh: Sheet, st: CurationState, idx: Index, prefs: UiPrefs, query: string, expandedMains: Set<string>,
  scope?: Set<string>, // only these items (the open store); the footer stats count them too
): ViewResult {
  const cur = prefs.cat[sh.name] ?? '*'
  const { passes } = viewPredicates(sh, st, idx, prefs, query, expandedMains)
  const inCat = sh.items.filter((it) => (cur === '*' || it.category === cur) && (!scope || scope.has(it.id)))
  let items = inCat.filter(passes)
  if (prefs.sort) {
    const { key, dir } = prefs.sort
    const vals = new Map(items.map((it) => [it.id, cellValue(it, key, sh, st, idx)]))
    const numeric = [...vals.values()].every((v) => v === '' || !isNaN(Number(v)))
    items = [...items].sort((a, b) => {
      const x = vals.get(a.id)!, y = vals.get(b.id)!
      const r = numeric ? (Number(x) || 0) - (Number(y) || 0) : String(x).localeCompare(String(y), 'en', { numeric: true })
      return r * dir || a.row - b.row
    })
  }

  const { shown } = viewPredicates(sh, st, idx, prefs, query, expandedMains)

  const rows: DisplayRow[] = []
  const order: string[] = []
  const emitted = new Set<string>()

  const emitItem = (it: Item, inGroup: boolean, underMain = false) => {
    if (emitted.has(it.id)) return
    emitted.add(it.id)
    if (!shown(it)) return
    order.push(it.id)
    rows.push({ type: 'item', item: it, inGroup, underMain })
    const ds = idx.dupsOf.get(it.id)
    if (ds && expandedMains.has(it.id) && !prefs.showDups) {
      for (const d of ds) {
        const di = idx.byId.get(d)
        if (di) emitItem(di, inGroup, true)
      }
    }
  }

  // members of each group present in the current (filtered, sorted) list
  const groupMembers = new Map<string, Item[]>()
  for (const it of items) {
    const gid = idx.memberOf.get(it.id)
    if (!gid) continue
    if (!groupMembers.has(gid)) groupMembers.set(gid, [])
    groupMembers.get(gid)!.push(it)
  }

  for (const it of items) {
    if (emitted.has(it.id)) continue
    const gid = idx.memberOf.get(it.id)
    if (!gid) { emitItem(it, false); continue }
    const members = groupMembers.get(gid)!
    const vis = members.filter(shown)
    members.forEach((m) => emitted.add(m.id))
    if (!vis.length) continue
    const collapsed = !prefs.expandedGroups?.[gid] // collapsed by default
    rows.push({
      type: 'group', gid, name: st.groups[gid].name, total: st.groups[gid].members.length,
      inView: members.length, memberIds: vis.map((m) => m.id), collapsed,
    })
    if (collapsed) { vis.forEach((m) => order.push(m.id)); continue }
    for (const m of vis) { emitted.delete(m.id); emitItem(m, true) }
  }

  let active = 0, hidden = 0, dups = 0
  for (const it of inCat) {
    if (st.hidden[it.id]) hidden++
    else if (st.duplicates[it.id]) dups++
    else active++
  }
  const groups = new Set(items.map((it) => idx.memberOf.get(it.id)).filter(Boolean)).size
  return { rows, order, stats: { active, hidden, dups, groups, matched: items.length } }
}


/**
 * "Hide items in a store" does not apply while the Store filter asks for items in a store
 * (one store, or any store): the two would always give an empty table.
 */
export function hideStoredActive(prefs: UiPrefs, filters: { store?: string }) {
  const f = filters.store ?? 'any'
  return !!prefs.hideStored && (f === 'any' || f === 'none')
}
