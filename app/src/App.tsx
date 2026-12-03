import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { LayoutList, Search, Store as StoreIcon, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { BulkBar } from '@/components/BulkBar'
import { ColumnsMenu } from '@/components/ColumnsMenu'
import { BulkTagsDialog, pickColor, type TagActions } from '@/components/Tags'
import { StoreAssignDialog, StoreDialog, storeOptions, StoresPage, type StoreDraft } from '@/components/Stores'
import { DataMenu } from '@/components/DataMenu'
import { BulkEditDialog, DuplicateDialog, GroupNameDialog, type DialogItem } from '@/components/Dialogs'
import { FilterChips, FiltersPanel } from '@/components/FiltersPanel'
import { ItemTable } from '@/components/ItemTable'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  commonName, editableColumns, nameOf, newGroupId, newStoreId, newTagId, storeCategories, useCuration, type SaveStatus,
} from '@/lib/curation'
import { usePrefs } from '@/lib/prefs'
import { cn } from '@/lib/utils'
import { EMPTY_FILTERS, type Filters, type Item, type Sheet, type UiPrefs } from '@/lib/types'
import { buildView, columnsFor, columnWidth, hideStoredActive, viewCounts } from '@/lib/view'

type DialogState =
  | { kind: 'group'; ids: string[]; involved: string[]; defaultName: string }
  | { kind: 'rename'; gid: string }
  | { kind: 'dup'; ids: string[]; defaultMain: string }
  | { kind: 'edit'; ids: string[]; column?: string }
  | { kind: 'tags'; ids: string[] }
  | { kind: 'store'; ids: string[] }
  | { kind: 'newStore'; ids: string[] } // create a store, then assign these items
  | null

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export default function App() {
  const cur = useCuration()
  const { source, state, index, mutate, undo } = cur
  const [prefs, setPrefs] = usePrefs()
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [expandedMains, setExpandedMains] = useState<Set<string>>(new Set())
  const [dialog, setDialog] = useState<DialogState>(null)
  const lastClicked = useRef<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const sheet: Sheet | undefined = source?.sheets.find((s) => s.name === prefs.sheet) ?? source?.sheets[0]
  const columns = useMemo(() => (sheet ? columnsFor(sheet, prefs) : []), [sheet, prefs])
  const view = useMemo(
    () => (sheet && index ? buildView(sheet, state, index, prefs, deferredQuery, expandedMains) : null),
    [sheet, state, index, prefs, deferredQuery, expandedMains],
  )
  // tab counters: what each sheet / category would show with the current search, filters and toggles
  const counts = useMemo(() => {
    const m = new Map<string, ReturnType<typeof viewCounts>>()
    if (source && index) for (const s of source.sheets) m.set(s.name, viewCounts(s, state, index, prefs, deferredQuery, expandedMains))
    return m
  }, [source, state, index, prefs, deferredQuery, expandedMains])
  const catItems = useMemo(() => {
    if (!sheet) return []
    const c = prefs.cat[sheet.name] ?? '*'
    return c === '*' ? sheet.items : sheet.items.filter((it) => it.category === c)
  }, [sheet, prefs.cat])

  const clearSel = useCallback(() => { setSelected(new Set()); lastClicked.current = null }, [])

  // keep the selection to items on screen: anything a filter, a toggle or a tab change hides is dropped,
  // so bulk actions never touch items the user cannot see (members of a collapsed group stay selectable)
  useEffect(() => {
    if (!view) return
    const onScreen = new Set(view.order)
    for (const r of view.rows) if (r.type === 'group' && r.collapsed) r.memberIds.forEach((id) => onScreen.add(id))
    setSelected((prev) => {
      if ([...prev].every((id) => onScreen.has(id))) return prev
      return new Set([...prev].filter((id) => onScreen.has(id)))
    })
    if (lastClicked.current && !onScreen.has(lastClicked.current)) lastClicked.current = null
  }, [view])

  /* ---------- selection ---------- */
  const onRowClick = useCallback((id: string, shift: boolean) => {
    // read before the update: the updater runs later, after lastClicked changes
    const last = lastClicked.current
    const order = view?.order ?? []
    setSelected((prev) => {
      const next = new Set(prev)
      if (shift && last && order.includes(last)) {
        const a = order.indexOf(last), b = order.indexOf(id)
        const on = !prev.has(id) || prev.has(last)
        for (const x of order.slice(Math.min(a, b), Math.max(a, b) + 1)) {
          if (on) next.add(x)
          else next.delete(x)
        }
      } else if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    lastClicked.current = id
  }, [view])

  const onSelectMany = useCallback((ids: string[], on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }, [])

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialog) return
      const el = document.activeElement as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && (el as HTMLInputElement).type !== 'checkbox'
      if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !typing) { e.preventDefault(); undo() }
      else if (e.key === 'Escape') { if (typing) el?.blur(); else clearSel() }
      else if (e.key === '/' && !typing) { e.preventDefault(); searchRef.current?.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, undo, clearSel])

  if (cur.error) return <div className="p-8 text-destructive">Cannot load data: {cur.error}. Is server.py running?</div>
  if (!source || !index || !sheet || !view) return <div className="p-8 text-muted-foreground">Loading…</div>

  const page = prefs.page ?? 'items'
  const stores = storeOptions(state.stores ?? {})

  const ids = [...selected]
  const filters = prefs.filters[sheet.name] ?? EMPTY_FILTERS
  const setFilters = (f: Filters) => setPrefs((p) => ({ filters: { ...p.filters, [sheet.name]: f } }))
  const notify = (msg: string) => toast(msg, { action: { label: 'Undo', onClick: undo } })
  const toDialogItems = (list: string[]): DialogItem[] => {
    const metaCols = sheet.columns.filter((c) => /TIER|TAG|NOTES|TYPE|SLOT/.test(c) && c !== sheet.categoryColumn).slice(0, 2)
    return list
      .map((id) => index.byId.get(id)!)
      .sort((a, b) => a.row - b.row)
      .map((it) => ({
        item: it,
        name: nameOf(it, sheet),
        meta: metaCols.map((c) => it.cells[c]).filter((v): v is string => !!v && v !== '-'),
        note: state.duplicates[it.id] ? 'already a duplicate' : undefined,
      }))
  }

  /* ---------- actions ---------- */
  const hide = (on: boolean) => {
    const n = ids.length
    mutate((d) => {
      for (const id of ids) {
        if (on) d.hidden[id] = 1
        else delete d.hidden[id]
      }
    })
    if (on && !prefs.showHidden) clearSel()
    notify(`${on ? 'Hidden' : 'Restored'}: ${plural(n, 'item')}`)
  }

  const openGroup = () => {
    const involved = [...new Set(ids.map((id) => index.memberOf.get(id)).filter((g): g is string => !!g))]
    const all = [...new Set([...involved.flatMap((g) => state.groups[g].members), ...ids])]
    const items = all.map((id) => index.byId.get(id)!).sort((a, b) => a.row - b.row)
    setDialog({
      kind: 'group', ids: items.map((it) => it.id), involved,
      defaultName: involved.length ? state.groups[involved[0]].name : commonName(items.map((it) => nameOf(it, sheet))),
    })
  }

  const ungroupSelected = () => {
    mutate((d) => {
      for (const id of ids) {
        const gid = index.memberOf.get(id)
        if (gid && d.groups[gid]) d.groups[gid].members = d.groups[gid].members.filter((m) => m !== id)
      }
    })
    notify('Items left their groups')
  }

  const openDup = () => {
    const items = ids.map((id) => index.byId.get(id)!).sort((a, b) => a.row - b.row)
    const def: Item = items.find((it) => index.dupsOf.has(it.id))
      ?? items.find((it) => !state.hidden[it.id] && !state.duplicates[it.id]) ?? items[0]
    setDialog({ kind: 'dup', ids: items.map((it) => it.id), defaultMain: def.id })
  }

  const undupSelected = () => {
    mutate((d) => {
      for (const id of ids) {
        delete d.duplicates[id]
        for (const x of index.dupsOf.get(id) ?? []) delete d.duplicates[x]
      }
    })
    notify('Duplicate marks removed')
  }

  /** Set (or reset with null) one column on items. Same as source value = no edit. */
  const editField = (targets: string[], column: string, value: string | null) => {
    mutate((d) => {
      for (const id of targets) {
        const e = { ...(d.edits[id] ?? {}) }
        if (value === null) delete e[column]
        else e[column] = value.trim()
        d.edits[id] = e
      }
    })
  }

  /** Put items in a store (null: take them out). One store per item. */
  const assignStore = (targets: string[], storeId: string | null) => {
    mutate((d) => {
      for (const id of targets) {
        if (storeId) d.storeOf[id] = storeId
        else delete d.storeOf[id]
      }
    })
    const name = storeId ? state.stores[storeId]?.name : null
    notify(name ? `${plural(targets.length, 'item')} → ${name}` : `${plural(targets.length, 'item')} removed from the store`)
  }

  const createStore = (draft: StoreDraft, assign: string[] = []) => {
    const sid = newStoreId()
    mutate((d) => {
      d.stores[sid] = { ...draft, createdAt: new Date().toISOString() }
      for (const id of assign) d.storeOf[id] = sid
    })
    notify(`Store "${draft.name}" created${assign.length ? ` with ${plural(assign.length, 'item')}` : ''}`)
  }

  /** Tag actions for a set of items (one row, or the selection). */
  const tagActions = (targets: string[]): TagActions => ({
    onToggle: (tid, on) => mutate((d) => {
      for (const id of targets) {
        const cur = d.tagsOf[id] ?? []
        d.tagsOf[id] = on ? [...cur, tid] : cur.filter((x) => x !== tid)
      }
    }),
    onCreate: (name) => {
      const tid = newTagId()
      mutate((d) => {
        d.tags[tid] = { name, color: pickColor(d.tags) }
        for (const id of targets) d.tagsOf[id] = [...(d.tagsOf[id] ?? []), tid]
      })
    },
    onUpdateTag: (tid, patch) => mutate((d) => { if (d.tags[tid]) Object.assign(d.tags[tid], patch) }),
    onDeleteTag: (tid) => {
      const name = state.tags?.[tid]?.name
      mutate((d) => { delete d.tags[tid] })
      notify(`Tag "${name}" deleted`)
    },
  })

  /**
   * Open the Items table with every item of the store in view: the Store filter replaces the other
   * filters of that sheet, and the search, category tab and iconic toggle are reset.
   * "Hide items in a store" is left as is: it does not apply while the Store filter is set.
   */
  const showStoreItems = (sid: string, sheetName: string) => {
    const name = sheetName || sheet.name
    setPrefs((p) => ({
      page: 'items',
      sheet: name,
      cat: { ...p.cat, [name]: '*' },
      iconic: 'all',
      filters: { ...p.filters, [name]: { ...EMPTY_FILTERS, store: sid } },
    }))
    setQuery('')
    clearSel()
    // items the Items table can still hide: hidden / duplicate items, and items on other sheets
    const ids = Object.entries(state.storeOf ?? {}).filter(([, s]) => s === sid).map(([id]) => id)
    const elsewhere = new Map<string, number>()
    let hiddenOrDup = 0
    for (const id of ids) {
      const sh = index.sheetOf.get(id)?.name
      if (sh && sh !== name) { elsewhere.set(sh, (elsewhere.get(sh) ?? 0) + 1); continue }
      if ((state.hidden[id] && !prefs.showHidden) || (state.duplicates[id] && !prefs.showDups)) hiddenOrDup++
    }
    const notes = [
      ...[...elsewhere].map(([sh, n]) => `${plural(n, 'item')} on ${sh}`),
      ...(hiddenOrDup ? [`${plural(hiddenOrDup, 'hidden or duplicate item')} not shown`] : []),
    ]
    if (notes.length) {
      toast(`Store "${state.stores[sid]?.name}": ${notes.join(' · ')}`, hiddenOrDup
        ? { action: { label: 'Show them', onClick: () => setPrefs({ showHidden: true, showDups: true }) } }
        : undefined)
    }
  }

  const toggleGroup = (gid: string) =>
    setPrefs((p) => {
      const expandedGroups = { ...p.expandedGroups }
      if (expandedGroups[gid]) delete expandedGroups[gid]
      else expandedGroups[gid] = 1
      return { expandedGroups }
    })

  const ungroupWhole = (gid: string) => {
    mutate((d) => { delete d.groups[gid] })
    notify('Group removed')
  }

  const toggleMain = (id: string) =>
    setExpandedMains((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const setSheet = (name: string) => { setPrefs({ sheet: name, sort: null }); clearSel() }
  const setCat = (c: string) => { setPrefs((p) => ({ cat: { ...p.cat, [sheet.name]: c } })); clearSel() }
  const onSort = (key: string) =>
    setPrefs((p) => ({ sort: p.sort?.key === key ? (p.sort.dir > 0 ? { key, dir: -1 } : null) : { key, dir: 1 } }))

  const sheetCount = counts.get(sheet.name) ?? { total: 0, byCat: new Map<string, number>() }
  const curCat = prefs.cat[sheet.name] ?? '*'

  return (
    <TooltipProvider>
      <div className="flex h-screen flex-col gap-3 bg-background p-4 pb-0 text-foreground">
        {/* header: sheets */}
        <header className="flex items-center gap-4">
          <div className="font-semibold tracking-wide whitespace-nowrap">
            AGIS <span className="font-normal text-muted-foreground">item curator</span>
          </div>
          <Tabs value={page} onValueChange={(v) => { setPrefs({ page: v as 'items' | 'stores' }); clearSel() }}>
            <TabsList>
              <TabsTrigger value="items" className="px-2.5"><LayoutList />Items</TabsTrigger>
              <TabsTrigger value="stores" className="px-2.5">
                <StoreIcon />Stores
                <span className="text-xs font-normal text-muted-foreground tabular-nums">{stores.length}</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {page === 'stores' ? <div className="flex-1" /> : (
          <Tabs value={sheet.name} onValueChange={(v) => setSheet(String(v))} className="min-w-0 flex-1">
            <TabsList className="max-w-full justify-start overflow-x-auto">
              {source.sheets.map((s) => (
                <TabsTrigger key={s.name} value={s.name} className="flex-none px-2.5">
                  {s.name}
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">{counts.get(s.name)?.total ?? 0}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          )}
          <SaveIndicator status={cur.status} />
          <Button variant="ghost" size="sm" disabled={!cur.canUndo} onClick={undo} title="Undo (⌘Z)">
            <Undo2 />Undo
          </Button>
          <DataMenu
            source={source}
            state={state}
            tweakIdOf={(id) => index.byId.get(id)?.tweakId ?? ''}
            onReplace={(st) => { cur.replace(st); clearSel() }}
          />
        </header>

        {page === 'stores' ? (
          <StoresPage
            state={state}
            index={index}
            onCreate={(d) => createStore(d)}
            onUpdate={(sid, d) => {
              mutate((x) => { if (x.stores[sid]) x.stores[sid] = { ...x.stores[sid], ...d } })
              notify(`Store "${d.name}" saved`)
            }}
            onDelete={(sid) => {
              const name = state.stores[sid]?.name
              mutate((x) => { delete x.stores[sid] })
              notify(`Store "${name}" deleted`)
            }}
            onShowItems={showStoreItems}
          />
        ) : (<>
        {/* categories */}
        <div role="radiogroup" aria-label="Category" className="flex flex-wrap gap-1">
          <CatBadge label="All" n={sheetCount.total} active={curCat === '*'} onClick={() => setCat('*')} />
          {sheet.categories.map((c) => (
            <CatBadge key={c} label={c} n={sheetCount.byCat.get(c) ?? 0} active={curCat === c} onClick={() => setCat(c)} />
          ))}
        </div>

        {/* toolbar */}
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="relative w-[28rem] max-w-full">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder='Search: name, TweakDB ID, tier:5, -tag:patch, "two words"  ( / )'
                className="pl-8"
              />
            </div>
            <FiltersPanel sheet={sheet} items={catItems} filters={filters} onChange={setFilters} stores={state.stores ?? {}}
              tags={state.tags ?? {}} tagsOf={state.tagsOf ?? {}} />
            <ColumnsMenu sheet={sheet} prefs={prefs} setPrefs={setPrefs} />
            <PrefCheck prefs={prefs} setPrefs={setPrefs} k="showHidden" label="Show hidden" />
            <PrefCheck prefs={prefs} setPrefs={setPrefs} k="showDups" label="Show duplicates" />
            <Label className="cursor-pointer font-normal text-muted-foreground" title="Hide items marked ICONIC">
              <Checkbox checked={prefs.iconic === 'hide'} onCheckedChange={(on) => setPrefs({ iconic: on ? 'hide' : 'all' })} />
              Hide iconic
            </Label>
            <Label className="cursor-pointer font-normal text-muted-foreground" title="Show only items marked ICONIC">
              <Checkbox checked={prefs.iconic === 'only'} onCheckedChange={(on) => setPrefs({ iconic: on ? 'only' : 'all' })} />
              Only iconic
            </Label>
            {(() => {
              const paused = !!prefs.hideStored && !hideStoredActive(prefs, filters)
              return (
                <Label className={cn('cursor-pointer font-normal text-muted-foreground', paused && 'opacity-60')}
                  title={paused ? 'Not applied: the Store filter shows items in a store' : 'Hide items that are already in a store'}>
                  <Checkbox checked={!!prefs.hideStored} onCheckedChange={(on) => setPrefs({ hideStored: !!on })} />
                  Hide items in a store{paused && ' (off while the Store filter is set)'}
                </Label>
              )
            })()}
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">
              {view.order.length} shown · {view.stats.active} active · {view.stats.hidden} hidden · {view.stats.dups} duplicates · {plural(view.stats.groups, 'group')}
            </span>
          </div>
          <FilterChips sheet={sheet} filters={filters} onChange={setFilters} stores={state.stores ?? {}} tags={state.tags ?? {}} />
        </div>

        <ItemTable
          sheet={sheet}
          columns={columns}
          rows={view.rows}
          order={view.order}
          state={state}
          index={index}
          selected={selected}
          expandedMains={expandedMains}
          sort={prefs.sort}
          onSort={onSort}
          onRowClick={onRowClick}
          onSelectMany={onSelectMany}
          onToggleMain={toggleMain}
          onGroupToggle={toggleGroup}
          onGroupRename={(gid) => setDialog({ kind: 'rename', gid })}
          onGroupUngroup={ungroupWhole}
          onEdit={(id, column, value) => {
            const before = state.edits?.[id]?.[column] ?? index.original.get(id)?.cells[column] ?? ''
            if (value !== null && value.trim() === before) return
            editField([id], column, value)
            notify(value === null ? `${column}: back to the source value` : `${column} edited`)
          }}
          widths={columns.map((c) => columnWidth(sheet, prefs, c))}
          onResize={(key, w) => setPrefs((p) => ({ widths: { ...p.widths, [sheet.name]: { ...p.widths?.[sheet.name], [key]: w } } }))}
          stores={stores}
          onStore={(id, sid) => assignStore([id], sid)}
          tagActions={tagActions}
        />
        </>)}
        <div className="h-4 shrink-0" />
      </div>

      <BulkBar
        count={page === 'items' ? ids.length : 0}
        canHide={ids.some((id) => !state.hidden[id])}
        canUnhide={ids.some((id) => !!state.hidden[id])}
        canGroup={ids.length >= 2}
        canUngroup={ids.some((id) => index.memberOf.has(id))}
        canDup={ids.length >= 2}
        canUndup={ids.some((id) => !!state.duplicates[id] || index.dupsOf.has(id))}
        onHide={() => hide(true)}
        onUnhide={() => hide(false)}
        onGroup={openGroup}
        onUngroup={ungroupSelected}
        onDup={openDup}
        onUndup={undupSelected}
        columns={editableColumns(sheet)}
        onEditColumn={(column) => setDialog({ kind: 'edit', ids, column })}
        onStore={() => setDialog({ kind: 'store', ids })}
        onTags={() => setDialog({ kind: 'tags', ids })}
        onClear={clearSel}
      />

      <GroupNameDialog
        open={dialog?.kind === 'group' || dialog?.kind === 'rename'}
        onOpenChange={(o) => { if (!o) setDialog(null) }}
        title={
          dialog?.kind === 'rename' ? 'Rename group'
            : dialog?.kind === 'group' ? `${dialog.involved.length ? 'Merge into one group' : 'New group'} (${dialog.ids.length})` : ''
        }
        description={
          dialog?.kind === 'group' && dialog.involved.length
            ? `These groups will be merged: ${dialog.involved.map((g) => state.groups[g]?.name).join(', ')}.` : undefined
        }
        defaultName={
          dialog?.kind === 'rename' ? (state.groups[dialog.gid]?.name ?? '') : dialog?.kind === 'group' ? dialog.defaultName : ''
        }
        items={dialog?.kind === 'group' ? toDialogItems(dialog.ids) : undefined}
        submitLabel={dialog?.kind === 'rename' ? 'Save' : 'Group'}
        onSubmit={(name) => {
          if (dialog?.kind === 'rename') {
            const gid = dialog.gid
            mutate((d) => { if (d.groups[gid]) d.groups[gid].name = name })
          } else if (dialog?.kind === 'group') {
            const { ids: members, involved } = dialog
            mutate((d) => {
              for (const g of involved) delete d.groups[g]
              d.groups[involved[0] ?? newGroupId()] = { name, sheet: sheet.name, members }
            })
            clearSel()
            notify(`Group "${name}": ${plural(members.length, 'item')}`)
          }
        }}
      />

      <DuplicateDialog
        open={dialog?.kind === 'dup'}
        onOpenChange={(o) => { if (!o) setDialog(null) }}
        items={dialog?.kind === 'dup' ? toDialogItems(dialog.ids) : []}
        defaultMain={dialog?.kind === 'dup' ? dialog.defaultMain : ''}
        onSubmit={(main) => {
          if (dialog?.kind !== 'dup') return
          const sel = new Set(dialog.ids)
          mutate((d) => {
            delete d.duplicates[main]
            for (const id of sel) if (id !== main) d.duplicates[id] = main
            // anything that pointed at a now-duplicate points at the new main
            for (const [x, m] of Object.entries(d.duplicates)) if (sel.has(m) && m !== main) d.duplicates[x] = main
          })
          setExpandedMains((prev) => new Set(prev).add(main))
          clearSel()
          notify(`Marked ${plural(sel.size - 1, 'duplicate')}`)
        }}
      />
      <BulkEditDialog
        open={dialog?.kind === 'edit'}
        onOpenChange={(o) => { if (!o) setDialog(null) }}
        count={dialog?.kind === 'edit' ? dialog.ids.length : 0}
        columns={editableColumns(sheet)}
        column={dialog?.kind === 'edit' ? dialog.column : undefined}
        valuesOf={(col) => [...new Set(sheet.items.map((it) => it.cells[col]).filter(Boolean))].sort().slice(0, 300)}
        onSubmit={(column, value) => {
          if (dialog?.kind !== 'edit') return
          editField(dialog.ids, column, value)
          notify(value === null ? `${column} reset on ${plural(dialog.ids.length, 'item')}` : `${column} set on ${plural(dialog.ids.length, 'item')}`)
        }}
      />
      {(() => {
        const tids = dialog?.kind === 'tags' ? dialog.ids : []
        const own = tids.map((id) => state.tagsOf?.[id] ?? [])
        const any = [...new Set(own.flat())]
        const all = any.filter((t) => own.every((o) => o.includes(t)))
        return (
          <BulkTagsDialog open={dialog?.kind === 'tags'} onOpenChange={(o) => { if (!o) setDialog(null) }}
            count={tids.length} tags={state.tags ?? {}} value={all} partial={any.filter((t) => !all.includes(t))}
            actions={tagActions(tids)} />
        )
      })()}
      <StoreAssignDialog
        open={dialog?.kind === 'store'}
        onOpenChange={(o) => { if (!o) setDialog((d) => (d?.kind === 'store' ? null : d)) }}
        count={dialog?.kind === 'store' ? dialog.ids.length : 0}
        stores={stores}
        current={(() => {
          if (dialog?.kind !== 'store') return null
          const set = new Set(dialog.ids.map((id) => state.storeOf?.[id] ?? ''))
          return set.size === 1 ? [...set][0] || null : null
        })()}
        state={state}
        index={index}
        onSubmit={(sid) => { if (dialog?.kind === 'store') assignStore(dialog.ids, sid) }}
        onCreate={() => { if (dialog?.kind === 'store') setDialog({ kind: 'newStore', ids: dialog.ids }) }}
      />
      <StoreDialog
        open={dialog?.kind === 'newStore'}
        onOpenChange={(o) => { if (!o) setDialog(null) }}
        categories={dialog?.kind === 'newStore' ? storeCategories(dialog.ids, index) : []}
        onSubmit={(d) => { if (dialog?.kind === 'newStore') createStore(d, dialog.ids) }}
      />
      <Toaster position="bottom-right" />
    </TooltipProvider>
  )
}

/** Category filter chip; the count is what the category shows with the current filters. */
function CatBadge({ label, n, active, onClick }: { label: string; n: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
        active
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-transparent text-foreground hover:bg-muted',
        !active && !n && 'opacity-45',
      )}
    >
      {label}
      <span className={cn('tabular-nums', active ? 'text-primary-foreground/70' : 'text-muted-foreground')}>{n}</span>
    </button>
  )
}

type BoolKey = 'showHidden' | 'showDups'

function PrefCheck({ prefs, setPrefs, k, label }: {
  prefs: UiPrefs
  setPrefs: (p: Partial<UiPrefs>) => void
  k: BoolKey
  label: string
}) {
  return (
    <Label className="cursor-pointer font-normal text-muted-foreground">
      <Checkbox checked={prefs[k]} onCheckedChange={(on) => setPrefs({ [k]: !!on })} />
      {label}
    </Label>
  )
}

function SaveIndicator({ status }: { status: SaveStatus }) {
  if (status.kind === 'error') return <span className="text-xs text-destructive">Not saved: browser storage is blocked</span>
  if (!status.at) return null
  const t = new Date(status.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return <span className="text-xs whitespace-nowrap text-muted-foreground" title="Changes are saved in this browser">Saved locally {t}</span>
}
