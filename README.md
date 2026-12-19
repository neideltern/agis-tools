# AGIS item curator

A local web tool to sort the raw Cyberpunk 2077 item list (AIO Command List .xlsx)
into a clean set for the A.G.I.S. stores.

## Data

- **Source table**: the AIO command list .xlsx in `data/raw`. `data/current.json` (kept in git) names
  the version in use and its hash. `data/source.json` is read from it by `scripts/extract.py`;
  `server.py` rebuilds it on start when it is missing or does not match `data/current.json`.
  The .xlsx files are never changed: a new version is added next to the old ones.
- **Database**: `data/agis.db` (SQLite, one file, kept in git) holds all source versions (with the .xlsx)
  and the changes, by item key. Design, tables and commands (`python db.py status`, `restore`, `dump`):
  [docs/database.md](docs/database.md).
- **Changes**: hidden items, groups, duplicate marks, field edits, stores and custom tags. After every action
  they are saved in the database (`PUT /api/state`) and in the browser (`localStorage`, key `agis-curation:v1`).
  The browser copy is a cache: the tool works with it alone when the server has no database.
  - `hidden`: `{ itemId: 1 }`
  - `groups`: `{ groupId: { name, sheet, members: [itemId] } }`, for example tiers or skins of one item
  - `duplicates`: `{ duplicateId: mainId }`
  - `edits`: `{ itemId: { column: newValue } }`, values changed by hand
  - `stores`: `{ storeId: { name, description, network: "publicnet" | "blackwall", createdAt } }`
  - `storeOf`: `{ itemId: storeId }`, one store per item
  - `tags`: `{ tagId: { name, color } }`, custom tags (not the TAG column of the source)
  - `tagsOf`: `{ itemId: [tagId] }`, many tags per item

  The item id is `SHEET:excelRow` (for example `WEAPONS:6`). The changes also keep the source version
  they were made for (`source`) and a stable key for every item they point to (`keys`,
  `SHEET|<TweakDB ID>#<n>`, or `SHEET|n:<name>:<command hash>#<n>` for items without a TweakDB ID;
  `<n>` tells repeated rows apart). When another version is loaded, the ids are re-mapped by key.
- **Modified table**: source + changes. Data → Download .xlsx / .json. The xlsx has
  STATUS, STORE, CUSTOM TAGS, GROUP, DUPLICATE OF, TWEAKDB ID and EDITED FIELDS columns, all source columns,
  a GROUPS sheet and a STORES sheet (name, network, category, description, item TweakDB IDs). Cells edited by hand have an amber fill and a comment with the source value.
  The .json has `edited` (column names), `original` (source values), `storeId`, `storeName` and
  `customTags` for each item, a `stores` list and the `customTags` definitions.

### Item icons

`data/icons` (kept in git) has an icon for each item that has one: `<TweakDB ID without "Items.">_F.webp`
(female body) and `_M.webp` (male body), max 160 px, and `index.json` (`{ "<id>": "F" | "M" | "FM" }`).
Clothing icons come from the A.G.I.S. reskin reports (PNG files `<id>_F.png`, `<id>_M.png`). The other icons come from the
icon atlases of the game (`base\gameplay\gui\common\icons\`): the TweakDB record of the item gives the atlas part
(`iconPath`, `icon`, or the entity and appearance names). These items have one look for the two bodies, thus they have only
the female icon file. A recipe gets the icon of the item that it makes. The game has no inventory icon for shards (`Gen_Readable`):
all shards get the icon `loa_shard` of the game atlas. The items that are not in TweakDB have no icon.
To add or replace icons:

    .venv/bin/python scripts/import_icons.py <folder with PNG icons> [...] [--clean]

The script reads the folders recursively, cuts the empty borders, writes WebP files and the index.
`--clean` removes icons that are not in the input. A sheet with icons gets the **ICON** column;
hover an icon to see the female and male icons at full size. Display → Item icons selects the body. Display → Row size sets the row height of the table:
S 40 px (default), M 48 px, L 56 px, XL 64 px; the icons grow with the rows.

The category column of the sheet (SLOT, TYPE or CATEGORY) is shown in every view, next to TWEAKDB ID.
A click on its cell opens the list of the sheet's categories: the choice is a manual edit
(amber mark, Undo), and the item moves to the new category.

### Move changes to another instance

Not needed: all windows, ports and devices use the same database `data/agis.db`.
For a file copy: `python db.py export-state FILE` and `python db.py import-state FILE`
(format `agis-curation` v1, also the files of older versions of the tool).

### Update the source table

Data → **Update source table…**, then choose the new .xlsx. Before anything is saved the dialog shows:

- items **added**, **removed**, **changed** (each changed field, old → new) and **moved** to another sheet;
- your changes that point to removed items and will be dropped;
- **conflicts**: fields you edited whose source value changed too. Keep your value or use the new one.

**Apply update** stores the file in `data/raw`, points `data/current.json` to it, writes the report to
`data/source-update.json` and moves your changes to the new rows. Data → **Last source update…**
shows the report again; Advanced → Last source update filters the added or changed items in the table.

### Work on several computers

Commit `data/agis.db`, `data/current.json` and `data/source-update.json`, then `git pull`
on the other computer and restart `server.py`. The source table comes from the database, so the .xlsx
is not needed there. `data/raw` (the .xlsx of the author) is not in git: the repository is public.
The changes are in `data/agis.db`: commit it and `git pull` it like the other files.

With no source table at all (fresh clone without the .xlsx) the UI asks to upload it first.

The database keeps the last 30 saves: `python db.py restore <revision>`.

## Stack

- Server: Python 3 (`http.server`) + `openpyxl`, file `server.py`. Data: SQLite (`db.py`, `data/agis.db`).
- UI: React 19 + TypeScript + Vite, Tailwind CSS 4, shadcn/ui (Base UI),
  `@tanstack/react-virtual` for long tables. Source in `app/`, build in `web/dist/`.

## Run

    python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
    (cd app && npm install && npm run build) # builds the UI into web/dist
    .venv/bin/python server.py               # http://localhost:8765, builds data/source.json if needed

**Local network.** The server listens on all network interfaces. At start it finds this computer's IP
on the local network and prints the address for other devices (phone, tablet, another computer):

    AGIS item curator: http://localhost:8765
      on the local network: http://192.168.1.20:8765

The IP is found again at each start, so it follows the computer to another network.
`server.py 8765 --local` keeps it to this computer. On macOS, allow incoming connections for Python
if the firewall asks. All devices see the same changes (database on this computer).

`scripts/extract.py [file.xlsx]` writes `data/source.json` by hand (default: the file in `data/current.json`).

To change the UI, keep `server.py` running and start Vite with hot reload:

    cd app && npm run dev                    # http://localhost:5173 (and the Network address), proxies to :8765

All ports and devices (dev server 5173, built UI 8765, other computers) use the same database.
When another window saved first, the save gets HTTP 409 and the window loads the newest data;
its own copy stays in the browser backup (`agis-curation:v1:backup-<time>`, one per browser).

Code map: `db.py` (database), `app/src/lib/serverState.ts` (server save), `app/src/lib/curation.ts` (load, undo, save, re-map on a new source version),
`app/src/lib/storage.ts` (localStorage), `app/src/lib/sourceUpdate.ts` (item keys,
source diff, re-mapping), `app/src/components/SourceUpdate.tsx` (update dialog, first run), `app/src/lib/filters.ts` (tiers, filters, search syntax),
`app/src/lib/view.ts` (sort, groups), `app/src/lib/icons.ts` (item icons), `app/src/lib/storeCsv.ts` (store CSV), `app/src/components/`, `app/src/App.tsx`.

## Use

- **Sidebar**: sheets (WEAPONS, MODS, CYBERWARE, CLOTHES, CRAFTING, VEHICLES, MISC, PROGRESS),
  Stores, and below them the list of the open one: the categories of the open sheet
  (the TYPE / SLOT / CATEGORY column) or, on the Stores page, the stores.
  The sheet and category counters show how many items the table would show there with the current search, filters
  and display options (hidden and duplicate items count only when shown).
  `⌘B` or the button in the header collapses the sidebar to icons. Drag the sidebar edge to resize it
  (the width is kept); a click on the edge collapses it.
- **Toolbar**: search, one filter button per short column (TIER, TAG…), Store, Custom tags and
  **Advanced** (group, duplicate and edit state, rules). **Display** (hidden items or only hidden items, duplicates, hide grouping: a flat list with the group name next to each member,
  hide items in a store, iconic items) and **Columns** are on the right.
  The footer shows how many items are shown, active, hidden, duplicates and groups.
- Click a row to select it, Shift+click to select a range, header checkbox = all visible.
- Bulk bar: × (clear selection), Hide / Restore, Group / Leave group, Duplicates… / Not a duplicate,
  and **Edit…**: Store…, Custom tags… or any field of the sheet.
  On narrow screens the bar keeps one row and shows icons only (hover for the name).
  **Group** makes a group at once, named after the items (groups already in the selection are merged
  into the first one, which keeps its name); click the group name to rename it.
  Groups are collapsed by default; click the arrow to expand one. The group counter reads `12 (14)`:
  members shown with the current search, filters and display options (members in the whole group).
  Duplicates nest under their main item the same way: the main has an arrow and a `2 (3)` counter
  of its duplicates, collapsed by default, and the duplicate rows keep their red tint. They are in the
  table only with **Display → Duplicates** on; a duplicate whose main is filtered out stands alone.
  Each action shows a toast with Undo.
- **Edit fields**: double-click a cell, then Enter to save or Esc to cancel. The ↺ button in the
  editor returns the source value. Every column can be edited except TWEAKDB ID and COMMAND
  (COMMAND holds the TweakDB ID). Editing the category column moves the item to that category.
  Bulk bar → Edit… → a field sets that column on all selected items.
  Edited cells have an amber tint and a corner mark; the tooltip shows the source value.
  The STATUS column shows an "edited" badge with the list of changes.
- Tiers use the in-game rarity colours: Tier 1 grey, 2 green, 3 blue, 4 purple, 5 orange.
  Iconic items get a gold star.
- **Filters**: value lists for short columns (TIER, TAG, NOTES…), Store, Custom tags; Advanced has group,
  duplicate and edit state, and rules (`contains`, `equals`, `starts with`, `matches regex`, `is empty`…). All must match.
  Filters are kept per sheet.
- **Search syntax**: `word`, `-word`, `"two words"`, `column:value` (column name prefix,
  for example `tier:5`, `tag:2.0`), `id:` (TweakDB ID), `name:`, `cmd:`, and `-tag:patch` to exclude.
- **Display → Iconic items**: All, Hide or Only; hides iconic items or show only them (applies to all sheets).
- **Stores** (sidebar → Stores): the sidebar lists the stores (dot = network, count = items).
  **New store** at the top asks for a name, an optional description and the network
  (PublicNet or Blackwall). **All stores** shows a card per store. The item category is not typed in:
  it is made from the items in the store (sheet / sub-category with counts; "Mixed" when
  the items come from more than one sheet). The ⋯ button of a store (on hover) has Edit… and
  Delete… (items stay in the table).
  **Export CSV** (in the ⋯ menu, on the store card, or at the top of an open store) downloads
  `agis-store-<name>.csv` with the items of that store only, edits applied: SHEET, CATEGORY, NAME,
  TWEAKDB ID, STATUS (active / hidden / duplicate), CUSTOM TAGS, GROUP, the other source columns
  (a mixed store gets the columns of all its sheets) and COMMAND. UTF-8 with a BOM, so Excel opens it right.
  Click a store to open its items: the table of the store, with its own search and filters
  (kept per store and sheet). A store with items from more than one sheet has a sheet switcher.
- **Store column**: a dropdown in each row puts the item in one store or takes it out.
  Bulk bar → Edit… → **Store…** does the same for all selected items, or creates a new store with them.
  A main item takes all its duplicates along, and a fully selected group (its header checkbox) all its
  members, also those the search, filters or display options keep out of view. The bulk bar and the
  Store dialog show this as `3 (7)`: selected on screen (with those out of view); the toast says how many.
  The Store filter shows items of one store, of any store or with no store.
  **Display → Hide items in a store** hides items that already have a store (what is left to sort).
  It is not applied while the Store filter is set to a store or to "In any store".
- **CUSTOM TAGS column**: a multi-select like in Notion. Click the cell, type to search,
  Enter to add the tag or create a new one, Backspace removes the last tag, ↑/↓ move.
  The ⋯ button on a tag renames it, changes its colour or deletes it (from all items).
  Bulk bar → Edit… → **Custom tags…** adds or removes tags on all selected items (a dash = some of them have it).
  The Custom tags filter shows items with any of the chosen tags, or with no tags.
- **Columns** menu: show or hide columns (per sheet; COMMAND is hidden by default), reset widths.
  Drag the right edge of a column header to resize it. Widths are kept per sheet.
- Keys: `/` search, `Esc` clear selection, `⌘Z` undo; with items selected, `G` Group, `D` Duplicates… and `S` Store…;
  with nothing selected, `S` New store (any keyboard layout).

If a new .xlsx version moves rows, the `SHEET:row` ids change. The database keeps the changes by item key,
so they stay with their items.
