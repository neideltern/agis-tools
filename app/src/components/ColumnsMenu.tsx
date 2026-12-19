import { Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Sheet, UiPrefs } from '@/lib/types'
import { titleCase } from '@/lib/utils'
import { allColumnsFor, canHideColumn, isColumnShown } from '@/lib/view'

/** Show or hide table columns, reset widths. Kept per sheet. */
export function ColumnsMenu({ sheet, prefs, setPrefs }: {
  sheet: Sheet
  prefs: UiPrefs
  setPrefs: (fn: (p: UiPrefs) => Partial<UiPrefs>) => void
}) {
  const cols = allColumnsFor(sheet, prefs)
  const shown = cols.filter((c) => isColumnShown(sheet, prefs, c.key)).length
  const set = (key: string, on: boolean) =>
    setPrefs((p) => ({ columns: { ...p.columns, [sheet.name]: { ...p.columns?.[sheet.name], [key]: on } } }))

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" className="text-muted-foreground" />}>
        <Settings2 />Columns
        <span className="text-xs text-muted-foreground tabular-nums">{shown}/{cols.length}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[70vh] w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Columns · {sheet.virtual ? 'Store' : titleCase(sheet.name)}</DropdownMenuLabel>
          {cols.map((c) => (
            <DropdownMenuCheckboxItem
              key={c.key}
              checked={isColumnShown(sheet, prefs, c.key)}
              disabled={!canHideColumn(c.key)}
              closeOnClick={false}
              onCheckedChange={(on) => set(c.key, !!on)}
            >
              {c.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => setPrefs((p) => ({ columns: { ...p.columns, [sheet.name]: {} } }))}>
          Default columns
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setPrefs((p) => ({ widths: { ...p.widths, [sheet.name]: {} } }))}>
          Reset column widths
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
