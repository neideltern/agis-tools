import { useMemo } from 'react'
import { Filter, Plus, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TagChip } from '@/components/Tags'
import { TierBadge } from '@/components/Tier'
import {
  activeFilterCount, facetColumns, filterColumns, RULE_OPS, tierOf, type FilterColumn,
} from '@/lib/filters'
import { EMPTY_FILTERS, type Filters, type Item, type Rule, type RuleOp, type Sheet, type Store, type TagDef } from '@/lib/types'
import { cn } from '@/lib/utils'

interface Props {
  sheet: Sheet
  items: Item[] // items of the current category, for value counts
  filters: Filters
  onChange: (f: Filters) => void
  stores: Record<string, Store>
  tags: Record<string, TagDef>
  tagsOf: Record<string, string[]>
}

const storeOpts = (stores: Record<string, Store>) => [
  { value: 'any', label: 'Any' },
  { value: 'assigned', label: 'In any store' },
  { value: 'none', label: 'No store' },
  ...Object.entries(stores).map(([id, s]) => ({ value: id, label: s.name })),
]

const GROUP_OPTS = [
  { value: 'any', label: 'Any' },
  { value: 'grouped', label: 'In a group' },
  { value: 'ungrouped', label: 'Not in a group' },
]
const DUP_OPTS = [
  { value: 'any', label: 'Any' },
  { value: 'main', label: 'Main items (have duplicates)' },
  { value: 'duplicate', label: 'Duplicates' },
  { value: 'unmarked', label: 'Not marked' },
]
const EDITED_OPTS = [
  { value: 'any', label: 'Any' },
  { value: 'edited', label: 'Edited by hand' },
  { value: 'unedited', label: 'Not edited' },
]

function SimpleSelect({ value, items, onChange, className }: {
  value: string
  items: { value: string; label: string }[]
  onChange: (v: string) => void
  className?: string
}) {
  return (
    <Select value={value} items={items} onValueChange={(v) => onChange(String(v))}>
      <SelectTrigger size="sm" className={className}><SelectValue /></SelectTrigger>
      <SelectContent>
        {items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

export function FiltersPanel({ sheet, items, filters, onChange, stores, tags, tagsOf }: Props) {
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const it of items) {
      const own = tagsOf[it.id] ?? []
      if (!own.length) m.set('__none', (m.get('__none') ?? 0) + 1)
      for (const t of own) m.set(t, (m.get(t) ?? 0) + 1)
    }
    return m
  }, [items, tagsOf])
  const selTags = new Set(filters.tags ?? [])
  const toggleTag = (t: string) => {
    const next = new Set(selTags)
    if (next.has(t)) next.delete(t)
    else next.add(t)
    onChange({ ...filters, tags: [...next] })
  }
  const facets = useMemo(() => facetColumns(sheet), [sheet])
  const cols = useMemo(() => filterColumns(sheet), [sheet])
  const counts = useMemo(() => {
    const m = new Map<string, Map<string, number>>()
    for (const f of facets) {
      const c = new Map<string, number>()
      for (const it of items) { const v = it.cells[f.key] ?? ''; c.set(v, (c.get(v) ?? 0) + 1) }
      m.set(f.key, c)
    }
    return m
  }, [facets, items])
  const n = activeFilterCount(filters)

  const toggleFacet = (col: string, v: string) => {
    const cur = new Set(filters.facets[col] ?? [])
    if (cur.has(v)) cur.delete(v)
    else cur.add(v)
    onChange({ ...filters, facets: { ...filters.facets, [col]: [...cur] } })
  }
  const setRule = (id: string, patch: Partial<Rule>) =>
    onChange({ ...filters, rules: filters.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
  const addRule = () => onChange({
    ...filters,
    rules: [...filters.rules, { id: Math.random().toString(36).slice(2), column: '#name', op: 'contains', value: '' }],
  })

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}>
        <Filter />Filters
        {n > 0 && <Badge className="ml-0.5 h-4 min-w-4 px-1 tabular-nums">{n}</Badge>}
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-[75vh] w-[min(720px,calc(100vw-2rem))] overflow-auto p-0">
        <div className="grid gap-5 p-4">
          <section className="flex flex-wrap gap-6">
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Groups
              <SimpleSelect value={filters.group} items={GROUP_OPTS} className="w-48"
                onChange={(v) => onChange({ ...filters, group: v as Filters['group'] })} />
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Duplicates
              <SimpleSelect value={filters.dup} items={DUP_OPTS} className="w-60"
                onChange={(v) => onChange({ ...filters, dup: v as Filters['dup'] })} />
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Edits
              <SimpleSelect value={filters.edited ?? 'any'} items={EDITED_OPTS} className="w-44"
                onChange={(v) => onChange({ ...filters, edited: v as Filters['edited'] })} />
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Store
              <SimpleSelect value={stores[filters.store] || ['any', 'none', 'assigned'].includes(filters.store) ? filters.store : 'any'}
                items={storeOpts(stores)} className="w-48"
                onChange={(v) => onChange({ ...filters, store: v })} />
            </label>
          </section>

          <section className="grid gap-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              Custom tags (any of)
              {selTags.size > 0 && (
                <button className="text-foreground underline-offset-2 hover:underline" onClick={() => onChange({ ...filters, tags: [] })}>clear</button>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {[...Object.entries(tags).sort(([, a], [, b]) => a.name.localeCompare(b.name, 'en')), ['__none', null] as const].map(([id, t]) => {
                const on = selTags.has(id)
                const count = tagCounts.get(id) ?? 0
                return (
                  <button key={id} onClick={() => toggleTag(id)}
                    className={cn('inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
                      on ? 'border-primary bg-primary/10 text-foreground' : 'hover:bg-muted', !count && !on && 'opacity-40')}>
                    {t ? <TagChip tag={t} /> : <span>(no tags)</span>}
                    <span className="text-muted-foreground tabular-nums">{count}</span>
                  </button>
                )
              })}
            </div>
          </section>

          {facets.map((f) => {
            const sel = new Set(filters.facets[f.key] ?? [])
            const c = counts.get(f.key)!
            return (
              <section key={f.key} className="grid gap-1.5">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  {f.key}
                  {sel.size > 0 && (
                    <button className="text-foreground underline-offset-2 hover:underline"
                      onClick={() => onChange({ ...filters, facets: { ...filters.facets, [f.key]: [] } })}>
                      clear
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {f.values.map((v) => {
                    const count = c.get(v) ?? 0
                    const on = sel.has(v)
                    return (
                      <button
                        key={v}
                        onClick={() => toggleFacet(f.key, v)}
                        className={cn(
                          'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
                          on ? 'border-primary bg-primary/10 text-foreground' : 'hover:bg-muted',
                          !count && !on && 'opacity-40',
                        )}
                      >
                        {f.key === 'TIER' ? <TierBadge value={v} tier={tierOf({ cells: { TIER: v } } as unknown as Item)} />
                          : <span>{v || '(empty)'}</span>}
                        <span className="text-muted-foreground tabular-nums">{count}</span>
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}

          <section className="grid gap-2">
            <div className="text-xs font-medium text-muted-foreground">Rules (all must match)</div>
            {filters.rules.map((r) => (
              <RuleRow key={r.id} rule={r} cols={cols} onChange={(p) => setRule(r.id, p)}
                onRemove={() => onChange({ ...filters, rules: filters.rules.filter((x) => x.id !== r.id) })} />
            ))}
            <Button variant="outline" size="sm" className="w-fit" onClick={addRule}><Plus />Add rule</Button>
          </section>
        </div>
        <div className="flex items-start gap-4 border-t bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <p className="flex-1">
            Search box syntax: <code>word</code>, <code>-word</code>, <code>"two words"</code>,{' '}
            <code>tier:5</code>, <code>id:Preset_</code>, <code>name:chao</code>, <code>-tag:patch</code>.
            A <code>column:</code> prefix matches the start of a column name.
          </p>
          <Button variant="ghost" size="sm" disabled={!n}
            onClick={() => onChange(EMPTY_FILTERS)}>
            Clear all
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function RuleRow({ rule, cols, onChange, onRemove }: {
  rule: Rule
  cols: FilterColumn[]
  onChange: (p: Partial<Rule>) => void
  onRemove: () => void
}) {
  const needsValue = RULE_OPS.find((o) => o.op === rule.op)?.needsValue ?? true
  return (
    <div className="flex items-center gap-2">
      <SimpleSelect value={rule.column} className="w-48"
        items={cols.map((c) => ({ value: c.key, label: c.label }))} onChange={(v) => onChange({ column: v })} />
      <SimpleSelect value={rule.op} className="w-40"
        items={RULE_OPS.map((o) => ({ value: o.op, label: o.label }))} onChange={(v) => onChange({ op: v as RuleOp })} />
      {needsValue && (
        <Input className="h-7 flex-1" value={rule.value} placeholder="value" onChange={(e) => onChange({ value: e.target.value })} />
      )}
      <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Remove rule"><X /></Button>
    </div>
  )
}

/** Removable chips for the active filters, shown under the toolbar. */
export function FilterChips({ sheet, filters, onChange, stores, tags }: {
  sheet: Sheet; filters: Filters; onChange: (f: Filters) => void; stores: Record<string, Store>; tags: Record<string, TagDef>
}) {
  const label = (key: string) => filterColumns(sheet).find((c) => c.key === key)?.label ?? key
  const chips: { key: string; text: string; clear: () => void }[] = []
  for (const [col, vals] of Object.entries(filters.facets)) {
    if (!vals.length) continue
    chips.push({
      key: 'f' + col, text: `${col}: ${vals.map((v) => v || '(empty)').join(', ')}`,
      clear: () => onChange({ ...filters, facets: { ...filters.facets, [col]: [] } }),
    })
  }
  for (const r of filters.rules) {
    const op = RULE_OPS.find((o) => o.op === r.op)!
    if (op.needsValue && !r.value) continue
    chips.push({
      key: 'r' + r.id, text: `${label(r.column)} ${op.label}${op.needsValue ? ` "${r.value}"` : ''}`,
      clear: () => onChange({ ...filters, rules: filters.rules.filter((x) => x.id !== r.id) }),
    })
  }
  if (filters.group !== 'any') chips.push({
    key: 'g', text: GROUP_OPTS.find((o) => o.value === filters.group)!.label,
    clear: () => onChange({ ...filters, group: 'any' }),
  })
  if (filters.dup !== 'any') chips.push({
    key: 'd', text: DUP_OPTS.find((o) => o.value === filters.dup)!.label,
    clear: () => onChange({ ...filters, dup: 'any' }),
  })
  if ((filters.edited ?? 'any') !== 'any') chips.push({
    key: 'e', text: EDITED_OPTS.find((o) => o.value === filters.edited)!.label,
    clear: () => onChange({ ...filters, edited: 'any' }),
  })
  const store = storeOpts(stores).find((o) => o.value === (filters.store ?? 'any'))
  if (store && store.value !== 'any') chips.push({
    key: 's', text: `Store: ${store.label}`,
    clear: () => onChange({ ...filters, store: 'any' }),
  })
  if ((filters.tags ?? []).length) chips.push({
    key: 't', text: `Tags: ${filters.tags.map((t) => (t === '__none' ? '(no tags)' : tags[t]?.name ?? '?')).join(' or ')}`,
    clear: () => onChange({ ...filters, tags: [] }),
  })
  if (!chips.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <Badge key={c.key} variant="secondary" className="h-6 max-w-[420px] gap-1 pr-1">
          <span className="truncate">{c.text}</span>
          <button onClick={c.clear} className="rounded-sm p-0.5 hover:bg-foreground/10" aria-label="Remove filter"><X /></button>
        </Badge>
      ))}
      <button className="text-xs text-muted-foreground hover:text-foreground"
        onClick={() => onChange(EMPTY_FILTERS)}>
        Clear all
      </button>
    </div>
  )
}
