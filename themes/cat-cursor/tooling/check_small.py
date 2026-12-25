#!/usr/bin/env python3
"""Render a small-size legibility sheet: 32px / 64px on white, gray and dark backgrounds."""
from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

LABELS = {
    "arrow": "正常选择",
    "help": "帮助选择",
    "appstarting": "后台运行",
    "wait": "忙碌状态",
    "crosshair": "精确选择",
    "ibeam": "文本选择",
    "nwpen": "手写",
    "no": "不可用",
    "sizens": "垂直调整",
    "sizewe": "水平调整",
    "sizenwse": "对角调整一",
    "sizenesw": "对角调整二",
    "sizeall": "移动",
    "uparrow": "候选选择",
    "hand": "链接选择",
    "pin": "位置选择",
    "person": "人员选择",
}

BG = {"white": (255, 255, 255), "gray": (128, 128, 128), "dark": (32, 32, 36)}


def font(size: int) -> ImageFont.FreeTypeFont:
    for name in ("msyhbd.ttc", "msyh.ttc", "simhei.ttf"):
        path = Path("C:/Windows/Fonts") / name
        if path.is_file():
            return ImageFont.truetype(str(path), size)
    return ImageFont.load_default()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--states-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--names", nargs="*", help="state order (default: auto)")
    args = parser.parse_args()

    states = args.names or sorted(
        p.stem for p in args.states_dir.glob("*.png") if "@" not in p.stem and not p.stem.endswith("_src")
    )
    row_h = 132
    col_w = 470
    left = 150
    width = left + col_w * 3 + 20
    height = 70 + row_h * len(states) + 20
    sheet = Image.new("RGB", (width, height), (250, 246, 249))
    draw = ImageDraw.Draw(sheet)
    f_title = font(24)
    f_state = font(22)
    draw.text((left, 16), "白底", font=f_title, fill=(40, 30, 40))
    draw.text((left + col_w, 16), "灰底", font=f_title, fill=(40, 30, 40))
    draw.text((left + col_w * 2, 16), "深底", font=f_title, fill=(40, 30, 40))

    for index, state in enumerate(states):
        y = 70 + index * row_h
        draw.text((24, y + 38), f"{state}\n{LABELS.get(state, '')}", font=f_state, fill=(40, 30, 40))
        img32 = Image.open(args.states_dir / f"{state}.png").convert("RGBA")
        img64 = Image.open(args.states_dir / f"{state}@2x.png").convert("RGBA")
        for col, (bg_name, bg_color) in enumerate(BG.items()):
            x = left + col * col_w
            box = (x, y, x + col_w - 24, y + row_h - 16)
            draw.rounded_rectangle(box, radius=18, fill=bg_color)
            # 32px at 1x, 32px enlarged 3x nearest, 64px at 1x
            sheet.paste(img32, (x + 16, y + (row_h - 16 - 32) // 2), img32)
            big = img32.resize((96, 96), Image.Resampling.NEAREST)
            sheet.paste(big, (x + 76, y + (row_h - 16 - 96) // 2), big)
            sheet.paste(img64, (x + 206, y + (row_h - 16 - 64) // 2), img64)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(args.output)
    print(f"small size sheet: {args.output.resolve()} {sheet.size}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
