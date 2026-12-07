#!/usr/bin/env python3
"""
Package the Manifest V3 Chrome Extension into dist/page-to-llm-markdown-clipper-v1.0.0.zip
and sync converter.js to docs/converter.js for the interactive GitHub Pages demo.
"""

from pathlib import Path
import json
import shutil
import zipfile

ROOT = Path(__file__).resolve().parent.parent
EXT_DIR = ROOT / "extension"
DIST_DIR = ROOT / "dist"
DOCS_DIR = ROOT / "docs"

INCLUDE_EXTS = {".json", ".html", ".css", ".js", ".png", ".svg"}


def main() -> None:
    manifest = json.loads((EXT_DIR / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    DOCS_DIR.mkdir(parents=True, exist_ok=True)

    # Sync core converter module for standalone GitHub Pages demo
    shutil.copy2(EXT_DIR / "lib" / "converter.js", DOCS_DIR / "converter.js")

    zip_path = DIST_DIR / f"page-to-llm-markdown-clipper-v{version}.zip"
    files = sorted(
        p for p in EXT_DIR.rglob("*")
        if p.is_file() and p.suffix.lower() in INCLUDE_EXTS and not p.name.startswith(".")
    )

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for file_path in files:
            arcname = file_path.relative_to(EXT_DIR).as_posix()
            info = zipfile.ZipInfo(arcname, date_time=(2026, 12, 7, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, file_path.read_bytes())

    print(f"Built {zip_path.relative_to(ROOT)} ({zip_path.stat().st_size} bytes, {len(files)} files)")
    for f in files:
        print(f"  - {f.relative_to(EXT_DIR).as_posix()}")


if __name__ == "__main__":
    main()
