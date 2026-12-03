#!/usr/bin/env python3
"""Local server for the AGIS item curator.

  GET  /                  -> web UI (React build in web/dist)
  GET  /data/source.json  -> source table (read-only, made by scripts/extract.py)
  POST /api/export.xlsx   -> body: changes JSON; returns the modified table as .xlsx
  POST /api/export.json   -> body: changes JSON; returns the modified table as .json

The server keeps no state. Changes live in the browser (localStorage) and are
sent with each export request. The source table is never written.

Usage: .venv/bin/python server.py [port]
"""
import datetime
import io
import json
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "data" / "source.json"
DIST = ROOT / "web" / "dist"  # React build output (app/ -> npm run build)


def build_modified(st):
    """Join the source table and the changes into the modified table."""
    src = json.loads(SOURCE.read_text())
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
            return super().do_GET()
        self.send_error(404)

    def do_POST(self):
        p = self.path.split("?")[0]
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


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    if not SOURCE.exists():
        sys.exit("data/source.json not found: run .venv/bin/python scripts/extract.py first")
    print(f"AGIS item curator: http://localhost:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
