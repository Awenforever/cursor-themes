#!/usr/bin/env python3
"""Chroma-key green-screen cursor artwork into a transparent RGBA PNG.

Workflow helper for the bunny cursor theme (Pillow + numpy).
"""
from __future__ import annotations

import argparse
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image


def _box_blur(mask: np.ndarray, radius: int = 1) -> np.ndarray:
    """Cheap binary dilation by `radius` pixels (8-connected square)."""
    out = mask.copy()
    for _ in range(max(0, radius)):
        padded = np.pad(out, 1, mode="constant", constant_values=False)
        grown = np.zeros_like(out)
        h, w = out.shape
        for dy in range(3):
            for dx in range(3):
                grown |= padded[dy : dy + h, dx : dx + w]
        out = grown
    return out


def _components(mask: np.ndarray) -> tuple[np.ndarray, list[dict]]:
    """8-connected component labeling (BFS). Returns (labels, stats)."""
    h, w = mask.shape
    labels = np.zeros((h, w), dtype=np.int32)
    stats: list[dict] = []
    current = 0
    ys, xs = np.nonzero(mask)
    for start_y, start_x in zip(ys.tolist(), xs.tolist()):
        if labels[start_y, start_x] != 0:
            continue
        current += 1
        queue = deque([(start_y, start_x)])
        labels[start_y, start_x] = current
        area = 0
        x0 = x1 = start_x
        y0 = y1 = start_y
        while queue:
            cy, cx = queue.popleft()
            area += 1
            if cx < x0:
                x0 = cx
            if cx > x1:
                x1 = cx
            if cy < y0:
                y0 = cy
            if cy > y1:
                y1 = cy
            for ny in (cy - 1, cy, cy + 1):
                if ny < 0 or ny >= h:
                    continue
                for nx in (cx - 1, cx, cx + 1):
                    if nx < 0 or nx >= w:
                        continue
                    if mask[ny, nx] and labels[ny, nx] == 0:
                        labels[ny, nx] = current
                        queue.append((ny, nx))
        stats.append({"id": current, "area": area, "bbox": (x0, y0, x1, y1)})
    return labels, stats


def key_green(
    source: Path,
    destination: Path,
    drop_small: int = 40,
    drop_watermark: int = 8000,
    lo_ratio: float = 0.55,
    hi_ratio: float = 0.80,
) -> dict:
    rgb = np.asarray(Image.open(source).convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape
    corners = np.concatenate(
        [rgb[:10, :10].reshape(-1, 3), rgb[:10, -10:].reshape(-1, 3), rgb[-10:, :10].reshape(-1, 3), rgb[-10:, -10:].reshape(-1, 3)]
    )
    bg = np.median(corners, axis=0)
    bg_dom = float(bg[1] - max(bg[0], bg[2]))
    if bg_dom < 60:
        raise ValueError(f"background is not green enough (median corner rgb={bg.tolist()})")

    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    dom = g - np.maximum(r, b)
    hi = bg_dom * hi_ratio
    lo = bg_dom * lo_ratio
    alpha = np.clip((hi - dom) / (hi - lo), 0.0, 1.0)
    alpha[alpha < 0.03] = 0.0

    # despill: never let green exceed the strongest of red/blue
    g2 = np.minimum(g, np.maximum(r, b))

    solid = alpha > 0.5
    labels, stats = _components(solid)
    if not stats:
        raise ValueError("no foreground found after chroma key")
    keep = np.zeros_like(solid)
    dropped = []
    for item in stats:
        x0, y0, x1, y1 = item["bbox"]
        is_watermark_corner = x0 > w * 0.84 and y0 > h * 0.90
        if item["area"] < drop_small or (is_watermark_corner and item["area"] < drop_watermark):
            dropped.append(item)
            continue
        keep |= labels == item["id"]

    keep_soft = _box_blur(keep, 2)
    alpha = np.where(keep_soft, alpha, 0.0)
    alpha[~_box_blur(keep, 1)] = 0.0

    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[..., 0] = np.clip(r, 0, 255).astype(np.uint8)
    out[..., 1] = np.clip(g2, 0, 255).astype(np.uint8)
    out[..., 2] = np.clip(b, 0, 255).astype(np.uint8)
    out[..., 3] = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)

    destination.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(out, "RGBA").save(destination, format="PNG")
    fg = out[..., 3] > 0
    ys, xs = np.nonzero(fg)
    return {
        "source": str(source),
        "destination": str(destination),
        "background_rgb": [round(float(v)) for v in bg],
        "foreground_bbox": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1] if len(xs) else None,
        "kept_components": len(stats) - len(dropped),
        "dropped_components": [(d["area"], d["bbox"]) for d in dropped][:8],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    info = key_green(args.source, args.output)
    print(info)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
