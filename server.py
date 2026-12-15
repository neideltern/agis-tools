#!/usr/bin/env python3
"""Local server for the AGIS item curator.

  GET  /                  -> web UI (React build in web/dist)
  GET  /api/state                -> {revision, state}: the changes, from the database (docs/database.md)
  PUT  /api/state                -> body {baseRevision, state, client}; 409 when the data changed meanwhile
  GET  /data/source.json         -> source table (current version in the database; made by scripts/extract.py)
  GET  /data/source-update.json  -> report of the last source update (added, removed, updated items)
  GET  /data/icons/index.json    -> items that have an icon; /data/icons/<id>_F.webp, _M.webp (scripts/import_icons.py)
  POST /api/source/preview       -> body: .xlsx bytes (header X-File-Name); returns the table read from it
  POST /api/source/apply         -> body: {"sha256", "report"}; makes the previewed file the current source
  POST /api/export.xlsx          -> body: changes JSON; returns the modified table as .xlsx
  POST /api/export.json          -> body: changes JSON; returns the modified table as .json

All data is in data/agis.db (SQLite, one file, kept in git): source versions and the changes.
The browser keeps a copy (localStorage) and works with it alone when the server has no database.
Source files in data/raw are never changed: a new version is added next to them and
data/current.json points to it. data/current.json and data/source-update.json are kept in git,
so after `git pull` on another computer the server rebuilds data/source.json from the new file.

Usage: .venv/bin/python server.py [port] [--local]
  Listens on all network interfaces, so other devices on the same network can open it at
  http://<this computer's IP>:<port>. The address is found at start and printed. --local: this computer only.
"""
import datetime
import hashlib
import io
import socket
import json
import re
import sys
import threading
import urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "data" / "source.json"
DIST = ROOT / "web" / "dist"  # React build output (app/ -> npm run build)
RAW = ROOT / "data" / "raw"
CURRENT = ROOT / "data" / "current.json"
UPDATE_REPORT = ROOT / "data" / "source-update.json"
ICONS = ROOT / "data" / "icons"
ICON_NAME = re.compile(r"^/data/icons/[A-Za-z0-9_.\-]+_[FM]\.webp$")  # "." for IDs that are not "Items." (Ammo.HandgunAmmo)
MAX_UPLOAD = 64 * 1024 * 1024

sys.path.insert(0, str(ROOT / "scripts"))
from extract import current_xlsx, extract, write_source  # noqa: E402
import db  # noqa: E402

_pending = {}  # sha256 -> (file name, bytes, table): the last previewed upload
_lock = threading.Lock()


def ensure_source():
    """Rebuild data/source.json when it is missing or does not match data/current.json."""
    xlsx = current_xlsx()
    if not xlsx.exists():
        return  # the database has the table: the .xlsx of the author is not in git
    want = json.loads(CURRENT.read_text())["sha256"] if CURRENT.exists() else None
    if SOURCE.exists():
        have = json.loads(SOURCE.read_text())["meta"]["sha256"]
        if want is None or have == want:
            return
    print(f"building data/source.json from {xlsx.name}")
    data = xlsx.read_bytes()
    write_source(extract(data, xlsx.name))


def ensure_db():
    """Make sure the database has the source version of data/current.json as the current version."""
    con = db.connect()
    try:
        cur = db.current_version(con)
        xlsx = current_xlsx()
        want = json.loads(CURRENT.read_text())["sha256"] if CURRENT.exists() else None
        if cur and (want is None or cur[2] == want):
            return
        if not xlsx.exists():
            return
        data = xlsx.read_bytes()
        table = json.loads(SOURCE.read_text(encoding="utf-8")) if SOURCE.exists() else None
        if not table or table["meta"]["sha256"] != hashlib.sha256(data).hexdigest():
            table = extract(data, xlsx.name)
        print(f"database: source version {xlsx.name}")
        db.add_version(con, table, data)
    finally:
        con.close()


def save_raw(name, data):
    """Store an uploaded file in data/raw without replacing a different file of the same name."""
    name = Path(name).name or "source.xlsx"
    path = RAW / name
    if path.exists() and path.read_bytes() != data:
        sha = hashlib.sha256(data).hexdigest()[:8]
        path = RAW / f"{path.stem} ({sha}){path.suffix}"
    if not path.exists():
        RAW.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return path.name


def build_modified(st):
    """Join the source table and the changes into the modified table."""
    con = db.connect()
    try:
        body = db.source_json(con)  # the current version; data/source.json only without a database
    finally:
        con.close()
    src = json.loads(body) if body else json.loads(SOURCE.read_text(encoding="utf-8"))
    hidden, groups, dups = st.get("hidden", {}), st.get("groups", {}), st.get("duplicates", {})
    edits = st.get("edits", {}) or {}
    stores = st.get("stores", {}) or {}
    tag_defs = st.get("tags", {}) or {}
    tags_of = {i: [tag_defs[t]["name"] for t in ts if t in tag_defs] for i, ts in (st.get("tagsOf", {}) or {}).items()}
    store_of = {i: sid for i, sid in (st.get("storeOf", {}) or {}).items() if sid in stores}
    # manual edits replace cell values; TweakDB ID and COMMAND are never edited
    for sh in src["sheets"]:
        for it in sh["items"]:
            e = {k: v for k, v in edits.get(it["id"], {}).items() if k != "COMMAND"}
            it["original"] = {k: it["cells"].get(k, "") for k in e}
            it["edited"] = sorted(e)
            it["cells"] = {**it["cells"], **e}
            if sh["categoryColumn"] in e:
                it["category"] = e[sh["categoryColumn"]].strip() or "—"
    member_of = {m: gid for gid, g in groups.items() for m in g["members"]}
    by_id = {it["id"]: (sh, it) for sh in src["sheets"] for it in sh["items"]}

    def item_name(sh, it):
        return it["cells"].get(sh["nameColumn"] or "", "")

    sheets = []
    for sh in src["sheets"]:
        rows = []
        for it in sh["items"]:
            gid = member_of.get(it["id"])
            main = dups.get(it["id"])
            status = "hidden" if it["id"] in hidden else "duplicate" if main else "active"
            msh, mit = by_id.get(main, (None, None))
            rows.append({
                **it,
                "name": item_name(sh, it),
                "status": status,
                "groupId": gid or "",
                "groupName": groups[gid]["name"] if gid else "",
                "duplicateOf": main or "",
                "duplicateOfName": item_name(msh, mit) if mit else "",
                "duplicateOfTweakId": mit["tweakId"] if mit else "",
                "storeId": store_of.get(it["id"], ""),
                "customTags": tags_of.get(it["id"], []),
                "storeName": stores[store_of[it["id"]]]["name"] if it["id"] in store_of else "",
            })
        sheets.append({**sh, "items": rows})
    return src, sheets


def export_xlsx(st):
    import openpyxl
    from openpyxl.comments import Comment
    from openpyxl.styles import Font, PatternFill

    src, sheets = build_modified(st)
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    bold = Font(bold=True)
    grey = PatternFill("solid", fgColor="EEEEEE")
    amber = PatternFill("solid", fgColor="FFE7A3")
    for sh in sheets:
        ws = wb.create_sheet(sh["name"])
        cols = [c for c in sh["columns"] if c != "COMMAND"]
        head = ["SOURCE ID", "#", "STATUS", "STORE", "CUSTOM TAGS", "GROUP", "DUPLICATE OF", "DUPLICATE OF NAME",
                "TWEAKDB ID", "CATEGORY", "EDITED FIELDS"]
        ws.append(head + cols + ["COMMAND"])
        for c in ws[1]:
            c.font = bold
        for it in sh["items"]:
            ws.append([it["id"], it["num"], it["status"], it["storeName"], ", ".join(it["customTags"]), it["groupName"],
                       it["duplicateOfTweakId"] or it["duplicateOf"], it["duplicateOfName"],
                       it["tweakId"] or " ".join(it["ids"]), it["category"], ", ".join(it["edited"])]
                      + [it["cells"].get(c, "") for c in cols] + [it["cells"].get("COMMAND", "")])
            row = ws[ws.max_row]
            if it["status"] != "active":
                for c in row:
                    c.fill = grey
            for col in it["edited"]:  # cells changed by hand
                if col in cols:
                    cell = row[len(head) + cols.index(col)]
                    cell.fill = amber
                    cell.comment = Comment(f"Edited by hand. Source value: {it['original'][col] or '(empty)'}", "AGIS")
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
    gs = wb.create_sheet("GROUPS")
    gs.append(["GROUP ID", "GROUP NAME", "SHEET", "SIZE", "MEMBER SOURCE IDS", "MEMBER TWEAKDB IDS"])
    by_id = {it["id"]: it for sh in sheets for it in sh["items"]}
    for gid, g in st.get("groups", {}).items():
        mem = [m for m in g["members"] if m in by_id]
        gs.append([gid, g["name"], g.get("sheet", ""), len(mem), ", ".join(mem),
                   ", ".join(by_id[m]["tweakId"] for m in mem)])
    ss = wb.create_sheet("STORES")
    ss.append(["STORE ID", "NAME", "NETWORK", "CATEGORY", "DESCRIPTION", "SIZE", "ITEM TWEAKDB IDS"])
    for sid, info in store_list(st, sheets):
        ss.append([sid, info["name"], info["network"], info["category"], info["description"],
                   len(info["items"]), ", ".join(info["items"])])
    for ws in (gs, ss):
        for c in ws[1]:
            c.font = bold
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


NETWORK_LABEL = {"publicnet": "PublicNet", "blackwall": "Blackwall"}


def store_list(st, sheets):
    """Stores with their items (TweakDB IDs) and the category made from those items."""
    stores = st.get("stores", {}) or {}
    out = []
    for sid, s in sorted(stores.items(), key=lambda kv: kv[1].get("createdAt", "")):
        items, cats = [], {}
        for sh in sheets:
            for it in sh["items"]:
                if it["storeId"] == sid:
                    items.append(it["tweakId"] or " ".join(it["ids"]))
                    key = (sh["name"], it["category"])
                    cats[key] = cats.get(key, 0) + 1
        sheet_names = sorted({k[0] for k in cats})
        if not cats:
            category = ""
        elif len(sheet_names) > 1:
            category = "Mixed: " + ", ".join(sheet_names)
        elif len(cats) == 1:
            category = " / ".join(next(iter(cats)))
        else:
            category = sheet_names[0]
        out.append((sid, {
            "name": s.get("name", ""), "description": s.get("description", ""),
            "network": NETWORK_LABEL.get(s.get("network"), s.get("network", "")),
            "category": category,
            "categories": [{"sheet": k[0], "category": k[1], "count": n} for k, n in cats.items()],
            "items": items,
        }))
    return out


def export_json(st):
    src, sheets = build_modified(st)
    keys = ("id", "num", "tweakId", "ids", "category", "name", "status",
            "groupId", "groupName", "duplicateOf", "storeId", "storeName", "customTags", "cells", "edited", "original")
    out = {
        "meta": {**src["meta"], "exportedAt": datetime.datetime.now().isoformat(timespec="seconds")},
        "sheets": [{"name": sh["name"], "items": [{k: it[k] for k in keys} for it in sh["items"]]} for sh in sheets],
        "groups": st.get("groups", {}),
        "stores": [{"id": sid, **info} for sid, info in store_list(st, sheets)],
        "customTags": st.get("tags", {}) or {},
    }
    return json.dumps(out, ensure_ascii=False, indent=1).encode()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def end_headers(self):
        if self.path == "/web/dist/index.html":  # a new build must load at once, not from the browser cache
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "/api/" in self.path:
            super().log_message(fmt, *args)

    def send_bytes(self, body, ctype, filename=None):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        p = self.path.split("?")[0]
        if p in ("/", "/index.html"):
            if not (DIST / "index.html").exists():
                return self.send_error(503, "UI not built: run `npm run build` in app/")
            self.path = "/web/dist/index.html"
            return super().do_GET()
        if p.startswith("/assets/"):
            self.path = "/web/dist" + self.path
            return super().do_GET()
        if p == "/data/source.json":
            con = db.connect()
            try:
                body = db.source_json(con)
            finally:
                con.close()
            if body:
                return self.send_bytes(body, "application/json")
            if not SOURCE.exists():
                return self.send_error(404, "No source table yet")
            return super().do_GET()
        if p == "/api/state":
            con = db.connect()
            try:
                body = json.dumps(db.get_state(con), ensure_ascii=False, separators=(",", ":")).encode()
            finally:
                con.close()
            return self.send_bytes(body, "application/json")
        if p == "/data/icons/index.json":
            if not (ICONS / "index.json").exists():  # no icons yet: an empty index, not an error
                return self.send_bytes(b"{}", "application/json")
            return super().do_GET()
        if ICON_NAME.match(p):
            f = ICONS / p.rsplit("/", 1)[1]
            if not f.exists():
                return self.send_error(404)
            body = f.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "image/webp")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "max-age=86400")  # icons change only on import
            self.end_headers()
            self.wfile.write(body)
            return
        if p == "/data/source-update.json":
            con = db.connect()
            try:
                report = db.last_update_report(con)
            finally:
                con.close()
            if report:
                return self.send_bytes(report.encode(), "application/json")
            if not UPDATE_REPORT.exists():  # no update yet: null, not an error
                return self.send_bytes(b"null", "application/json")
            return super().do_GET()
        self.send_error(404)

    def fail(self, code, msg):
        body = json.dumps({"error": msg}).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self):
        n = int(self.headers.get("Content-Length", 0))
        if n > MAX_UPLOAD:
            raise ValueError("file too large")
        return self.rfile.read(n)

    def source_preview(self):
        try:
            data = self.read_body()
            name = urllib.parse.unquote(self.headers.get("X-File-Name", "source.xlsx"))
            table = extract(data, Path(name).name)
        except ValueError as e:
            return self.fail(400, str(e))
        with _lock:
            _pending.clear()
            _pending[table["meta"]["sha256"]] = (name, data, table)
        body = json.dumps(table, ensure_ascii=False, separators=(",", ":")).encode()
        return self.send_bytes(body, "application/json")

    def source_apply(self):
        try:
            req = json.loads(self.read_body() or b"{}")
        except ValueError as e:
            return self.fail(400, str(e))
        with _lock:
            hit = _pending.pop(req.get("sha256", ""), None)
        if not hit:
            return self.fail(409, "Upload the file again: the preview is gone")
        name, data, table = hit
        stored = save_raw(name, data)
        table["meta"]["file"] = stored
        write_source(table)
        CURRENT.write_text(json.dumps({"file": stored, "sha256": table["meta"]["sha256"]}, indent=1) + "\n")
        if req.get("report"):
            UPDATE_REPORT.write_text(json.dumps(req["report"], ensure_ascii=False, indent=1) + "\n")
        con = db.connect()
        try:
            old = db.current_version(con)
            vid = db.add_version(con, table, data)
            if req.get("report"):
                db.add_update_report(con, req["report"], vid, old[0] if old else None)
        finally:
            con.close()
        print(f"source is now {stored}")
        return self.send_bytes(json.dumps({"file": stored}).encode(), "application/json")

    def do_PUT(self):
        if self.path.split("?")[0] != "/api/state":
            return self.send_error(404)
        try:
            req = json.loads(self.read_body() or b"{}")
        except ValueError as e:
            return self.fail(400, str(e))
        con = db.connect()
        try:
            res = db.put_state(con, req.get("state"), req.get("baseRevision"), req.get("client", ""))
        except db.Conflict as e:
            body = json.dumps({"error": str(e), "revision": e.revision}).encode()
            self.send_response(409)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        except ValueError as e:
            return self.fail(400, str(e))
        finally:
            con.close()
        return self.send_bytes(json.dumps(res).encode(), "application/json")

    def do_POST(self):
        p = self.path.split("?")[0]
        if p == "/api/source/preview":
            return self.source_preview()
        if p == "/api/source/apply":
            return self.source_apply()
        if p not in ("/api/export.xlsx", "/api/export.json"):
            return self.send_error(404)
        try:
            st = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            for k in ("hidden", "groups", "duplicates", "edits", "stores", "storeOf", "tags", "tagsOf"):
                if not isinstance(st.get(k, {}), dict):
                    raise ValueError(f"bad {k}")
        except ValueError as e:
            return self.send_error(400, str(e))
        ts = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        if p.endswith("xlsx"):
            body = export_xlsx(st)
            return self.send_bytes(body, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                                   f"agis-modified-{ts}.xlsx")
        return self.send_bytes(export_json(st), "application/json", f"agis-modified-{ts}.json")


def lan_ip():
    """The IP of this computer on the local network (the interface with the default route), or None."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("10.255.255.255", 1))  # UDP: nothing is sent, it only picks the outgoing interface
            ip = s.getsockname()[0]
        except OSError:
            return None
    return None if ip.startswith("127.") else ip


if __name__ == "__main__":
    sys.stdout.reconfigure(line_buffering=True)  # show the addresses at once, also when piped
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    local = "--local" in sys.argv
    port = int(args[0]) if args else 8765
    ensure_source()
    ensure_db()
    _con = db.connect()
    _has_db_source = db.current_version(_con) is not None
    _con.close()
    if not SOURCE.exists() and not _has_db_source:
        print("no source table yet: open the UI and upload the AIO command list .xlsx")
    server = ThreadingHTTPServer(("127.0.0.1" if local else "0.0.0.0", port), Handler)
    print(f"AGIS item curator: http://localhost:{port}")
    if not local:
        ip = lan_ip()
        print(f"  on the local network: http://{ip}:{port}" if ip else "  no local network found (offline?)")
    server.serve_forever()
