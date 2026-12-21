#!/usr/bin/env python3
"""Run photoreal green-screen keying (unmix + despill) + normalize for all 17 邪恶兔小兔（写实） states."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from matte import key_green_real  # noqa: E402
from normalize import normalize  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CUT = ROOT / "states" / "cut"
RAW1024 = ROOT / "states" / "raw1024"

STATES = [
    ("arrow", "../gemini-out/d3/01_arrow.jpg", "正常选择"),
    ("help", "../gemini-out/d3/02_help.jpg", "帮助选择"),
    ("appstarting", "../gemini-out/d3/03_appstarting.jpg", "后台运行"),
    ("wait", "../gemini-out/d3/04_wait.jpg", "忙碌状态"),
    ("crosshair", "../gemini-out/d3/05_crosshair.jpg", "精确选择"),
    ("ibeam", "../gemini-out/d3/06_ibeam.jpg", "文本选择"),
    ("nwpen", "../gemini-out/d3/07_nwpen.jpg", "手写"),
    ("no", "../gemini-out/d3/08_no.jpg", "不可用"),
    ("sizens", "../gemini-out/d3/09_sizens.jpg", "垂直调整"),
    ("sizewe", "../gemini-out/d3/10_sizewe.jpg", "水平调整"),
    ("sizenwse", "../gemini-out/d3/11_sizenwse.jpg", "对角调整一"),
    ("sizenesw", "../gemini-out/d3/12_sizenesw.jpg", "对角调整二"),
    ("sizeall", "../gemini-out/d3/13_sizeall.jpg", "移动"),
    ("hand", "../gemini-out/d3/15_hand.jpg", "链接选择"),
    ("uparrow", "../gemini-out/d3/14_uparrow.jpg", "候选选择"),
    ("pin", "../gemini-out/d3/16_pin.jpg", "位置选择"),
    ("person", "../gemini-out/d3/17_person.jpg", "人员选择"),
]


def main() -> int:
    only = set(sys.argv[1:])
    info = {}
    info_path = ROOT / "states" / "build-info.json"
    if info_path.is_file():
        info = json.loads(info_path.read_text(encoding="utf-8"))
    ok = True
    for state, raw, label in STATES:
        if only and state not in only:
            continue
        raw_path = ROOT / raw
        if not raw_path.is_file():
            print(f"MISSING {state}: {raw}")
            ok = False
            continue
        RAW1024.mkdir(parents=True, exist_ok=True)
        CUT.mkdir(parents=True, exist_ok=True)
        raw1024 = RAW1024 / f"{state}.png"
        with Image.open(raw_path) as im:
            im.convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS).save(raw1024)
        cut = CUT / f"{state}.png"
        key_info = key_green_real(raw1024, cut)
        key_info["raw"] = raw
        norm = normalize(cut, state, ROOT / "states")
        norm["label"] = label
        norm["raw"] = raw
        norm["colorkey"] = key_info
        info[state] = norm
        print(f"{state:<12} bbox={norm['canvas_bbox']} safe={norm['safe_border_ok']} bg_dom={key_info.get('bg_dom')} band={key_info.get('band_px')}", flush=True)
        if not norm["safe_border_ok"]:
            ok = False
    info_path.write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
