import { ChevronDown, CopyX, Copy, EyeOff, Eye, Group, Pencil, Store, Tags, Ungroup, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn, titleCase } from '@/lib/utils'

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
  if (!p.count) return null
  return (
    <div className="absolute bottom-14 left-1/2 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-0.5 rounded-xl bg-popover p-1.5 whitespace-nowrap text-popover-foreground shadow-[0_8px_30px_rgb(0_0_0/0.18)] dark:bg-[oklch(0.29_0.006_270)] dark:shadow-[0_8px_30px_rgb(0_0_0/0.6)]">
      <span className="pl-2 text-sm font-semibold tabular-nums">{p.count} selected</span>
      <Button variant="ghost" size="icon-sm" onClick={p.onClear} title="Clear selection (Esc)" aria-label="Clear selection"><X /></Button>
      <Sep />
      <Action icon={EyeOff} label="Hide" disabled={!p.canHide} onClick={p.onHide} />
      <Action icon={Eye} label="Restore" secondary disabled={!p.canUnhide} onClick={p.onUnhide} />
      <Sep />
      <Action icon={Group} label="Group…" disabled={!p.canGroup} onClick={p.onGroup} />
      <Action icon={Ungroup} label="Leave group" secondary disabled={!p.canUngroup} onClick={p.onUngroup} />
      <Sep />
      <Action icon={Copy} label="Duplicates…" disabled={!p.canDup} onClick={p.onDup} />
      <Action icon={CopyX} label="Not a duplicate" secondary disabled={!p.canUndup} onClick={p.onUndup} />
      <Sep />
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="secondary" size="sm" />}>
          <Pencil />Edit…<ChevronDown className="opacity-60" />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" className="max-h-[60vh] w-56">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={p.onStore}><Store />Store…</DropdownMenuItem>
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

function Action({ icon: Icon, label, secondary, disabled, onClick }: {
  icon: LucideIcon
  label: string
  secondary?: boolean // label shown on wide screens only
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <Button variant="ghost" size="sm" disabled={disabled} onClick={onClick} title={label} aria-label={label}
      className={cn(secondary ? 'max-xl:px-2' : 'max-md:px-2')}>
      <Icon />
      <span className={cn(secondary ? 'max-xl:hidden' : 'max-md:hidden')}>{label}</span>
    </Button>
  )
}
