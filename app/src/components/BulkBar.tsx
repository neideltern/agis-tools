import { ChevronDown, CopyX, Copy, EyeOff, Eye, Group, Pencil, Store, Tags, Ungroup, X, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn, titleCase } from '@/lib/utils'

export interface BulkFlags {
  count: number
  total: number // with the group members and duplicates out of view that a store action also takes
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
  columns: string[] // editable columns of the sheet
  onEditColumn: (column: string) => void
  onStore: () => void
  onTags: () => void
  onClear: () => void
}

/**
 * Floating bar: does not shift the table when the selection changes.
 * One row: labels of the undo-type actions hide on narrow screens (the icon and tooltip stay).
 */
export function BulkBar(p: Props) {
  useBulkKeys(p)
  if (!p.count) return null
  return (
    <div className="absolute bottom-14 left-1/2 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-0.5 rounded-xl bg-popover p-1.5 whitespace-nowrap text-popover-foreground shadow-[0_8px_30px_rgb(0_0_0/0.18)] dark:bg-[oklch(0.29_0.006_270)] dark:shadow-[0_8px_30px_rgb(0_0_0/0.6)]">
      <span className="pl-2 text-sm font-semibold tabular-nums"
        title={`${p.count} selected on screen; ${p.total} with the group members and duplicates out of view (a store action takes them too)`}>
        {p.count} <span className="font-normal text-muted-foreground">({p.total})</span> selected
      </span>
      <Button variant="ghost" size="icon-sm" onClick={p.onClear} title="Clear selection (Esc)" aria-label="Clear selection"><X /></Button>
      <Sep />
      <Action icon={EyeOff} label="Hide" disabled={!p.canHide} onClick={p.onHide} />
      <Action icon={Eye} label="Restore" secondary disabled={!p.canUnhide} onClick={p.onUnhide} />
      <Sep />
      <Action icon={Group} label="Group" shortcut="G" disabled={!p.canGroup} onClick={p.onGroup} />
      <Action icon={Ungroup} label="Leave group" secondary disabled={!p.canUngroup} onClick={p.onUngroup} />
      <Sep />
      <Action icon={Copy} label="Duplicates…" shortcut="D" disabled={!p.canDup} onClick={p.onDup} />
      <Action icon={CopyX} label="Not a duplicate" secondary disabled={!p.canUndup} onClick={p.onUndup} />
      <Sep />
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="secondary" size="sm" />}>
          <Pencil />Edit…<ChevronDown className="opacity-60" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" className="max-h-[60vh] w-56">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={p.onStore}><Store />Store…<DropdownMenuShortcut>S</DropdownMenuShortcut></DropdownMenuItem>
            <DropdownMenuItem onClick={p.onTags}><Tags />Custom tags…</DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Field</DropdownMenuLabel>
            {p.columns.map((c) => (
              <DropdownMenuItem key={c} onClick={() => p.onEditColumn(c)}>{titleCase(c)}…</DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function Sep() {
  return <span aria-hidden className="w-2 shrink-0" />
}

/**
 * G: Group, D: Duplicates…, S: Store…, with items selected. By key position (e.code), so they work in any
 * keyboard layout. Not while typing, with a modifier, or while a dialog or menu is open.
 */
function useBulkKeys(p: Props) {
  const { count, canGroup, canDup, onGroup, onDup, onStore } = p
  useEffect(() => {
    if (!count) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
        || (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'checkbox'))) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return
      const run = e.code === 'KeyG' ? canGroup && onGroup : e.code === 'KeyD' ? canDup && onDup : e.code === 'KeyS' ? onStore : null
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [count, canGroup, canDup, onGroup, onDup, onStore])
}

function Action({ icon: Icon, label, shortcut, secondary, disabled, onClick }: {
  icon: LucideIcon
  label: string
  shortcut?: string
  secondary?: boolean // label shown on wide screens only
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <Button variant="ghost" size="sm" disabled={disabled} onClick={onClick} title={shortcut ? `${label} (${shortcut})` : label}
      aria-label={label} aria-keyshortcuts={shortcut} className={cn(secondary ? 'max-xl:px-2' : 'max-md:px-2')}>
      <Icon />
      <span className={cn(secondary ? 'max-xl:hidden' : 'max-md:hidden')}>{label}</span>
      {shortcut && <Kbd className="-mr-0.5 max-lg:hidden">{shortcut}</Kbd>}
    </Button>
  )
}
