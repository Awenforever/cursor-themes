#!/usr/bin/env python3
"""Validate built Windows .cur files against the manifest hotspots."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_windows_cursor_17 import (  # noqa: E402
    WINDOWS_CURSOR_RESOURCE_SIZES,
    WINDOWS_CURSOR_ROLES,
    parse_cur,
)


def main() -> int:
    manifest = json.loads((ROOT / "artwork-manifest.json").read_text(encoding="utf-8"))
    out_dir = ROOT / "dist" / "windows"
    ok = True
    for role, spec in WINDOWS_CURSOR_ROLES.items():
        path = out_dir / f"{role}.cur"
        if not path.is_file():
            print(f"FAIL {role}: missing {path}")
            ok = False
            continue
        parsed = parse_cur(path.read_bytes())
        sizes = [w for w, _h in parsed["sizes"]]
        hotspot = tuple(manifest["cursors"][spec.state]["hotspot"])
        expected_hotspots = [tuple(round(h * s / 32) for h in hotspot) for s in WINDOWS_CURSOR_RESOURCE_SIZES]
        status = "OK  "
        if sizes != list(WINDOWS_CURSOR_RESOURCE_SIZES):
            status = "FAIL"
            ok = False
        if list(parsed["hotspots"]) != expected_hotspots:
            status = "FAIL"
            ok = False
        print(f"{status} {role:<12} state={spec.state:<12} sizes={sizes} hotspots={list(parsed['hotspots'])} (manifest {hotspot})")
    print("RESULT:", "ALL PASS" if ok else "HAS FAILURES")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
