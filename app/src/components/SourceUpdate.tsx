import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, FileSpreadsheet, Loader2, Upload } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  diffSources, findConflicts, lostChanges, remapState,
  type Conflict, type ReportItem, type UpdateReport,
} from '@/lib/sourceUpdate'
import type { CurationState, Source } from '@/lib/types'
import { cn, titleCase } from '@/lib/utils'

/* ---------- server calls ---------- */

async function errorOf(r: Response) {
  try { return ((await r.json()) as { error?: string }).error ?? `HTTP ${r.status}` } catch { return `HTTP ${r.status}` }
}

/** Send the .xlsx to the server and get the table read from it. Nothing is saved yet. */
export async function previewSource(file: File): Promise<Source> {
  const r = await fetch('/api/source/preview', {
    method: 'POST',
    headers: { 'X-File-Name': encodeURIComponent(file.name) },
    body: file,
  })
  if (!r.ok) throw new Error(await errorOf(r))
  return r.json()
}

/** Make the previewed file the current source. Returns the name it got in data/raw. */
export async function applySourceOnServer(sha256: string, report: UpdateReport | null): Promise<string> {
  const r = await fetch('/api/source/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sha256, report }),
  })
  if (!r.ok) throw new Error(await errorOf(r))
  return ((await r.json()) as { file: string }).file
}

/* ---------- file picker ---------- */

export function XlsxDrop({ busy, onFile, children }: { busy: boolean; onFile: (f: File) => void; children?: ReactNode }) {
  const ref = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}
      className={cn('grid place-items-center gap-3 rounded-xl bg-muted/50 px-6 py-10 text-center transition-colors', over && 'bg-muted')}
    >
      {busy ? <Loader2 className="size-6 animate-spin text-muted-foreground" /> : <FileSpreadsheet className="size-6 text-muted-foreground" />}
      <div className="grid gap-1">
        <div className="text-sm font-medium">{busy ? 'Reading the file…' : 'Drop the AIO command list .xlsx here'}</div>
        {children && <div className="text-xs text-muted-foreground">{children}</div>}
      </div>
      <Button variant="secondary" disabled={busy} onClick={() => ref.current?.click()}><Upload />Choose file…</Button>
      <input ref={ref} type="file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
    </div>
  )
}

/* ---------- first run: no source table yet ---------- */

export function FirstRun({ onLoaded }: { onLoaded: (src: Source) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const onFile = async (f: File) => {
    setBusy(true); setError(null)
    try {
      const src = await previewSource(f)
      const stored = await applySourceOnServer(src.meta.sha256, null)
      onLoaded({ ...src, meta: { ...src.meta, file: stored } })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  return (
    <div className="grid min-h-svh place-items-center bg-sidebar p-6">
      <div className="grid w-full max-w-lg gap-5 rounded-2xl bg-background p-8 shadow-sm">
        <div className="grid gap-1">
          <h1 className="text-lg font-semibold">AGIS item curator</h1>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Upload the source table: the AIO command list .xlsx.</li>
            <li>Import your changes file (Data → Import changes) to get your groups, hidden items,
              duplicates, stores and tags back.</li>
          </ol>
        </div>
        <XlsxDrop busy={busy} onFile={onFile}>It is copied to data/raw. Commit it with data/current.json to use it on your other computers.</XlsxDrop>
        {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      </div>
    </div>
  )
}

/* ---------- update dialog ---------- */

type Choice = 'mine' | 'source'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  current: Source // loaded source, without the edits applied
  state: CurationState
  /** Called after the server switched to the new file. */
  onApplied: (src: Source, next: CurationState, report: UpdateReport) => void
  /** Show a saved report instead of the upload (Data → Last source update). */
  view?: UpdateReport | null
  onShow?: (what: 'added' | 'updated') => void
}

/**
 * Upload a new version of the source table, see what changed (added, removed, changed, moved items,
 * changes that will be lost, edits that clash with new source values) and apply it.
 */
export function SourceUpdateDialog(p: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [next, setNext] = useState<Source | null>(null)
  const [choices, setChoices] = useState<Record<string, Choice>>({})

  const reset = () => { setNext(null); setError(null); setChoices({}); setBusy(false) }
  const close = () => { p.onOpenChange(false); reset() }

  const { current, state } = p
  const diff = useMemo(() => (next ? diffSources(current, next) : null), [next, current])
  const conflicts = useMemo(
    () => (diff && next ? findConflicts(state, current, next, diff.resolve) : []),
    [diff, next, state, current],
  )
  const lost = useMemo(() => (diff ? lostChanges(state, diff.resolve) : null), [diff, state])
  const report = p.view ?? diff?.report ?? null
  const same = !!next && next.meta.sha256 === p.current.meta.sha256

  const onFile = async (f: File) => {
    setBusy(true); setError(null)
    try { setNext(await previewSource(f)) } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }

  const apply = async () => {
    if (!next || !diff) return
    setBusy(true)
    try {
      const stored = await applySourceOnServer(next.meta.sha256, diff.report)
      const src = { ...next, meta: { ...next.meta, file: stored } }
      const st = remapState(p.state, diff.resolve)
      for (const c of conflicts) {
        if ((choices[cKey(c)] ?? 'mine') === 'source') {
          delete st.edits[c.newId]?.[c.column]
          if (st.edits[c.newId] && !Object.keys(st.edits[c.newId]).length) delete st.edits[c.newId]
        }
      }
      // edits equal to the new source value are not edits any more
      const byId = new Map(src.sheets.flatMap((sh) => sh.items.map((it) => [it.id, it] as const)))
      for (const [id, cols] of Object.entries(st.edits)) {
        for (const [col, v] of Object.entries(cols)) if ((byId.get(id)?.cells[col] ?? '') === v) delete cols[col]
        if (!Object.keys(cols).length) delete st.edits[id]
      }
      const rep = { ...diff.report, to: { ...diff.report.to, file: stored } }
      p.onApplied(src, st, rep)
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <Dialog open={p.open} onOpenChange={(o) => { if (!o) close() }}>
      <DialogContent className="flex max-h-[min(860px,calc(100vh-2rem))] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{p.view ? 'Last source update' : 'Update source table'}</DialogTitle>
          <DialogDescription>
            {report?.from
              ? <span className="inline-flex flex-wrap items-center gap-1.5">{report.from.file}<ArrowRight className="size-3.5" />{report.to.file}
                {p.view && <> · {new Date(report.appliedAt).toLocaleString('en-GB')}</>}</span>
              : <>Current: {p.current.meta.file}. Upload a new version: your changes move to it by TweakDB ID.</>}
          </DialogDescription>
        </DialogHeader>

        {!report && <XlsxDrop busy={busy} onFile={onFile}>The file is added to data/raw; the current one stays there.</XlsxDrop>}
        {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

        {same && <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">This file is the version already in use. Nothing to update.</p>}

        {report && !same && (
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Count label="Added" n={report.counts.added} tone="text-emerald-600 dark:text-emerald-400" />
              <Count label="Removed" n={report.counts.removed} tone="text-destructive" />
              <Count label="Changed" n={report.counts.updated} tone="text-amber-600 dark:text-amber-400" />
              <Count label="Moved to another sheet" n={report.counts.moved} tone="text-sky-600 dark:text-sky-400" />
            </div>

            {lost && !p.view && (
              <p className={cn('rounded-lg px-3 py-2 text-sm', lost.items.length ? 'bg-destructive/10' : 'bg-muted/60')}>
                {lost.items.length
                  ? <>Your changes on {plural(lost.items.length, 'removed item')} will be dropped: {lostText(lost)}. Export your changes first to keep a copy.</>
                  : <>All your changes carry over to the new version.</>}
                {conflicts.length > 0 && <> {plural(conflicts.length, 'edited field')} also changed in the source: choose on the Conflicts tab.</>}
              </p>
            )}

            <Tabs defaultValue={conflicts.length ? 'conflicts' : 'added'} className="min-h-0 flex-1">
              <TabsList>
                {conflicts.length > 0 && <TabsTrigger value="conflicts">Conflicts <Num n={conflicts.length} /></TabsTrigger>}
                <TabsTrigger value="added">Added <Num n={report.counts.added} /></TabsTrigger>
                <TabsTrigger value="removed">Removed <Num n={report.counts.removed} /></TabsTrigger>
                <TabsTrigger value="updated">Changed <Num n={report.counts.updated} /></TabsTrigger>
                <TabsTrigger value="moved">Moved <Num n={report.counts.moved} /></TabsTrigger>
              </TabsList>
              {conflicts.length > 0 && (
                <TabsContent value="conflicts" className="min-h-0 overflow-auto">
                  <ConflictList items={conflicts} choices={choices} onChange={setChoices} />
                </TabsContent>
              )}
              <TabsContent value="added" className="min-h-0 overflow-auto"><ItemList items={report.added} /></TabsContent>
              <TabsContent value="removed" className="min-h-0 overflow-auto">
                <ItemList items={report.removed} mark={lost ? new Set(lost.items) : undefined} />
              </TabsContent>
              <TabsContent value="updated" className="min-h-0 overflow-auto"><ItemList items={report.updated} changes /></TabsContent>
              <TabsContent value="moved" className="min-h-0 overflow-auto"><ItemList items={report.moved} /></TabsContent>
            </Tabs>
          </div>
        )}

        <DialogFooter>
          {p.view ? (
            <>
              <Button variant="secondary" disabled={!report?.counts.added} onClick={() => { p.onShow?.('added'); close() }}>Show added in the table</Button>
              <Button variant="secondary" disabled={!report?.counts.updated} onClick={() => { p.onShow?.('updated'); close() }}>Show changed in the table</Button>
              <Button onClick={close}>Close</Button>
            </>
          ) : (
            <>
              {next && <Button variant="ghost" className="mr-auto" disabled={busy} onClick={reset}>Choose another file</Button>}
              <Button variant="secondary" onClick={close}>Cancel</Button>
              <Button disabled={!diff || same || busy} onClick={apply}>
                {busy && next && <Loader2 className="animate-spin" />}Apply update
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const cKey = (c: Conflict) => `${c.newId}|${c.column}`
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

function lostText(l: ReturnType<typeof lostChanges>) {
  return ([
    [l.hidden, 'hidden'], [l.groups, 'group members'], [l.duplicates, 'duplicate marks'],
    [l.edits, 'edited items'], [l.stores, 'store assignments'], [l.tags, 'tagged items'],
  ] as const).filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join(', ')
}

function Count({ label, n, tone }: { label: string; n: number; tone: string }) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2.5">
      <div className={cn('text-xl font-semibold tabular-nums', n ? tone : 'text-muted-foreground')}>{n}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}

const Num = ({ n }: { n: number }) => <span className="font-mono text-xs text-muted-foreground tabular-nums">{n}</span>

const LIMIT = 300

function ItemList({ items, changes, mark }: { items: ReportItem[]; changes?: boolean; mark?: Set<string> }) {
  if (!items.length) return <p className="py-8 text-center text-sm text-muted-foreground">Nothing here.</p>
  const shown = mark ? [...items].sort((a, b) => Number(mark.has(b.id)) - Number(mark.has(a.id))) : items
  return (
    <div className="grid">
      {shown.slice(0, LIMIT).map((e) => (
        <div key={e.key} className="grid gap-1 border-b border-border/60 py-2 text-sm last:border-0">
          <div className="flex min-w-0 items-center gap-2">
            <Badge variant="secondary" className="shrink-0 font-normal">
              {e.fromSheet ? <>{titleCase(e.fromSheet)} <ArrowRight className="size-3" /> </> : null}{titleCase(e.sheet)}
            </Badge>
            <span className="truncate font-medium">{e.name}</span>
            {e.tweakId && <span className="truncate font-mono text-xs text-muted-foreground">{e.tweakId}</span>}
            {mark?.has(e.id) && <Badge variant="destructive" className="ml-auto shrink-0">has your changes</Badge>}
          </div>
          {changes && e.changes && (
            <div className="grid gap-0.5 pl-1 text-xs">
              {Object.entries(e.changes).map(([col, [a, b]]) => (
                <div key={col} className="flex min-w-0 gap-2">
                  <span className="w-28 shrink-0 truncate text-muted-foreground">{titleCase(col)}</span>
                  <span className="truncate text-muted-foreground line-through">{a || '(empty)'}</span>
                  <ArrowRight className="size-3 shrink-0 self-center text-muted-foreground" />
                  <span className="truncate">{b || '(empty)'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
      {items.length > LIMIT && (
        <p className="py-3 text-center text-xs text-muted-foreground">
          and {items.length - LIMIT} more. After the update, Advanced → Last source update filters them in the table.
        </p>
      )}
    </div>
  )
}

function ConflictList({ items, choices, onChange }: {
  items: Conflict[]; choices: Record<string, Choice>; onChange: (c: Record<string, Choice>) => void
}) {
  const all = (v: Choice) => onChange(Object.fromEntries(items.map((c) => [cKey(c), v])))
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="mr-auto">You edited these fields, and the new source changed them too.</span>
        <Button variant="ghost" size="sm" onClick={() => all('mine')}>Keep all mine</Button>
        <Button variant="ghost" size="sm" onClick={() => all('source')}>Use all new</Button>
      </div>
      {items.map((c) => (
        <div key={cKey(c)} className="flex items-center gap-3 rounded-lg bg-muted/40 px-3 py-2 text-sm">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <div className="truncate"><span className="font-medium">{c.name}</span> · <span className="text-muted-foreground">{titleCase(c.column)}</span></div>
            <div className="grid grid-cols-[auto_1fr] gap-x-2 text-xs">
              <span className="text-muted-foreground">Yours</span><span className="truncate">{c.mine || '(empty)'}</span>
              <span className="text-muted-foreground">Source</span>
              <span className="truncate"><span className="text-muted-foreground line-through">{c.was || '(empty)'}</span> → {c.now || '(empty)'}</span>
            </div>
          </div>
          <ToggleGroup value={[choices[cKey(c)] ?? 'mine']} onValueChange={(v) => { if (v[0]) onChange({ ...choices, [cKey(c)]: v[0] as Choice }) }}
            variant="outline" size="sm" spacing={0}>
            <ToggleGroupItem value="mine">Keep mine</ToggleGroupItem>
            <ToggleGroupItem value="source">Use new</ToggleGroupItem>
          </ToggleGroup>
        </div>
      ))}
    </div>
  )
}
