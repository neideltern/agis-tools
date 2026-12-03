# AGIS item curator

A local web tool to sort the raw Cyberpunk 2077 item list (AIO Command List .xlsx)
into a clean set for the A.G.I.S. stores.

## Data

- **Source table**: `data/source.json`, built from `data/raw/*.xlsx` by `scripts/extract.py`.
  Read-only: the tool never changes it.
- **Changes**: hidden items, groups, duplicate marks and field edits. They are saved in the
  browser (`localStorage`, key `agis-curation:v1`) after every action.
  - `hidden`: `{ itemId: 1 }`
  - `groups`: `{ groupId: { name, sheet, members: [itemId] } }`, for example tiers or skins of one item
  - `duplicates`: `{ duplicateId: mainId }`
  - `edits`: `{ itemId: { column: newValue } }`, values changed by hand

  The item id is `SHEET:excelRow` (for example `WEAPONS:6`).
- **Modified table**: source + changes. Data → Download .xlsx / .json. The xlsx has
  STATUS, GROUP, DUPLICATE OF, TWEAKDB ID and EDITED FIELDS columns, all source columns
  and a GROUPS sheet. Cells edited by hand have an amber fill and a comment with the source value.
  The .json has `edited` (column names) and `original` (source values) for each item.

### Move changes to another instance

1. Data → **Export changes…** writes `agis-changes-<date>.json`
   (format `agis-curation` v1: the changes, the source file hash and the TweakDB ID of every referenced item).
2. In the other instance: Data → **Import changes…**, then **Replace** or **Merge**.

If the other instance uses a different version of the source table, ids are matched
again by TweakDB ID. The import dialog lists items it cannot find.

Browser storage can be cleared by the browser. Export your changes to keep a copy.

## Stack

- Server: Python 3 (`http.server`) + `openpyxl`, file `server.py`. The server has no state.
- UI: React 19 + TypeScript + Vite, Tailwind CSS 4, shadcn/ui (Base UI),
  `@tanstack/react-virtual` for long tables. Source in `app/`, build in `web/dist/`.

## Run

    python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
    .venv/bin/python scripts/extract.py      # makes data/source.json (again when the .xlsx changes)
    (cd app && npm install && npm run build) # builds the UI into web/dist
    .venv/bin/python server.py               # http://localhost:8765

To change the UI, keep `server.py` running and start Vite with hot reload:

    cd app && npm run dev                    # http://localhost:5173, proxies /api and /data to :8765

Note: the dev server (port 5173) and the built UI (port 8765) are different origins,
so each has its own browser storage. Use Export / Import changes to move data between them.

Code map: `app/src/lib/curation.ts` (load, undo, save), `app/src/lib/storage.ts`
(localStorage, transfer files), `app/src/lib/filters.ts` (tiers, filters, search syntax),
`app/src/lib/view.ts` (sort, groups), `app/src/components/`, `app/src/App.tsx`.

## Use

- Tabs = sheets (WEAPONS, MODS, CYBERWARE, CLOTHES, CRAFTING, VEHICLES, MISC, PROGRESS).
  Sub-tabs = the TYPE / SLOT / CATEGORY column of the sheet.
- Click a row to select it, Shift+click to select a range, header checkbox = all visible.
- Bulk bar: Hide / Restore, Group… / Leave group, Duplicates… / Not a duplicate.
  Groups are collapsed by default; click the arrow to expand one.
  Each action shows a toast with Undo.
- **Edit fields**: double-click a cell, then Enter to save or Esc to cancel. The ↺ button in the
  editor returns the source value. Every column can be edited except TWEAKDB ID and COMMAND
  (COMMAND holds the TweakDB ID). Editing the category column moves the item to that sub-tab.
  "Edit field…" in the bulk bar sets one column on all selected items.
  Edited cells have an amber tint and a corner mark; the tooltip shows the source value.
  The STATUS column shows an "edited" badge with the list of changes.
- Tiers use the in-game rarity colours: Tier 1 grey, 2 green, 3 blue, 4 purple, 5 orange.
  Iconic items get a gold star.
- **Filters**: value lists for short columns (TIER, TAG, TYPE…), group, duplicate and edit state,
  and rules (`contains`, `equals`, `starts with`, `matches regex`, `is empty`…). All must match.
  Filters are kept per sheet.
- **Search syntax**: `word`, `-word`, `"two words"`, `column:value` (column name prefix,
  for example `tier:5`, `tag:2.0`), `id:` (TweakDB ID), `name:`, `cmd:`, and `-tag:patch` to exclude.
- **Hide iconic / Only iconic** toggles in the toolbar hide iconic items or show only them (applies to all sheets).
- Keys: `/` search, `Esc` clear selection, `⌘Z` undo.

If a new .xlsx version moves rows, the `SHEET:row` ids change. Export the changes
before you extract the new version, then import them: they are matched by TweakDB ID.
