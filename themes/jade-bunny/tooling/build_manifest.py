#!/usr/bin/env python3
"""Build artwork-manifest.json for the jade-bunny cursor theme."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

ORDER = [
    "arrow", "help", "appstarting", "wait", "crosshair", "ibeam", "nwpen", "no",
    "sizens", "sizewe", "sizenwse", "sizenesw", "sizeall", "hand", "uparrow", "pin", "person",
]
LABELS = {
    "arrow": "正常选择", "help": "帮助选择", "appstarting": "后台运行", "wait": "忙碌状态",
    "crosshair": "精确选择", "ibeam": "文本选择", "nwpen": "手写", "no": "不可用",
    "sizens": "垂直调整", "sizewe": "水平调整", "sizenwse": "对角调整一", "sizenesw": "对角调整二",
    "sizeall": "移动", "hand": "链接选择", "uparrow": "候选选择", "pin": "位置选择", "person": "人员选择",
}


def main() -> int:
    hotspots = json.loads((ROOT / "hotspots.json").read_text(encoding="utf-8"))
    manifest = {
        "theme": {
            "name": "国风玉兔 鼠标主题",
            "identifier": "theme.jade-bunny-cursor",
            "author": "Awenforever",
            "version": 1,
            "preview_style": "chibi-anime",
            "preview_title": "国风玉兔",
            "preview_subtitle": "从鼠标的世界里探出头来 · 17 个状态全覆盖",
            "platform": "windows",
        },
        "cursors": {},
    }
    for state in ORDER:
        for suffix in ("", "@2x", "@5x", "@10x", "_src"):
            path = ROOT / "states" / f"{state}{suffix}.png"
            if not path.is_file():
                raise FileNotFoundError(path)
        manifest["cursors"][state] = {
            "path": f"states/{state}.png",
            "representations": [
                f"states/{state}.png",
                f"states/{state}@2x.png",
                f"states/{state}@5x.png",
                f"states/{state}@10x.png",
            ],
            "preview_source": f"states/{state}_src.png",
            "hotspot": hotspots[state],
            "label": LABELS[state],
        }
    out = ROOT / "artwork-manifest.json"
    out.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"manifest: {out} ({len(manifest['cursors'])} states)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
