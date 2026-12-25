#!/usr/bin/env python3
"""Guess hotspot (32-space) for each state, build a review sheet, save hotspots.json."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from colorkey import _components  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
STATES_DIR = ROOT / "states"

ORDER = ["arrow", "help", "appstarting", "wait", "crosshair", "ibeam", "nwpen", "no", "sizens", "sizewe", "sizenwse", "sizenesw", "sizeall", "hand", "uparrow", "pin", "person"]
LABELS = {
    "arrow": "正常选择", "help": "帮助选择", "appstarting": "后台运行", "wait": "忙碌状态",
    "crosshair": "精确选择", "ibeam": "文本选择", "nwpen": "手写", "no": "不可用",
    "sizens": "垂直调整", "sizewe": "水平调整", "sizenwse": "对角调整一", "sizenesw": "对角调整二",
    "sizeall": "移动", "hand": "链接选择", "uparrow": "候选选择", "pin": "位置选择", "person": "人员选择",
}


def guess(state: str) -> list[int]:
    arr = np.asarray(Image.open(STATES_DIR / f"{state}_src.png").convert("RGBA"))
    a = arr[..., 3] > 128
    ys, xs = np.nonzero(a)
    r, g, b = arr[..., 0].astype(int), arr[..., 1].astype(int), arr[..., 2].astype(int)
    if state in ("arrow", "help", "appstarting", "person"):
        s = xs + ys
        m = s <= s.min() + 2
        cx, cy = float(xs[m].mean()), float(ys[m].mean())
    elif state in ("uparrow", "hand"):
        m = ys <= ys.min() + 2
        cx, cy = float(xs[m].mean()), float(ys.min())
    elif state in ("pin", "nwpen"):
        m = ys >= ys.max() - 2
        cx, cy = float(xs[m].mean()), float(ys.max())
    elif state == "wait":
        teal = (b - r > 40) & (g - r > 40) & a
        _labels, stats = _components(teal)
        big = max(stats, key=lambda t: t["area"])
        x0, y0, x1, y1 = big["bbox"]
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    elif state == "no":
        red = (r - g > 60) & (r - b > 60) & a
        _labels, stats = _components(red)
        big = max(stats, key=lambda t: t["area"])
        x0, y0, x1, y1 = big["bbox"]
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    else:
        cx, cy = 512.0, 512.0
    x32 = min(31, max(0, int(round(cx * 32 / 1024))))
    y32 = min(31, max(0, int(round(cy * 32 / 1024))))
    return [x32, y32]


OVERRIDES = {"ibeam": [12, 16]}


def snap_to_solid(state: str, point: list[int]) -> list[int]:
    """Move a hotspot to the nearest pixel whose alpha is solid on the 32px image."""
    alpha = np.asarray(Image.open(STATES_DIR / f"{state}.png").convert("RGBA"))[..., 3]
    x, y = point
    if alpha[y, x] >= 128:
        return [x, y]
    best = None
    for radius in range(1, 4):
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                nx, ny = x + dx, y + dy
                if 0 <= nx < 32 and 0 <= ny < 32 and alpha[ny, nx] >= 128:
                    dist = dx * dx + dy * dy
                    if best is None or dist < best[0]:
                        best = (dist, [nx, ny])
        if best:
            return best[1]
    ny, nx = np.unravel_index(int(np.argmax(alpha)), alpha.shape)
    return [int(nx), int(ny)]


def main() -> int:
    existing = {}
    target = ROOT / "hotspots.json"
    if target.exists():
        existing = json.loads(target.read_text(encoding="utf-8"))
    hot = {}
    for s in ORDER:
        if s in OVERRIDES:
            point = OVERRIDES[s]
        elif s in existing:
            point = existing[s]
        else:
            point = guess(s)
        hot[s] = snap_to_solid(s, point)
    target.write_text(json.dumps(hot, ensure_ascii=False, indent=2), encoding="utf-8")

    cell = 320
    cols = 5
    rows = (len(ORDER) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell, rows * cell), (250, 246, 249))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 16)
    for i, state in enumerate(ORDER):
        src = Image.open(STATES_DIR / f"{state}_src.png").convert("RGBA")
        bg = Image.new("RGBA", src.size, (255, 255, 255, 255))
        bg.alpha_composite(src)
        tile = bg.convert("RGB").resize((cell, cell), Image.Resampling.LANCZOS)
        x0, y0 = (i % cols) * cell, (i // cols) * cell
        sheet.paste(tile, (x0, y0))
        hx, hy = hot[state][0] * cell / 32, hot[state][1] * cell / 32
        draw.ellipse((x0 + hx - 6, y0 + hy - 6, x0 + hx + 6, y0 + hy + 6), outline=(255, 0, 60), width=2)
        draw.line((x0 + hx - 14, y0 + hy, x0 + hx + 14, y0 + hy), fill=(255, 0, 60), width=2)
        draw.line((x0 + hx, y0 + hy - 14, x0 + hx, y0 + hy + 14), fill=(255, 0, 60), width=2)
        label = f"{state} {LABELS[state]} {tuple(hot[state])}"
        draw.rectangle((x0 + 4, y0 + 4, x0 + 14 + int(draw.textlength(label, font=font)), y0 + 28), fill=(255, 255, 255))
        draw.text((x0 + 8, y0 + 6), label, font=font, fill=(40, 30, 40))
    (ROOT / "previews").mkdir(exist_ok=True)
    sheet.save(ROOT / "previews" / "hotspot-review-1.png")
    print(json.dumps(hot))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
