#!/usr/bin/env python3
"""Hotspot calibration for 邪恶兔小兔（写实） v5 art: compute candidates, write hotspots.json + review sheet."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
STATES_DIR = ROOT / "states"

ORDER = ["arrow", "help", "appstarting", "wait", "crosshair", "ibeam", "nwpen", "no", "sizens", "sizewe", "sizenwse", "sizenesw", "sizeall", "hand", "uparrow", "pin", "person"]
LABELS = {
    "arrow": "正常选择", "help": "帮助选择", "appstarting": "后台运行", "wait": "忙碌状态",
    "crosshair": "精确选择", "ibeam": "文本选择", "nwpen": "手写", "no": "不可用",
    "sizens": "垂直调整", "sizewe": "水平调整", "sizenwse": "对角调整一", "sizenesw": "对角调整二",
    "sizeall": "移动", "hand": "链接选择", "uparrow": "候选选择", "pin": "位置选择", "person": "人员选择",
}


def _alpha(state: str) -> np.ndarray:
    return np.asarray(Image.open(STATES_DIR / f"{state}_src.png").convert("RGBA"))[..., 3]


def guess(state: str) -> tuple[float, float]:
    a = _alpha(state)
    ys, xs = np.nonzero(a > 128)
    if state in ("arrow", "help"):
        s = xs + ys
        m = s <= s.min() + 6
        return float(xs[m].mean()), float(ys[m].mean())
    if state == "appstarting":
        m = xs <= xs.min() + 6
        return float(xs[m].mean()), float(ys[m].mean())
    if state == "uparrow":
        m = ys <= ys.min() + 6
        return float(xs[m].mean()), float(ys[m].mean())
    if state == "pin":
        m = ys >= ys.max() - 6
        return float(xs[m].mean()), float(ys[m].mean())
    if state == "nwpen":
        d = ys - xs
        m = d >= d.max() - 6
        return float(xs[m].mean()), float(ys[m].mean())
    if state == "hand":
        # fingertip: the sparkle marks it; take the leftmost solid cluster's tip at its vertical middle
        m = xs <= xs.min() + 12
        return float(xs[m].mean()), float(ys[m].mean())
    return 512.0, 512.0


OVERRIDES: dict[str, tuple[float, float]] = {"nwpen": (335.0, 870.0)}  # d3: nib at ~(335,870) in 1024 normalized canvas

TARGETS = {
    "arrow": "左上 剑尖", "help": "左上 萝卜尖", "appstarting": "左 火箭头", "wait": "中心",
    "crosshair": "十字中心", "ibeam": "竖杆中心", "nwpen": "左下 笔尖", "no": "中心",
    "sizens": "中心", "sizewe": "中心", "sizenwse": "中心", "sizenesw": "中心", "sizeall": "中心",
    "hand": "爪尖", "uparrow": "顶部 尖端", "pin": "底部 尖端", "person": "中心",
}


def snap(state: str, pt: tuple[float, float]) -> list[int]:
    alpha32 = np.asarray(Image.open(STATES_DIR / f"{state}.png").convert("RGBA"))[..., 3]
    x = min(31, max(0, int(round(pt[0] * 32 / 1024))))
    y = min(31, max(0, int(round(pt[1] * 32 / 1024))))
    if alpha32[y, x] >= 96:
        return [x, y]
    best = None
    for radius in range(1, 6):
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                nx, ny = x + dx, y + dy
                if 0 <= nx < 32 and 0 <= ny < 32 and alpha32[ny, nx] >= 96:
                    dist = dx * dx + dy * dy
                    if best is None or dist < best[0]:
                        best = (dist, [nx, ny])
        if best:
            return best[1]
    ny, nx = np.unravel_index(int(np.argmax(alpha32)), alpha32.shape)
    return [int(nx), int(ny)]


def main() -> int:
    hot: dict[str, list[int]] = {}
    pts: dict[str, tuple[float, float]] = {}
    for s in ORDER:
        pt = OVERRIDES.get(s, guess(s))
        pts[s] = pt
        hot[s] = snap(s, pt)
        print(f"{s:<12} pt=({pt[0]:.0f},{pt[1]:.0f}) -> hot32={hot[s]}")

    target_path = ROOT / "hotspots.json"
    if "--write" in sys.argv:
        target_path.write_text(json.dumps(hot, ensure_ascii=False, indent=2), encoding="utf-8")

    # review sheet: 1024 src on white tile + hotspot crosshair (precise) + 32px mark
    cell = 320
    cols = 5
    rows = (len(ORDER) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell, rows * cell), (250, 246, 249))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 15)
    for i, state in enumerate(ORDER):
        src = Image.open(STATES_DIR / f"{state}_src.png").convert("RGBA")
        bg = Image.new("RGBA", src.size, (255, 255, 255, 255))
        bg.alpha_composite(src)
        tile = bg.convert("RGB").resize((cell, cell), Image.Resampling.LANCZOS)
        x0, y0 = (i % cols) * cell, (i // cols) * cell
        sheet.paste(tile, (x0, y0))
        hx = x0 + pts[state][0] * cell / 1024.0
        hy = y0 + pts[state][1] * cell / 1024.0
        draw.ellipse((hx - 7, hy - 7, hx + 7, hy + 7), outline=(255, 0, 60), width=3)
        draw.line((hx - 16, hy, hx + 16, hy), fill=(255, 0, 60), width=2)
        draw.line((hx, hy - 16, hx, hy + 16), fill=(255, 0, 60), width=2)
        label = f"{state} {LABELS[state]} {tuple(hot[state])} ({TARGETS[state]})"
        draw.rectangle((x0 + 4, y0 + 4, x0 + 8 + int(draw.textlength(label, font=font)), y0 + 26), fill=(255, 255, 255))
        draw.text((x0 + 7, y0 + 5), label, font=font, fill=(40, 30, 40))
    out = ROOT / "previews" / "hotspot-review.png"
    out.parent.mkdir(exist_ok=True)
    sheet.save(out)
    print("review:", out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
