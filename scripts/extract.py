#!/usr/bin/env python3
"""Read the AIO command list .xlsx (read-only) and write data/source.json.

The source workbook is never modified. Each sheet can contain several
sections; a section starts with a header row and its item rows have a
number in column A. Rows above the first header (sheet-wide scripts,
titles, blank rows) are skipped.

Usage: .venv/bin/python scripts/extract.py [path/to/file.xlsx]

Without a path it uses the file named in data/current.json (the current source
version, kept in git), or the bundled v10.3 file.
server.py imports extract() to read uploaded files and to rebuild
data/source.json when it is missing or older than data/current.json.
"""
import datetime
import hashlib
import io
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_XLSX = ROOT / "data/raw/Categorized AIO Command List v10.3 - LIGHT.xlsx"
OUT = ROOT / "data/source.json"
CURRENT = ROOT / "data/current.json"  # {"file": "<name in data/raw>", "sha256": ...}

# Sheets shown as tabs, in this order. Sheets not listed are skipped
# (CHEATS, UPGRADE, TELEPORT hold scripts, not items).
SHEETS = ["WEAPONS", "MODS", "CYBERWARE", "CLOTHES", "CRAFTING", "VEHICLES", "MISC", "PROGRESS"]

# Column used for sub-tabs. Default: the second header column.
CATEGORY_COLUMN = {"CRAFTING": "CATEGORY", "VEHICLES": "CATEGORY"}

ID_RE = re.compile(r"""["']((?:Items|Vehicle|Ammo)\.[A-Za-z0-9_\-.]+)["']""")


def norm_header(v, i):
    if v is None or str(v).strip() == "":
        return None
    return re.sub(r"\s+", " ", str(v)).strip()


def cell_str(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip()


def is_num(v):
    return v is not None and cell_str(v).isdigit()


def current_xlsx():
    """The source version in use: data/current.json, else the bundled file."""
    if CURRENT.exists():
        return ROOT / "data/raw" / json.loads(CURRENT.read_text())["file"]
    return DEFAULT_XLSX


def extract(data: bytes, file_name: str) -> dict:
    """Read the workbook bytes and return the source table. Raises ValueError for a wrong file."""
    try:
        wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as e:  # not a zip / not an xlsx
        raise ValueError(f"not an .xlsx file ({e.__class__.__name__})")
    missing = [n for n in SHEETS if n not in wb.sheetnames]
    if missing:
        raise ValueError("not the AIO command list: missing sheets " + ", ".join(missing))

    sheets = []
    for name in SHEETS:
        ws = wb[name]
        rows = [tuple(r) for r in ws.iter_rows(values_only=True)]
        columns = []  # union of headers, in order of appearance
        items = []
        header = None
        section = 0
        for i, row in enumerate(rows):
            excel_row = i + 1
            a = row[0] if row else None
            if is_num(a) and header:
                cells = {}
                for ci, h in enumerate(header):
                    if h is None or ci == 0:
                        continue
                    val = cell_str(row[ci]) if ci < len(row) else ""
                    if val:
                        cells[h] = val
                cmd = cells.get("COMMAND", "")
                ids = list(dict.fromkeys(ID_RE.findall(cmd)))
                cat_col = CATEGORY_COLUMN.get(name) or next((h for h in header[1:] if h), None)
                items.append({
                    "id": f"{name}:{excel_row}",
                    "row": excel_row,
                    "num": int(cell_str(a)),
                    "section": section,
                    "category": (cells.get(cat_col) or "").strip() or "—",
                    "tweakId": ids[0] if len(ids) == 1 else "",
                    "ids": ids if len(ids) > 1 else [],
                    "cells": cells,
                })
                continue
            nxt = rows[i + 1][0] if i + 1 < len(rows) and rows[i + 1] else None
            if is_num(nxt) and not is_num(a):
                header = [norm_header(v, ci) for ci, v in enumerate(row)]
                section += 1
                for h in header[1:]:
                    if h and h not in columns:
                        columns.append(h)

        # keep only columns that hold data somewhere
        used = {k for it in items for k in it["cells"]}
        columns = [c for c in columns if c in used]
        name_col = next((c for c in columns if "NAME" in c.upper()), None) or next(
            (c for c in columns if c.upper() == "INFO"), None)
        categories = list(dict.fromkeys(it["category"] for it in items))
        sheets.append({
            "name": name,
            "columns": columns,
            "categoryColumn": CATEGORY_COLUMN.get(name) or columns[0],
            "nameColumn": name_col,
            "categories": categories,
            "items": items,
        })
        log(f"{name:10} items={len(items):5} sections={section} categories={len(categories)} "
              f"withId={sum(1 for it in items if it['tweakId'])} cols={columns}")

    return {
        "meta": {
            "file": file_name,
            "sha256": hashlib.sha256(data).hexdigest(),
            "extractedAt": datetime.datetime.now().isoformat(timespec="seconds"),
        },
        "sheets": sheets,
    }


def log(msg):
    print(msg, file=sys.stderr)


def write_source(out: dict):
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    log(f"wrote {OUT} {OUT.stat().st_size // 1024} KB")


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else current_xlsx()
    write_source(extract(src.read_bytes(), src.name))


if __name__ == "__main__":
    main()
