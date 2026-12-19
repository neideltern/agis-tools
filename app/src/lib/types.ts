// Source table: data/source.json, made by scripts/extract.py. Read-only.
export interface Item {
  id: string // "SHEET:excelRow"
  row: number
  num: number
  section: number
  category: string
  tweakId: string
  ids: string[]
  cells: Record<string, string>
  _s?: string // search cache (client only)
}

export interface Sheet {
  name: string
  columns: string[]
  categoryColumn: string
  nameColumn: string | null
  categories: string[]
  items: Item[]
  // A store table with items of several sheets: item id -> its own sheet. The columns are the union
  // of the sheets; categoryColumn and nameColumn stand for the column of each item's own sheet.
  virtual?: Map<string, Sheet>
}

export interface Source {
  meta: { file: string; sha256: string; extractedAt: string }
  sheets: Sheet[]
}

// Modifications layer. Kept in localStorage; moved between instances as a transfer file.
export interface Group {
  name: string
  sheet: string
  members: string[]
}

export type Network = 'publicnet' | 'blackwall'

/** A store of the mod. Its category is not stored: it comes from the items assigned to it. */
export interface Store {
  name: string
  description: string
  network: Network // PublicNet (regular net) or Blackwall (behind the wall)
  createdAt: string
}

export type TagColor = 'gray' | 'brown' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink' | 'red'

/** A custom tag (not the TAG column of the source table). */
export interface TagDef {
  name: string
  color: TagColor
}

export interface CurationState {
  version: 1
  hidden: Record<string, 1>
  groups: Record<string, Group>
  duplicates: Record<string, string> // duplicateId -> mainId
  edits: Record<string, Record<string, string>> // itemId -> column -> new value (TweakDB ID is never edited)
  stores: Record<string, Store>
  storeOf: Record<string, string> // itemId -> storeId (one store per item)
  tags: Record<string, TagDef> // tagId -> tag
  tagsOf: Record<string, string[]> // itemId -> tagIds (many per item)
  updatedAt?: string
  // The source version the ids belong to, and the stable key of every referenced item
  // (see lib/sourceUpdate.ts). When another version is loaded the ids are re-mapped by key.
  source?: { file: string; sha256: string }
  keys?: Record<string, string>
}

export const EMPTY_STATE: CurationState = {
  version: 1, hidden: {}, groups: {}, duplicates: {}, edits: {}, stores: {}, storeOf: {}, tags: {}, tagsOf: {},
}

/** File written by "Export changes" and read by "Import changes". */
export interface TransferFile {
  format: 'agis-curation'
  version: 1
  exportedAt: string
  source: { file: string; sha256: string }
  state: CurationState
  refs: Record<string, string> // itemId -> TweakDB ID (older files only have this)
  keys?: Record<string, string> // itemId -> stable item key, used to re-map ids in another source version
}

export type SortState = { key: string; dir: 1 | -1 } | null

export type RuleOp = 'contains' | 'not_contains' | 'equals' | 'starts' | 'ends' | 'regex' | 'empty' | 'not_empty'

export interface Rule {
  id: string
  column: string // a column key, see view.ts columns
  op: RuleOp
  value: string
}

export interface Filters {
  facets: Record<string, string[]> // column -> allowed values
  rules: Rule[]
  group: 'any' | 'grouped' | 'ungrouped'
  dup: 'any' | 'main' | 'duplicate' | 'unmarked'
  edited: 'any' | 'edited' | 'unedited'
  store: string // 'any' | 'none' | 'assigned' | storeId
  tags: string[] // custom tag ids; the item must have one of them ('__none': no tags)
  update?: 'any' | 'added' | 'updated' // items added or changed by the last source update
}

export const EMPTY_FILTERS: Filters = { facets: {}, rules: [], group: 'any', dup: 'any', edited: 'any', store: 'any', tags: [] }

export type RowSize = 's' | 'm' | 'l' | 'xl'

export interface UiPrefs {
  sheet: string | null
  cat: Record<string, string>
  showHidden: boolean
  onlyHidden?: boolean // show hidden items only
  hideGroups?: boolean // flat list: no group rows, members stand alone (with their group name)
  showDups: boolean
  iconic: 'all' | 'hide' | 'only' // iconic items: show all, hide them, or show only them
  hideStored: boolean // hide items that are already in a store
  sort: SortState
  expandedGroups: Record<string, 1> // groups are collapsed unless listed here
  filters: Record<string, Filters> // per sheet
  page: 'items' | 'stores'
  store?: string | null // open store on the Stores page (null: all stores)
  storeSheet?: Record<string, string> // store -> sheet shown in its table (mixed stores)
  storeFilters?: Record<string, Filters> // "storeId|SHEET" -> filters of a store's table
  columns: Record<string, Record<string, boolean>> // sheet -> column key -> shown (overrides the default)
  widths: Record<string, Record<string, number>> // sheet -> column key -> width in px
  sidebarWidth?: number // px; dragged on the sidebar edge
  iconBody?: 'F' | 'M' // body of the item icons in the table (default: female)
  rowSize?: RowSize // row height of the item table (default: s)
}
