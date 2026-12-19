# Database (data/agis.db)

All the data of the tool is in one SQLite file: `data/agis.db`. It is kept in git.

## 1. Requirements

1. Nothing breaks. The UI, the transfer files (Export / Import changes), the source update dialog and the
   exports (.xlsx, .json, store CSV) work as before.
2. One file holds everything: the source tables (all versions, as read from the .xlsx), our changes and
   the history of the saves. The .xlsx files of the author are not in git (`data/raw` is in `.gitignore`).
3. Input: the "Categorized AIO Command List" .xlsx (Bartovalenza, Nexus mod 521). A new version of the
   file can be imported. Before the import, the tool shows the items that are new, changed, moved and
   removed, and our changes that are affected.
4. Our own data (hidden items, groups, duplicates, edits, stores, tags) does not depend on the Excel row
   of an item. It stays correct when the author adds, removes or moves rows.
5. All browsers and ports (5173, 8765, 8766, other devices on the network) see the same data.

## 2. Research and decisions

| Question | Decision | Reason |
|---|---|---|
| Database | SQLite, Python standard module `sqlite3` | No server and no new dependency. SQLite is made to be an application file format (sqlite.org/appfileformat.html): one file, transactions, it is safe when the program stops. |
| One file | `journal_mode=DELETE` (default), not WAL | WAL makes two more files (`-wal`, `-shm`). With the rollback journal, the database is one file after each transaction. One local user does not need the speed of WAL. |
| Schema changes | `PRAGMA user_version` + numbered migrations in `db.py` | The standard SQLite method. A newer schema is applied when the server starts. |
| Identity of an item | The item key (`SHEET|<TweakDB ID>#<n>`, see `app/src/lib/sourceUpdate.ts`) | The Excel row changes between versions. The key does not. Our tables use the key, not the row. The Python code (`db.item_keys`) makes the same keys as the UI; a test compares the two. |
| Source versions | Each imported .xlsx is a row of `source_version` with its items. The file itself stays in `data/raw` | We can compare any two versions and go back to an old version. The repository is public: the file of the author is not published. |
| Items of a removed row | Our changes for a key that is not in the current version are kept ("orphans") | Before, these changes were lost. Now they come back if the item comes back in a later version, and a report can list them. |
| Who writes | The server only. The UI sends the full state after each action (`PUT /api/state`) | The UI code does not change much: it keeps the same `CurationState` object. The server writes it into tables in one transaction. |
| Two tabs or two devices | A revision number. A save with an old revision gets HTTP 409, and the UI loads the new state | No silent overwrite. |
| Safety | A compressed copy of the state for the last 30 saves (`state_snapshot`), and the browser copy (localStorage) as a cache | Each save can be restored (`python db.py restore <revision>`). |
| Server not available | The UI works as before with localStorage only | Old builds, a server without the database, or no network do not break the tool. |
| Git | The file is binary (`.gitattributes`). `python db.py dump` writes a text copy to compare versions | Git cannot show a diff of a binary file. |

Rejected: a JSON file per change (many files, no transactions); an ORM (new dependency, no gain);
moving the source diff to the server now (the UI diff works and is tested; it can move later).

## 3. Schema (version 2)

Source data (read-only after import):

| Table | Content |
|---|---|
| `source_version` | `id`, `file`, `sha256` (unique), `extracted_at`, `imported_at`, `xlsx` (always NULL since schema 2), `is_current` |
| `source_sheet` | `version_id`, `ord`, `name`, `columns`, `category_column`, `name_column`, `categories` (JSON text) |
| `source_item` | `version_id`, `item_id` (`SHEET:row`), `key`, `sheet`, `ord`, `row`, `num`, `section`, `category`, `tweak_id`, `ids`, `cells` (JSON text, column order kept) |
| `source_update` | `id`, `from_version`, `to_version`, `applied_at`, `report` (the report of the update dialog) |

Our data (by item key):

| Table | Content |
|---|---|
| `store` | `id`, `name`, `description`, `network` (`publicnet` / `blackwall`), `created_at` |
| `tag` | `id`, `name`, `color` |
| `grp` | `id`, `name`, `sheet` |
| `grp_member` | `group_id`, `key`, `ord` (one group for each key) |
| `curated_item` | `key`, `hidden`, `store_id`, `duplicate_of` (key of the main item) |
| `item_edit` | `key`, `col`, `value` (a value changed by hand) |
| `item_tag` | `key`, `tag_id`, `ord` |

Service tables: `meta` (`revision`, `updated_at`), `save_log` (revision, time, client, counts),
`state_snapshot` (revision, time, compressed state).

## 4. API

| Request | Function |
|---|---|
| `GET /api/state` | `{revision, state}`. `state` is the `CurationState` of the UI, with the item ids of the current source version. Revision 0 = no data yet. |
| `PUT /api/state` | Body `{baseRevision, state, client}`. Writes the state. 409 if `baseRevision` is old or if the state is for another source version. Returns `{revision, updatedAt}`. |
| `GET /data/source.json` | The current source version, made from the database. |
| `GET /data/source-update.json` | The report of the last source update. |
| `POST /api/source/preview`, `/api/source/apply` | As before. Apply also writes the new version into the database. |

## 5. Rules of a save

- The state of the UI has only the items of the current version. A save replaces the rows of these items.
  It does not change the rows of orphan keys.
- Stores and tags: the saved list replaces the list. A store that is removed is removed from the orphans too.
- Groups: a group that is not in the saved state is removed if it has an item of the current version.
- Duplicates: a duplicate always gets the store of its main item (no store when the main has none).
  The UI applies the same rule after each action.
  A group with only orphan members stays.

## 6. Update of the source table (new file of the author)

The dialog Data → Update source table works as before:
1. The server reads the file (`/api/source/preview`). The UI shows the items that are added, removed,
   changed (each field, old → new) and moved, the changes that point to removed items, and the conflicts
   (fields that we edited and that the author changed too).
2. Apply: the server adds the version to the database and makes it current. The UI sends the state with the
   new ids. Because our tables use the item key, most rows do not change.

## 7. Commands

    python db.py status                 # versions, revision, counts, orphans
    python db.py import-state FILE      # write a state or an "agis-curation" transfer file (new revision)
    python db.py export-state FILE      # write the current state as a transfer file
    python db.py restore REVISION       # write the snapshot of an old revision as a new revision
    python db.py dump [FILE]            # text copy of the database, to compare in git
