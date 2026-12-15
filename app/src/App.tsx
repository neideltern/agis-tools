import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, FileDown, Pencil, Search, SearchX, Store as StoreIcon, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import { BulkBar } from '@/components/BulkBar'
import { ColumnsMenu } from '@/components/ColumnsMenu'
import { BulkTagsDialog, pickColor, type TagActions } from '@/components/Tags'
import { StoreAssignDialog, StoreDeleteDialog, StoreDialog, storeOptions, StoresPage, type StoreDraft } from '@/components/Stores'
import { DataMenu } from '@/components/DataMenu'
import { downloadStoreCsv } from '@/lib/storeCsv'
import { BulkEditDialog, DuplicateDialog, GroupNameDialog, type DialogItem } from '@/components/Dialogs'
import { AppSidebar, SIDEBAR_DEFAULT } from '@/components/AppSidebar'
import { cn, titleCase } from '@/lib/utils'
import { FirstRun, SourceUpdateDialog } from '@/components/SourceUpdate'
import { DisplayMenu } from '@/components/DisplayMenu'
import { FilterBar } from '@/components/FiltersPanel'
import { ItemTable } from '@/components/ItemTable'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Kbd } from '@/components/ui/kbd'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  commonName, editableColumns, nameOf, newGroupId, newStoreId, newTagId, storeCategories, useCuration, type SaveStatus,
} from '@/lib/curation'
import { loadIcons } from '@/lib/icons'
import { usePrefs } from '@/lib/prefs'
import { EMPTY_FILTERS, type Filters, type Item, type Sheet } from '@/lib/types'
import { buildView, columnsFor, columnWidth, hideStoredActive, rowHeight, viewCounts } from '@/lib/view'

type DialogState =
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
  const hasSel = selected.size > 0
  const [expandedMains, setExpandedMains] = useState<Set<string>>(new Set())
  const [dialog, setDialog] = useState<DialogState>(null)
  const [srcDialog, setSrcDialog] = useState<null | 'update' | 'view'>(null)
  const [storeDlg, setStoreDlg] = useState<null | { kind: 'new' } | { kind: 'edit' | 'delete'; id: string }>(null)
  const lastClicked = useRef<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [iconCount, setIconCount] = useState(0) // items with an icon; the ICON column shows when the index is loaded
  useEffect(() => { loadIcons().then(setIconCount) }, [])

  const page = prefs.page ?? 'items'
  // Stores page: an open store shows its items like a category; a mixed store switches between sheets
  const storeSel = page === 'stores' && prefs.store && state.stores?.[prefs.store] ? prefs.store : null
  const storeItemIds = useMemo(
    () => (storeSel && index
      ? Object.entries(state.storeOf ?? {}).filter(([id, s]) => s === storeSel && index.byId.has(id)).map(([id]) => id)
      : []),
    [storeSel, state.storeOf, index],
  )
  const storeSheets = useMemo(() => {
    const m = new Map<string, number>()
    for (const id of storeItemIds) { const sh = id.slice(0, id.indexOf(':')); m.set(sh, (m.get(sh) ?? 0) + 1) }
    return (source?.sheets ?? []).filter((s) => m.has(s.name)).map((s) => ({ name: s.name, count: m.get(s.name)! }))
  }, [storeItemIds, source])
  const storeSheet = storeSel
    ? (storeSheets.find((s) => s.name === prefs.storeSheet?.[storeSel]) ?? [...storeSheets].sort((a, b) => b.count - a.count)[0])?.name
    : undefined
  const sheet: Sheet | undefined = source?.sheets.find((s) => s.name === (storeSheet ?? prefs.sheet)) ?? source?.sheets[0]
  const storeKey = storeSel && sheet ? `${storeSel}|${sheet.name}` : null
  // what the table is built from: in a store, its own filters plus the store, all categories
  const viewPrefs = useMemo(() => {
    if (!storeKey || !storeSel || !sheet) return prefs
    const f = prefs.storeFilters?.[storeKey] ?? EMPTY_FILTERS
    return { ...prefs, filters: { ...prefs.filters, [sheet.name]: { ...f, store: storeSel } }, cat: { ...prefs.cat, [sheet.name]: '*' } }
  }, [prefs, storeKey, storeSel, sheet])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- iconCount: the ICON column needs the icon index
  const columns = useMemo(() => (sheet ? columnsFor(sheet, prefs) : []), [sheet, prefs, iconCount])
  const view = useMemo(
    () => (sheet && index
      ? buildView(sheet, state, index, viewPrefs, deferredQuery, expandedMains, storeSel ? new Set(storeItemIds) : undefined)
      : null),
    [sheet, state, index, viewPrefs, deferredQuery, expandedMains, storeSel, storeItemIds],
  )
  // tab counters: what each sheet / category would show with the current search, filters and toggles
  const counts = useMemo(() => {
    const m = new Map<string, ReturnType<typeof viewCounts>>()
    if (source && index) for (const s of source.sheets) m.set(s.name, viewCounts(s, state, index, prefs, deferredQuery))
    return m
  }, [source, state, index, prefs, deferredQuery])
  const catItems = useMemo(() => {
    if (!sheet) return []
    if (storeSel) return sheet.items.filter((it) => state.storeOf?.[it.id] === storeSel)
    const c = prefs.cat[sheet.name] ?? '*'
    return c === '*' ? sheet.items : sheet.items.filter((it) => it.category === c)
  }, [sheet, prefs.cat, storeSel, state.storeOf])

  const clearSel = useCallback(() => { setSelected(new Set()); lastClicked.current = null }, [])

  // keep the selection to items on screen: anything a filter, a toggle or a tab change hides is dropped,
  // so bulk actions never touch items the user cannot see (members of a collapsed group and duplicates of
  // a collapsed main are in view.order, so they stay selectable)
  useEffect(() => {
    if (!view) return
    const onScreen = new Set(view.order)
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
      // S with nothing selected: new store (with items selected, the bulk bar takes S: Store…)
      else if (e.code === 'KeyS' && !typing && !hasSel && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.repeat
        && !el?.isContentEditable && !document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) {
        e.preventDefault()
        setStoreDlg({ kind: 'new' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, undo, clearSel, hasSel])

  // the changes were made for another source version (git pull brought a new .xlsx): say what happened
  const { rebind, clearRebind, lastUpdate } = cur
  useEffect(() => {
    if (!rebind) return
    const text = `Source table is now ${rebind.to.file} (was ${rebind.from.file}). Your changes moved with it: `
      + `${rebind.kept + rebind.moved} items found${rebind.lost.length ? `, ${plural(rebind.lost.length, 'item')} not found (their changes were dropped)` : ''}.`
    const viewable = lastUpdate?.to.sha256 === rebind.to.sha256
    const opts = { duration: Infinity, action: viewable ? { label: 'What changed', onClick: () => setSrcDialog('view') } : undefined }
    if (rebind.lost.length) toast.warning(text, opts)
    else toast(text, opts)
    clearRebind()
  }, [rebind, clearRebind, lastUpdate])

  if (cur.noSource) {
    return (
      <>
        <FirstRun onLoaded={(src) => {
          cur.loadSource(src)
          toast.success(`Source table loaded: ${src.meta.file}`)
        }} />
        <Toaster position="top-right" offset={{ top: 16, right: 24 }} />
      </>
    )
  }
  if (cur.error) return <div className="p-8 text-destructive">Cannot load data: {cur.error}. Is server.py running?</div>
  if (!source || !index || !sheet || !view) return <div className="p-8 text-muted-foreground">Loading…</div>

  const stores = storeOptions(state.stores ?? {})

  const ids = [...selected]
  // a store's table keeps its own filters (per store and sheet); the store itself is always applied
  const filters = (storeKey ? prefs.storeFilters?.[storeKey] : prefs.filters[sheet.name]) ?? EMPTY_FILTERS
  const setFilters = (f: Filters) => setPrefs((p) => (storeKey
    ? { storeFilters: { ...p.storeFilters, [storeKey]: f } }
    : { filters: { ...p.filters, [sheet.name]: f } }))
  const effFilters = storeSel ? { ...filters, store: storeSel } : filters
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
    if (on && !prefs.showHidden && !prefs.onlyHidden) clearSel()
    notify(`${on ? 'Hidden' : 'Restored'}: ${plural(n, 'item')}`)
  }

  /**
   * Group the selection at once, no dialog. Groups the selection touches are merged into the first of them
   * (its name is kept); a new group is named after the items. Rename: click the group name; Undo: the toast.
   */
  const groupSelected = () => {
    const involved = [...new Set(ids.map((id) => index.memberOf.get(id)).filter((g): g is string => !!g))]
    const all = [...new Set([...involved.flatMap((g) => state.groups[g].members), ...ids])]
    const members = all.map((id) => index.byId.get(id)!).sort((a, b) => a.row - b.row).map((it) => it.id)
    const name = involved.length ? state.groups[involved[0]].name
      : commonName(members.map((id) => nameOf(index.byId.get(id)!, sheet))) || 'Group'
    mutate((d) => {
      for (const g of involved) delete d.groups[g]
      d.groups[involved[0] ?? newGroupId()] = { name, sheet: sheet.name, members }
    })
    clearSel()
    notify(involved.length > 1 ? `Groups merged into "${name}": ${plural(members.length, 'item')}`
      : `Group "${name}": ${plural(members.length, 'item')}`)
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

  /**
   * Items a store action applies to. A main item brings all its duplicates, and a fully selected group
   * (bulk only) all its members, also those the search, filters or display options keep out of view.
   */
  const storeTargets = (targets: string[], groups: boolean) => {
    const sel = new Set(targets)
    const out = new Set(targets)
    if (groups && view) {
      for (const r of view.rows) {
        if (r.type !== 'group' || !r.memberIds.every((id) => sel.has(id))) continue
        for (const m of state.groups[r.gid]?.members ?? []) if (index.byId.has(m)) out.add(m)
      }
    }
    for (const id of [...out]) for (const d of index.dupsOf.get(id) ?? []) out.add(d)
    return { ids: [...out], extra: out.size - sel.size }
  }
  const outOfView = (n: number) => (n ? ` (${n} not shown: group members or duplicates)` : '')

  /** Put items in a store (null: take them out). One store per item. */
  const assignStore = (targets: string[], storeId: string | null, groups = true) => {
    const { ids: all, extra } = storeTargets(targets, groups)
    mutate((d) => {
      for (const id of all) {
        if (storeId) d.storeOf[id] = storeId
        else delete d.storeOf[id]
      }
    })
    const name = storeId ? state.stores[storeId]?.name : null
    notify((name ? `${plural(all.length, 'item')} → ${name}` : `${plural(all.length, 'item')} removed from the store`) + outOfView(extra))
  }

  const createStore = (draft: StoreDraft, targets: string[] = []) => {
    const sid = newStoreId()
    const { ids: assign, extra } = storeTargets(targets, true)
    mutate((d) => {
      d.stores[sid] = { ...draft, createdAt: new Date().toISOString() }
      for (const id of assign) d.storeOf[id] = sid
    })
    notify(`Store "${draft.name}" created${assign.length ? ` with ${plural(assign.length, 'item')}${outOfView(extra)}` : ''}`)
    return sid
  }

  /** Open a store on the Stores page (null: all stores). */
  const openStore = (sid: string | null) => { setPrefs({ page: 'stores', store: sid }); clearSel() }
  const updateStore = (sid: string, d: StoreDraft) => {
    mutate((x) => { if (x.stores[sid]) x.stores[sid] = { ...x.stores[sid], ...d } })
    notify(`Store "${d.name}" saved`)
  }
  const exportStoreCsv = (sid: string) => {
    const n = downloadStoreCsv(sid, state, index, source)
    toast(`Exported "${state.stores[sid]?.name}" as CSV (${plural(n, 'item')})`)
  }
  const deleteStore = (sid: string) => {
    const name = state.stores[sid]?.name
    mutate((x) => { delete x.stores[sid] })
    if (storeSel === sid) openStore(null)
    notify(`Store "${name}" deleted`)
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

  /** Show the items added or changed by the last source update (all sheets; opens the one with most). */
  const showUpdate = (what: 'added' | 'updated') => {
    const per = new Map<string, number>()
    for (const [id, k] of index.updateOf) if (k === what) {
      const sh = index.sheetOf.get(id)?.name
      if (sh) per.set(sh, (per.get(sh) ?? 0) + 1)
    }
    const best = [...per].sort((a, b) => b[1] - a[1])[0]?.[0] ?? sheet.name
    setPrefs((p) => ({
      page: 'items',
      sheet: best,
      cat: { ...p.cat, [best]: '*' },
      filters: Object.fromEntries(source.sheets.map((s) => [s.name,
        s.name === best ? { ...EMPTY_FILTERS, update: what } : { ...(p.filters[s.name] ?? EMPTY_FILTERS), update: what }])),
    }))
    setQuery('')
    clearSel()
  }

  const setSheet = (name: string) => { setPrefs({ sheet: name, sort: null }); clearSel() }
  const setCat = (c: string) => { setPrefs((p) => ({ cat: { ...p.cat, [sheet.name]: c } })); clearSel() }
  const onSort = (key: string) =>
    setPrefs((p) => ({ sort: p.sort?.key === key ? (p.sort.dir > 0 ? { key, dir: -1 } : null) : { key, dir: 1 } }))

  const curCat = storeSel ? '*' : prefs.cat[sheet.name] ?? '*'
  const openStoreDef = storeSel ? state.stores[storeSel] : undefined
  const crumbs = page === 'stores'
    ? ['Stores', openStoreDef?.name ?? 'All stores']
    : [titleCase(sheet.name), curCat === '*' ? 'All items' : titleCase(curCat)]
  const sidebarStores = stores.map((s) => ({ id: s.value, name: s.label, network: s.network, count: 0 }))
  for (const sid of Object.values(state.storeOf ?? {})) { const x = sidebarStores.find((s) => s.id === sid); if (x) x.count++ }
  // items of this view that display options hide (empty-state hint)
  const hiddenHere = view.order.length ? 0 : catItems.filter((it) => state.hidden[it.id] || state.duplicates[it.id]).length

  return (
    <TooltipProvider>
      <SidebarProvider className="h-svh overflow-hidden" style={{ '--sidebar-width': `${prefs.sidebarWidth ?? SIDEBAR_DEFAULT}px` } as React.CSSProperties}>
        <AppSidebar
          sheets={source.sheets}
          page={page}
          sheet={sheet.name}
          cat={curCat}
          counts={counts}
          stores={sidebarStores}
          store={storeSel}
          onSheet={(name) => {
            if (page !== 'items') { setPrefs({ page: 'items', sheet: name, sort: null }); clearSel() }
            else if (name !== sheet.name) setSheet(name)
          }}
          onCat={(c) => { if (page !== 'items') setPrefs({ page: 'items' }); setCat(c) }}
          onStores={() => openStore(null)}
          onStore={openStore}
          onNewStore={() => setStoreDlg({ kind: 'new' })}
          onEditStore={(id) => setStoreDlg({ kind: 'edit', id })}
          onDeleteStore={(id) => setStoreDlg({ kind: 'delete', id })}
          onExportStore={exportStoreCsv}
          footer={<SaveIndicator status={cur.status} />}
          onResize={(w) => setPrefs({ sidebarWidth: w === SIDEBAR_DEFAULT ? undefined : w })}
        />
        <SidebarInset className="min-w-0 overflow-hidden">
          <header className="flex h-14 shrink-0 items-center gap-2 px-4">
            <SidebarTrigger className="-ml-1.5 text-muted-foreground" />
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className="truncate text-muted-foreground">{crumbs[0]}</span>
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium">{crumbs[1]}</span>
              {openStoreDef && (
                <span className="ml-1 inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <span className={cn('size-1.5 rounded-full', openStoreDef.network === 'blackwall' ? 'bg-red-500' : 'bg-sky-500')} />
                  {openStoreDef.network === 'blackwall' ? 'Blackwall' : 'PublicNet'} · {plural(storeItemIds.length, 'item')}
                </span>
              )}
            </nav>
            <div className="ml-auto flex items-center gap-1">
              {storeSel && storeItemIds.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => exportStoreCsv(storeSel)}><FileDown />Export CSV</Button>
              )}
              <Tooltip>
                <TooltipTrigger render={<Button variant="ghost" size="sm" disabled={!cur.canUndo} onClick={undo} />}>
                  <Undo2 />Undo
                </TooltipTrigger>
                <TooltipContent>Undo <Kbd>⌘Z</Kbd></TooltipContent>
              </Tooltip>
              <DataMenu
                source={source}
                state={state}
                onReplace={(st) => { cur.replace(st); clearSel() }}
                onUpdateSource={() => setSrcDialog('update')}
                onViewUpdate={index.updateOf.size || lastUpdate?.to.sha256 === source.meta.sha256 ? () => setSrcDialog('view') : null}
              />
            </div>
          </header>

          {page === 'stores' && !storeSel ? (
            <div className="min-h-0 flex-1 overflow-auto px-6 pb-6">
              <StoresPage
                state={state}
                index={index}
                onNew={() => setStoreDlg({ kind: 'new' })}
                onOpen={openStore}
                onEdit={(id) => setStoreDlg({ kind: 'edit', id })}
                onDelete={(id) => setStoreDlg({ kind: 'delete', id })}
                onExport={exportStoreCsv}
              />
            </div>
          ) : storeSel && !storeItemIds.length ? (
            <div className="min-h-0 flex-1 overflow-auto px-6 pb-6">
              <Empty className="bg-muted/50 py-16">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><StoreIcon /></EmptyMedia>
                  <EmptyTitle>No items in {openStoreDef?.name} yet</EmptyTitle>
                  <EmptyDescription>
                    Open a sheet and pick this store in the Store column, or select items and use Edit… → Store… in the bulk bar.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button variant="secondary" size="sm" onClick={() => setStoreDlg({ kind: 'edit', id: storeSel })}><Pencil />Edit store</Button>
                </EmptyContent>
              </Empty>
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1 flex-col">
              {/* toolbar: search, filters | display, columns */}
              <div className="flex items-start gap-3 px-4 pb-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                {storeSel && storeSheets.length > 1 && (
                  <div role="tablist" aria-label="Sheets in this store" className="mr-1.5 flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
                    {storeSheets.map((x) => (
                      <button key={x.name} role="tab" aria-selected={x.name === sheet.name}
                        onClick={() => { setPrefs((p) => ({ storeSheet: { ...p.storeSheet, [storeSel]: x.name }, sort: null })); clearSel() }}
                        className={cn('flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground',
                          x.name === sheet.name && 'bg-background text-foreground shadow-sm')}>
                        {titleCase(x.name)}<span className="font-mono text-xs text-muted-foreground tabular-nums">{x.count}</span>
                      </button>
                    ))}
                  </div>
                )}
                <InputGroup className="mr-1.5 h-8 w-56 border-transparent bg-muted has-[[data-slot=input-group-control]:focus-visible]:bg-background dark:bg-muted 2xl:w-72">
                  <InputGroupAddon><Search /></InputGroupAddon>
                  <InputGroupInput
                    ref={searchRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search items…"
                    title='Syntax: word, -word, "two words", tier:5, id:Preset_, -tag:patch'
                  />
                  <InputGroupAddon align="inline-end">
                    {query
                      ? <InputGroupButton size="icon-xs" onClick={() => setQuery('')} aria-label="Clear search"><X /></InputGroupButton>
                      : <Kbd>/</Kbd>}
                  </InputGroupAddon>
                </InputGroup>
                <FilterBar sheet={sheet} items={catItems} filters={filters} onChange={setFilters} hasUpdate={index.updateOf.size > 0} inStore={!!storeSel}
                  stores={state.stores ?? {}} tags={state.tags ?? {}} tagsOf={state.tagsOf ?? {}} storeOf={state.storeOf ?? {}} />
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <DisplayMenu prefs={prefs} setPrefs={setPrefs} storePaused={!!prefs.hideStored && !hideStoredActive(prefs, effFilters)} />
                  <ColumnsMenu sheet={sheet} prefs={prefs} setPrefs={setPrefs} />
                </div>
              </div>

              <ItemTable
                sheet={sheet}
                columns={columns}
                rows={view.rows}
                order={view.order}
                state={state}
                index={index}
                selected={selected}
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
                onStore={(id, sid) => assignStore([id], sid, false)}
                tagActions={tagActions}
                iconBody={prefs.iconBody ?? 'F'}
                rowH={rowHeight(prefs)}
                empty={
                  <Empty className="py-16">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><SearchX /></EmptyMedia>
                      <EmptyTitle>No items match</EmptyTitle>
                      <EmptyDescription>
                        Nothing in {openStoreDef ? `${openStoreDef.name} · ${titleCase(sheet.name)}` : curCat === '*' ? titleCase(sheet.name) : titleCase(curCat)} matches
                        the search, filters and display options.{prefs.onlyHidden ? ' Display shows only hidden items.' : hiddenHere > 0 && ` ${plural(hiddenHere, 'item')} here ${hiddenHere === 1 ? 'is' : 'are'} hidden or marked as a duplicate.`}
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent className="flex-row justify-center">
                      <Button variant="secondary" size="sm" onClick={() => { setQuery(''); setFilters(EMPTY_FILTERS); if (prefs.iconic !== 'all') setPrefs({ iconic: 'all' }) }}>
                        Clear search and filters
                      </Button>
                      {prefs.onlyHidden ? (
                        <Button variant="secondary" size="sm" onClick={() => setPrefs({ onlyHidden: false })}>Show all, not only hidden</Button>
                      ) : hiddenHere > 0 && (
                        <Button variant="secondary" size="sm" onClick={() => setPrefs({ showHidden: true, showDups: true })}>Show hidden and duplicates</Button>
                      )}
                    </EmptyContent>
                  </Empty>
                }
              />

              <footer className="flex h-10 shrink-0 items-center gap-4 bg-muted/40 px-4 text-xs text-muted-foreground tabular-nums">
                <span><span className="font-medium text-foreground">{view.order.length}</span> shown</span>
                <span>{view.stats.active} active</span>
                <span>{view.stats.hidden} hidden</span>
                <span>{plural(view.stats.dups, 'duplicate')}</span>
                <span>{plural(view.stats.groups, 'group')}</span>
              </footer>
                <BulkBar
                  count={ids.length}
                  total={storeTargets(ids, true).ids.length}
                  canHide={ids.some((id) => !state.hidden[id])}
                  canUnhide={ids.some((id) => !!state.hidden[id])}
                  canGroup={ids.length >= 2}
                  canUngroup={ids.some((id) => index.memberOf.has(id))}
                  canDup={ids.length >= 2}
                  canUndup={ids.some((id) => !!state.duplicates[id] || index.dupsOf.has(id))}
                  onHide={() => hide(true)}
                  onUnhide={() => hide(false)}
                  onGroup={groupSelected}
                  onUngroup={ungroupSelected}
                  onDup={openDup}
                  onUndup={undupSelected}
                  columns={editableColumns(sheet)}
                  onEditColumn={(column) => setDialog({ kind: 'edit', ids, column })}
                  onStore={() => setDialog({ kind: 'store', ids })}
                  onTags={() => setDialog({ kind: 'tags', ids })}
                  onClear={clearSel}
                />
            </div>
          )}
        </SidebarInset>
      </SidebarProvider>


      <GroupNameDialog
        open={dialog?.kind === 'rename'}
        onOpenChange={(o) => { if (!o) setDialog(null) }}
        title="Rename group"
        defaultName={dialog?.kind === 'rename' ? (state.groups[dialog.gid]?.name ?? '') : ''}
        submitLabel="Save"
        onSubmit={(name) => {
          if (dialog?.kind !== 'rename') return
          const gid = dialog.gid
          mutate((d) => { if (d.groups[gid]) d.groups[gid].name = name })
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
        count={dialog?.kind === 'store' ? { shown: dialog.ids.length, total: storeTargets(dialog.ids, true).ids.length } : { shown: 0, total: 0 }}
        stores={stores}
        current={(() => {
          if (dialog?.kind !== 'store') return null
          const set = new Set(storeTargets(dialog.ids, true).ids.map((id) => state.storeOf?.[id] ?? ''))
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
        categories={dialog?.kind === 'newStore' ? storeCategories(storeTargets(dialog.ids, true).ids, index) : []}
        onSubmit={(d) => { if (dialog?.kind === 'newStore') createStore(d, dialog.ids) }}
      />
      <StoreDialog
        open={storeDlg?.kind === 'new' || storeDlg?.kind === 'edit'}
        onOpenChange={(o) => { if (!o) setStoreDlg(null) }}
        store={storeDlg?.kind === 'edit' ? state.stores[storeDlg.id] : undefined}
        categories={storeDlg?.kind === 'edit'
          ? storeCategories(Object.keys(state.storeOf ?? {}).filter((id) => state.storeOf[id] === storeDlg.id), index) : []}
        onSubmit={(d) => {
          if (storeDlg?.kind === 'edit') updateStore(storeDlg.id, d)
          else openStore(createStore(d))
        }}
      />
      <StoreDeleteDialog
        store={storeDlg?.kind === 'delete' ? state.stores[storeDlg.id] : undefined}
        count={storeDlg?.kind === 'delete' ? Object.values(state.storeOf ?? {}).filter((s) => s === storeDlg.id).length : 0}
        onCancel={() => setStoreDlg(null)}
        onConfirm={() => { if (storeDlg?.kind === 'delete') deleteStore(storeDlg.id); setStoreDlg(null) }}
      />
      {cur.rawSource && (
        <SourceUpdateDialog
          open={!!srcDialog}
          onOpenChange={(o) => { if (!o) setSrcDialog(null) }}
          current={cur.rawSource}
          state={state}
          view={srcDialog === 'view' ? lastUpdate : null}
          onShow={showUpdate}
          onApplied={(src, next, report) => {
            cur.applySource(src, next, report)
            clearSel()
            const c = report.counts
            toast.success(`Source table updated to ${src.meta.file}: ${c.added} added, ${c.removed} removed, ${c.updated} changed, ${c.moved} moved`, {
              duration: 15000,
              action: { label: 'What changed', onClick: () => setSrcDialog('view') },
            })
          }}
        />
      )}
      {cur.rawSource && (
        <SourceUpdateDialog
          open={!!srcDialog}
          onOpenChange={(o) => { if (!o) setSrcDialog(null) }}
          current={cur.rawSource}
          state={state}
          view={srcDialog === 'view' ? lastUpdate : null}
          onShow={showUpdate}
          onApplied={(src, next, report) => {
            cur.applySource(src, next, report)
            clearSel()
            const c = report.counts
            toast.success(`Source table updated to ${src.meta.file}: ${c.added} added, ${c.removed} removed, ${c.updated} changed, ${c.moved} moved`, {
              duration: 15000,
              action: { label: 'What changed', onClick: () => setSrcDialog('view') },
            })
          }}
        />
      )}
      <Toaster position="top-right" offset={{ top: 64, right: 24 }} />
    </TooltipProvider>
  )
}



function SaveIndicator({ status }: { status: SaveStatus }) {
  if (status.kind === 'error') return <span className="text-xs text-destructive">Not saved: browser storage is blocked</span>
  if (!status.at) return null
  const t = new Date(status.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  if (status.kind === 'local') {
    return <span className="text-xs whitespace-nowrap text-destructive" title={`${status.note ?? ''}. The changes are kept in this browser and are sent again when this window is in front.`}>Not in database: saved in browser {t}</span>
  }
  if (status.server) {
    return <span className={`text-xs whitespace-nowrap ${status.note ? 'text-destructive' : 'text-muted-foreground'}`} title={status.note ?? 'Changes are saved in data/agis.db'}>Saved {t}</span>
  }
  return <span className="text-xs whitespace-nowrap text-muted-foreground" title="Changes are saved in this browser">Saved locally {t}</span>
}
