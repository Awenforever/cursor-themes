#!/usr/bin/env python3
"""Build normalized cat-cursor states: static cut -> normalize(); animated frames -> pre-normalized canvas."""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from normalize import clarify_small, normalize  # noqa: E402

CANVAS = 1024
STATIC = ["arrow", "help", "crosshair", "ibeam", "nwpen", "no", "sizens", "sizewe",
          "sizenwse", "sizenesw", "sizeall", "hand", "uparrow", "pin", "person"]
ANIM = ["appstarting", "wait"]
LABELS = {
    "arrow": "正常选择", "help": "帮助选择", "appstarting": "后台运行", "wait": "忙碌状态",
    "crosshair": "精确选择", "ibeam": "文本选择", "nwpen": "手写", "no": "不可用",
    "sizens": "垂直调整", "sizewe": "水平调整", "sizenwse": "对角调整一", "sizenesw": "对角调整二",
    "sizeall": "移动", "hand": "链接选择", "uparrow": "候选选择", "pin": "位置选择", "person": "人员选择",
}


def write_reps(canvas: Image.Image, state: str, out_dir: Path) -> None:
    canvas.save(out_dir / f"{state}_src.png")
    for suffix, size in (("", 32), ("@2x", 64), ("@5x", 160), ("@10x", 320)):
        rep = clarify_small(canvas, size) if size == 32 else canvas.resize((size, size), Image.Resampling.LANCZOS)
        rep.save(out_dir / f"{state}{suffix}.png")


def main() -> int:
    info = {}
    ok = True
    states_dir = ROOT / "states"
    for state in STATIC:
        cut = states_dir / "cut" / f"{state}.png"
        norm = normalize(cut, state, states_dir)
        norm["label"] = LABELS[state]
        info[state] = norm
        print(f"{state:<12} bbox={norm['canvas_bbox']} safe={norm['safe_border_ok']}")
        if not norm["safe_border_ok"]:
            ok = False
    for state in ANIM:
        frames = sorted((states_dir / "frames").glob(f"{state}_*.png"))
        if not frames:
            print(f"MISSING frames for {state}")
            ok = False
            continue
        f0 = Image.open(frames[0]).convert("RGBA")
        assert f0.size == (CANVAS, CANVAS), f0.size
        write_reps(f0, state, states_dir)
        info[state] = {"label": LABELS[state], "frames": len(frames), "canvas": [CANVAS, CANVAS]}
        print(f"{state:<12} frames={len(frames)} (pre-normalized)")
    (states_dir / "build-info.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
