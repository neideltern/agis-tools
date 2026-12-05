import { useMemo, useState } from 'react'
import { FileDown, Globe, ListFilter, Pencil, Plus, ShieldAlert, Store as StoreIcon, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { storeCategories, storeCategoryLabel, storeMembers, type Index, type StoreCategory } from '@/lib/curation'
import type { CurationState, Network, Store } from '@/lib/types'
import { cn } from '@/lib/utils'

export const NONE = '__none'

export const NETWORKS: Record<Network, { label: string; icon: typeof Globe; className: string }> = {
  publicnet: { label: 'PublicNet', icon: Globe, className: 'border-sky-500/50 text-sky-600 dark:text-sky-400' },
  blackwall: { label: 'Blackwall', icon: ShieldAlert, className: 'border-red-500/50 text-red-600 dark:text-red-400' },
}

export function NetworkBadge({ network }: { network: Network }) {
  const n = NETWORKS[network] ?? NETWORKS.publicnet
  const Icon = n.icon
  return <Badge variant="outline" className={n.className}><Icon />{n.label}</Badge>
}

/** Stores sorted by creation time, as select options. */
export function storeOptions(stores: Record<string, Store>) {
  return Object.entries(stores)
    .sort(([, a], [, b]) => a.createdAt.localeCompare(b.createdAt))
    .map(([id, s]) => ({ value: id, label: s.name, network: s.network }))
}

/* ---------- create / edit a store ---------- */

export interface StoreDraft { name: string; description: string; network: Network }

interface StoreDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  store?: Store // edit when set
  categories: StoreCategory[]
  onSubmit: (d: StoreDraft) => void
}

export function StoreDialog(p: StoreDialogProps) {
  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="sm:max-w-lg">{p.open && <StoreForm {...p} />}</DialogContent>
    </Dialog>
  )
}

function StoreForm(p: StoreDialogProps) {
  const [name, setName] = useState(p.store?.name ?? '')
  const [description, setDescription] = useState(p.store?.description ?? '')
  const [network, setNetwork] = useState<Network>(p.store?.network ?? 'publicnet')
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        p.onSubmit({ name: name.trim(), description: description.trim(), network })
        p.onOpenChange(false)
      }}
    >
      <DialogHeader>
        <DialogTitle>{p.store ? 'Edit store' : 'New store'}</DialogTitle>
        <DialogDescription>Assign items to the store in the Items table (Store column or bulk bar).</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="store-name">Name</Label>
        <Input id="store-name" value={name} autoFocus required placeholder="For example: Pistols"
          onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="grid gap-2">
        <Label>Item category</Label>
        <CategoryList categories={p.categories} />
        <p className="text-xs text-muted-foreground">Filled automatically from the items added to the store.</p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="store-desc">Description <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Textarea id="store-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="grid gap-2">
        <Label>Network</Label>
        <ToggleGroup variant="outline" spacing={0} value={[network]}
          onValueChange={(v) => { if (v[0]) setNetwork(v[0] as Network) }}>
          {(Object.keys(NETWORKS) as Network[]).map((k) => {
            const Icon = NETWORKS[k].icon
            return <ToggleGroupItem key={k} value={k} className="px-4"><Icon />{NETWORKS[k].label}</ToggleGroupItem>
          })}
        </ToggleGroup>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => p.onOpenChange(false)}>Cancel</Button>
        <Button type="submit" disabled={!name.trim()}>{p.store ? 'Save' : 'Create store'}</Button>
      </DialogFooter>
    </form>
  )
}

function CategoryList({ categories }: { categories: StoreCategory[] }) {
  if (!categories.length) {
    return <div className="rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">No items yet</div>
  }
  return (
    <div className="flex flex-wrap gap-1 rounded-md bg-background/70 px-2 py-1.5">
      {categories.map((c) => (
        <Badge key={c.sheet + c.category} variant="secondary">{c.sheet} / {c.category} · {c.count}</Badge>
      ))}
    </div>
  )
}

/* ---------- all stores (index page) ---------- */

interface PageProps {
  state: CurationState
  index: Index
  onNew: () => void
  onOpen: (id: string) => void
  onEdit: (id: string) => void
  onDelete: (id: string) => void
  onExport: (id: string) => void
}

/** Overview of every store. A store opens like a category: its items in the table. */
export function StoresPage(p: PageProps) {
  const members = useMemo(() => storeMembers(p.state), [p.state])
  const stores = storeOptions(p.state.stores ?? {})

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <div className="grid">
          <h1 className="text-lg font-semibold">All stores</h1>
          <p className="text-sm text-muted-foreground">
            {stores.length} store{stores.length === 1 ? '' : 's'} · assign items in the table (Store column or Edit… in the bulk bar)
          </p>
        </div>
        {stores.length > 0 && <Button className="ml-auto" onClick={p.onNew}><Plus />New store</Button>}
      </div>

      {!stores.length ? (
        <Empty className="bg-muted/50 py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon"><StoreIcon /></EmptyMedia>
            <EmptyTitle>No stores yet</EmptyTitle>
            <EmptyDescription>Create a store, then assign items to it in the Sheets table.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={p.onNew}><Plus />New store</Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(340px,1fr))]">
          {stores.map(({ value: id }) => {
            const s = p.state.stores[id]
            const ids = members.get(id) ?? []
            const cats = storeCategories(ids, p.index)
            return (
              <div key={id} role="button" tabIndex={0} onClick={() => p.onOpen(id)}
                onKeyDown={(e) => { if (e.key === 'Enter') p.onOpen(id) }}
                className="flex cursor-pointer flex-col gap-3 rounded-xl bg-muted/50 p-5 transition-colors outline-none hover:bg-muted/80 focus-visible:ring-3 focus-visible:ring-ring/50">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{s.name}</div>
                    <div className="text-xs text-muted-foreground">{storeCategoryLabel(cats)}</div>
                  </div>
                  <NetworkBadge network={s.network} />
                </div>
                {s.description && <p className="line-clamp-3 text-sm text-muted-foreground">{s.description}</p>}
                {cats.length > 1 && <CategoryList categories={cats} />}
                <div className="mt-auto flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <span className="mr-auto text-sm tabular-nums">{ids.length} item{ids.length === 1 ? '' : 's'}</span>
                  <Button variant="ghost" size="sm" onClick={() => p.onOpen(id)}><ListFilter />Open</Button>
                  <Button variant="ghost" size="sm" onClick={() => p.onEdit(id)}><Pencil />Edit</Button>
                  <Button variant="ghost" size="icon-sm" title="Export CSV" aria-label={`${s.name}: export CSV`}
                    disabled={!ids.length} onClick={() => p.onExport(id)}><FileDown /></Button>
                  <Button variant="ghost" size="icon-sm" className="text-destructive" title="Delete store"
                    onClick={() => p.onDelete(id)}><Trash2 /></Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Confirm deleting a store: its items leave it, they stay in the table. */
export function StoreDeleteDialog({ store, count, onCancel, onConfirm }: {
  store: Store | undefined
  count: number
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={!!store} onOpenChange={(o) => { if (!o) onCancel() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete store “{store?.name}”?</DialogTitle>
          <DialogDescription>
            {count} item{count === 1 ? '' : 's'} leave the store. The items stay in the table. You can undo this.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" onClick={onCancel}>Cancel</Button>
          <Button variant="destructive" onClick={onConfirm}>Delete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ---------- store picker (table cell and bulk dialog) ---------- */

export function StoreSelect({ value, stores, onChange, className, size = 'sm' }: {
  value: string | undefined
  stores: ReturnType<typeof storeOptions>
  onChange: (storeId: string | null) => void
  className?: string
  size?: 'sm' | 'default'
}) {
  const items = [{ value: NONE, label: '—' }, ...stores]
  return (
    <Select value={value && stores.some((s) => s.value === value) ? value : NONE} items={items}
      onValueChange={(v) => onChange(v === NONE || v == null ? null : String(v))}>
      <SelectTrigger size={size} className={cn('w-full', className)} aria-label="Store"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}><span className="text-muted-foreground">No store</span></SelectItem>
        {stores.map((s) => (
          <SelectItem key={s.value} value={s.value}>
            <span className={cn('size-1.5 rounded-full', s.network === 'blackwall' ? 'bg-red-500' : 'bg-sky-500')} />
            {s.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function StoreAssignDialog({ open, onOpenChange, count, stores, current, state, index, onSubmit, onCreate }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  count: { shown: number; total: number } // selected on screen (with group members and duplicates out of view)
  stores: ReturnType<typeof storeOptions>
  current: string | null // store shared by all selected items
  state: CurationState
  index: Index
  onSubmit: (storeId: string | null) => void
  onCreate: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open && <StoreAssignForm {...{ onOpenChange, count, stores, current, state, index, onSubmit, onCreate }} />}
      </DialogContent>
    </Dialog>
  )
}

function StoreAssignForm({ onOpenChange, count, stores, current, state, index, onSubmit, onCreate }: Omit<Parameters<typeof StoreAssignDialog>[0], 'open'>) {
  const [value, setValue] = useState<string | null>(current)
  const [query, setQuery] = useState('')
  const members = useMemo(() => storeMembers(state), [state])
  const q = query.trim().toLowerCase()
  const shown = q ? stores.filter((s) => s.label.toLowerCase().includes(q)) : stores
  const assign = (sid: string) => { onSubmit(sid); onOpenChange(false) }

  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (value) assign(value) }}>
      <DialogHeader>
        <DialogTitle>
          Store for {count.shown} <span className="font-normal text-muted-foreground">({count.total})</span> item{count.total === 1 ? '' : 's'}
        </DialogTitle>
        <DialogDescription>An item belongs to one store. Items in another store are moved. Double-click a store to assign at once.</DialogDescription>
      </DialogHeader>
      {stores.length > 6 && (
        <Input autoFocus placeholder="Search stores…" value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      {stores.length ? (
        <div role="listbox" aria-label="Stores" className="max-h-[50vh] overflow-auto rounded-lg bg-muted/50 p-1">
          {shown.map((s) => {
            const ids = members.get(s.value) ?? []
            const on = value === s.value
            return (
              <div
                key={s.value}
                role="option"
                aria-selected={on}
                tabIndex={0}
                onClick={() => setValue(s.value)}
                onDoubleClick={() => assign(s.value)}
                onKeyDown={(e) => {
                  if (e.key === ' ') { e.preventDefault(); setValue(s.value) }
                  if (e.key === 'Enter') { e.preventDefault(); assign(s.value) }
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault()
                    const el = (e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling) as HTMLElement | null
                    el?.focus()
                  }
                }}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 outline-none select-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50',
                  on && 'bg-primary/10 ring-1 ring-primary/40 hover:bg-primary/10',
                )}
              >
                <span className={cn('grid size-4 shrink-0 place-items-center rounded-full border', on && 'border-primary')}>
                  {on && <span className="size-2 rounded-full bg-primary" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{s.label}</span>
                    {s.value === current && <span className="text-xs text-muted-foreground">current</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {storeCategoryLabel(storeCategories(ids, index))} · {ids.length} item{ids.length === 1 ? '' : 's'}
                  </div>
                </div>
                <NetworkBadge network={s.network} />
              </div>
            )
          })}
          {!shown.length && <div className="p-4 text-center text-sm text-muted-foreground">No store matches</div>}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">There are no stores yet.</p>
      )}
      <DialogFooter className="sm:justify-between">
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => { onOpenChange(false); onCreate() }}><Plus />New store</Button>
          <Button type="button" variant="ghost" onClick={() => { onSubmit(null); onOpenChange(false) }}>Remove from store</Button>
        </div>
        <Button type="submit" disabled={!value}>Assign</Button>
      </DialogFooter>
    </form>
  )
}
