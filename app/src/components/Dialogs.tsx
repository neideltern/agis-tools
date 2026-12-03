import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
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
