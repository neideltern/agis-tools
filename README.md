# AGIS item curator

A local web tool to sort the raw Cyberpunk 2077 item list (AIO Command List .xlsx)
into a clean set for the A.G.I.S. stores.

## Data

- **Source table**: `data/source.json`, built from `data/raw/*.xlsx` by `scripts/extract.py`.
  Read-only: the tool never changes it.
- **Changes**: hidden items, groups and duplicate marks. They are saved in the
  browser (`localStorage`, key `agis-curation:v1`) after every action.
  - `hidden`: `{ itemId: 1 }`
  - `groups`: `{ groupId: { name, sheet, members: [itemId] } }`, for example tiers or skins of one item
  - `duplicates`: `{ duplicateId: mainId }`

  The item id is `SHEET:excelRow` (for example `WEAPONS:6`).
- **Modified table**: source + changes. Data → Download .xlsx / .json. The xlsx has
  STATUS, GROUP, DUPLICATE OF and TWEAKDB ID columns, all source columns and a GROUPS sheet.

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
  Each action shows a toast with Undo.
- Tiers use the in-game rarity colours: Tier 1 grey, 2 green, 3 blue, 4 purple, 5 orange.
  Iconic items get a gold star.
- **Filters**: value lists for short columns (TIER, TAG, TYPE…), group and duplicate state,
  and rules (`contains`, `equals`, `starts with`, `matches regex`, `is empty`…). All must match.
  Filters are kept per sheet.
- **Search syntax**: `word`, `-word`, `"two words"`, `column:value` (column name prefix,
  for example `tier:5`, `tag:2.0`), `id:` (TweakDB ID), `name:`, `cmd:`, and `-tag:patch` to exclude.
- Keys: `/` search, `Esc` clear selection, `⌘Z` undo.

If a new .xlsx version moves rows, the `SHEET:row` ids change. Export the changes
before you extract the new version, then import them: they are matched by TweakDB ID.
