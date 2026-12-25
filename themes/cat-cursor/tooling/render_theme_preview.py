#!/usr/bin/env python3
"""Render the 17-state approval preview PNG using the skill's preview_design.render."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SKILL_SCRIPTS = Path(r"C:\Users\Awenforever\.qoder-cn\skills\mouse-pointer-theme-maker\scripts")
sys.path.insert(0, str(SKILL_SCRIPTS))
from preview_design import render  # noqa: E402


def main() -> int:
    manifest = json.loads((ROOT / "artwork-manifest.json").read_text(encoding="utf-8"))
    labels = {k: v["label"] for k, v in manifest["cursors"].items()}
    records = []
    for state, cursor in manifest["cursors"].items():
        reps = cursor["representations"]
        if len(reps) != 4:
            raise ValueError(f"{state}: need 4 representations")
        data = []
        for path, scale in zip(reps, (1, 2, 5, 10)):
            full = ROOT / path
            with Image.open(full) as im:
                if im.size != (32 * scale, 32 * scale) or "A" not in im.getbands():
                    raise ValueError(f"{path}: bad representation {im.size} bands={im.getbands()}")
            data.append(full.read_bytes())
        records.append((state, cursor, data))
    out = ROOT / "previews" / "theme-preview.png"
    render(manifest, ROOT, records, out, labels)
    with Image.open(out) as im:
        w, h = im.size
    if w < 2440 or h < 1388:
        raise ValueError(f"preview too small: {w}x{h}")
    print(f"preview_png: {out.resolve()} {w}x{h}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
