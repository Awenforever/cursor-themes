#!/usr/bin/env python3
"""Run chroma-key + normalize for all 17 jade-bunny states."""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from colorkey import key_green  # noqa: E402
from normalize import normalize  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CUT = ROOT / "states" / "cut"

STATES = [
    ("arrow", "raw/web_jaderabbit_v1.png", "正常选择"),
    ("help", "raw/raw_jade_help_v2.png", "帮助选择"),
    ("appstarting", "raw/raw_jade_appstarting_v1.png", "后台运行"),
    ("wait", "raw/raw_jade_wait_v2.png", "忙碌状态"),
    ("crosshair", "raw/raw_jade_crosshair_v2.png", "精确选择"),
    ("ibeam", "raw/raw_jade_ibeam_v1.png", "文本选择"),
    ("nwpen", "raw/raw_jade_nwpen_v1.png", "手写"),
    ("no", "raw/raw_jade_no_v1.png", "不可用"),
    ("sizens", "raw/raw_jade_sizens_v1.png", "垂直调整"),
    ("sizewe", "raw/raw_jade_sizewe_v1.png", "水平调整"),
    ("sizenwse", "raw/raw_jade_sizenwse_v2.png", "对角调整一"),
    ("sizenesw", "raw/raw_jade_sizenesw_v2b.png", "对角调整二"),
    ("sizeall", "raw/raw_jade_sizeall_v1.png", "移动"),
    ("hand", "raw/raw_jade_hand_v2b.png", "链接选择"),
    ("uparrow", "raw/raw_jade_uparrow_v2b.png", "候选选择"),
    ("pin", "raw/raw_jade_pin_v1.png", "位置选择"),
    ("person", "raw/raw_jade_person_v1.png", "人员选择"),
]


def main() -> int:
    info = {}
    ok = True
    for state, raw, label in STATES:
        raw_path = ROOT / raw
        if not raw_path.is_file():
            print(f"MISSING {state}: {raw}")
            ok = False
            continue
        cut = CUT / f"{state}.png"
        key_info = key_green(raw_path, cut)
        norm = normalize(cut, state, ROOT / "states")
        norm["label"] = label
        norm["raw"] = raw
        norm["colorkey"] = key_info
        info[state] = norm
        print(f"{state:<12} bbox={norm['canvas_bbox']} safe={norm['safe_border_ok']} dropped={len(key_info['dropped_components'])} kept={key_info['kept_components']}")
        if not norm["safe_border_ok"]:
            ok = False
    (ROOT / "states" / "build-info.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
