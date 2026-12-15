import { useState } from 'react'
import { ChevronDown, Database, FileClock, FileJson, FileSpreadsheet, RefreshCw, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { countChanges, downloadBlob, stamp } from '@/lib/storage'
import { EMPTY_STATE, type CurationState, type Source } from '@/lib/types'

const n = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`
const summary = (c: ReturnType<typeof countChanges>) =>
  `${c.hidden} hidden · ${n(c.groups, 'group')} · ${n(c.duplicates, 'duplicate')} · ${n(c.edits, 'edited item')} · `
  + `${n(c.stores, 'store')} (${n(c.assigned, 'item')} assigned) · ${n(c.tags, 'tag')} (${n(c.tagged, 'item')} tagged)`

interface Props {
  source: Source
  state: CurationState
  onReplace: (st: CurationState) => void
  onUpdateSource: () => void
  onViewUpdate: (() => void) | null // null: no update report for the loaded source
}

/** Export the modified table, update the source table, reset. */
export function DataMenu({ source, state, onReplace, onUpdateSource, onViewUpdate }: Props) {
  const [confirmReset, setConfirmReset] = useState(false)
  const c = countChanges(state)

  const exportTable = async (fmt: 'xlsx' | 'json') => {
    try {
      const r = await fetch(`/api/export.${fmt}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      downloadBlob(await r.blob(), `agis-modified-${stamp()}.${fmt}`)
    } catch (e) {
      toast.error(`Export failed: ${e}`)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" className="text-muted-foreground" />}>
          <Database />Data<ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Modified table</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => exportTable('xlsx')}><FileSpreadsheet />Download .xlsx</DropdownMenuItem>
            <DropdownMenuItem onClick={() => exportTable('json')}><FileJson />Download .json</DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Source table · {source.meta.file}</DropdownMenuLabel>
            <DropdownMenuItem onClick={onUpdateSource}><RefreshCw />Update source table…</DropdownMenuItem>
            <DropdownMenuItem disabled={!onViewUpdate} onClick={() => onViewUpdate?.()}><FileClock />Last source update…</DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setConfirmReset(true)}><RotateCcw />Reset all changes…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={confirmReset} onOpenChange={setConfirmReset}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset all changes?</DialogTitle>
            <DialogDescription>
              This clears all changes: {summary(c)}.
              You can undo it until you reload the page. The database keeps the last 30 saves (python db.py restore).
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmReset(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { onReplace(EMPTY_STATE); setConfirmReset(false) }}>Reset</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
