import type { Index } from './curation'
import { nameOf, realOf } from './curation'
import type { CurationState, Filters, Item, Rule, RuleOp, Sheet } from './types'

/* ---------- tiers ----------
 * In-game rarity colours (2.0+): Tier 1 grey, Tier 2 green, Tier 3 blue,
 * Tier 4 purple, Tier 5 orange. "+" / "++" keep the tier colour.
 * Iconic items carry a separate gold mark.
 */
export const TIER_COLORS: Record<number, string> = {
  1: '#9aa0a6',
  2: '#3fbf5f',
  3: '#3d8bff',
  4: '#b45cff',
  5: '#ff9a1f',
}
export const ICONIC_COLOR = '#f2c230'

export interface Tier {
  level: number | null // null: RANDOM or no tier
  plus: number
  iconic: boolean
}

const TIER_RE = /TIER\s*(\d)\s*(\+*)/i

export function tierOf(it: Item): Tier | null {
  const raw = it.cells.TIER ?? ''
  const iconic = /ICONIC/i.test(raw) || it.cells.NOTES === 'ICONIC' || it.cells.TYPE === 'ICONIC'
  const m = TIER_RE.exec(raw)
  if (!m && !iconic) return null
  return { level: m ? Number(m[1]) : null, plus: m ? m[2].length : 0, iconic }
}

/* ---------- columns usable in filters ---------- */

export interface FilterColumn {
  key: string // '#name', '#tid', 'COMMAND' or a sheet column
  label: string
}

export function filterColumns(sh: Sheet): FilterColumn[] {
  return [
    { key: '#name', label: sh.nameColumn ?? 'NAME' },
    { key: '#tid', label: 'TWEAKDB ID' },
    ...sh.columns.filter((c) => c !== sh.nameColumn && c !== 'COMMAND').map((c) => ({ key: c, label: c })),
    { key: 'COMMAND', label: 'COMMAND' },
  ]
}

export function fieldValue(it: Item, key: string, sh: Sheet): string {
  if (key === '#name') return nameOf(it, sh)
  if (key === '#tid') return it.tweakId || it.ids.join(' ')
  if (sh.virtual && key === sh.categoryColumn) return it.category
  return it.cells[realOf(it, key, sh)[1]] ?? ''
}

/** Columns with few distinct values; shown as checkbox lists. */
export function facetColumns(sh: Sheet, max = 60): { key: string; values: string[] }[] {
  const out: { key: string; values: string[] }[] = []
  for (const c of sh.columns) {
    if (c === 'COMMAND' || c === sh.nameColumn) continue
    const vals = new Set<string>()
    for (const it of sh.items) {
      vals.add(fieldValue(it, c, sh))
      if (vals.size > max) break
    }
    if (vals.size > 1 && vals.size <= max) {
      out.push({ key: c, values: [...vals].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) })
    }
  }
  return out
}

export const RULE_OPS: { op: RuleOp; label: string; needsValue: boolean }[] = [
  { op: 'contains', label: 'contains', needsValue: true },
  { op: 'not_contains', label: 'does not contain', needsValue: true },
  { op: 'equals', label: 'equals', needsValue: true },
  { op: 'starts', label: 'starts with', needsValue: true },
  { op: 'ends', label: 'ends with', needsValue: true },
  { op: 'regex', label: 'matches regex', needsValue: true },
  { op: 'empty', label: 'is empty', needsValue: false },
  { op: 'not_empty', label: 'is not empty', needsValue: false },
]

function ruleMatcher(r: Rule): (v: string) => boolean {
  const q = r.value.toLowerCase()
  switch (r.op) {
    case 'contains': return (v) => v.toLowerCase().includes(q)
    case 'not_contains': return (v) => !v.toLowerCase().includes(q)
    case 'equals': return (v) => v.toLowerCase() === q
    case 'starts': return (v) => v.toLowerCase().startsWith(q)
    case 'ends': return (v) => v.toLowerCase().endsWith(q)
    case 'empty': return (v) => v.trim() === '' || v.trim() === '-'
    case 'not_empty': return (v) => v.trim() !== '' && v.trim() !== '-'
    case 'regex': {
      try { const re = new RegExp(r.value, 'i'); return (v) => re.test(v) } catch { return () => true }
    }
  }
}

/* ---------- search box syntax ----------
 *   word            any column contains "word"
 *   -word           no column contains "word"
 *   "two words"     phrase
 *   tier:5          column TIER contains "5" (column name prefix, case-insensitive)
 *   id:Preset_      TweakDB ID contains;  name:  cmd:  are also accepted
 *   -tag:patch      column does not contain
 */
interface Term { key: string | null; value: string; neg: boolean }

const ALIASES: Record<string, string> = { id: '#tid', tid: '#tid', tweak: '#tid', name: '#name', cmd: 'COMMAND' }

export function parseQuery(q: string, sh: Sheet): Term[] {
  const terms: Term[] = []
  const re = /(-?)(?:([\w./]+):)?(?:"([^"]*)"|(\S+))/g
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  for (const m of q.matchAll(re)) {
    const [, neg, rawKey, phrase, word] = m
    const value = (phrase ?? word ?? '').toLowerCase()
    let key: string | null = null
    if (rawKey) {
      const k = rawKey.toLowerCase()
      key = ALIASES[k] ?? sh.columns.find((c) => norm(c).startsWith(norm(k))) ?? null
      if (!key) { terms.push({ key: null, value: `${k}:${value}`, neg: !!neg }); continue }
    }
    if (value) terms.push({ key, value, neg: !!neg })
  }
  return terms
}

/* ---------- apply ---------- */

export function makeMatcher(sh: Sheet, f: Filters, terms: Term[], st: CurationState, idx: Index) {
  const facets = Object.entries(f.facets).filter(([, v]) => v.length).map(([k, v]) => [k, new Set(v)] as const)
  const rules = f.rules.filter((r) => r.value || r.op === 'empty' || r.op === 'not_empty')
    .map((r) => [r.column, ruleMatcher(r)] as const)
  return (it: Item) => {
    for (const t of terms) {
      let hit: boolean
      if (t.key) hit = fieldValue(it, t.key, sh).toLowerCase().includes(t.value)
      else {
        it._s ??= `${it.tweakId} ${it.ids.join(' ')} ${Object.values(it.cells).join(' ')}`.toLowerCase()
        hit = it._s.includes(t.value)
      }
      if (hit === t.neg) return false
    }
    for (const [k, set] of facets) if (!set.has(fieldValue(it, k, sh))) return false
    for (const [k, fn] of rules) if (!fn(fieldValue(it, k, sh))) return false
    if (f.group === 'grouped' && !idx.memberOf.has(it.id)) return false
    if (f.group === 'ungrouped' && idx.memberOf.has(it.id)) return false
    if (f.dup === 'main' && !idx.dupsOf.has(it.id)) return false
    if (f.dup === 'duplicate' && !st.duplicates[it.id]) return false
    if (f.dup === 'unmarked' && (st.duplicates[it.id] || idx.dupsOf.has(it.id))) return false
    if (f.edited === 'edited' && !st.edits?.[it.id]) return false
    if (f.edited === 'unedited' && st.edits?.[it.id]) return false
    // no report for the loaded version: the filter has nothing to apply to, so it is ignored
    if (f.update === 'added' && idx.updateOf.size && idx.updateOf.get(it.id) !== 'added') return false
    if (f.update === 'updated' && idx.updateOf.size && idx.updateOf.get(it.id) !== 'updated') return false
    const store = f.store ?? 'any'
    if (store !== 'any') {
      const sid = st.storeOf?.[it.id]
      if (store === 'none' ? sid : store === 'assigned' ? !sid : sid !== store) return false
    }
    const tags = f.tags ?? []
    if (tags.length) {
      const own = st.tagsOf?.[it.id] ?? []
      if (!tags.some((t) => (t === '__none' ? !own.length : own.includes(t)))) return false
    }
    return true
  }
}

export function activeFilterCount(f: Filters) {
  return Object.values(f.facets).filter((v) => v.length).length
    + f.rules.filter((r) => r.value || r.op === 'empty' || r.op === 'not_empty').length
    + (f.group !== 'any' ? 1 : 0) + (f.dup !== 'any' ? 1 : 0) + ((f.edited ?? 'any') !== 'any' ? 1 : 0) + ((f.update ?? 'any') !== 'any' ? 1 : 0)
    + ((f.store ?? 'any') !== 'any' ? 1 : 0)
    + ((f.tags ?? []).length ? 1 : 0)
}
