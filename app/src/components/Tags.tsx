import { useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, Minus, MoreHorizontal, Plus, Trash2, X } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { TagColor, TagDef } from '@/lib/types'
import { cn } from '@/lib/utils'

export const TAG_COLORS: Record<TagColor, { label: string; chip: string; dot: string }> = {
  gray: { label: 'Gray', chip: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100', dot: 'bg-zinc-400' },
  brown: { label: 'Brown', chip: 'bg-amber-900/15 text-amber-950 dark:bg-amber-900/50 dark:text-amber-100', dot: 'bg-amber-800' },
  orange: { label: 'Orange', chip: 'bg-orange-200 text-orange-900 dark:bg-orange-900/60 dark:text-orange-100', dot: 'bg-orange-500' },
  yellow: { label: 'Yellow', chip: 'bg-yellow-200 text-yellow-900 dark:bg-yellow-800/60 dark:text-yellow-100', dot: 'bg-yellow-400' },
  green: { label: 'Green', chip: 'bg-emerald-200 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-100', dot: 'bg-emerald-500' },
  blue: { label: 'Blue', chip: 'bg-sky-200 text-sky-900 dark:bg-sky-900/60 dark:text-sky-100', dot: 'bg-sky-500' },
  purple: { label: 'Purple', chip: 'bg-violet-200 text-violet-900 dark:bg-violet-900/60 dark:text-violet-100', dot: 'bg-violet-500' },
  pink: { label: 'Pink', chip: 'bg-pink-200 text-pink-900 dark:bg-pink-900/60 dark:text-pink-100', dot: 'bg-pink-500' },
  red: { label: 'Red', chip: 'bg-red-200 text-red-900 dark:bg-red-900/60 dark:text-red-100', dot: 'bg-red-500' },
}
const COLOR_KEYS = Object.keys(TAG_COLORS) as TagColor[]

/** Next color for a new tag: the least used one. */
export function pickColor(tags: Record<string, TagDef>): TagColor {
  const used = new Map<TagColor, number>(COLOR_KEYS.map((c) => [c, 0]))
  for (const t of Object.values(tags)) used.set(t.color, (used.get(t.color) ?? 0) + 1)
  return COLOR_KEYS.reduce((a, c) => (used.get(c)! < used.get(a)! ? c : a), COLOR_KEYS[0])
}

export function TagChip({ tag, onRemove, className }: { tag: TagDef; onRemove?: () => void; className?: string }) {
  return (
    <span className={cn('inline-flex h-5 max-w-full shrink-0 items-center gap-0.5 rounded px-1.5 text-xs leading-none whitespace-nowrap',
      TAG_COLORS[tag.color]?.chip ?? TAG_COLORS.gray.chip, className)}>
      <span className="truncate">{tag.name}</span>
      {onRemove && (
        <button type="button" aria-label={`Remove ${tag.name}`} className="-mr-0.5 rounded-sm opacity-60 hover:opacity-100"
          onClick={(e) => { e.stopPropagation(); onRemove() }}>
          <X className="size-3" />
        </button>
      )}
    </span>
  )
}

export interface TagActions {
  onToggle: (tagId: string, on: boolean) => void
  onCreate: (name: string) => void // create the tag and add it
  onUpdateTag: (tagId: string, patch: Partial<TagDef>) => void
  onDeleteTag: (tagId: string) => void
}

interface PickerProps extends TagActions {
  tags: Record<string, TagDef>
  value: string[] // tags on all targets
  partial?: string[] // tags on some targets (bulk)
}

/** Notion-like multi-select: chips in the input, search, create, per-option menu. */
export function TagPicker(p: PickerProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [editing, setEditing] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const q = query.trim()

  const options = useMemo(() => {
    const all = Object.entries(p.tags).sort(([, a], [, b]) => a.name.localeCompare(b.name, 'en'))
    return q ? all.filter(([, t]) => t.name.toLowerCase().includes(q.toLowerCase())) : all
  }, [p.tags, q])
  const exact = Object.values(p.tags).some((t) => t.name.toLowerCase() === q.toLowerCase())
  const canCreate = !!q && !exact
  const count = options.length + (canCreate ? 1 : 0)
  const cur = Math.min(active, Math.max(0, count - 1))

  const choose = (i: number) => {
    if (i < options.length) {
      const [id] = options[i]
      p.onToggle(id, !p.value.includes(id))
    } else if (canCreate) p.onCreate(q)
    setQuery('')
    setActive(0)
    inputRef.current?.focus()
  }

  if (editing && p.tags[editing]) {
    return <TagEditor key={editing} id={editing} tag={p.tags[editing]} {...p} onBack={() => { setEditing(null); setTimeout(() => inputRef.current?.focus()) }} />
  }

  return (
    <div className="grid gap-1">
      <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border bg-muted/40 px-1.5 py-1"
        onClick={() => inputRef.current?.focus()}>
        {p.value.filter((id) => p.tags[id]).map((id) => (
          <TagChip key={id} tag={p.tags[id]} onRemove={() => p.onToggle(id, false)} />
        ))}
        <input
          ref={inputRef}
          autoFocus
          value={query}
          placeholder={p.value.length ? '' : 'Search or create a tag…'}
          onChange={(e) => { setQuery(e.target.value); setActive(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((cur + 1) % Math.max(count, 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((cur - 1 + count) % Math.max(count, 1)) }
            else if (e.key === 'Enter') { e.preventDefault(); if (count) choose(cur) }
            else if (e.key === 'Backspace' && !query && p.value.length) p.onToggle(p.value.at(-1)!, false)
          }}
          className="h-6 min-w-16 flex-1 bg-transparent px-1 text-sm outline-none"
        />
      </div>
      <div className="px-1 pt-1 text-xs text-muted-foreground">
        {Object.keys(p.tags).length ? 'Select an option or create one' : 'Type a name to create the first tag'}
      </div>
      <div className="max-h-64 overflow-auto" role="listbox" aria-multiselectable>
        {options.map(([id, t], i) => {
          const on = p.value.includes(id)
          const some = !on && !!p.partial?.includes(id)
          return (
            <div key={id} role="option" aria-selected={on}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(i)}
              className={cn('group/opt flex h-8 cursor-pointer items-center gap-2 rounded-md px-1.5', i === cur && 'bg-accent')}>
              <span className="grid size-4 shrink-0 place-items-center text-muted-foreground">
                {on ? <Check className="size-3.5 text-foreground" /> : some ? <Minus className="size-3.5" /> : null}
              </span>
              <TagChip tag={t} className="min-w-0" />
              <button type="button" aria-label={`Edit ${t.name}`}
                className="ml-auto rounded p-0.5 text-muted-foreground opacity-0 group-hover/opt:opacity-100 hover:bg-foreground/10 hover:text-foreground"
                onClick={(e) => { e.stopPropagation(); setEditing(id) }}>
                <MoreHorizontal className="size-4" />
              </button>
            </div>
          )
        })}
        {canCreate && (
          <div role="option" aria-selected={false}
            onMouseEnter={() => setActive(options.length)}
            onClick={() => choose(options.length)}
            className={cn('flex h-8 cursor-pointer items-center gap-2 rounded-md px-1.5', cur === options.length && 'bg-accent')}>
            <Plus className="size-4 text-muted-foreground" />
            <span className="text-muted-foreground">Create</span>
            <TagChip tag={{ name: q, color: pickColor(p.tags) }} />
          </div>
        )}
      </div>
    </div>
  )
}

function TagEditor({ id, tag, onUpdateTag, onDeleteTag, onBack }: PickerProps & { id: string; tag: TagDef; onBack: () => void }) {
  const [name, setName] = useState(tag.name)
  const save = () => { if (name.trim() && name.trim() !== tag.name) onUpdateTag(id, { name: name.trim() }) }
  return (
    <div className="grid gap-1">
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Back" className="rounded p-1 text-muted-foreground hover:bg-accent"
          onClick={() => { save(); onBack() }}>
          <ChevronLeft className="size-4" />
        </button>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={save}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); onBack() } }}
          className="h-8 flex-1 rounded-md border bg-background px-2 text-sm outline-none focus:border-ring" />
      </div>
      <button type="button" className="flex h-8 items-center gap-2 rounded-md px-2 text-destructive hover:bg-destructive/10"
        onClick={() => { onDeleteTag(id); onBack() }}>
        <Trash2 className="size-4" />Delete tag
      </button>
      <div className="px-2 pt-1 text-xs text-muted-foreground">Colors</div>
      {COLOR_KEYS.map((c) => (
        <button key={c} type="button" className="flex h-8 items-center gap-2 rounded-md px-2 hover:bg-accent"
          onClick={() => onUpdateTag(id, { color: c })}>
          <span className={cn('size-4 rounded', TAG_COLORS[c].chip)} />
          {TAG_COLORS[c].label}
          {tag.color === c && <Check className="ml-auto size-4" />}
        </button>
      ))}
    </div>
  )
}

/** Table cell: chips; click opens the picker. */
export function TagCell({ tags, value, actions, dimmed }: {
  tags: Record<string, TagDef>
  value: string[]
  actions: TagActions
  dimmed?: boolean
}) {
  const shown = value.filter((id) => tags[id])
  return (
    <Popover>
      <PopoverTrigger
        render={<button type="button" aria-label="Custom tags" />}
        className={cn('flex h-7 w-full items-center gap-1 overflow-hidden rounded-md px-1 text-left hover:bg-foreground/5 data-popup-open:bg-foreground/5',
          dimmed && 'opacity-50')}
        title={shown.map((id) => tags[id].name).join(', ')}
      >
        {shown.length
          ? shown.map((id) => <TagChip key={id} tag={tags[id]} />)
          : <span className="text-xs text-muted-foreground/0 group-hover/row:text-muted-foreground">+ tag</span>}
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={-30} className="w-72 p-1.5">
        <TagPicker tags={tags} value={shown} {...actions} />
      </PopoverContent>
    </Popover>
  )
}

/** Tags of the selection: checked = all selected items have it, dash = some. Changes apply at once. */
export function BulkTagsDialog({ open, onOpenChange, count, tags, value, partial, actions }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  count: number
  tags: Record<string, TagDef>
  value: string[]
  partial: string[]
  actions: TagActions
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-3 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Custom tags ({count} item{count === 1 ? '' : 's'})</DialogTitle>
          <DialogDescription>Click a tag to add it to all selected items, click again to remove it.</DialogDescription>
        </DialogHeader>
        {open && <TagPicker tags={tags} value={value} partial={partial} {...actions} />}
      </DialogContent>
    </Dialog>
  )
}
