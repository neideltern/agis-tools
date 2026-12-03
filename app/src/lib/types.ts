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

export interface CurationState {
  version: 1
  hidden: Record<string, 1>
  groups: Record<string, Group>
  duplicates: Record<string, string> // duplicateId -> mainId
  edits: Record<string, Record<string, string>> // itemId -> column -> new value (TweakDB ID is never edited)
  updatedAt?: string
}

export const EMPTY_STATE: CurationState = { version: 1, hidden: {}, groups: {}, duplicates: {}, edits: {} }

/** File written by "Export changes" and read by "Import changes". */
export interface TransferFile {
  format: 'agis-curation'
  version: 1
  exportedAt: string
  source: { file: string; sha256: string }
  state: CurationState
  refs: Record<string, string> // itemId -> TweakDB ID, used to re-map ids in another source version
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
}

export const EMPTY_FILTERS: Filters = { facets: {}, rules: [], group: 'any', dup: 'any', edited: 'any' }

export interface UiPrefs {
  sheet: string | null
  cat: Record<string, string>
  showHidden: boolean
  showDups: boolean
  showCommand: boolean
  iconic: 'all' | 'hide' | 'only' // iconic items: show all, hide them, or show only them
  sort: SortState
  expandedGroups: Record<string, 1> // groups are collapsed unless listed here
  filters: Record<string, Filters> // per sheet
}
