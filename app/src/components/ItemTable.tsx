import { memo, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown, ChevronRight, CornerDownRight, Pencil, Ungroup } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { nameOf, type Index } from '@/lib/curation'
import { tierOf } from '@/lib/filters'
import { cellValue, type Column, type DisplayRow } from '@/lib/view'
import { TierBadge, TierDot } from '@/components/Tier'
import type { CurationState, Item, Sheet, SortState } from '@/lib/types'
import { cn } from '@/lib/utils'

const ROW_H = 34

const WIDTH: Record<Column['kind'], number> = { num: 56, name: 290, tid: 300, tier: 130, cell: 150, cmd: 380, status: 230 }

interface Props {
  sheet: Sheet
  columns: Column[]
  rows: DisplayRow[]
  order: string[]
  state: CurationState
  index: Index
  selected: Set<string>
  expandedMains: Set<string>
  sort: SortState
  onSort: (key: string) => void
  onRowClick: (id: string, shift: boolean) => void
  onSelectMany: (ids: string[], on: boolean) => void
  onToggleMain: (id: string) => void
  onGroupToggle: (gid: string) => void
  onGroupRename: (gid: string) => void
  onGroupUngroup: (gid: string) => void
}

export function ItemTable(p: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const v = useVirtualizer({
    count: p.rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_H,
    overscan: 20,
  })
  const items = v.getVirtualItems()
  const padTop = items[0]?.start ?? 0
  const padBottom = v.getTotalSize() - (items.at(-1)?.end ?? 0)
  const colSpan = p.columns.length + 1
  const visSel = p.order.reduce((n, id) => n + (p.selected.has(id) ? 1 : 0), 0)
  const allSel = p.order.length > 0 && visSel === p.order.length

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card pb-20">
      <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
        <colgroup>
          <col style={{ width: 40 }} />
          {p.columns.map((c) => <col key={c.key} style={{ width: WIDTH[c.kind] }} />)}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-card">
          <tr>
            <th className="border-b px-3 py-2 text-left">
              <Checkbox
                checked={allSel}
                indeterminate={visSel > 0 && !allSel}
                onCheckedChange={(on) => p.onSelectMany(p.order, !!on)}
                aria-label="Select all visible"
              />
            </th>
            {p.columns.map((c) => (
              <th
                key={c.key}
                onClick={() => p.onSort(c.key)}
                className="cursor-pointer truncate border-b px-2 py-2 text-left text-xs font-medium text-muted-foreground select-none hover:text-foreground"
              >
                {c.label}
                {p.sort?.key === c.key && <span className="ml-1">{p.sort.dir > 0 ? '↑' : '↓'}</span>}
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
                <tr key={'g' + row.gid} style={{ height: ROW_H }} className="bg-indigo-50 dark:bg-indigo-950/40">
                  <td className="border-b border-l-[3px] border-l-indigo-400 px-3">
                    <Checkbox checked={all} onCheckedChange={(on) => p.onSelectMany(row.memberIds, !!on)} aria-label="Select group" />
                  </td>
                  <td colSpan={colSpan - 1} className="border-b px-2">
                    <div className="flex items-center gap-2">
                      <button className="text-muted-foreground hover:text-foreground" onClick={() => p.onGroupToggle(row.gid)} aria-label="Collapse group">
                        {row.collapsed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                      </button>
                      <button className="font-semibold hover:underline" onClick={() => p.onGroupRename(row.gid)}>{row.name}</button>
                      <span className="text-xs text-muted-foreground">
                        {row.total} items{row.total > row.inView && ` · ${row.total - row.inView} outside the filter`}
                      </span>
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
                sheet={p.sheet}
                columns={p.columns}
                state={p.state}
                index={p.index}
                selected={p.selected.has(row.item.id)}
                expanded={p.expandedMains.has(row.item.id)}
                onRowClick={p.onRowClick}
                onToggleMain={p.onToggleMain}
              />
            )
          })}
          {padBottom > 0 && <tr style={{ height: padBottom }}><td colSpan={colSpan} /></tr>}
        </tbody>
      </table>
      {p.rows.length === 0 && <div className="p-10 text-center text-muted-foreground">No items match</div>}
    </div>
  )
}

interface RowProps {
  item: Item
  inGroup: boolean
  underMain: boolean
  sheet: Sheet
  columns: Column[]
  state: CurationState
  index: Index
  selected: boolean
  expanded: boolean
  onRowClick: (id: string, shift: boolean) => void
  onToggleMain: (id: string) => void
}

const ItemRow = memo(function ItemRow(r: RowProps) {
  const { item: it, state: st } = r
  const hidden = !!st.hidden[it.id]
  const dupOf = st.duplicates[it.id]
  const dimmed = hidden || !!dupOf
  const tier = tierOf(it)

  return (
    <tr
      style={{ height: ROW_H }}
      className={cn(
        'group/row cursor-pointer',
        r.selected ? 'bg-amber-100 dark:bg-amber-900/40' : dupOf ? 'bg-red-50 dark:bg-red-950/30' : 'hover:bg-muted/60',
      )}
      onMouseDown={(e) => { if (e.shiftKey) e.preventDefault() }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('[data-no-row]')) return
        if (!e.shiftKey && window.getSelection()?.toString()) return
        r.onRowClick(it.id, e.shiftKey)
      }}
    >
      <td className={cn('border-b px-3', r.inGroup && 'border-l-[3px] border-l-indigo-400')}>
        <Checkbox checked={r.selected} className="pointer-events-none" tabIndex={-1} aria-label="Select" />
      </td>
      {r.columns.map((c) => {
        if (c.kind === 'status') return <td key={c.key} className="border-b px-2" data-no-row><Status {...r} /></td>
        const val = String(cellValue(it, c.key, r.sheet, st, r.index))
        if (c.kind === 'tier') {
          return <td key={c.key} title={val} className={cn('truncate border-b px-2', dimmed && 'opacity-50')}><TierBadge value={val} tier={tier} /></td>
        }
        return (
          <td
            key={c.key}
            title={val}
            className={cn(
              'truncate border-b px-2',
              c.kind === 'num' && 'text-muted-foreground tabular-nums',
              c.kind === 'name' && 'font-medium',
              c.kind === 'name' && (r.inGroup || r.underMain) && 'pl-6',
              (c.kind === 'tid' || c.kind === 'cmd') && 'font-mono text-xs',
              c.kind === 'cmd' && 'text-muted-foreground',
              dimmed && c.kind !== 'num' && 'opacity-50',
              hidden && 'line-through',
            )}
          >
            {c.kind === 'name' && r.underMain && <CornerDownRight className="mr-1 inline size-3.5 text-muted-foreground" />}
            {c.kind === 'name' && <TierDot tier={tier} />}
            {val}
          </td>
        )
      })}
    </tr>
  )
})

function Status(r: RowProps) {
  const { item: it, state: st, index } = r
  const dupOf = st.duplicates[it.id]
  const main = dupOf ? index.byId.get(dupOf) : undefined
  const dups = index.dupsOf.get(it.id)
  return (
    <div className="flex items-center gap-1 overflow-hidden">
      {st.hidden[it.id] && <Badge variant="outline">hidden</Badge>}
      {dupOf && (
        <Tooltip>
          <TooltipTrigger render={<Badge variant="destructive" className="max-w-full" />}>
            <span className="truncate">dup of {main ? main.tweakId || nameOf(main, index.sheetOf.get(main.id)) : dupOf}</span>
          </TooltipTrigger>
          <TooltipContent>{main ? `${nameOf(main, index.sheetOf.get(main.id))} · ${main.tweakId}` : dupOf}</TooltipContent>
        </Tooltip>
      )}
      {dups && (
        <Badge
          variant="secondary"
          className="cursor-pointer"
          onClick={() => r.onToggleMain(it.id)}
          title="Show or hide duplicates"
        >
          {r.expanded ? <ChevronDown /> : <ChevronRight />} main · {dups.length} dup{dups.length > 1 ? 's' : ''}
        </Badge>
      )}
    </div>
  )
}
