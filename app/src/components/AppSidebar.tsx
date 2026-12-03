import { Car, Cpu, Crosshair, Hammer, Layers, Package, Puzzle, Shirt, Store as StoreIcon, TrendingUp, type LucideIcon } from 'lucide-react'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarRail,
} from '@/components/ui/sidebar'
import type { Sheet } from '@/lib/types'
import type { ReactNode } from 'react'
import { titleCase } from '@/lib/utils'

/** Distinct icons so sheets can be told apart when the sidebar is collapsed. */
const SHEET_ICONS: Record<string, LucideIcon> = {
  WEAPONS: Crosshair, MODS: Puzzle, CYBERWARE: Cpu, CLOTHES: Shirt, CRAFTING: Hammer,
  VEHICLES: Car, MISC: Package, PROGRESS: TrendingUp,
}

interface Props {
  sheets: Sheet[]
  page: 'items' | 'stores'
  sheet: string
  cat: string // '*' = all
  counts: Map<string, { total: number; byCat: Map<string, number> }>
  storeCount: number
  onSheet: (name: string) => void
  onCat: (cat: string) => void
  onStores: () => void
  footer: ReactNode
}

/**
 * Navigation: sheets, the categories of the open sheet, and the Stores page.
 * Counters show what the table would show there with the current search, filters and display options.
 */
export function AppSidebar(p: Props) {
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="pointer-events-none">
              <div className="grid size-8 shrink-0 place-items-center rounded-md bg-sidebar-primary text-xs font-bold text-sidebar-primary-foreground">A</div>
              <div className="grid leading-tight">
                <span className="text-sm font-semibold">AGIS</span>
                <span className="text-xs text-muted-foreground">Item curator</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Sheets</SidebarGroupLabel>
          <SidebarMenu>
            {p.sheets.map((s) => (
              <SidebarMenuItem key={s.name}>
                <SidebarMenuButton isActive={p.page === 'items' && p.sheet === s.name} tooltip={titleCase(s.name)}
                  onClick={() => p.onSheet(s.name)}>
                  {(() => { const Icon = SHEET_ICONS[s.name] ?? Layers; return <Icon /> })()}<span>{titleCase(s.name)}</span>
                </SidebarMenuButton>
                <SidebarMenuBadge className="font-mono tabular-nums">{p.counts.get(s.name)?.total ?? 0}</SidebarMenuBadge>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Mod</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton isActive={p.page === 'stores'} tooltip="Stores" onClick={p.onStores}>
                <StoreIcon /><span>Stores</span>
              </SidebarMenuButton>
              <SidebarMenuBadge className="font-mono tabular-nums">{p.storeCount}</SidebarMenuBadge>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>

        {p.page === 'items' && (() => {
          const sh = p.sheets.find((s) => s.name === p.sheet)
          const c = p.counts.get(p.sheet)
          if (!sh) return null
          return (
            <SidebarGroup className="group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel>Categories · {titleCase(sh.name)}</SidebarGroupLabel>
              <SidebarMenu>
                {[{ key: '*', label: 'All items', n: c?.total ?? 0 },
                  ...sh.categories.map((cat) => ({ key: cat, label: titleCase(cat), n: c?.byCat.get(cat) ?? 0 }))].map((x) => (
                  <SidebarMenuItem key={x.key}>
                    <SidebarMenuButton isActive={p.cat === x.key} onClick={() => p.onCat(x.key)} title={x.label}
                      className={x.n ? '' : 'opacity-50'}>
                      <span className="truncate">{x.label}</span>
                    </SidebarMenuButton>
                    <SidebarMenuBadge className="font-mono tabular-nums">{x.n}</SidebarMenuBadge>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          )
        })()}
      </SidebarContent>

      <SidebarFooter>{p.footer}</SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
