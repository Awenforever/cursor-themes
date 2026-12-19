#!/usr/bin/env python3
"""Normalize a chroma-keyed RGBA artwork into the shared 1024 canvas + representations."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

CANVAS = 1024
CONTENT = 880
REPS = (("", 32), ("@2x", 64), ("@5x", 160), ("@10x", 320))


def enhance_small(img: Image.Image) -> Image.Image:
    """Tiny-size boost: strengthen the dark outline and alpha so 32px stays crisp."""
    arr = np.asarray(img.convert("RGBA")).astype(np.float32)
    h, w = arr.shape[:2]
    lum = arr[..., :3].mean(axis=-1)
    alpha = np.clip(arr[..., 3] * 1.12, 0, 255)
    dark = (lum < 115) & (alpha > 90)
    padded = np.pad(dark, 1, constant_values=False)
    grown = np.zeros_like(dark)
    for dy in range(3):
        for dx in range(3):
            grown |= padded[dy : dy + h, dx : dx + w]
    ring = grown & ~dark & (alpha > 40)
    rgb = arr[..., :3]
    rgb[dark] = np.clip(rgb[dark] * 0.84, 0, 255)
    rgb[ring] = np.clip(rgb[ring] * 0.55, 0, 255)
    out = np.dstack([rgb, alpha]).clip(0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def normalize(cut: Path, state: str, out_dir: Path) -> dict:
    image = Image.open(cut).convert("RGBA")
    alpha = np.asarray(image.getchannel("A"))
    ys, xs = np.nonzero(alpha > 8)
    if len(xs) == 0:
        raise ValueError(f"{cut}: empty artwork")
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
    crop = image.crop((x0, y0, x1, y1))
    bw, bh = crop.size
    scale = CONTENT / max(bw, bh)
    nw, nh = max(1, round(bw * scale)), max(1, round(bh * scale))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    ox, oy = (CANVAS - nw) // 2, (CANVAS - nh) // 2
    canvas.alpha_composite(resized, (ox, oy))
    out_dir.mkdir(parents=True, exist_ok=True)
    canvas.save(out_dir / f"{state}_src.png")
    for suffix, size in REPS:
        rep = canvas.resize((size, size), Image.Resampling.LANCZOS)
        if size == 32:
            rep = enhance_small(rep)
        rep.save(out_dir / f"{state}{suffix}.png")

    # safe-border check on the largest representation, same rule as the skill
    big = np.asarray(Image.open(out_dir / f"{state}@10x.png").getchannel("A"))
    bys, bxs = np.nonzero(big > 0)
    margin = max(1, 320 // 48)
    border = min(int(bxs.min()), int(bys.min()), 320 - int(bxs.max()) - 1, 320 - int(bys.max()) - 1)
    safe = border >= margin
    return {
        "state": state,
        "content_bbox": [x0, y0, x1, y1],
        "content_size": [bw, bh],
        "canvas_bbox": [ox, oy, ox + nw, oy + nh],
        "scale": round(scale, 4),
        "safe_border_px_at_320": border,
        "safe_border_ok": safe,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cut", type=Path, required=True)
    parser.add_argument("--state", required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--info", type=Path, help="optional JSON info output (appended)")
    args = parser.parse_args()
    info = normalize(args.cut, args.state, args.out_dir)
    print(json.dumps(info, ensure_ascii=False))
    if args.info:
        rows = json.loads(args.info.read_text(encoding="utf-8")) if args.info.exists() else {}
        rows[args.state] = info
        args.info.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if info["safe_border_ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
