#!/usr/bin/env python3
"""Import item icons into data/icons (kept in git).

Input: folders with PNG icons named `<TweakDB ID without "Items.">_F.png` (female body)
and `..._M.png` (male body), for example the `icons` folders of the A.G.I.S. reskin
reports (build/reskins/**/icons). Folders are searched recursively.

Output:
  data/icons/<id>_F.webp, data/icons/<id>_M.webp  (max 160 px, WebP)
  data/icons/index.json  {"<id>": "FM" | "F" | "M"}  (the bodies that have an icon)

A second run adds new icons and replaces changed ones. Icons that are not in the input
stay (use --clean to remove them).

Usage: .venv/bin/python scripts/import_icons.py <folder> [<folder> ...] [--clean]
Needs Pillow (requirements.txt).
"""
import io
import json
import re
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "icons"
INDEX = OUT / "index.json"
SIZE = 160
NAME = re.compile(r"^([A-Za-z0-9_.\-]+)_([FM])\.png$")  # "." for IDs that are not "Items." (Ammo.HandgunAmmo)


def to_webp(path):
    im = Image.open(path).convert("RGBA")
    bbox = im.getbbox()  # cut empty borders, so the item fills the cell
    if bbox:
        im = im.crop(bbox)
    im.thumbnail((SIZE, SIZE), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=82, method=6)
    return buf.getvalue()


def main(args):
    clean = "--clean" in args
    folders = [Path(a) for a in args if a != "--clean"]
    if not folders:
        sys.exit(__doc__)
    found = {}  # (id, body) -> path; the first folder wins
    for folder in folders:
        if not folder.is_dir():
            sys.exit(f"not a folder: {folder}")
        for p in sorted(folder.rglob("*.png")):
            m = NAME.match(p.name)
            if m:
                found.setdefault((m.group(1), m.group(2)), p)
    OUT.mkdir(parents=True, exist_ok=True)
    added = changed = 0
    for (iid, body), src in sorted(found.items()):
        dst = OUT / f"{iid}_{body}.webp"
        data = to_webp(src)
        if not dst.exists():
            added += 1
        elif dst.read_bytes() != data:
            changed += 1
        else:
            continue
        dst.write_bytes(data)
    removed = 0
    if clean:
        keep = {f"{i}_{b}.webp" for i, b in found}
        for p in OUT.glob("*.webp"):
            if p.name not in keep:
                p.unlink()
                removed += 1
    index = {}
    for p in sorted(OUT.glob("*.webp")):
        iid, body = p.stem.rsplit("_", 1)
        index[iid] = "".join(sorted(index.get(iid, "") + body))
    INDEX.write_text(json.dumps(index, separators=(",", ":"), sort_keys=True) + "\n")
    size = sum(p.stat().st_size for p in OUT.glob("*.webp"))
    print(f"{len(found)} icons read: {added} added, {changed} changed, {removed} removed; "
          f"{len(index)} items have an icon ({size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main(sys.argv[1:])
