import { nameOf, realOf, type Index } from './curation'
import { makeMatcher, parseQuery, tierOf } from './filters'
import { iconBodies, sheetHasIcons } from './icons'
import { EMPTY_FILTERS, type CurationState, type Item, type RowSize, type Sheet, type UiPrefs } from './types'

export interface Column {
  key: string
  label: string
  kind: 'num' | 'icon' | 'name' | 'cat' | 'tid' | 'tier' | 'cell' | 'cmd' | 'store' | 'tags' | 'status'
}

export const DEFAULT_WIDTH: Record<Column['kind'], number> = {
  num: 56, icon: 56, name: 290, cat: 130, tid: 300, tier: 130, cell: 150, cmd: 380, store: 170, tags: 220, status: 230,
}
export const MIN_WIDTH = 48

/** Row height of the item table in px, for each row size (Display → Row size). */
export const ROW_HEIGHT: Record<RowSize, number> = { s: 40, m: 48, l: 56, xl: 64 }
export const rowHeight = (prefs: UiPrefs) => ROW_HEIGHT[prefs.rowSize ?? 's']
const HIDDEN_BY_DEFAULT = new Set(['COMMAND'])
const ALWAYS_SHOWN = new Set(['#name'])

export const canHideColumn = (key: string) => !ALWAYS_SHOWN.has(key)

/** A count as "shown (total)": shown = with the current search, filters and display; total = regardless of them. */
export interface Count { shown: number; total: number }

export type DisplayRow =
  | { type: 'group'; gid: string; name: string; count: Count; memberIds: string[]; collapsed: boolean }
  | {
    type: 'item'; item: Item; inGroup: boolean; underMain: boolean
    dups?: Count & { collapsed: boolean } // a main item: its duplicates nest under it, like the members of a group
    group?: string // group name, when grouping is hidden
  }

/** Every column the sheet can show, in display order. */
export function allColumnsFor(sh: Sheet, _prefs?: UiPrefs): Column[] {
  const skip = new Set(['COMMAND', sh.nameColumn ?? '', sh.categoryColumn])
  return [
    { key: '#num', label: '#', kind: 'num' },
    ...(sheetHasIcons(sh) ? [{ key: '#icon', label: 'ICON', kind: 'icon' } as Column] : []),
    { key: '#name', label: sh.nameColumn ?? 'NAME', kind: 'name' },
    { key: '#tid', label: 'TWEAKDB ID', kind: 'tid' },
    { key: sh.categoryColumn, label: sh.categoryColumn, kind: 'cat' }, // SLOT, TYPE…: shown in every view, a click changes it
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
  const saved = prefs.widths?.[sh.name]?.[c.key]
  if (saved) return saved
  return c.kind === 'icon' ? Math.max(DEFAULT_WIDTH.icon, rowHeight(prefs)) : DEFAULT_WIDTH[c.kind] // the icon grows with the row
}

export function cellValue(it: Item, key: string, sh: Sheet, st: CurationState, idx: Index): string | number {
  if (sh.virtual) [sh, key] = realOf(it, key, sh)
  switch (key) {
    case '#num': return it.num
    case '#icon': return iconBodies(it)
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
export function viewPredicates(sh: Sheet, st: CurationState, idx: Index, prefs: UiPrefs, query: string) {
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
    if (prefs.onlyHidden ? !st.hidden[it.id] : st.hidden[it.id] && !prefs.showHidden) return false
    if (st.duplicates[it.id] && !prefs.showDups) return false
    return true
  }
  return { passes, shown }
}

/** Items the table would show for the sheet, in total and per category (tab counters). */
export function viewCounts(sh: Sheet, st: CurationState, idx: Index, prefs: UiPrefs, query: string) {
  const { passes, shown } = viewPredicates(sh, st, idx, prefs, query)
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
  const { passes, shown } = viewPredicates(sh, st, idx, prefs, query)
  const inCat = sh.items.filter((it) => (cur === '*' || it.category === cur) && (!scope || scope.has(it.id)))
  let items = inCat.filter(passes)
  if (prefs.sort) {
    const { key, dir } = prefs.sort
    const vals = new Map(items.map((it) => [it.id, cellValue(it, key, sh, st, idx)]))
    const numeric = [...vals.values()].every((v) => v === '' || !isNaN(Number(v)))
    const cmp = (x: string | number, y: string | number) =>
      numeric ? (Number(x) || 0) - (Number(y) || 0) : String(x).localeCompare(String(y), 'en', { numeric: true })
    if (key === '#name' && !prefs.hideGroups) {
      // By name with grouping on: a group takes its place by the group's name among the loose items,
      // and its members are sorted by name inside it.
      const gidOf = (it: Item) => idx.memberOf.get(it.id) ?? ''
      const anchor = (it: Item) => { const g = gidOf(it); return g ? st.groups[g]?.name ?? '' : vals.get(it.id)! }
      const byName = (x: string | number, y: string | number) => String(x).localeCompare(String(y), 'en', { numeric: true })
      items = [...items].sort((a, b) => {
        const ga = gidOf(a), gb = gidOf(b)
        return byName(anchor(a), anchor(b)) * dir
          || (ga === gb ? 0 : ga && gb ? byName(ga, gb) : ga ? -1 : 1) // same anchor name: groups before loose items
          || byName(vals.get(a.id)!, vals.get(b.id)!) * dir
          || a.row - b.row
      })
    } else {
      items = [...items].sort((a, b) => cmp(vals.get(a.id)!, vals.get(b.id)!) * dir || a.row - b.row)
    }
  }

  const rows: DisplayRow[] = []
  const order: string[] = []
  const emitted = new Set<string>()

  // Duplicates nest under their main when the main is on screen; otherwise they stand alone.
  const hosts = new Set(items.filter(shown).map((it) => it.id))
  const nested = new Map<string, Item[]>() // mainId -> its duplicates on screen, in list order
  for (const it of items) {
    const main = st.duplicates[it.id]
    if (!main || !hosts.has(main) || !shown(it)) continue
    if (!nested.has(main)) nested.set(main, [])
    nested.get(main)!.push(it)
  }
  const isNested = (it: Item) => hosts.has(st.duplicates[it.id] ?? '')

  /** An item row and, for a main, its duplicates (rows when expanded; selectable either way). */
  const flatGroup = (it: Item) => {
    const gid = prefs.hideGroups ? idx.memberOf.get(it.id) : undefined
    return gid ? st.groups[gid]?.name : undefined
  }
  const emitItem = (it: Item, inGroup: boolean) => {
    if (emitted.has(it.id)) return
    emitted.add(it.id)
    if (!shown(it)) return
    order.push(it.id)
    const ds = nested.get(it.id) ?? []
    const total = idx.dupsOf.get(it.id)?.length ?? 0
    const collapsed = !expandedMains.has(it.id) // collapsed by default, like groups
    rows.push({ type: 'item', item: it, inGroup, underMain: false, dups: total ? { shown: ds.length, total, collapsed } : undefined, group: flatGroup(it) })
    for (const d of ds) {
      if (emitted.has(d.id)) continue
      emitted.add(d.id)
      order.push(d.id)
      if (!collapsed) rows.push({ type: 'item', item: d, inGroup, underMain: true, group: flatGroup(d) })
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
    if (emitted.has(it.id) || isNested(it)) continue
    const gid = prefs.hideGroups ? undefined : idx.memberOf.get(it.id)
    if (!gid) { emitItem(it, false); continue }
    const members = groupMembers.get(gid)!
    const shownCount = members.filter(shown).length // nested duplicates included
    const top = members.filter((m) => shown(m) && !isNested(m))
    if (!top.length) { members.forEach((m) => emitted.add(m.id)); continue }
    const collapsed = !prefs.expandedGroups?.[gid] // collapsed by default
    rows.push({
      type: 'group', gid, name: st.groups[gid].name, count: { shown: shownCount, total: st.groups[gid].members.length },
      memberIds: top.map((m) => m.id), collapsed,
    })
    const before = rows.length
    for (const m of top) emitItem(m, true)
    if (collapsed) rows.splice(before) // members (and their duplicates) stay selectable through `order`
    members.forEach((m) => emitted.add(m.id))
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
