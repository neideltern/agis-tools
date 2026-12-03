import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Item } from '@/lib/types'
import { cn } from '@/lib/utils'

export interface DialogItem {
  item: Item
  name: string
  meta: string[]
  note?: string
}

/* ---------- name a group (new, merge or rename) ---------- */

interface NameDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  defaultName: string
  items?: DialogItem[]
  submitLabel: string
  onSubmit: (name: string) => void
}

export function GroupNameDialog(p: NameDialogProps) {
  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {/* key resets the input each time the dialog opens */}
        {p.open && <GroupNameForm key={p.defaultName + p.title} {...p} />}
      </DialogContent>
    </Dialog>
  )
}

function GroupNameForm(p: NameDialogProps) {
  const [name, setName] = useState(p.defaultName)
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        p.onSubmit(name.trim() || p.defaultName)
        p.onOpenChange(false)
      }}
    >
      <DialogHeader>
        <DialogTitle>{p.title}</DialogTitle>
        {p.description && <DialogDescription>{p.description}</DialogDescription>}
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="group-name">Group name</Label>
        <Input id="group-name" value={name} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
      </div>
      {p.items && (
        <div className="max-h-[40vh] overflow-auto rounded-lg border text-xs">
          {p.items.map((d) => (
            <div key={d.item.id} className="flex gap-2 border-b px-3 py-1.5 last:border-b-0">
              <span className="font-medium">{d.name}</span>
              <span className="text-muted-foreground">{d.meta.join(' · ')}</span>
              <span className="ml-auto truncate font-mono text-muted-foreground">{d.item.tweakId}</span>
            </div>
          ))}
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => p.onOpenChange(false)}>Cancel</Button>
        <Button type="submit">{p.submitLabel}</Button>
      </DialogFooter>
    </form>
  )
}

/* ---------- pick the main item, the rest become duplicates ---------- */

interface DupDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: DialogItem[]
  defaultMain: string
  onSubmit: (mainId: string) => void
}

export function DuplicateDialog(p: DupDialogProps) {
  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {p.open && <DuplicateForm key={p.defaultMain} {...p} />}
      </DialogContent>
    </Dialog>
  )
}

function DuplicateForm(p: DupDialogProps) {
  const [main, setMain] = useState(p.defaultMain)
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        p.onSubmit(main)
        p.onOpenChange(false)
      }}
    >
      <DialogHeader>
        <DialogTitle>Mark duplicates ({p.items.length})</DialogTitle>
        <DialogDescription>
          Pick the main item. The others become its duplicates and leave the main list.
          To see them, turn on "Show duplicates" or click the "main" badge.
        </DialogDescription>
      </DialogHeader>
      <RadioGroup value={main} onValueChange={(v) => setMain(String(v))} className="max-h-[50vh] gap-0 overflow-auto rounded-lg border">
        {p.items.map((d) => (
          <label
            key={d.item.id}
            className={cn(
              'flex cursor-pointer items-start gap-3 border-b px-3 py-2 last:border-b-0',
              main === d.item.id && 'bg-muted',
            )}
          >
            <RadioGroupItem value={d.item.id} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{d.name}</span>
              <span className="block truncate font-mono text-xs text-muted-foreground">{d.item.tweakId || d.item.ids.join(' ')}</span>
            </span>
            <span className="text-right text-xs text-muted-foreground">
              {d.meta.map((m) => <span key={m} className="block">{m}</span>)}
              {d.note && <span className="block text-destructive">{d.note}</span>}
            </span>
          </label>
        ))}
      </RadioGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => p.onOpenChange(false)}>Cancel</Button>
        <Button type="submit">Mark</Button>
      </DialogFooter>
    </form>
  )
}

/* ---------- set one field on many items ---------- */

interface BulkEditProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  count: number
  columns: string[]
  column?: string // column picked in the Edit menu
  valuesOf: (column: string) => string[] // current values in the sheet, for suggestions
  onSubmit: (column: string, value: string | null) => void // null: back to the source value
}

export function BulkEditDialog(p: BulkEditProps) {
  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {p.open && <BulkEditForm {...p} />}
      </DialogContent>
    </Dialog>
  )
}

function BulkEditForm(p: BulkEditProps) {
  const [column, setColumn] = useState(p.column ?? p.columns.find((c) => /TIER/.test(c)) ?? p.columns[0])
  const [value, setValue] = useState('')
  const items = p.columns.map((c) => ({ value: c, label: c }))
  const close = () => p.onOpenChange(false)
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => { e.preventDefault(); p.onSubmit(column, value); close() }}
    >
      <DialogHeader>
        <DialogTitle>Edit field ({p.count} items)</DialogTitle>
        <DialogDescription>
          Sets one column to the same value on all selected items. TweakDB ID and COMMAND cannot be edited.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label>Column</Label>
        <Select value={column} items={items} onValueChange={(v) => setColumn(String(v))}>
          <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{items.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="bulk-value">New value</Label>
        <Input id="bulk-value" list="bulk-values" autoFocus key={column} value={value} onChange={(e) => setValue(e.target.value)} />
        <datalist id="bulk-values">{p.valuesOf(column).map((v) => <option key={v} value={v} />)}</datalist>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" className="mr-auto" onClick={() => { p.onSubmit(column, null); close() }}>
          Reset {column} to source
        </Button>
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <Button type="submit">Apply</Button>
      </DialogFooter>
    </form>
  )
}
