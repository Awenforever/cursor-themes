#!/usr/bin/env python3
"""Normalize a chroma-keyed RGBA artwork into the shared 1024 canvas + representations."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

CANVAS = 1024
CONTENT = 880
REPS = (("", 32), ("@2x", 64), ("@5x", 160), ("@10x", 320))


def premult_resize(canvas: Image.Image, size: int) -> np.ndarray:
    """Premultiplied-alpha LANCZOS downscale -> float RGBA array (0..1)."""
    a = np.asarray(canvas.convert("RGBA")).astype(np.float32) / 255.0
    al = a[..., 3]
    out = np.zeros((size, size, 4), np.float32)
    for c in range(3):
        ch = Image.fromarray(np.clip(a[..., c] * al * 255.0 + 0.5, 0, 255).astype(np.uint8), "L").resize(
            (size, size), Image.Resampling.LANCZOS)
        out[..., c] = np.asarray(ch, dtype=np.float32) / 255.0
    ch = Image.fromarray(np.clip(al * 255.0 + 0.5, 0, 255).astype(np.uint8), "L").resize(
        (size, size), Image.Resampling.LANCZOS)
    out[..., 3] = np.asarray(ch, dtype=np.float32) / 255.0
    rgb = np.where(out[..., 3:4] > 1e-4, out[..., :3] / np.maximum(out[..., 3:4], 1e-4), 0.0)
    return np.dstack([np.clip(rgb, 0, 1), np.clip(out[..., 3], 0, 1)])


def clarify_small(canvas: Image.Image, size: int, sharpen: float = 0.6, dark_gain: float = 0.22,
                  alpha_floor: float = 0.03, alpha_gain: float = 0.10) -> Image.Image:
    """Small-size clarity pass: premultiplied downscale + smooth edge/outline shaping (no binary masks)."""
    arr = premult_resize(canvas, size)
    rgb = arr[..., :3].copy()
    al = np.clip((arr[..., 3] - alpha_floor) * (1.0 + alpha_gain), 0, 1)
    lum = rgb.mean(axis=-1)
    t = np.clip((0.55 - lum) / 0.35, 0, 1)
    w = (t * t * (3 - 2 * t)) * np.clip(al * 1.5, 0, 1)
    rgb = rgb * (1 - dark_gain * w[..., None])
    img = Image.fromarray((np.clip(np.dstack([rgb, al]), 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    if sharpen > 0:
        blur = img.filter(ImageFilter.GaussianBlur(0.8))
        a0 = np.asarray(img).astype(np.float32)
        a1 = np.asarray(blur).astype(np.float32)
        r2 = a0[..., :3] + (a0[..., :3] - a1[..., :3]) * sharpen
        m = np.clip(a0[..., 3:4] / 128.0, 0, 1)
        r2 = a0[..., :3] * (1 - m) + np.clip(r2, 0, 255) * m
        img = Image.fromarray(np.dstack([np.clip(r2, 0, 255), a0[..., 3]]).astype(np.uint8), "RGBA")
    return img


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
        if size == 32:
            rep = clarify_small(canvas, size)
        else:
            rep = canvas.resize((size, size), Image.Resampling.LANCZOS)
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
