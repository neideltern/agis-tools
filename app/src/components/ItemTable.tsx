import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown, ChevronRight, CornerDownRight, Group, Pencil, RotateCcw, Ungroup } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { editableColumns, nameOf, type Index } from '@/lib/curation'
import { tierOf } from '@/lib/filters'
import { iconBodies, iconUrl, type Body } from '@/lib/icons'
import { cellValue, MIN_WIDTH, type Column, type Count, type DisplayRow } from '@/lib/view'
import { StoreSelect, type storeOptions } from '@/components/Stores'
import { TagCell, type TagActions } from '@/components/Tags'
import { TierBadge, TierDot } from '@/components/Tier'
import type { CurationState, Item, Sheet, SortState } from '@/lib/types'
import { cn } from '@/lib/utils'

type StoreOpts = ReturnType<typeof storeOptions>

interface Props {
  sheet: Sheet
  columns: Column[]
  rows: DisplayRow[]
  order: string[]
  state: CurationState
  index: Index
  selected: Set<string>
  sort: SortState
  onSort: (key: string) => void
  onRowClick: (id: string, shift: boolean) => void
  onSelectMany: (ids: string[], on: boolean) => void
  onToggleMain: (id: string) => void
  onGroupToggle: (gid: string) => void
  onGroupRename: (gid: string) => void
  onGroupUngroup: (gid: string) => void
  onEdit: (id: string, column: string, value: string | null) => void // null: back to the source value
  widths: number[] // one per column
  onResize: (key: string, width: number) => void
  stores: StoreOpts
  onStore: (id: string, storeId: string | null) => void
  tagActions: (ids: string[]) => TagActions
  empty?: ReactNode // shown when no row matches
  rowH: number // row height in px (Display → Row size)
  iconBody: Body // body of the item icons
}

type Editing = { id: string; column: string } | null

export function ItemTable(p: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const v = useVirtualizer({
    count: p.rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => p.rowH,
    overscan: 20,
  })
  useEffect(() => { v.measure() }, [p.rowH, v]) // new row size: the virtualizer measures the rows again
  const items = v.getVirtualItems()
  const padTop = items[0]?.start ?? 0
  const padBottom = v.getTotalSize() - (items.at(-1)?.end ?? 0)
  const colSpan = p.columns.length + 1
  const visSel = p.order.reduce((n, id) => n + (p.selected.has(id) ? 1 : 0), 0)
  const allSel = p.order.length > 0 && visSel === p.order.length
  const [editing, setEditing] = useState<Editing>(null)
  // editable columns of each item's own sheet (a store table can mix sheets)
  const editableOf = useMemo(() => {
    const m = new Map<Sheet, Set<string>>()
    return (sh: Sheet) => { let s = m.get(sh); if (!s) { s = new Set(editableColumns(sh)); m.set(sh, s) } return s }
  }, [])
  // existing values of the column being edited, offered as suggestions
  const suggestions = useMemo(() => {
    if (!editing) return []
    const vals = new Set<string>()
    for (const it of p.sheet.items) { const v = it.cells[editing.column]; if (v) vals.add(v); if (vals.size > 300) break }
    return [...vals].sort()
  }, [editing, p.sheet])

  // live width while dragging a resize handle; saved on release
  const [drag, setDrag] = useState<{ key: string; width: number } | null>(null)
  const resized = useRef(false)
  const widthOf = (i: number) => (drag?.key === p.columns[i].key ? drag.width : p.widths[i])
  const total = 40 + p.columns.reduce((n, _, i) => n + widthOf(i), 0)

  const startResize = (e: ReactPointerEvent, key: string, start: number) => {
    e.preventDefault()
    e.stopPropagation()
    const x0 = e.clientX
    let w = start
    resized.current = true
    const move = (ev: PointerEvent) => { w = Math.max(MIN_WIDTH, Math.round(start + ev.clientX - x0)); setDrag({ key, width: w }) }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.cursor = ''
      setDrag(null)
      if (w !== start) p.onResize(key, w)
      setTimeout(() => { resized.current = false }) // skip the click that ends the drag
    }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto pb-20">
      {/* the last column takes the free space when the table is narrower than the view */}
      <table className="item-table table-fixed border-separate border-spacing-0 text-sm" style={{ width: total, minWidth: '100%' }}>
        <colgroup>
          <col style={{ width: 48 }} />
          {p.columns.map((c, i) => <col key={c.key} style={i === p.columns.length - 1 ? undefined : { width: widthOf(i) }} />)}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-muted">
          <tr>
            <th className="h-10 border-b pr-2 pl-4 text-left">
              <Checkbox
                checked={allSel}
                indeterminate={visSel > 0 && !allSel}
                onCheckedChange={(on) => p.onSelectMany(p.order, !!on)}
                aria-label="Select all visible"
              />
            </th>
            {p.columns.map((c, i) => (
              <th
                key={c.key}
                onClick={() => { if (!resized.current) p.onSort(c.key) }}
                className="group/th relative h-10 cursor-pointer truncate border-b px-3 text-left text-xs font-medium text-muted-foreground select-none hover:text-foreground"
              >
                {c.label}
                {p.sort?.key === c.key && <span className="ml-1">{p.sort.dir > 0 ? '↑' : '↓'}</span>}
                <span
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Resize ${c.label}`}
                  title="Drag to resize"
                  onPointerDown={(e) => startResize(e, c.key, widthOf(i))}
                  onClick={(e) => e.stopPropagation()}
                  className={cn(
                    'absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 hover:after:bg-primary',
                    drag?.key === c.key && 'after:w-0.5 after:bg-primary',
                  )}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {padTop > 0 && <tr style={{ height: padTop }}><td colSpan={colSpan} /></tr>}
          {items.map((vi) => {
            const row = p.rows[vi.index]
            if (row.type === 'group') {
              const all = row.memberIds.every((id) => p.selected.has(id))
              return (
                <tr key={'g' + row.gid} data-group style={{ height: p.rowH }} className="bg-muted/60">
                  <td className="border-b pr-2 pl-4">
                    <Checkbox checked={all} onCheckedChange={(on) => p.onSelectMany(row.memberIds, !!on)} aria-label="Select group" />
                  </td>
                  <td colSpan={colSpan - 1} className="border-b px-3">
                    <div className="flex items-center gap-2">
                      <button className="text-muted-foreground hover:text-foreground" onClick={() => p.onGroupToggle(row.gid)} aria-label={row.collapsed ? 'Expand group' : 'Collapse group'}>
                        {row.collapsed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                      </button>
                      <button className="font-semibold hover:underline" onClick={() => p.onGroupRename(row.gid)}>{row.name}</button>
                      <CountLabel count={row.count} noun="item" />
                      <div className="ml-auto flex gap-1">
                        <Button variant="ghost" size="xs" onClick={() => p.onGroupRename(row.gid)}><Pencil />Rename</Button>
                        <Button variant="ghost" size="xs" className="text-destructive" onClick={() => p.onGroupUngroup(row.gid)}><Ungroup />Ungroup</Button>
                      </div>
                    </div>
                  </td>
                </tr>
              )
            }
            return (
              <ItemRow
                key={row.item.id}
                item={row.item}
                inGroup={row.inGroup}
                underMain={row.underMain}
                dups={row.dups}
                group={row.group}
                sheet={p.sheet.virtual?.get(row.item.id) ?? p.sheet}
                columns={p.columns}
                state={p.state}
                index={p.index}
                selected={p.selected.has(row.item.id)}
                onRowClick={p.onRowClick}
                onToggleMain={p.onToggleMain}
                stores={p.stores}
                onStore={p.onStore}
                tagActions={p.tagActions}
                iconBody={p.iconBody}
                rowH={p.rowH}
                editable={editableOf(p.sheet.virtual?.get(row.item.id) ?? p.sheet)}
                editingColumn={editing?.id === row.item.id ? editing.column : null}
                onStartEdit={(column) => setEditing({ id: row.item.id, column })}
                onSetCell={(column, value) => { if (value !== undefined) p.onEdit(row.item.id, column, value) }}
                onEndEdit={(value) => {
                  if (editing && value !== undefined) p.onEdit(editing.id, editing.column, value)
                  setEditing(null)
                }}
              />
            )
          })}
          {padBottom > 0 && <tr style={{ height: padBottom }}><td colSpan={colSpan} /></tr>}
        </tbody>
      </table>
      {p.rows.length === 0 && p.empty}
      <datalist id="edit-suggestions">{suggestions.map((v) => <option key={v} value={v} />)}</datalist>
    </div>
  )
}

interface RowProps {
  item: Item
  inGroup: boolean
  underMain: boolean
  dups?: Count & { collapsed: boolean }
  group?: string
  sheet: Sheet
  columns: Column[]
  state: CurationState
  index: Index
  selected: boolean
  onRowClick: (id: string, shift: boolean) => void
  onToggleMain: (id: string) => void
  stores: StoreOpts
  onStore: (id: string, storeId: string | null) => void
  tagActions: (ids: string[]) => TagActions
  iconBody: Body
  rowH: number
  editable: Set<string>
  editingColumn: string | null
  onStartEdit: (column: string) => void
  onEndEdit: (value?: string | null) => void // undefined: cancel
  onSetCell: (column: string, value?: string | null) => void // undefined: no change, null: back to the source value
}

/** Source column behind a display column, if it can be edited. */
function sourceColumn(c: Column, sh: Sheet, editable: Set<string>): string | null {
  const col = c.kind === 'name' ? sh.nameColumn : c.kind === 'cat' ? sh.categoryColumn : c.kind === 'cell' || c.kind === 'tier' ? c.key : null
  return col && editable.has(col) ? col : null
}

const ItemRow = memo(function ItemRow(r: RowProps) {
  const { item: it, state: st } = r
  const hidden = !!st.hidden[it.id]
  const dupOf = st.duplicates[it.id]
  const dimmed = hidden || !!dupOf
  const tier = tierOf(it)
  const edits = st.edits?.[it.id]
  const orig = r.index.original.get(it.id)

  return (
    <tr
      style={{ height: r.rowH }}
      className={cn(
        'group/row cursor-pointer',
        r.selected ? 'bg-muted' : dupOf ? 'bg-destructive/5 hover:bg-destructive/10' : r.inGroup ? 'bg-muted/25 hover:bg-muted/50' : 'hover:bg-muted/50',
      )}
      onMouseDown={(e) => { if (e.shiftKey) e.preventDefault() }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('[data-no-row]')) return
        if (e.detail > 1) return // second click of a double-click
        if (!e.shiftKey && window.getSelection()?.toString()) return
        r.onRowClick(it.id, e.shiftKey)
      }}
    >
      <td className="border-b pr-2 pl-4">
        <Checkbox checked={r.selected} className="pointer-events-none" tabIndex={-1} aria-label="Select" />
      </td>
      {r.columns.map((c) => {
        if (c.kind === 'icon') return <td key={c.key} className={cn('border-b px-1', dimmed && 'opacity-50')}><ItemIcon item={it} body={r.iconBody} size={r.rowH - 8} /></td>
        if (c.kind === 'cat') {
          const col = sourceColumn(c, r.sheet, r.editable)
          const edited = !!col && !!edits && col in edits
          return (
            <td key={c.key} data-no-row className={cn('relative border-b px-1.5', dimmed && 'opacity-50', edited && 'bg-amber-500/10')}
              title={edited ? `Edited by hand. Source value: ${orig?.cells[col!] || '(empty)'}` : undefined}>
              {col ? (
                <CategorySelect value={it.cells[col] ?? ''} options={r.sheet.categories} label={c.label}
                  onChange={(v) => r.onSetCell(col, edited && v === (orig?.cells[col] ?? '') ? null : v)} />
              ) : String(cellValue(it, c.key, r.sheet, st, r.index))}
              {edited && <span className="pointer-events-none absolute top-0 right-0 size-0 border-t-[7px] border-l-[7px] border-t-amber-500 border-l-transparent" />}
            </td>
          )
        }
        if (c.kind === 'status') return <td key={c.key} className="border-b px-3" data-no-row><Status {...r} /></td>
        if (c.kind === 'tags') {
          return (
            <td key={c.key} className="border-b px-1.5" data-no-row>
              <TagCell tags={st.tags ?? {}} value={st.tagsOf?.[it.id] ?? []} actions={r.tagActions([it.id])} dimmed={dimmed} />
            </td>
          )
        }
        if (c.kind === 'store') {
          return (
            <td key={c.key} className={cn('border-b px-1.5', dimmed && 'opacity-50')} data-no-row>
              <StoreSelect value={st.storeOf?.[it.id]} stores={r.stores} onChange={(sid) => r.onStore(it.id, sid)}
                className={cn(
                  'h-8 border-transparent bg-transparent shadow-none hover:bg-muted dark:bg-transparent dark:hover:bg-muted',
                  '[&>svg]:opacity-0 group-hover/row:[&>svg]:opacity-100 aria-expanded:[&>svg]:opacity-100',
                  !st.storeOf?.[it.id] && 'text-muted-foreground/60',
                )} />
            </td>
          )
        }
        const val = String(cellValue(it, c.key, r.sheet, st, r.index))
        const col = sourceColumn(c, r.sheet, r.editable)
        const edited = !!col && !!edits && col in edits

        if (col && r.editingColumn === col) {
          return (
            <td key={c.key} className="border-b px-1.5" data-no-row>
              <CellEditor value={it.cells[col] ?? ''} edited={edited} onEnd={r.onEndEdit} />
            </td>
          )
        }

        const title = edited
          ? `Edited by hand. Source value: ${orig?.cells[col!] || '(empty)'}`
          : col ? `${val}\n(double-click to edit)` : val
        const onDoubleClick = col
          ? () => { r.onRowClick(it.id, false); r.onStartEdit(col) } // undo the selection toggle of the first click
          : undefined
        const editMark = edited && (
          <span className="pointer-events-none absolute top-0 right-0 size-0 border-t-[7px] border-l-[7px] border-t-amber-500 border-l-transparent" />
        )

        if (c.kind === 'tier') {
          return (
            <td key={c.key} title={title} onDoubleClick={onDoubleClick}
              className={cn('relative truncate border-b px-3', dimmed && 'opacity-50', edited && 'bg-amber-500/10')}>
              <TierBadge value={val} tier={tier} />{editMark}
            </td>
          )
        }
        return (
          <td
            key={c.key}
            title={title}
            onDoubleClick={onDoubleClick}
            className={cn(
              'relative truncate border-b px-3',
              c.kind === 'num' && 'text-muted-foreground tabular-nums',
              c.kind === 'name' && 'font-medium',
              c.kind === 'name' && (r.inGroup && r.underMain ? 'pl-12' : (r.inGroup || r.underMain) && 'pl-7'),
              (c.kind === 'tid' || c.kind === 'cmd') && 'font-mono text-xs',
              c.kind === 'cmd' && 'text-muted-foreground',
              dimmed && c.kind !== 'num' && 'opacity-50',
              hidden && 'line-through',
              edited && 'bg-amber-500/10 italic',
            )}
          >
            {c.kind === 'name' && r.underMain && <CornerDownRight className="mr-1 inline size-3.5 text-muted-foreground" />}
            {c.kind === 'name' && r.dups && (
              <button data-no-row onClick={() => r.onToggleMain(it.id)} disabled={!r.dups.shown}
                aria-label={r.dups.collapsed ? 'Show duplicates' : 'Hide duplicates'}
                className="mr-1 -ml-1 inline-flex align-[-3px] text-muted-foreground hover:text-foreground disabled:opacity-30">
                {r.dups.collapsed || !r.dups.shown ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
              </button>
            )}
            {c.kind === 'name' && <TierDot tier={tier} />}
            {val}
            {c.kind === 'name' && r.dups && <CountLabel count={r.dups} noun="duplicate" className="ml-2 font-normal" />}
            {c.kind === 'name' && r.group && (
              <span className="ml-2 text-xs font-normal text-muted-foreground" title={`In the group "${r.group}"`}>
                <Group className="mr-0.5 inline size-3 align-[-1px]" />{r.group}
              </span>
            )}
            {editMark}
          </td>
        )
      })}
    </tr>
  )
})

/** Category cell (SLOT, TYPE…): a click opens the list of the sheet's categories; the choice is a manual edit. */
function CategorySelect({ value, options, label, onChange }: {
  value: string
  options: string[]
  label: string
  onChange: (v: string) => void
}) {
  const opts = options.includes(value) || !value ? options : [...options, value]
  return (
    <Select value={value} items={opts.map((o) => ({ value: o, label: o }))} onValueChange={(v) => { if (v != null && v !== value) onChange(String(v)) }}>
      <SelectTrigger size="sm" aria-label={label}
        className={cn(
          'h-8 w-full border-transparent bg-transparent shadow-none hover:bg-muted dark:bg-transparent dark:hover:bg-muted',
          '[&>svg]:opacity-0 group-hover/row:[&>svg]:opacity-100 aria-expanded:[&>svg]:opacity-100',
        )}><SelectValue /></SelectTrigger>
      <SelectContent>
        {opts.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

/** Small item icon; hover shows the female and male icons at full size. */
function ItemIcon({ item, body, size }: { item: Item; body: Body; size: number }) {
  const src = iconUrl(item, body)
  if (!src) return null
  const bodies = iconBodies(item).split('') as Body[]
  return (
    <Tooltip>
      <TooltipTrigger render={<img src={src} alt="" loading="lazy" decoding="async" className="mx-auto object-contain" style={{ width: size, height: size }} />} />
      <TooltipContent className="max-w-none p-2">
        <div className="flex gap-2">
          {bodies.map((b) => (
            <figure key={b} className="grid justify-items-center gap-1">
              <img src={`/data/icons/${encodeURIComponent(item.tweakId.replace(/^Items\./, ''))}_${b}.webp`} alt="" className="size-40 rounded bg-muted object-contain" />
              <figcaption className="text-xs opacity-70">{b === 'F' ? 'Female' : 'Male'}</figcaption>
            </figure>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

/** Inline input: Enter or leaving the cell saves, Esc cancels. */
function CellEditor({ value, edited, onEnd }: { value: string; edited: boolean; onEnd: (v?: string | null) => void }) {
  const [text, setText] = useState(value)
  const done = useRef(false)
  const end = (v?: string | null) => {
    if (done.current) return
    done.current = true
    onEnd(v)
  }
  return (
    <div className="flex items-center gap-1">
      <input
        autoFocus
        list="edit-suggestions"
        value={text}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); end(text) }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(undefined) }
        }}
        onBlur={() => end(text)}
        className="h-8 w-full min-w-0 rounded-md border border-ring bg-background px-1.5 text-sm outline-none ring-3 ring-ring/30"
      />
      {edited && (
        <button
          title="Back to the source value"
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => end(null)}
        >
          <RotateCcw className="size-3.5" />
        </button>
      )}
    </div>
  )
}

function Status(r: RowProps) {
  const { item: it, state: st, index } = r
  const dupOf = st.duplicates[it.id]
  const main = dupOf ? index.byId.get(dupOf) : undefined
  const dups = index.dupsOf.get(it.id)
  const edits = st.edits?.[it.id]
  const orig = index.original.get(it.id)
  return (
    <div className="flex items-center gap-1 overflow-hidden">
      {edits && (
        <Tooltip>
          <TooltipTrigger render={<Badge variant="outline" className="border-amber-500/60 text-amber-600 dark:text-amber-400" />}>
            <Pencil />edited
          </TooltipTrigger>
          <TooltipContent className="max-w-sm">
            <div className="grid gap-0.5">
              {Object.entries(edits).map(([c, v]) => (
                <div key={c}><b>{c}</b>: {orig?.cells[c] || '(empty)'} → {v || '(empty)'}</div>
              ))}
            </div>
          </TooltipContent>
        </Tooltip>
      )}
      {st.hidden[it.id] && <Badge variant="outline">hidden</Badge>}
      {dupOf && (
        <Tooltip>
          <TooltipTrigger render={<Badge variant="destructive" className="max-w-full" />}>
            <span className="truncate">dup of {main ? main.tweakId || nameOf(main, index.sheetOf.get(main.id)) : dupOf}</span>
          </TooltipTrigger>
          <TooltipContent>{main ? `${nameOf(main, index.sheetOf.get(main.id))} · ${main.tweakId}` : dupOf}</TooltipContent>
        </Tooltip>
      )}
      {dups && <Badge variant="secondary">main · {dups.length} dup{dups.length > 1 ? 's' : ''}</Badge>}
    </div>
  )
}

/** "12 (14)": shown with the current search, filters and display options (total, regardless of them). */
function CountLabel({ count, noun, className }: { count: Count; noun: string; className?: string }) {
  const s = (n: number) => `${n} ${noun}${n === 1 ? '' : 's'}`
  return (
    <span className={cn('text-xs text-muted-foreground tabular-nums', className)}
      title={`${s(count.shown)} shown with the current filters, ${s(count.total)} in all`}>
      {count.shown} <span className="opacity-60">({count.total})</span>
    </span>
  )
}
