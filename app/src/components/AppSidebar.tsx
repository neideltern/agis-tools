import { Car, Cpu, Crosshair, FileDown, Hammer, Layers, MoreHorizontal, Package, Pencil, Plus, Puzzle, Shirt, Store as StoreIcon, Trash2, TrendingUp, type LucideIcon } from 'lucide-react'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarMenu,
  SidebarMenuAction, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar,
} from '@/components/ui/sidebar'
import type { Network, Sheet } from '@/lib/types'
import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { cn, titleCase } from '@/lib/utils'

/** Distinct icons so sheets can be told apart when the sidebar is collapsed. */
const SHEET_ICONS: Record<string, LucideIcon> = {
  WEAPONS: Crosshair, MODS: Puzzle, CYBERWARE: Cpu, CLOTHES: Shirt, CRAFTING: Hammer,
  VEHICLES: Car, MISC: Package, PROGRESS: TrendingUp,
}

export interface SidebarStore { id: string; name: string; network: Network; count: number }

interface Props {
  sheets: Sheet[]
  page: 'items' | 'stores'
  sheet: string
  cat: string // '*' = all
  counts: Map<string, { total: number; byCat: Map<string, number> }>
  stores: SidebarStore[]
  store: string | null // open store (null: all stores)
  onSheet: (name: string) => void
  onCat: (cat: string) => void
  onStores: () => void
  onStore: (id: string | null) => void
  onNewStore: () => void
  onEditStore: (id: string) => void
  onDeleteStore: (id: string) => void
  onExportStore: (id: string) => void
  footer: ReactNode
  onResize: (width: number) => void
}

/*
 * Two levels. Primary: sheets and Stores (icons, always visible). Secondary: the categories of the
 * open sheet, or the stores on the Stores page. The secondary list has no icons, is indented to the
 * primary labels, uses smaller muted rows and scrolls on its own, so the primary level stays in view.
 */
const SUB_BUTTON = 'h-7 pl-8 text-[13px] text-sidebar-foreground/70 data-active:text-sidebar-accent-foreground'
const SUB_BADGE = 'font-mono text-[11px] font-normal text-muted-foreground tabular-nums'

/**
 * Navigation: sheets, the Stores page, and the list of the open one (categories or stores).
 * Sheet and category counters show what the table would show there with the current search,
 * filters and display options; store counters are the number of items in the store.
 */
export function AppSidebar(p: Props) {
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarContent className="gap-0 overflow-hidden">
        <SidebarGroup className="shrink-0">
          <SidebarGroupLabel>Sheets</SidebarGroupLabel>
          <SidebarMenu>
            {p.sheets.map((s) => {
              const Icon = SHEET_ICONS[s.name] ?? Layers
              return (
                <SidebarMenuItem key={s.name}>
                  <SidebarMenuButton isActive={p.page === 'items' && p.sheet === s.name} tooltip={titleCase(s.name)}
                    onClick={() => p.onSheet(s.name)}>
                    <Icon /><span>{titleCase(s.name)}</span>
                  </SidebarMenuButton>
                  <SidebarMenuBadge className="font-mono tabular-nums">{p.counts.get(s.name)?.total ?? 0}</SidebarMenuBadge>
                </SidebarMenuItem>
              )
            })}
          </SidebarMenu>
        </SidebarGroup>

        <SidebarGroup className="shrink-0">
          <SidebarGroupLabel>Mod</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton isActive={p.page === 'stores'} tooltip="Stores" onClick={p.onStores}>
                <StoreIcon /><span>Stores</span>
              </SidebarMenuButton>
              <SidebarMenuBadge className="font-mono tabular-nums">{p.stores.length}</SidebarMenuBadge>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>

        <SidebarGroup className="min-h-0 flex-1 overflow-y-auto group-data-[collapsible=icon]:hidden">
          {p.page === 'items' ? <CategoryList {...p} /> : <StoreList {...p} />}
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="group-data-[collapsible=icon]:hidden">{p.footer}</SidebarFooter>
      <ResizeRail onResize={p.onResize} />
    </Sidebar>
  )
}

function CategoryList(p: Props) {
  const sh = p.sheets.find((s) => s.name === p.sheet)
  const c = p.counts.get(p.sheet)
  if (!sh) return null
  const rows = [
    { key: '*', label: 'All items', n: c?.total ?? 0 },
    ...sh.categories.map((cat) => ({ key: cat, label: titleCase(cat), n: c?.byCat.get(cat) ?? 0 })),
  ]
  return (
    <>
      <SidebarGroupLabel className="sticky top-0 z-10 bg-sidebar">{titleCase(sh.name)} · categories</SidebarGroupLabel>
      <SidebarMenu className="gap-px">
        {rows.map((x) => (
          <SidebarMenuItem key={x.key}>
            <SidebarMenuButton isActive={p.cat === x.key} onClick={() => p.onCat(x.key)} title={x.label}
              className={cn(SUB_BUTTON, x.key === '*' && 'font-medium', !x.n && 'opacity-50')}>
              <span className="truncate">{x.label}</span>
            </SidebarMenuButton>
            <SidebarMenuBadge className={SUB_BADGE}>{x.n}</SidebarMenuBadge>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </>
  )
}

const NETWORK_DOT: Record<Network, string> = { publicnet: 'bg-sky-500', blackwall: 'bg-red-500' }

function StoreList(p: Props) {
  const total = p.stores.reduce((n, s) => n + s.count, 0)
  return (
    <>
      <SidebarGroupLabel className="sticky top-0 z-10 bg-sidebar">Stores</SidebarGroupLabel>
      <SidebarMenu className="gap-px">
        <SidebarMenuItem>
          <SidebarMenuButton onClick={p.onNewStore} className={cn(SUB_BUTTON, 'pl-2 text-muted-foreground [&_svg]:size-3.5')}>
            <span className="grid w-4 place-items-center"><Plus /></span>
            <span className="pl-2">New store</span>
          </SidebarMenuButton>
          <SidebarMenuBadge><Kbd className="h-4 min-w-4 text-[10px]">S</Kbd></SidebarMenuBadge>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton isActive={p.store === null} onClick={() => p.onStore(null)} className={cn(SUB_BUTTON, 'font-medium')}>
            <span className="truncate">All stores</span>
          </SidebarMenuButton>
          <SidebarMenuBadge className={SUB_BADGE}>{total}</SidebarMenuBadge>
        </SidebarMenuItem>
        {p.stores.map((s) => (
          <SidebarMenuItem key={s.id}>
            <SidebarMenuButton isActive={p.store === s.id} onClick={() => p.onStore(s.id)} title={s.name}
              className={cn(SUB_BUTTON, 'pr-8', !s.count && 'text-sidebar-foreground/50')}>
              <span className={cn('-ml-4 size-1.5 shrink-0 rounded-full', NETWORK_DOT[s.network] ?? NETWORK_DOT.publicnet)}
                title={s.network === 'blackwall' ? 'Blackwall' : 'PublicNet'} />
              <span className="truncate pl-1">{s.name}</span>
            </SidebarMenuButton>
            {/* the count gives way to the ⋯ menu on hover */}
            <SidebarMenuBadge className={cn(SUB_BADGE, 'group-focus-within/menu-item:opacity-0 group-hover/menu-item:opacity-0')}>{s.count}</SidebarMenuBadge>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuAction showOnHover className="top-1! text-muted-foreground" aria-label={`${s.name}: actions`} />}>
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start" className="w-40">
                <DropdownMenuItem onClick={() => p.onEditStore(s.id)}><Pencil />Edit…</DropdownMenuItem>
                <DropdownMenuItem disabled={!s.count} onClick={() => p.onExportStore(s.id)}><FileDown />Export CSV</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => p.onDeleteStore(s.id)}><Trash2 />Delete…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </>
  )
}

export const SIDEBAR_DEFAULT = 240
const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 440

/**
 * The sidebar edge: drag to resize (the width is saved), click to collapse or expand.
 * While dragging the width is set on the wrapper directly, so the table does not re-render
 * on every pointer move; it is saved once on release.
 */
function ResizeRail({ onResize }: { onResize: (width: number) => void }) {
  const { state, toggleSidebar } = useSidebar()
  const moved = useRef(false)

  const start = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (state === 'collapsed' || e.button !== 0) return
    const wrapper = e.currentTarget.closest<HTMLElement>('[data-slot=sidebar-wrapper]')
    const panel = e.currentTarget.closest<HTMLElement>('[data-slot=sidebar-container]')
    if (!wrapper || !panel) return
    e.preventDefault()
    const x0 = e.clientX
    const w0 = panel.getBoundingClientRect().width // the container is exactly --sidebar-width wide
    let w = w0
    moved.current = false
    const move = (ev: PointerEvent) => {
      if (!moved.current && Math.abs(ev.clientX - x0) < 3) return
      if (!moved.current) { moved.current = true; document.body.dataset.sidebarResizing = '' }
      w = Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w0 + ev.clientX - x0)))
      wrapper.style.setProperty('--sidebar-width', `${w}px`)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      delete document.body.dataset.sidebarResizing
      if (moved.current) onResize(w)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <button
      data-sidebar="rail"
      aria-label="Resize or toggle the sidebar"
      title="Drag to resize · click to collapse"
      tabIndex={-1}
      onPointerDown={start}
      onClick={() => { if (!moved.current) toggleSidebar(); moved.current = false }}
      className={cn(
        'absolute inset-y-0 -right-4 z-20 hidden w-4 -translate-x-1/2 sm:flex',
        'after:absolute after:inset-y-0 after:start-1/2 after:w-[2px] hover:after:bg-sidebar-border',
        'cursor-col-resize in-data-[state=collapsed]:cursor-e-resize',
      )}
    />
  )
}
