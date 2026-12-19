import type { Item, Sheet } from './types'

/** Item icons: data/icons/<id>_F.webp and _M.webp (female and male body), made by scripts/import_icons.py.
 * data/icons/index.json lists the items that have an icon: { "<TweakDB ID without Items.>": "F" | "M" | "FM" }. */
export type IconIndex = Record<string, string>
export type Body = 'F' | 'M'

let index: IconIndex = {}
const sheetCache = new Map<string, boolean>()

/** Load the icon index once at start. No index (no icons yet): no icon column. */
export async function loadIcons(): Promise<number> {
  try {
    const r = await fetch('/data/icons/index.json')
    if (r.ok) index = await r.json()
  } catch { /* no icons */ }
  sheetCache.clear()
  return Object.keys(index).length
}

const keyOf = (it: Item) => (it.tweakId.startsWith('Items.') ? it.tweakId.slice(6) : it.tweakId)

/** The bodies that have an icon for this item: '', 'F', 'M' or 'FM'. */
export const iconBodies = (it: Item) => (it.tweakId ? index[keyOf(it)] ?? '' : '')

/** URL of the icon for this body, or of the other body when this one has none. Null: no icon. */
export function iconUrl(it: Item, body: Body): string | null {
  const b = iconBodies(it)
  if (!b) return null
  const use = b.includes(body) ? body : (b[0] as Body)
  return `/data/icons/${encodeURIComponent(keyOf(it))}_${use}.webp`
}

/** True when at least one item of the sheet has an icon (the sheet then shows the ICON column). */
export function sheetHasIcons(sh: Sheet) {
  if (sh.virtual) return sh.items.some((it) => sh.virtual!.has(it.id) && iconBodies(it)) // a store table: no cache by name
  let v = sheetCache.get(sh.name)
  if (v === undefined) { v = sh.items.some((it) => iconBodies(it)); sheetCache.set(sh.name, v) }
  return v
}
