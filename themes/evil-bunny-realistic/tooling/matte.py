#!/usr/bin/env python3
"""High-quality matting for photoreal green-screen / flood-fill cutouts (unmix + despill)."""
from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from colorkey import _components  # noqa: E402


def dilate(mask: np.ndarray, r: int) -> np.ndarray:
    out = mask.copy()
    for _ in range(r):
        p = np.pad(out, 1, mode="constant", constant_values=False)
        out = (out | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
               | p[:-2, :-2] | p[:-2, 2:] | p[2:, :-2] | p[2:, 2:])
    return out


def border_bg(arr: np.ndarray, ring: int = 12) -> np.ndarray:
    s = np.concatenate([
        arr[:ring].reshape(-1, 3), arr[-ring:].reshape(-1, 3),
        arr[:, :ring].reshape(-1, 3), arr[:, -ring:].reshape(-1, 3),
    ])
    return np.median(s, axis=0)


def erode(mask: np.ndarray, r: int) -> np.ndarray:
    return ~dilate(~mask, r)


def _finish(rgb: np.ndarray, alpha: np.ndarray, ring_mask: np.ndarray, bg: np.ndarray, out_path: Path) -> None:
    out = rgb.copy()
    a3 = np.maximum(alpha, 1e-3)[..., None]
    unmixed = np.clip((rgb - (1.0 - alpha[..., None]) * bg) / a3, 0, 255)
    out = np.where(ring_mask[..., None], unmixed, out)
    g2 = np.minimum(out[..., 1], np.maximum(out[..., 0], out[..., 2]))
    out[..., 1] = np.where(ring_mask, g2, out[..., 1])
    alpha = alpha.copy()
    alpha[alpha < 0.05] = 0.0
    rgba = np.zeros(rgb.shape[:2] + (4,), dtype=np.uint8)
    rgba[..., :3] = np.clip(out + 0.5, 0, 255).astype(np.uint8)
    rgba[..., 3] = np.clip(alpha * 255 + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(rgba, "RGBA").save(out_path)


def key_green_real(source: Path, destination: Path, min_area: int = 6) -> dict:
    """Green-screen keying for photoreal fur: linear alpha band + colour unmix in edge ring."""
    rgb = np.asarray(Image.open(source).convert("RGB")).astype(np.float32)
    bg = border_bg(rgb)
    dom = rgb[..., 1] - np.maximum(rgb[..., 0], rgb[..., 2])
    bg_dom = float(bg[1] - max(bg[0], bg[2]))
    lo, hi = bg_dom * 0.42, bg_dom * 0.92
    solid = dom < lo
    labels, stats = _components(solid)
    keep = np.zeros_like(solid)
    for it in stats:
        if it["area"] >= min_area:
            keep |= labels == it["id"]
    core = erode(keep, 2)
    band = (keep & ~core) | (dilate(keep, 2) & ~keep)
    alpha = np.zeros(dom.shape, np.float32)
    alpha[keep] = 1.0
    dom_f = -15.0  # typical warm-white fur green-dominance (slightly negative)
    a_band = np.clip((bg_dom - dom) / (bg_dom - dom_f), 0.0, 1.0)
    alpha = np.where(band, a_band, alpha)
    _finish(rgb, alpha, band, bg, destination)
    return dict(bg=bg.round(1).tolist(), bg_dom=round(bg_dom, 1), kept=len(stats), band_px=int(band.sum()))


def key_fill_real(source: Path, destination: Path, tol: float = 46.0, lo: float = 16.0, hi: float = 86.0,
                  ring_w: int = 3, min_area: int = 6, tol_inner: float = 18.0, hole_min: int = 4) -> dict:
    """Flood-fill keying for low-dominance dark-green backdrops (sunset glow) + unmix."""
    rgb = np.asarray(Image.open(source).convert("RGB")).astype(np.float32)
    h, w, _ = rgb.shape
    bg = border_bg(rgb)
    dist = np.sqrt(((rgb - bg) ** 2).sum(-1))
    similar = dist < tol
    visited = np.zeros((h, w), dtype=bool)
    q: deque = deque()
    for x in range(w):
        for y in (0, h - 1):
            if similar[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if similar[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and similar[ny, nx] and not visited[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))
    # enclosed bg-colored holes (not connected to border, e.g. gaps between fine leaves)
    inner = (dist < tol_inner) & ~visited
    lab, st = _components(inner)
    holes = np.zeros_like(visited)
    for it in st:
        if it["area"] >= hole_min:
            holes |= lab == it["id"]
    visited = visited | holes
    solid = ~visited
    labels, stats = _components(solid)
    keep = np.zeros_like(solid)
    dropped = 0
    for it in stats:
        if it["area"] >= min_area:
            keep |= labels == it["id"]
        else:
            dropped += 1
    ring = dilate(visited, ring_w) & keep
    alpha = np.where(keep, 1.0, 0.0).astype(np.float32)
    a_ring = np.clip((dist - lo) / (hi - lo), 0.0, 1.0)
    alpha = np.where(ring, a_ring, alpha)
    _finish(rgb, alpha, ring, bg, destination)
    return dict(bg=bg.round(1).tolist(), ring_px=int(ring.sum()), dropped_small=dropped)

def key_sticker_fill(source: Path, destination: Path, tol: float = 58.0, tol_inner: float = 36.0,
                     hole_min: int = 40, lo: float = 14.0, hi: float = 72.0, min_area: int = 6) -> dict:
    """Flood-fill keyer for sticker art with dark outline: border-connected green bg + enclosed bg holes go transparent;
    enclosed leaves stay 100% opaque; edge ring gets distance-feathered alpha + unmix."""
    rgb = np.asarray(Image.open(source).convert("RGB")).astype(np.float32)
    h, w, _ = rgb.shape
    bg = border_bg(rgb)
    dist = np.sqrt(((rgb - bg) ** 2).sum(-1))
    similar = dist < tol

    def flood(seed_mask, mask):
        vis = np.zeros((h, w), dtype=bool)
        qq: deque = deque()
        ys, xs = np.nonzero(seed_mask & mask)
        for y, x in zip(ys.tolist(), xs.tolist()):
            if not vis[y, x]:
                vis[y, x] = True
                qq.append((y, x))
        while qq:
            y, x = qq.popleft()
            for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not vis[ny, nx]:
                    vis[ny, nx] = True
                    qq.append((ny, nx))
        return vis

    border = np.zeros((h, w), dtype=bool)
    border[0, :] = border[-1, :] = border[:, 0] = border[:, -1] = True
    visited = flood(border, similar)
    # enclosed bg-colored holes (not connected to border) with sufficient area
    inner = (dist < tol_inner) & ~visited
    labels, stats = _components(inner)
    holes = np.zeros((h, w), dtype=bool)
    n_holes = 0
    for it in stats:
        if it["area"] >= hole_min:
            holes |= labels == it["id"]
            n_holes += 1
    bg_region = visited | holes
    solid = ~bg_region
    labels, stats = _components(solid)
    keep = np.zeros((h, w), dtype=bool)
    for it in stats:
        if it["area"] >= min_area:
            keep |= labels == it["id"]
    bg_final = ~keep
    ring = dilate(bg_final, 2) & keep
    alpha = np.where(keep, 1.0, 0.0).astype(np.float32)
    a_ring = np.clip((dist - lo) / (hi - lo), 0.0, 1.0)
    alpha = np.where(ring, a_ring, alpha)
    _finish(rgb, alpha, ring, bg, destination)
    return dict(bg=bg.round(1).tolist(), holes=n_holes, ring_px=int(ring.sum()))

