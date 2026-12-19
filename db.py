#!/usr/bin/env python3
"""The database of the AGIS item curator: data/agis.db (SQLite, one file, kept in git).

Design: docs/database.md. The source tables (all versions, read from the .xlsx) and our changes
(by item key, not by Excel row) are in this one file. The .xlsx files of the author stay in data/raw
(not in git): the database keeps only the name and hash of the file. Only server.py and this file write to it.

Usage:
  python db.py status
  python db.py import-state FILE      (a CurationState or an "agis-curation" transfer file)
  python db.py export-state FILE
  python db.py restore REVISION
  python db.py dump [FILE]
"""
import datetime
import json
import sqlite3
import sys
import threading
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "data" / "agis.db"
SNAPSHOTS_KEPT = 30
STATE_KEYS = ("hidden", "groups", "duplicates", "edits", "stores", "storeOf", "tags", "tagsOf")

_write_lock = threading.Lock()  # one writer at a time in this process (SQLite also locks the file)


class Conflict(Exception):
    """The save is based on an old revision or another source version (HTTP 409)."""

    def __init__(self, msg, revision):
        super().__init__(msg)
        self.revision = revision


# ---------------------------------------------------------------------------------------------
# Item keys: the same algorithm as app/src/lib/sourceUpdate.ts (itemKeys). A test compares them.

def _imul(a, b):
    return (a * b) & 0xFFFFFFFF


def cyrb53(s):
    """cyrb53 of a JS string (UTF-16 code units), as a base-36 string."""
    h1, h2 = 0xDEADBEEF, 0x41C6CE57
    b = s.encode("utf-16-le")
    for i in range(0, len(b), 2):
        c = b[i] | (b[i + 1] << 8)
        h1 = _imul(h1 ^ c, 2654435761)
        h2 = _imul(h2 ^ c, 1597334677)
    h1 = _imul(h1 ^ (h1 >> 16), 2246822507) ^ _imul(h2 ^ (h2 >> 13), 3266489909)
    h2 = _imul(h2 ^ (h2 >> 16), 2246822507) ^ _imul(h1 ^ (h1 >> 13), 3266489909)
    n = 4294967296 * (2097151 & h2) + h1
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = ""
    while True:
        n, r = divmod(n, 36)
        out = digits[r] + out
        if n == 0:
            return out


def _identity(it, sh):
    if it["tweakId"]:
        return it["tweakId"]
    name = (sh["nameColumn"] and it["cells"].get(sh["nameColumn"])) or ""
    cmd = it["cells"].get("COMMAND")
    if cmd is None:
        cmd = json.dumps(it["cells"], ensure_ascii=False, separators=(",", ":"))
    return f"n:{name}:{cyrb53(cmd)}"


def item_keys(table):
    """item id -> item key for every item of a source table (dict of scripts/extract.py)."""
    out = {}
    for sh in table["sheets"]:
        seen = {}
        for it in sh["items"]:
            ident = _identity(it, sh)
            n = seen.get(ident, 0) + 1
            seen[ident] = n
            out[it["id"]] = f"{sh['name']}|{ident}#{n}"
    return out


# ---------------------------------------------------------------------------------------------
# Schema

MIGRATIONS = [
    # version 1
    """
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE source_version (
      id INTEGER PRIMARY KEY, file TEXT NOT NULL, sha256 TEXT NOT NULL UNIQUE, extracted_at TEXT,
      imported_at TEXT NOT NULL, xlsx BLOB, is_current INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE source_sheet (
      version_id INTEGER NOT NULL REFERENCES source_version(id) ON DELETE CASCADE, ord INTEGER NOT NULL,
      name TEXT NOT NULL, columns TEXT NOT NULL, category_column TEXT, name_column TEXT, categories TEXT NOT NULL,
      PRIMARY KEY (version_id, name));
    CREATE TABLE source_item (
      version_id INTEGER NOT NULL REFERENCES source_version(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL, key TEXT NOT NULL, sheet TEXT NOT NULL, ord INTEGER NOT NULL,
      row INTEGER, num INTEGER, section INTEGER, category TEXT, tweak_id TEXT, ids TEXT NOT NULL, cells TEXT NOT NULL,
      PRIMARY KEY (version_id, item_id), UNIQUE (version_id, key));
    CREATE INDEX source_item_key ON source_item(key);
    CREATE TABLE source_update (
      id INTEGER PRIMARY KEY, from_version INTEGER, to_version INTEGER NOT NULL, applied_at TEXT NOT NULL,
      report TEXT NOT NULL);

    CREATE TABLE store (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      network TEXT NOT NULL CHECK (network IN ('publicnet', 'blackwall')), created_at TEXT NOT NULL);
    CREATE TABLE tag (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
    CREATE TABLE grp (id TEXT PRIMARY KEY, name TEXT NOT NULL, sheet TEXT NOT NULL);
    CREATE TABLE grp_member (
      group_id TEXT NOT NULL REFERENCES grp(id) ON DELETE CASCADE, key TEXT NOT NULL UNIQUE, ord INTEGER NOT NULL,
      PRIMARY KEY (group_id, key));
    CREATE TABLE curated_item (
      key TEXT PRIMARY KEY, hidden INTEGER NOT NULL DEFAULT 0,
      store_id TEXT REFERENCES store(id) ON DELETE SET NULL, duplicate_of TEXT);
    CREATE TABLE item_edit (key TEXT NOT NULL, col TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (key, col));
    CREATE TABLE item_tag (
      key TEXT NOT NULL, tag_id TEXT NOT NULL REFERENCES tag(id) ON DELETE CASCADE, ord INTEGER NOT NULL,
      PRIMARY KEY (key, tag_id));

    CREATE TABLE save_log (revision INTEGER PRIMARY KEY, saved_at TEXT NOT NULL, client TEXT, counts TEXT NOT NULL);
    CREATE TABLE state_snapshot (revision INTEGER PRIMARY KEY, saved_at TEXT NOT NULL, state BLOB NOT NULL);
    INSERT INTO meta VALUES ('revision', '0'), ('updated_at', '');
    """,
    # version 2: the .xlsx of the author is not kept in the database (the database is in a public repository)
    """
    UPDATE source_version SET xlsx = NULL;
    """,
]


def connect(path=DB_PATH):
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path, timeout=30, check_same_thread=False)
    con.execute("PRAGMA journal_mode=DELETE")  # one file: no -wal / -shm files next to it
    con.execute("PRAGMA foreign_keys=ON")
    con.execute("PRAGMA synchronous=FULL")
    ver = con.execute("PRAGMA user_version").fetchone()[0]
    for i in range(ver, len(MIGRATIONS)):
        with con:
            con.executescript("BEGIN;" + MIGRATIONS[i] + f";PRAGMA user_version={i + 1};COMMIT;")
    if ver < 2 <= len(MIGRATIONS):
        con.execute("VACUUM")  # remove the free pages of the .xlsx bytes from the file
    return con


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _meta(con, key):
    r = con.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    return r[0] if r else None


def revision(con):
    return int(_meta(con, "revision") or 0)


# ---------------------------------------------------------------------------------------------
# Source versions

def current_version(con):
    """(id, file, sha256) of the current source version, or None."""
    return con.execute("SELECT id, file, sha256 FROM source_version WHERE is_current=1").fetchone()


def add_version(con, table, xlsx_bytes=None, make_current=True):
    """Store a source table (dict of scripts/extract.py). Returns the version id.
    xlsx_bytes is not stored: the file of the author stays in data/raw, outside git."""
    meta = table["meta"]
    with _write_lock, con:
        row = con.execute("SELECT id FROM source_version WHERE sha256=?", (meta["sha256"],)).fetchone()
        if row:
            vid = row[0]
            con.execute("UPDATE source_version SET file=? WHERE id=?", (meta["file"], vid))
        else:
            vid = con.execute(
                "INSERT INTO source_version (file, sha256, extracted_at, imported_at, xlsx) VALUES (?,?,?,?,?)",
                (meta["file"], meta["sha256"], meta.get("extractedAt"), now(), None)).lastrowid
            keys = item_keys(table)
            for so, sh in enumerate(table["sheets"]):
                con.execute("INSERT INTO source_sheet VALUES (?,?,?,?,?,?,?)", (
                    vid, so, sh["name"], json.dumps(sh["columns"], ensure_ascii=False), sh["categoryColumn"],
                    sh["nameColumn"], json.dumps(sh["categories"], ensure_ascii=False)))
                con.executemany("INSERT INTO source_item VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", [
                    (vid, it["id"], keys[it["id"]], sh["name"], io, it["row"], it["num"], it["section"],
                     it["category"], it["tweakId"], json.dumps(it["ids"], ensure_ascii=False),
                     json.dumps(it["cells"], ensure_ascii=False, separators=(",", ":")))
                    for io, it in enumerate(sh["items"])])
        if make_current:
            con.execute("UPDATE source_version SET is_current = (id = ?)", (vid,))
    _source_cache.clear()
    return vid


_source_cache = {}  # version id -> bytes of source.json


def source_json(con, vid=None):
    """The source table of a version as the bytes of data/source.json (same layout as extract.py)."""
    if vid is None:
        cur = current_version(con)
        if not cur:
            return None
        vid = cur[0]
    if vid in _source_cache:
        return _source_cache[vid]
    file, sha, extracted = con.execute(
        "SELECT file, sha256, extracted_at FROM source_version WHERE id=?", (vid,)).fetchone()
    sheets = []
    for name, cols, cc, nc, cats in con.execute(
            "SELECT name, columns, category_column, name_column, categories FROM source_sheet "
            "WHERE version_id=? ORDER BY ord", (vid,)):
        items = [{"id": r[0], "row": r[1], "num": r[2], "section": r[3], "category": r[4], "tweakId": r[5],
                  "ids": json.loads(r[6]), "cells": json.loads(r[7])}
                 for r in con.execute("SELECT item_id, row, num, section, category, tweak_id, ids, cells "
                                      "FROM source_item WHERE version_id=? AND sheet=? ORDER BY ord", (vid, name))]
        sheets.append({"name": name, "columns": json.loads(cols), "categoryColumn": cc, "nameColumn": nc,
                       "categories": json.loads(cats), "items": items})
    out = {"meta": {"file": file, "sha256": sha, "extractedAt": extracted}, "sheets": sheets}
    body = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode()
    _source_cache[vid] = body
    return body


def add_update_report(con, report, to_vid, from_vid=None):
    with _write_lock, con:
        con.execute("INSERT INTO source_update (from_version, to_version, applied_at, report) VALUES (?,?,?,?)",
                    (from_vid, to_vid, now(), json.dumps(report, ensure_ascii=False)))


def last_update_report(con):
    r = con.execute("SELECT report FROM source_update ORDER BY id DESC LIMIT 1").fetchone()
    return r[0] if r else None


# ---------------------------------------------------------------------------------------------
# State (CurationState of the UI) <-> tables

def _current_keys(con, vid):
    rows = con.execute("SELECT item_id, key FROM source_item WHERE version_id=?", (vid,)).fetchall()
    return {i: k for i, k in rows}


def get_state(con):
    """{revision, state}: the changes with the item ids of the current source version."""
    rev = revision(con)
    cur = current_version(con)
    if not cur:
        return {"revision": rev, "state": None}
    vid, file, sha = cur
    id_of = {k: i for i, k in _current_keys(con, vid).items()}
    st = {"version": 1, "hidden": {}, "groups": {}, "duplicates": {}, "edits": {}, "stores": {}, "storeOf": {},
          "tags": {}, "tagsOf": {}}
    for sid, name, desc, net, created in con.execute(
            "SELECT id, name, description, network, created_at FROM store ORDER BY rowid"):
        st["stores"][sid] = {"name": name, "description": desc, "network": net, "createdAt": created}
    for tid, name, color in con.execute("SELECT id, name, color FROM tag ORDER BY rowid"):
        st["tags"][tid] = {"name": name, "color": color}
    for key, hidden, store_id, dup in con.execute(
            "SELECT key, hidden, store_id, duplicate_of FROM curated_item ORDER BY rowid"):
        i = id_of.get(key)
        if not i:
            continue
        if hidden:
            st["hidden"][i] = 1
        if store_id:
            st["storeOf"][i] = store_id
        if dup and id_of.get(dup):
            st["duplicates"][i] = id_of[dup]
    for key, col, value in con.execute("SELECT key, col, value FROM item_edit ORDER BY rowid"):
        i = id_of.get(key)
        if i:
            st["edits"].setdefault(i, {})[col] = value
    for key, tag_id in con.execute("SELECT key, tag_id FROM item_tag ORDER BY key, ord"):
        i = id_of.get(key)
        if i:
            st["tagsOf"].setdefault(i, []).append(tag_id)
    for gid, name, sheet in con.execute("SELECT id, name, sheet FROM grp ORDER BY rowid"):
        members = [id_of[k] for (k,) in con.execute(
            "SELECT key FROM grp_member WHERE group_id=? ORDER BY ord", (gid,)) if k in id_of]
        if len(members) >= 2:
            st["groups"][gid] = {"name": name, "sheet": sheet, "members": members}
    keys = {}
    key_of = {i: k for k, i in id_of.items()}
    for i in _referenced(st):
        keys[i] = key_of[i]
    st["updatedAt"] = _meta(con, "updated_at") or None
    st["source"] = {"file": file, "sha256": sha}
    st["keys"] = keys
    return {"revision": rev, "state": st}


def _referenced(st):
    ids = set(st["hidden"]) | set(st["edits"]) | set(st["storeOf"]) | set(st["tagsOf"])
    for d, m in st["duplicates"].items():
        ids.update((d, m))
    for g in st["groups"].values():
        ids.update(g["members"])
    return ids


def _check_state(st):
    if not isinstance(st, dict):
        raise ValueError("state must be an object")
    for k in STATE_KEYS:
        if not isinstance(st.get(k, {}), dict):
            raise ValueError(f"bad {k}")


def put_state(con, st, base_revision, client=""):
    """Write the changes of the UI. Raises Conflict (old revision or other source) or ValueError."""
    _check_state(st)
    with _write_lock:
        cur = current_version(con)
        if not cur:
            raise ValueError("no source table")
        vid, _file, sha = cur
        rev = revision(con)
        if base_revision is not None and int(base_revision) != rev:
            raise Conflict(f"the data changed (revision {rev}); load it again", rev)
        if st.get("source") and st["source"].get("sha256") and st["source"]["sha256"] != sha:
            raise Conflict("the state is for another source version; load it again", rev)
        key_of = _current_keys(con, vid)

        def k(i):
            if i not in key_of:
                raise ValueError(f"unknown item id {i}")
            return key_of[i]

        stores = st.get("stores") or {}
        tags = st.get("tags") or {}
        groups = st.get("groups") or {}
        with con:
            cur_keys = "SELECT key FROM source_item WHERE version_id=%d" % vid
            # stores and tags: the saved list replaces the list
            con.execute("DELETE FROM store WHERE id NOT IN (SELECT value FROM json_each(?))", (json.dumps(list(stores)),))
            for sid, s in stores.items():
                con.execute("INSERT INTO store (id, name, description, network, created_at) VALUES (?,?,?,?,?) "
                            "ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, "
                            "network=excluded.network, created_at=excluded.created_at",
                            (sid, s.get("name", ""), s.get("description", "") or "",
                             s.get("network") if s.get("network") in ("publicnet", "blackwall") else "publicnet",
                             s.get("createdAt") or now()))
            con.execute("DELETE FROM tag WHERE id NOT IN (SELECT value FROM json_each(?))", (json.dumps(list(tags)),))
            for tid, t in tags.items():
                con.execute("INSERT INTO tag (id, name, color) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET "
                            "name=excluded.name, color=excluded.color", (tid, t.get("name", ""), t.get("color", "gray")))
            # rows of the items of the current version are replaced; orphan keys stay
            con.execute(f"DELETE FROM curated_item WHERE key IN ({cur_keys})")
            con.execute(f"DELETE FROM item_edit WHERE key IN ({cur_keys})")
            con.execute(f"DELETE FROM item_tag WHERE key IN ({cur_keys})")
            rows = {}

            def row(i):
                key = k(i)
                return rows.setdefault(key, {"hidden": 0, "store": None, "dup": None})

            for i in st.get("hidden") or {}:
                row(i)["hidden"] = 1
            store_of = dict(st.get("storeOf") or {})
            for d, m in (st.get("duplicates") or {}).items():  # a duplicate is always in the store of its main item
                if store_of.get(m) in stores:
                    store_of[d] = store_of[m]
                else:
                    store_of.pop(d, None)
            for i, sid in store_of.items():
                if sid in stores:
                    row(i)["store"] = sid
            for d, m in (st.get("duplicates") or {}).items():
                row(d)["dup"] = k(m)
            con.executemany("INSERT INTO curated_item (key, hidden, store_id, duplicate_of) VALUES (?,?,?,?)",
                            [(key, r["hidden"], r["store"], r["dup"]) for key, r in rows.items()])
            con.executemany("INSERT INTO item_edit (key, col, value) VALUES (?,?,?)",
                            [(k(i), c, v) for i, cols in (st.get("edits") or {}).items() for c, v in cols.items()])
            con.executemany("INSERT INTO item_tag (key, tag_id, ord) VALUES (?,?,?)",
                            [(k(i), t, n) for i, ts in (st.get("tagsOf") or {}).items()
                             for n, t in enumerate(dict.fromkeys(ts)) if t in tags])
            # groups: a group that is not saved is removed if it has an item of the current version
            con.execute(f"DELETE FROM grp WHERE id NOT IN (SELECT value FROM json_each(?)) AND id IN "
                        f"(SELECT group_id FROM grp_member WHERE key IN ({cur_keys}))", (json.dumps(list(groups)),))
            con.execute(f"DELETE FROM grp_member WHERE key IN ({cur_keys})")
            for gid, g in groups.items():
                con.execute("INSERT INTO grp (id, name, sheet) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET "
                            "name=excluded.name, sheet=excluded.sheet", (gid, g.get("name", ""), g.get("sheet", "")))
                base = con.execute("SELECT COALESCE(MAX(ord), -1) + 1 FROM grp_member WHERE group_id=?", (gid,)).fetchone()[0]
                con.executemany("INSERT INTO grp_member (group_id, key, ord) VALUES (?,?,?)",
                                [(gid, k(m), base + n) for n, m in enumerate(dict.fromkeys(g.get("members") or []))])
            new_rev = rev + 1
            at = now()
            con.execute("UPDATE meta SET value=? WHERE key='revision'", (str(new_rev),))
            con.execute("UPDATE meta SET value=? WHERE key='updated_at'", (at,))
            counts = {x: len(st.get(x) or {}) for x in STATE_KEYS}
            con.execute("INSERT INTO save_log VALUES (?,?,?,?)", (new_rev, at, client or "", json.dumps(counts)))
            snap = {x: st.get(x) or {} for x in STATE_KEYS}
            snap.update(version=1, source={"file": _file, "sha256": sha},
                        keys={i: key_of[i] for i in _referenced({x: snap[x] for x in STATE_KEYS})})
            con.execute("INSERT INTO state_snapshot VALUES (?,?,?)",
                        (new_rev, at, zlib.compress(json.dumps(snap, ensure_ascii=False).encode(), 9)))
            con.execute("DELETE FROM state_snapshot WHERE revision <= ?", (new_rev - SNAPSHOTS_KEPT,))
        return {"revision": new_rev, "updatedAt": at}


def orphans(con):
    """Keys with our changes that are not in the current source version."""
    cur = current_version(con)
    if not cur:
        return []
    q = ("SELECT key FROM curated_item UNION SELECT key FROM item_edit UNION SELECT key FROM item_tag "
         "UNION SELECT key FROM grp_member EXCEPT SELECT key FROM source_item WHERE version_id=?")
    return [r[0] for r in con.execute(q, (cur[0],))]


# ---------------------------------------------------------------------------------------------
# Command line

def _load_state_file(path):
    raw = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    if raw.get("format") == "agis-curation":
        st = raw["state"]
        st["source"] = raw.get("source")
        return st
    return raw


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    con = connect()
    cmd = argv[0]
    if cmd == "status":
        cur = current_version(con)
        print(f"database: {DB_PATH} (schema {con.execute('PRAGMA user_version').fetchone()[0]})")
        for vid, file, sha, at, isc in con.execute(
                "SELECT id, file, sha256, imported_at, is_current FROM source_version ORDER BY id"):
            print(f"  version {vid}{' (current)' if isc else ''}: {file} {sha[:12]} imported {at}")
        print(f"revision {revision(con)}, updated {_meta(con, 'updated_at') or '-'}")
        st = get_state(con)["state"] if cur else None
        if st:
            print("  " + ", ".join(f"{k} {len(st[k])}" for k in STATE_KEYS))
        print(f"  orphan keys: {len(orphans(con))}")
        return 0
    if cmd == "import-state":
        st = _load_state_file(argv[1])
        res = put_state(con, st, None, client="db.py import-state")
        print(f"written: revision {res['revision']}")
        return 0
    if cmd == "export-state":
        cur = current_version(con)
        st = get_state(con)["state"]
        file = {"format": "agis-curation", "version": 1, "exportedAt": now(),
                "source": {"file": cur[1], "sha256": cur[2]},
                "state": {k: st[k] for k in ("version",) + STATE_KEYS},
                "refs": {}, "keys": st["keys"]}
        Path(argv[1]).write_text(json.dumps(file, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"written: {argv[1]}")
        return 0
    if cmd == "restore":
        r = con.execute("SELECT state FROM state_snapshot WHERE revision=?", (int(argv[1]),)).fetchone()
        if not r:
            print(f"no snapshot of revision {argv[1]}")
            return 1
        snap = json.loads(zlib.decompress(r[0]))
        cur = current_version(con)
        if snap.get("source", {}).get("sha256") != cur[2]:
            print("the snapshot is for another source version: export it and use Data → Import changes")
            return 1
        res = put_state(con, snap, None, client=f"db.py restore {argv[1]}")
        print(f"restored revision {argv[1]} as revision {res['revision']}")
        return 0
    if cmd == "dump":
        out = open(argv[1], "w", encoding="utf-8") if len(argv) > 1 else sys.stdout
        for line in con.iterdump():
            out.write(line + "\n")
        return 0
    print(f"unknown command: {cmd}")
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
