import { useRef, useState } from 'react'
import { ChevronDown, Database, FileClock, FileDown, FileJson, FileSpreadsheet, FileUp, RefreshCw, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  buildTransfer, countChanges, downloadBlob, mergeStates, planImport, stamp, type ImportPlan,
} from '@/lib/storage'
import { EMPTY_STATE, type CurationState, type Source } from '@/lib/types'

const n = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`
const summary = (c: ReturnType<typeof countChanges>) =>
  `${c.hidden} hidden · ${n(c.groups, 'group')} · ${n(c.duplicates, 'duplicate')} · ${n(c.edits, 'edited item')} · `
  + `${n(c.stores, 'store')} (${n(c.assigned, 'item')} assigned) · ${n(c.tags, 'tag')} (${n(c.tagged, 'item')} tagged)`

interface Props {
  source: Source
  state: CurationState
  tweakIdOf: (id: string) => string
  onReplace: (st: CurationState) => void
  onUpdateSource: () => void
  onViewUpdate: (() => void) | null // null: no update report for the loaded source
}

/** Move changes between instances, export the modified table, reset. */
export function DataMenu({ source, state, tweakIdOf, onReplace, onUpdateSource, onViewUpdate }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const c = countChanges(state)

  const exportChanges = () => {
    const file = buildTransfer(state, source, tweakIdOf)
    downloadBlob(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }), `agis-changes-${stamp()}.json`)
  }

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

  const onFile = async (f: File | undefined) => {
    if (!f) return
    try {
      setPlan(planImport(JSON.parse(await f.text()), source))
    } catch (e) {
      toast.error(`Cannot import ${f.name}: ${e instanceof Error ? e.message : e}`)
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const apply = (mode: 'replace' | 'merge') => {
    if (!plan) return
    onReplace(mode === 'replace' ? plan.state : mergeStates(state, plan.state))
    toast.success(`Changes imported (${mode})`)
    setPlan(null)
  }

  const pc = plan ? countChanges(plan.state) : null

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" className="text-muted-foreground" />}>
          <Database />Data<ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Changes (saved in this browser)</DropdownMenuLabel>
            <DropdownMenuItem onClick={exportChanges}><FileDown />Export changes…</DropdownMenuItem>
            <DropdownMenuItem onClick={() => fileRef.current?.click()}><FileUp />Import changes…</DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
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
      <input id="agis-import-changes" ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => onFile(e.target.files?.[0])} />

      <Dialog open={!!plan} onOpenChange={(o) => { if (!o) setPlan(null) }}>
        <DialogContent className="sm:max-w-lg">
          {plan && pc && (
            <>
              <DialogHeader>
                <DialogTitle>Import changes</DialogTitle>
                <DialogDescription>
                  Exported {new Date(plan.file.exportedAt).toLocaleString('en-GB')} from {plan.file.source.file}.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-2 text-sm">
                {!plan.sameSource && (
                  <p className="rounded-md bg-amber-500/10 p-2 text-xs">
                    The file was made from a different version of the source table. Items were matched by TweakDB ID.
                  </p>
                )}
                <Stat label="In the file" value={summary(pc)} />
                <Stat label="Item ids kept" value={plan.kept} />
                <Stat label="Item ids re-mapped" value={plan.remapped} />
                <Stat label="Items not found" value={plan.lost.length} warn={plan.lost.length > 0} />
                {plan.lost.length > 0 && (
                  <div className="max-h-28 overflow-auto rounded-md bg-muted/50 p-2 font-mono text-xs text-muted-foreground">
                    {plan.lost.map((id) => <div key={id}>{id} {plan.file.refs[id] && `(${plan.file.refs[id]})`}</div>)}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Replace: your current changes ({summary(c)}) are replaced.
                  Merge: the file is added on top. You can undo both.
                </p>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPlan(null)}>Cancel</Button>
                <Button variant="outline" onClick={() => apply('merge')}>Merge</Button>
                <Button onClick={() => apply('replace')}>Replace</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={confirmReset} onOpenChange={setConfirmReset}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset all changes?</DialogTitle>
            <DialogDescription>
              This clears all changes in this browser: {summary(c)}.
              You can undo it until you reload the page. Export your changes first to keep a copy.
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

function Stat({ label, value, warn }: { label: string; value: string | number; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className={warn ? 'font-medium text-destructive tabular-nums' : 'font-medium tabular-nums'}>{value}</span>
    </div>
  )
}
