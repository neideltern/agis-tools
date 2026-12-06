import { Eye } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { UiPrefs } from '@/lib/types'

/** Which items the table shows (all sheets): hidden (or only them), duplicates, iconic, items already in a store. */
export function DisplayMenu({ prefs, setPrefs, storePaused }: {
  prefs: UiPrefs
  setPrefs: (p: Partial<UiPrefs>) => void
  storePaused: boolean // "Hide items in a store" is on but not applied (Store filter set)
}) {
  const n = (prefs.showHidden || prefs.onlyHidden ? 1 : 0) + (prefs.showDups ? 1 : 0) + ((prefs.iconic ?? 'all') !== 'all' ? 1 : 0)
    + (prefs.hideStored ? 1 : 0) + (prefs.hideGroups ? 1 : 0)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" className="text-muted-foreground" />}>
        <Eye />Display
        {n > 0 && <Badge variant="secondary" className="rounded-sm px-1 font-normal tabular-nums">{n}</Badge>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Show</DropdownMenuLabel>
          <DropdownMenuCheckboxItem closeOnClick={false} checked={!!prefs.showHidden || !!prefs.onlyHidden} disabled={!!prefs.onlyHidden}
            onCheckedChange={(on) => setPrefs({ showHidden: !!on })}>Hidden items</DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem closeOnClick={false} checked={!!prefs.onlyHidden}
            onCheckedChange={(on) => setPrefs({ onlyHidden: !!on })}>Only hidden items</DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem closeOnClick={false} checked={!!prefs.showDups}
            onCheckedChange={(on) => setPrefs({ showDups: !!on })}>Duplicates</DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem closeOnClick={false} checked={!!prefs.hideStored}
            onCheckedChange={(on) => setPrefs({ hideStored: !!on })}>
            <span className="grid">
              Hide items in a store
              {storePaused && <span className="text-xs text-muted-foreground">Off while the Store filter is set</span>}
            </span>
          </DropdownMenuCheckboxItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Layout</DropdownMenuLabel>
          <DropdownMenuCheckboxItem closeOnClick={false} checked={!!prefs.hideGroups}
            onCheckedChange={(on) => setPrefs({ hideGroups: !!on })}>Hide grouping</DropdownMenuCheckboxItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Iconic items</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={prefs.iconic ?? 'all'} onValueChange={(v) => setPrefs({ iconic: v as UiPrefs['iconic'] })}>
            <DropdownMenuRadioItem closeOnClick={false} value="all">Show all</DropdownMenuRadioItem>
            <DropdownMenuRadioItem closeOnClick={false} value="hide">Hide iconic</DropdownMenuRadioItem>
            <DropdownMenuRadioItem closeOnClick={false} value="only">Only iconic</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
