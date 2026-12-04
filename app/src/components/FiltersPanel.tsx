import { useMemo, type ReactNode } from 'react'
import { Check, PlusCircle, SlidersHorizontal, Plus, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TagChip } from '@/components/Tags'
import { TierBadge } from '@/components/Tier'
import { facetColumns, filterColumns, RULE_OPS, tierOf, type FilterColumn } from '@/lib/filters'
import { EMPTY_FILTERS, type Filters, type Item, type Rule, type RuleOp, type Sheet, type Store, type TagDef } from '@/lib/types'
import { cn, titleCase } from '@/lib/utils'

/* ---------- faceted filter: dashed button + searchable list (shadcn data-table pattern) ---------- */

export interface FacetOption { value: string; label: string; count?: number; render?: ReactNode }

export function FacetFilter({ title, options, selected, onChange, multiple = true }: {
  title: string
  options: FacetOption[]
  selected: string[]
  onChange: (values: string[]) => void
  multiple?: boolean
}) {
  const sel = new Set(selected)
  const chosen = options.filter((o) => sel.has(o.value))
  const toggle = (v: string) => {
    if (!multiple) return onChange(sel.has(v) ? [] : [v])
    const next = new Set(sel)
    if (next.has(v)) next.delete(v)
    else next.add(v)
    onChange([...next])
  }
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="secondary" className={cn(!chosen.length && 'text-muted-foreground')} title={chosen.map((o) => o.label).join(', ') || undefined} />}>
        <PlusCircle />
        {title}
        {chosen.length > 0 && (
          <>
            {/* narrow screens: a count; wide screens: the values (up to 2) */}
            <Badge variant="secondary" className="rounded-sm bg-background px-1 font-normal tabular-nums 2xl:hidden">{chosen.length}</Badge>
            <span className="hidden gap-1 2xl:flex">
              {chosen.length > 2
                ? <Badge variant="secondary" className="rounded-sm bg-background px-1 font-normal">{chosen.length} selected</Badge>
                : chosen.map((o) => (
                  <Badge key={o.value} variant="secondary" className="max-w-32 rounded-sm bg-background px-1 font-normal">
                    <span className="truncate">{o.label}</span>
                  </Badge>
                ))}
            </span>
          </>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-0">
        <Command>
          <CommandInput placeholder={title} />
          <CommandList>
            <CommandEmpty>No results</CommandEmpty>
            <CommandGroup>
              {options.map((o) => {
                const on = sel.has(o.value)
                return (
                  <CommandItem key={o.value} value={`${o.label} ${o.value}`} onSelect={() => toggle(o.value)}
                    className={cn(!o.count && !on && 'opacity-50')}>
                    <span className={cn('grid size-4 shrink-0 place-items-center border border-input',
                      multiple ? 'rounded-[4px]' : 'rounded-full', on && 'border-primary bg-primary text-primary-foreground')}>
                      {on && <Check className="size-3" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{o.render ?? o.label}</span>
                    {o.count !== undefined && <span className="ml-auto font-mono text-xs text-muted-foreground tabular-nums">{o.count}</span>}
                  </CommandItem>
                )
              })}
            </CommandGroup>
            {chosen.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem onSelect={() => onChange([])} className="justify-center text-center">Clear filter</CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/* ---------- filter bar ---------- */

interface Props {
  sheet: Sheet
  items: Item[] // items of the current category, for value counts
  filters: Filters
  onChange: (f: Filters) => void
  stores: Record<string, Store>
  tags: Record<string, TagDef>
  tagsOf: Record<string, string[]>
  storeOf: Record<string, string>
  hasUpdate?: boolean // the last source update applies to the loaded version: show its filter
  inStore?: boolean // the table of one store: no Store facet
}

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

const UPDATE_OPTS = [
  { value: 'any', label: 'Any' },
  { value: 'added', label: 'Added' },
  { value: 'updated', label: 'Changed' },
]

/** Number of filters set in the Advanced popover. */
export function advancedCount(f: Filters) {
  return f.rules.filter((r) => r.value || r.op === 'empty' || r.op === 'not_empty').length
    + (f.group !== 'any' ? 1 : 0) + (f.dup !== 'any' ? 1 : 0) + ((f.edited ?? 'any') !== 'any' ? 1 : 0)
    + ((f.update ?? 'any') !== 'any' ? 1 : 0)
}

/** Faceted filters for short columns, store and custom tags, then Advanced (state + rules) and Reset. */
export function FilterBar({ sheet, items, filters, onChange, stores, tags, tagsOf, storeOf, hasUpdate, inStore }: Props) {
  // the category column is chosen in the sidebar, so it is not a facet here
  const facets = useMemo(() => facetColumns(sheet).filter((f) => f.key !== sheet.categoryColumn), [sheet])
  const counts = useMemo(() => {
    const m = new Map<string, Map<string, number>>()
    for (const f of facets) m.set(f.key, new Map())
    const store = new Map<string, number>()
    const tag = new Map<string, number>()
    for (const it of items) {
      for (const f of facets) { const c = m.get(f.key)!; const v = it.cells[f.key] ?? ''; c.set(v, (c.get(v) ?? 0) + 1) }
      const sid = storeOf[it.id]
      store.set(sid ? 'assigned' : 'none', (store.get(sid ? 'assigned' : 'none') ?? 0) + 1)
      if (sid) store.set(sid, (store.get(sid) ?? 0) + 1)
      const own = tagsOf[it.id] ?? []
      if (!own.length) tag.set('__none', (tag.get('__none') ?? 0) + 1)
      for (const t of own) tag.set(t, (tag.get(t) ?? 0) + 1)
    }
    return { m, store, tag }
  }, [facets, items, storeOf, tagsOf])

  const storeOpts: FacetOption[] = [
    { value: 'assigned', label: 'In any store', count: counts.store.get('assigned') ?? 0 },
    { value: 'none', label: 'No store', count: counts.store.get('none') ?? 0 },
    ...Object.entries(stores)
      .sort(([, a], [, b]) => a.createdAt.localeCompare(b.createdAt))
      .map(([id, s]) => ({ value: id, label: s.name, count: counts.store.get(id) ?? 0 })),
  ]
  const tagOpts: FacetOption[] = [
    ...Object.entries(tags).sort(([, a], [, b]) => a.name.localeCompare(b.name, 'en'))
      .map(([id, t]) => ({ value: id, label: t.name, count: counts.tag.get(id) ?? 0, render: <TagChip tag={t} /> })),
    { value: '__none', label: '(no tags)', count: counts.tag.get('__none') ?? 0 },
  ]
  const store = filters.store ?? 'any'
  const dirty = JSON.stringify({ ...EMPTY_FILTERS, ...filters }) !== JSON.stringify(EMPTY_FILTERS)

  return (
    <>
      {facets.map((f) => (
        <FacetFilter
          key={f.key}
          title={titleCase(f.key)}
          selected={filters.facets[f.key] ?? []}
          onChange={(v) => onChange({ ...filters, facets: { ...filters.facets, [f.key]: v } })}
          options={f.values.map((v) => ({
            value: v,
            label: v || '(empty)',
            count: counts.m.get(f.key)?.get(v) ?? 0,
            render: f.key === 'TIER' ? <TierBadge value={v} tier={tierOf({ cells: { TIER: v } } as unknown as Item)} /> : undefined,
          }))}
        />
      ))}
      {!inStore && (
        <FacetFilter title="Store" multiple={false} options={storeOpts}
          selected={store === 'any' || !storeOpts.some((o) => o.value === store) ? [] : [store]}
          onChange={(v) => onChange({ ...filters, store: v[0] ?? 'any' })} />
      )}
      <FacetFilter title="Custom tags" options={tagOpts} selected={filters.tags ?? []}
        onChange={(v) => onChange({ ...filters, tags: v })} />
      <AdvancedFilters sheet={sheet} filters={filters} onChange={onChange} hasUpdate={hasUpdate} />
      {dirty && (
        <Button variant="ghost" className="text-muted-foreground" onClick={() => onChange(EMPTY_FILTERS)}>Reset<X /></Button>
      )}
    </>
  )
}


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

function AdvancedFilters({ sheet, filters, onChange, hasUpdate }: { sheet: Sheet; filters: Filters; onChange: (f: Filters) => void; hasUpdate?: boolean }) {
  const cols = useMemo(() => filterColumns(sheet), [sheet])
  const n = advancedCount(filters)
  const setRule = (id: string, patch: Partial<Rule>) =>
    onChange({ ...filters, rules: filters.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
  const addRule = () => onChange({
    ...filters,
    rules: [...filters.rules, { id: Math.random().toString(36).slice(2), column: '#name', op: 'contains', value: '' }],
  })
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="secondary" className={cn(!n && 'text-muted-foreground')} />}>
        <SlidersHorizontal />Advanced
        {n > 0 && <Badge variant="secondary" className="rounded-sm bg-background px-1 font-normal tabular-nums">{n}</Badge>}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(560px,calc(100vw-2rem))] gap-0 p-0">
        <div className="grid gap-4 p-3">
          <div className={cn('grid gap-3', hasUpdate ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3')}>
            <Field label="Groups">
              <SimpleSelect value={filters.group} items={GROUP_OPTS} className="w-full"
                onChange={(v) => onChange({ ...filters, group: v as Filters['group'] })} />
            </Field>
            <Field label="Duplicates">
              <SimpleSelect value={filters.dup} items={DUP_OPTS} className="w-full"
                onChange={(v) => onChange({ ...filters, dup: v as Filters['dup'] })} />
            </Field>
            <Field label="Edits">
              <SimpleSelect value={filters.edited ?? 'any'} items={EDITED_OPTS} className="w-full"
                onChange={(v) => onChange({ ...filters, edited: v as Filters['edited'] })} />
            </Field>
            {hasUpdate && (
              <Field label="Last source update">
                <SimpleSelect value={filters.update ?? 'any'} items={UPDATE_OPTS} className="w-full"
                  onChange={(v) => onChange({ ...filters, update: v as Filters['update'] })} />
              </Field>
            )}
          </div>
          <div className="grid gap-2">
            <div className="text-xs font-medium text-muted-foreground">Rules · all must match</div>
            {filters.rules.map((r) => (
              <RuleRow key={r.id} rule={r} cols={cols} onChange={(p) => setRule(r.id, p)}
                onRemove={() => onChange({ ...filters, rules: filters.rules.filter((x) => x.id !== r.id) })} />
            ))}
            <Button variant="secondary" size="sm" className="w-fit" onClick={addRule}><Plus />Add rule</Button>
          </div>
        </div>
        <div className="border-t bg-muted/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          Search syntax: <code>word</code>, <code>-word</code>, <code>"two words"</code>, <code>tier:5</code>,{' '}
          <code>id:Preset_</code>, <code>name:chao</code>, <code>-tag:patch</code>.
          A <code>column:</code> prefix matches the start of a column name.
        </div>
      </PopoverContent>
    </Popover>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">{label}{children}</label>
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
      <SimpleSelect value={rule.column} className="w-40"
        items={cols.map((c) => ({ value: c.key, label: c.label }))} onChange={(v) => onChange({ column: v })} />
      <SimpleSelect value={rule.op} className="w-36"
        items={RULE_OPS.map((o) => ({ value: o.op, label: o.label }))} onChange={(v) => onChange({ op: v as RuleOp })} />
      {needsValue
        ? <Input value={rule.value} onChange={(e) => onChange({ value: e.target.value })} placeholder="value" className="h-7 flex-1" />
        : <div className="flex-1" />}
      <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Remove rule"><X /></Button>
    </div>
  )
}
