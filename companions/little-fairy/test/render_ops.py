#!/usr/bin/env python
"""Software rasterizer for fairy.js opcodes 1..16 (preview/QA only; not pixel-identical to tiny-skia).
Usage: python test/render_ops.py <ops_dir> <out_dir> [ss]
"""
import sys, os, json, math
import numpy as np
from PIL import Image, ImageDraw

OPS = {}
CUR_PATH = []  # list of subpaths: {pts: [(x,y)...], closed: bool}


def parse_ops(arr):
    i, n = 0, len(arr)
    out = []
    while i < n:
        op = int(arr[i]); i += 1
        if op == 1:
            out.append((1, arr[i], arr[i + 1])); i += 2
        elif op == 2:
            out.append((2, arr[i], arr[i + 1])); i += 2
        elif op == 3:
            out.append((3, arr[i], arr[i + 1], arr[i + 2], arr[i + 3])); i += 4
        elif op == 4:
            out.append((4,) + tuple(arr[i:i + 6])); i += 6
        elif op == 5:
            out.append((5,))
        elif op == 6:
            out.append((6,))
        elif op == 7:
            out.append((7, arr[i], arr[i + 1], arr[i + 2], arr[i + 3], arr[i + 4])); i += 5
        elif op == 8:
            out.append((8, arr[i], arr[i + 1], arr[i + 2], arr[i + 3], arr[i + 4], arr[i + 5], arr[i + 6])); i += 7
        elif op == 9:
            out.append((9, arr[i])); i += 1
        elif op in (10, 11):
            out.append((op,))
        elif op == 13:
            x0, y0, x1, y1 = arr[i:i + 4]; ns = int(arr[i + 4]); i += 5
            st = [(arr[i + k * 5], arr[i + k * 5 + 1], arr[i + k * 5 + 2], arr[i + k * 5 + 3], arr[i + k * 5 + 4]) for k in range(ns)]
            i += ns * 5 + 1
            out.append((13, x0, y0, x1, y1, st))
        elif op == 14:
            x0, y0, r0, x1, y1, r1 = arr[i:i + 6]; ns = int(arr[i + 6]); i += 7
            st = [(arr[i + k * 5], arr[i + k * 5 + 1], arr[i + k * 5 + 2], arr[i + k * 5 + 3], arr[i + k * 5 + 4]) for k in range(ns)]
            i += ns * 5 + 1
            out.append((14, x0, y0, r0, x1, y1, r1, st))
        elif op in (15, 16):
            if op == 15:
                x0, y0, x1, y1 = arr[i:i + 4]; i += 4
                ns = int(arr[i]); i += 1
                st = [(arr[i + k * 5], arr[i + k * 5 + 1], arr[i + k * 5 + 2], arr[i + k * 5 + 3], arr[i + k * 5 + 4]) for k in range(ns)]
                i += ns * 5
                w, cap, join = arr[i:i + 3]; i += 3
                out.append((15, x0, y0, x1, y1, st, w, cap, join))
            else:
                x0, y0, r0, x1, y1, r1 = arr[i:i + 6]; i += 6
                ns = int(arr[i]); i += 1
                st = [(arr[i + k * 5], arr[i + k * 5 + 1], arr[i + k * 5 + 2], arr[i + k * 5 + 3], arr[i + k * 5 + 4]) for k in range(ns)]
                i += ns * 5
                w, cap, join = arr[i:i + 3]; i += 3
                out.append((16, x0, y0, r0, x1, y1, r1, st, w, cap, join))
        else:
            raise ValueError(f"unknown opcode {op} at {i-1}")
    return out


def flatten_quad(p0, c, p1, steps=10):
    out = []
    for k in range(1, steps + 1):
        t = k / steps; u = 1 - t
        out.append((u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]))
    return out


def flatten_cubic(p0, c1, c2, p1, steps=12):
    out = []
    for k in range(1, steps + 1):
        t = k / steps; u = 1 - t
        out.append((u**3 * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t**3 * p1[0],
                    u**3 * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t**3 * p1[1]))
    return out


def build_path(ops, ss):
    subs = []
    cur = None
    pos = (0.0, 0.0); start = None
    for o in ops:
        k = o[0]
        if k == 6:
            cur = None
        elif k == 1:
            if cur: subs.append(cur)
            pos = (o[1] * ss, o[2] * ss); start = pos
            cur = {"pts": [pos], "closed": False}
        elif k == 2:
            if cur is None:
                cur = {"pts": [pos], "closed": False}
            pos = (o[1] * ss, o[2] * ss); cur["pts"].append(pos)
        elif k == 3:
            if cur is None: cur = {"pts": [pos], "closed": False}
            c = (o[1] * ss, o[2] * ss); p = (o[3] * ss, o[4] * ss)
            cur["pts"].extend(flatten_quad(pos, c, p)); pos = p
        elif k == 4:
            if cur is None: cur = {"pts": [pos], "closed": False}
            c1 = (o[1] * ss, o[2] * ss); c2 = (o[3] * ss, o[4] * ss); p = (o[5] * ss, o[6] * ss)
            cur["pts"].extend(flatten_cubic(pos, c1, c2, p)); pos = p
        elif k == 5:
            if cur:
                cur["closed"] = True
                if start is not None and cur["pts"][-1] != start: cur["pts"].append(start)
                pos = start if start is not None else pos
        elif k in (7, 8, 13, 14, 15, 16):
            if cur: subs.append(cur); cur = None
    if cur: subs.append(cur)
    return subs


def bbox_subs(subs, pad=3):
    xs = [p[0] for s in subs for p in s["pts"]]; ys = [p[1] for s in subs for p in s["pts"]]
    if not xs: return None
    return (max(0, int(math.floor(min(xs))) - pad), max(0, int(math.floor(min(ys))) - pad),
            int(math.ceil(max(xs))) + pad + 1, int(math.ceil(max(ys))) + pad + 1)


def color_from_stops(stops, t):
    """t: HxW array in 0..1 -> RGBA float HxWx4 (0..255 rgb, 0..1 alpha)"""
    t = np.clip(t, 0.0, 1.0)
    h, w = t.shape
    offs = np.array([s[0] for s in stops], dtype=np.float32)
    cols = np.array([[s[1], s[2], s[3], s[4]] for s in stops], dtype=np.float32)
    out = np.zeros((h, w, 4), dtype=np.float32)
    for c in range(4):
        out[:, :, c] = np.interp(t, offs, cols[:, c])
    return out


def make_color_img(kind, bbox, ss, style):
    x0, y0, x1, y1 = bbox
    w, h = x1 - x0, y1 - y0
    if kind == "solid":
        r, g, b, a = style
        img = np.zeros((h, w, 4), dtype=np.float32)
        img[:, :, 0] = r * 255.0; img[:, :, 1] = g * 255.0; img[:, :, 2] = b * 255.0; img[:, :, 3] = a
        return img
    xs = (np.arange(w, dtype=np.float32) + x0) / ss
    ys = (np.arange(h, dtype=np.float32) + y0) / ss
    X, Y = np.meshgrid(xs, ys)
    if kind == "linear":
        gx0, gy0, gx1, gy1, stops = style
        dx, dy = gx1 - gx0, gy1 - gy0
        den = dx * dx + dy * dy
        if den < 1e-9: t = np.zeros_like(X)
        else: t = ((X - gx0) * dx + (Y - gy0) * dy) / den
        return color_from_stops(stops, t)
    else:
        cx, cy, r0, cx1, cy1, r1, stops = style
        dist = np.sqrt((X - cx1) ** 2 + (Y - cy1) ** 2)
        span = max(1e-6, (r1 - r0))
        t = (dist - r0) / span
        return color_from_stops(stops, t)


def composite(canvas, color_img, mask, alpha_scale=1.0):
    """canvas: HxWx4 float 0..255 rgb + 0..1 alpha; color_img: hxwx4; mask L image."""
    bbox = mask[0]; m = mask[1]
    x0, y0, x1, y1 = bbox
    m = np.asarray(m, dtype=np.float32) / 255.0
    a = np.clip(m * color_img[:, :, 3] * alpha_scale, 0, 1)
    rgb = color_img[:, :, :3]
    dst = canvas[y0:y1, x0:x1]
    da = dst[:, :, 3]; outa = a + da * (1 - a)
    safe = np.maximum(outa, 1e-6)
    dst[:, :, :3] = (rgb * a[:, :, None] + dst[:, :, :3] * (da * (1 - a))[:, :, None]) / safe[:, :, None]
    dst[:, :, 3] = outa


def render(ops, W, H, ss=2):
    canvas = np.zeros((H * ss, W * ss, 4), dtype=np.float32)
    cur_ops = []
    # operations accumulate until paint op
    pending = []
    for o in ops:
        k = o[0]
        if k == 6:
            pending = [o]
        elif k in (1, 2, 3, 4, 5):
            pending.append(o)
        elif k in (7, 8):
            subs = build_path(pending, ss)
            bb = bbox_subs(subs)
            if bb:
                bb = (max(0, bb[0]), max(0, bb[1]), min(W * ss, bb[2]), min(H * ss, bb[3]))
                if bb[2] <= bb[0] or bb[3] <= bb[1]: bb = None
            if bb:

                x0, y0, x1, y1 = bb; w, h = x1 - x0, y1 - y0
                mimg = Image.new("L", (w, h), 0); md = ImageDraw.Draw(mimg)
                if k == 7:
                    for s in subs:
                        if len(s["pts"]) >= 3: md.polygon([(px - x0, py - y0) for px, py in s["pts"]], fill=255)
                    style = (o[1] / 255.0, o[2] / 255.0, o[3] / 255.0, o[4])
                    col = make_color_img("solid", bb, ss, style)
                    composite(canvas, col, (bb, mimg), o[5] if False else 1.0)
                else:
                    lw = max(1, int(round(o[5] * ss)))
                    for s in subs:
                        pts = [(px - x0, py - y0) for px, py in s["pts"]]
                        if len(pts) >= 2: md.line(pts, fill=255, width=lw, joint="curve")
                        if o[6] == 1:
                            r = lw / 2.0
                            for p in (pts[0], pts[-1]):
                                md.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), fill=255)
                    style = (o[1] / 255.0, o[2] / 255.0, o[3] / 255.0, o[4])
                    col = make_color_img("solid", bb, ss, style)
                    composite(canvas, col, (bb, mimg))
            pending = [o] if False else []
        elif k in (13, 14):
            subs = build_path(pending, ss); bb = bbox_subs(subs)
            if bb:
                bb = (max(0, bb[0]), max(0, bb[1]), min(W * ss, bb[2]), min(H * ss, bb[3]))
                if bb[2] <= bb[0] or bb[3] <= bb[1]: bb = None
            if bb:
                x0, y0, x1, y1 = bb; w, h = x1 - x0, y1 - y0
                mimg = Image.new("L", (w, h), 0); md = ImageDraw.Draw(mimg)
                for s in subs:
                    if len(s["pts"]) >= 3: md.polygon([(px - x0, py - y0) for px, py in s["pts"]], fill=255)
                if k == 13:
                    style = ("linear", (o[1], o[2], o[3], o[4], o[5]))
                    col = make_color_img("linear", bb, ss, style[1])
                else:
                    col = make_color_img("radial", bb, ss, (o[1], o[2], o[3], o[4], o[5], o[6], o[7]))
                composite(canvas, col, (bb, mimg))
            pending = []
        elif k in (15, 16):
            subs = build_path(pending, ss); bb = bbox_subs(subs)
            if bb:
                bb = (max(0, bb[0]), max(0, bb[1]), min(W * ss, bb[2]), min(H * ss, bb[3]))
                if bb[2] <= bb[0] or bb[3] <= bb[1]: bb = None
            if bb:
                x0, y0, x1, y1 = bb; w, h = x1 - x0, y1 - y0
                mimg = Image.new("L", (w, h), 0); md = ImageDraw.Draw(mimg)
                if k == 15:
                    gx0, gy0, gx1, gy1, stops, lw, cap, join = o[1], o[2], o[3], o[4], o[5], o[6], o[7], o[8]
                    col = make_color_img("linear", bb, ss, (gx0, gy0, gx1, gy1, stops))
                else:
                    cx, cy, r0, cx1, cy1, r1, stops, lw, cap, join = o[1], o[2], o[3], o[4], o[5], o[6], o[7], o[8], o[9], o[10]
                    col = make_color_img("radial", bb, ss, (cx, cy, r0, cx1, cy1, r1, stops))
                lwpx = max(1, int(round(lw * ss)))
                for s in subs:
                    pts = [(px - x0, py - y0) for px, py in s["pts"]]
                    if len(pts) >= 2: md.line(pts, fill=255, width=lwpx, joint="curve")
                    if cap == 1:
                        r = lwpx / 2.0
                        for p in (pts[0], pts[-1]):
                            md.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), fill=255)
                composite(canvas, col, (bb, mimg))
            pending = []
        elif k in (9, 10, 11):
            pass
        else:
            pass
    img = Image.fromarray(np.clip(canvas[:, :, :3], 0, 255).astype(np.uint8), "RGB")
    alpha = Image.fromarray(np.clip(canvas[:, :, 3] * 255, 0, 255).astype(np.uint8), "L")
    img.putalpha(alpha)
    if ss != 1:
        img = img.resize((W, H), Image.LANCZOS)
    return img


def main():
    src, out = sys.argv[1], sys.argv[2]
    ss = int(sys.argv[3]) if len(sys.argv) > 3 else 2
    os.makedirs(out, exist_ok=True)
    files = sorted(f for f in os.listdir(src) if f.endswith(".json"))
    for f in files:
        d = json.load(open(os.path.join(src, f)))
        ops = parse_ops(d["floats"])
        img = render(ops, d["W"], d["H"], ss)
        name = os.path.splitext(f)[0]
        bg = Image.new("RGBA", img.size, (255, 255, 255, 255)) if False else None
        img.save(os.path.join(out, name + ".png"))
        print("rendered", name, "ops", len(ops))
    # contact sheets (4 columns, 400px thumbnails on neutral dark/white checkers? use soft dark)
    def sheet(prefix, outname, cols=4, cell=400):
        names = [os.path.splitext(f)[0] for f in files if f.startswith(prefix)]
        if not names: return
        rows = (len(names) + cols - 1) // cols
        sh = Image.new("RGB", (cols * cell, rows * cell), (238, 240, 248))
        for i, n in enumerate(names):
            im = Image.open(os.path.join(out, n + ".png")).convert("RGBA").resize((cell, cell), Image.LANCZOS)
            bg = Image.new("RGBA", (cell, cell), (238, 240, 248, 255)); bg.alpha_composite(im)
            d = ImageDraw.Draw(bg); d.text((8, 6), n, fill=(50, 55, 90, 255))
            x, y = (i % cols) * cell, (i // cols) * cell
            sh.paste(bg.convert("RGB"), (x, y))
        sh.save(os.path.join(out, outname))
    sheet("yaw_", "sheet_yaw.jpg", 4, 400)
    sheet("look_", "sheet_look.jpg", 4, 400)
    sheet("st_", "sheet_states.jpg", 4, 400)

if __name__ == "__main__":
    main()
