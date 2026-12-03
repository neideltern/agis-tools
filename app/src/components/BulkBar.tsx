import { CopyX, Copy, EyeOff, Eye, Group, Pencil, Store, Ungroup, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'

export interface BulkFlags {
  count: number
  canHide: boolean
  canUnhide: boolean
  canGroup: boolean
  canUngroup: boolean
  canDup: boolean
  canUndup: boolean
}

interface Props extends BulkFlags {
  onHide: () => void
  onUnhide: () => void
  onGroup: () => void
  onUngroup: () => void
  onDup: () => void
  onUndup: () => void
  onEdit: () => void
  onStore: () => void
  tagsButton: ReactNode
  onClear: () => void
}

/** Floating bar: does not shift the table when the selection changes. */
export function BulkBar(p: Props) {
  if (!p.count) return null
  return (
    <div className="fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-1 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl">
      <span className="px-2 text-sm font-semibold tabular-nums">{p.count} selected</span>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <Button variant="ghost" size="sm" disabled={!p.canHide} onClick={p.onHide}><EyeOff />Hide</Button>
      <Button variant="ghost" size="sm" disabled={!p.canUnhide} onClick={p.onUnhide}><Eye />Restore</Button>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <Button variant="ghost" size="sm" disabled={!p.canGroup} onClick={p.onGroup}><Group />Group…</Button>
      <Button variant="ghost" size="sm" disabled={!p.canUngroup} onClick={p.onUngroup}><Ungroup />Leave group</Button>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <Button variant="ghost" size="sm" disabled={!p.canDup} onClick={p.onDup}><Copy />Duplicates…</Button>
      <Button variant="ghost" size="sm" disabled={!p.canUndup} onClick={p.onUndup}><CopyX />Not a duplicate</Button>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <Button variant="ghost" size="sm" onClick={p.onStore}><Store />Store…</Button>
      {p.tagsButton}
      <Button variant="ghost" size="sm" onClick={p.onEdit}><Pencil />Edit field…</Button>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <Button variant="ghost" size="icon-sm" onClick={p.onClear} title="Clear selection (Esc)"><X /></Button>
    </div>
  )
}
