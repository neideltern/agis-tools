import { nameOf, storeMembers, type Index } from './curation'
import { downloadBlob } from './storage'
import type { CurationState, Sheet, Source } from './types'

/** One CSV field: quoted when it has a comma, a quote or a line break (RFC 4180). */
function field(v: string) {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

/**
 * The items of one store as CSV, with edits applied. Rows follow the source order (sheet, then row).
 * Fixed columns first (CATEGORY and NAME come from each sheet's own category and name column),
 * then the other source columns of the store's sheets (a mixed store gets the union, empty where
 * a sheet has no such column), COMMAND last.
 */
export function storeCsv(sid: string, st: CurationState, idx: Index, src: Source) {
  const ids = new Set(storeMembers(st).get(sid) ?? [])
  const sheets = src.sheets.filter((sh) => sh.items.some((it) => ids.has(it.id)))
  const own = (sh: Sheet) => sh.columns.filter((c) => c !== 'COMMAND' && c !== sh.categoryColumn && c !== sh.nameColumn)
  const cols: string[] = []
  for (const sh of sheets) for (const c of own(sh)) if (!cols.includes(c)) cols.push(c)
  const head = ['SHEET', 'CATEGORY', 'NAME', 'TWEAKDB ID', 'STATUS', 'CUSTOM TAGS', 'GROUP', ...cols, 'COMMAND']
  const lines = [head]
  for (const sh of sheets) {
    const mine = new Set(own(sh))
    for (const orig of sh.items) {
      if (!ids.has(orig.id)) continue
      const it = idx.byId.get(orig.id) ?? orig
      const gid = idx.memberOf.get(it.id)
      lines.push([
        sh.name, it.category, nameOf(it, sh), it.tweakId || it.ids.join(' '),
        st.hidden[it.id] ? 'hidden' : st.duplicates[it.id] ? 'duplicate' : 'active',
        (st.tagsOf?.[it.id] ?? []).map((t) => st.tags?.[t]?.name).filter(Boolean).join(', '),
        gid ? st.groups[gid]?.name ?? '' : '',
        ...cols.map((c) => (mine.has(c) ? it.cells[c] ?? '' : '')),
        it.cells.COMMAND ?? '',
      ])
    }
  }
  // CRLF and a BOM so Excel and Numbers open UTF-8 text right
  return '\uFEFF' + lines.map((l) => l.map(field).join(',')).join('\r\n') + '\r\n'
}

/** Downloads the store as "agis-store-<name>.csv"; returns the number of items. */
export function downloadStoreCsv(sid: string, st: CurationState, idx: Index, src: Source) {
  const name = st.stores[sid]?.name ?? sid
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || sid
  downloadBlob(new Blob([storeCsv(sid, st, idx, src)], { type: 'text/csv;charset=utf-8' }), `agis-store-${slug}.csv`)
  return storeMembers(st).get(sid)?.filter((id) => idx.byId.has(id)).length ?? 0
}
