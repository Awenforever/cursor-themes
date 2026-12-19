#!/usr/bin/env python3
"""Run chroma-key + normalize for all 17 邪恶兔小兔（贴纸） states."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from colorkey import key_green  # noqa: E402
from normalize import normalize  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CUT = ROOT / "states" / "cut"
RAW1024 = ROOT / "states" / "raw1024"

STATES = [
    ("arrow", "../gemini-out/b1/01_arrow_v5.jpg", "正常选择"),
    ("help", "../gemini-out/b1/02_help_v5.jpg", "帮助选择"),
    ("appstarting", "../gemini-out/b1/03_appstarting_v5.jpg", "后台运行"),
    ("wait", "../gemini-out/b1/04_wait_v5.jpg", "忙碌状态"),
    ("crosshair", "../gemini-out/b1/05_crosshair_v5.jpg", "精确选择"),
    ("ibeam", "../gemini-out/b1/06_ibeam_v5.jpg", "文本选择"),
    ("nwpen", "../gemini-out/b1/07_nwpen_v5.jpg", "手写"),
    ("no", "../gemini-out/b1/08_no_v5.jpg", "不可用"),
    ("sizens", "../gemini-out/b1/09_sizens_v5.jpg", "垂直调整"),
    ("sizewe", "../gemini-out/b1/10_sizewe_v5.jpg", "水平调整"),
    ("sizenwse", "../gemini-out/b1/11_sizenwse_v5.jpg", "对角调整一"),
    ("sizenesw", "../gemini-out/b1/12_sizenesw_v5.jpg", "对角调整二"),
    ("sizeall", "../gemini-out/b1/13_sizeall_v5.jpg", "移动"),
    ("hand", "../gemini-out/b1/15_hand_v5.jpg", "链接选择"),
    ("uparrow", "../gemini-out/b1/14_uparrow_v5.jpg", "候选选择"),
    ("pin", "../gemini-out/b1/16_pin_v5.jpg", "位置选择"),
    ("person", "../gemini-out/b1/17_person_v5.jpg", "人员选择"),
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
        raw1024 = RAW1024 / f"{state}.png"
        with Image.open(raw_path) as im:
            im.convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS).save(raw1024)
        cut = CUT / f"{state}.png"
        key_info = key_green(raw1024, cut)
        key_info["raw"] = raw
        norm = normalize(cut, state, ROOT / "states")
        norm["label"] = label
        norm["raw"] = raw
        norm["colorkey"] = key_info
        info[state] = norm
        print(f"{state:<12} bbox={norm['canvas_bbox']} safe={norm['safe_border_ok']} dropped={len(key_info['dropped_components'])} kept={key_info['kept_components']}", flush=True)
        if not norm["safe_border_ok"]:
            ok = False
    info_path.write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
