#!/usr/bin/env python3
"""Generate animated .ani cursors (procedural frames) for the jade-bunny Windows theme.

Animated states: Wait (spinning disc arrows + spinning dizzy eyes + gentle rock),
AppStarting (rotating mini ring), Help (floating question mark),
Pin (gentle bounce), No (gentle head-shake).
"""
from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from colorkey import _box_blur, _components  # noqa: E402
from build_windows_cursor_17 import write_cur  # noqa: E402
from normalize import clarify_small  # noqa: E402

SIZES = (32, 48, 64, 72, 80, 96, 120, 128)  # native layer ladder for sliders 1-5 + 7 at 100-149%, sliders 1-4 at 150-199% (bucket x1.5); PNG layers keep every image start <= 65535 (144 would exceed it: 67348)
STATE_TO_ROLE = {"wait": "Wait", "appstarting": "AppStarting", "help": "Help", "pin": "Pin", "no": "No"}


def load(state: str) -> np.ndarray:
    return np.asarray(Image.open(ROOT / "states" / f"{state}_src.png").convert("RGBA"))


def to_img(arr: np.ndarray) -> Image.Image:
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


# --------------------------------------------------------------------------- wait
def _bob(img, dy):
    fr = Image.new("RGBA", img.size, (0, 0, 0, 0))
    fr.alpha_composite(img, (0, dy))
    return fr


def _load_frames(state: str):
    files = sorted((ROOT / "states" / "frames").glob(state + "_*.png"))
    return [Image.open(f).convert("RGBA") for f in files]


def frames_wait():
    """purr360 spin frames rendered by the site cat engine (12 frames)."""
    return _load_frames("wait"), 70, "CatCursor Wait"


def frames_appstarting():
    """walk-cycle frames rendered by the site cat engine (8 frames)."""
    return _load_frames("appstarting"), 90, "CatCursor AppStarting"


# --------------------------------------------------------------------------- help
def frames_help():
    """v6 help art (arrow + question mark + bunny): gentle float (whole icon)."""
    img = to_img(load("help"))
    n = 8
    frames = []
    for i in range(n):
        t = 2 * np.pi * i / n
        frames.append(_bob(img, int(round(8 * np.sin(t)))))
    return frames, 100, "CatCursor Help"


# ---------------------------------------------------------------------------- pin
def frames_pin():
    arr = load("pin")
    img = to_img(arr)
    n = 8
    frames = []
    for i in range(n):
        t = 2 * np.pi * i / n
        dy = int(round(28 * np.sin(t)))
        fr = Image.new("RGBA", img.size, (0, 0, 0, 0))
        fr.alpha_composite(img, (0, dy))
        frames.append(fr)
    return frames, 110, "CatCursor Pin"


# ----------------------------------------------------------------------------- no
def frames_no():
    arr = load("no")
    img = to_img(arr)
    n = 8
    frames = []
    for i in range(n):
        ang = 4.2 * float(np.sin(2 * np.pi * i / n))
        frames.append(img.rotate(ang, center=(512, 512), resample=Image.Resampling.BICUBIC))
    return frames, 110, "CatCursor No"


# ------------------------------------------------------------------------- packing
def make_ani(cur_frames: list[bytes], rate_ms: int, name: str) -> bytes:
    n = len(cur_frames)

    def chunk(tag: bytes, data: bytes) -> bytes:
        pad = b"\x00" if len(data) % 2 else b""
        return tag + struct.pack("<I", len(data)) + data + pad

    def list_chunk(form: bytes, body: bytes) -> bytes:
        data = form + body
        pad = b"\x00" if len(data) % 2 else b""
        return b"LIST" + struct.pack("<I", len(data)) + data + pad

    anih = struct.pack("<IIIIIIIII", 36, n, n, 0, 0, 0, 0, 60, 3)  # AF_ICON | AF_SEQUENCE
    rate = struct.pack("<" + "I" * n, *([rate_ms] * n))
    seq = struct.pack("<" + "I" * n, *range(n))
    info = list_chunk(b"INFO", chunk(b"INAM", name.encode("ascii", "replace") + b"\x00"))
    fram = list_chunk(b"fram", b"".join(chunk(b"icon", f) for f in cur_frames))
    body = b"ACON" + info + chunk(b"anih", anih) + chunk(b"rate", rate) + chunk(b"seq ", seq) + fram
    return b"RIFF" + struct.pack("<I", len(body)) + body


def parse_ani(data: bytes) -> dict:
    if data[:4] != b"RIFF" or data[8:12] != b"ACON":
        raise ValueError("not a RIFF ACON ani")
    size = struct.unpack("<I", data[4:8])[0]
    if size + 8 != len(data):
        raise ValueError(f"RIFF size mismatch {size} vs {len(data) - 8}")
    pos = 12
    info = {"frames": [], "rate": [], "seq": []}
    while pos + 8 <= len(data):
        tag = data[pos : pos + 4]
        csize = struct.unpack("<I", data[pos + 4 : pos + 8])[0]
        payload = data[pos + 8 : pos + 8 + csize]
        if tag == b"LIST":
            form = payload[:4]
            if form == b"fram":
                p = 4
                while p + 8 <= len(payload):
                    itag = payload[p : p + 4]
                    isize = struct.unpack("<I", payload[p + 4 : p + 8])[0]
                    if itag == b"icon":
                        info["frames"].append(payload[p + 8 : p + 8 + isize])
                    p += 8 + isize + (isize & 1)
        elif tag == b"anih":
            vals = struct.unpack("<IIIIIIIII", payload[:36])
            info["anih"] = {"cbSize": vals[0], "nFrames": vals[1], "nSteps": vals[2], "dispRate": vals[7], "flags": vals[8]}
        elif tag == b"rate":
            info["rate"] = list(struct.unpack("<" + "I" * (csize // 4), payload))
        elif tag == b"seq ":
            info["seq"] = list(struct.unpack("<" + "I" * (csize // 4), payload))
        pos += 8 + csize + (csize & 1)
    return info


def _worst_start_offset(cur_bytes: bytes) -> int:
    """Windows stores each image's start offset in 16 bits inside an ANI frame: every image must start at byte <= 65535."""
    _, _, count = struct.unpack_from("<HHH", cur_bytes, 0)
    worst = 0
    for i in range(count):
        worst = max(worst, struct.unpack_from("<I", cur_bytes, 6 + i * 16 + 12)[0])
    return worst


LADDER_FALLBACKS = ((72,), (72, 120), (72, 120, 48))


def build_state(state: str, hotspots: dict, out_dir: Path) -> dict:
    gen = {"wait": frames_wait, "appstarting": frames_appstarting, "help": frames_help, "pin": frames_pin, "no": frames_no}[state]
    frames, rate_ms, name = gen()
    role = STATE_TO_ROLE[state]
    hot = tuple(hotspots[state])
    tmp = ROOT / "states" / "ani_tmp" / state
    tmp.mkdir(parents=True, exist_ok=True)
    for i, fr in enumerate(frames):
        for size in SIZES:
            img = clarify_small(fr, size) if size in (32, 48) else fr.resize((size, size), Image.Resampling.LANCZOS)
            img.save(tmp / f"f{i:02d}_{size}.png")
    ladders = [SIZES] + [tuple(s for s in SIZES if s not in dropped) for dropped in LADDER_FALLBACKS]
    chosen = None
    for ladder in ladders:
        worst = 0
        cur_frames = []
        fits = True
        for i in range(len(frames)):
            cur_path = tmp / f"f{i:02d}.cur"
            write_cur([tmp / f"f{i:02d}_{s}.png" for s in ladder], cur_path, hot, use_png=True)
            cur_bytes = cur_path.read_bytes()
            offset = _worst_start_offset(cur_bytes)
            if offset > 65535:
                fits = False
                break
            worst = max(worst, offset)
            cur_frames.append(cur_bytes)
        if fits:
            chosen = (ladder, cur_frames, worst)
            break
    if chosen is None:
        raise ValueError(f"{role}: no size ladder fits the 65535 ANI frame offset limit")
    ladder, cur_frames, max_offset = chosen
    ani = make_ani(cur_frames, rate_ms, name)
    out = out_dir / f"{role}.ani"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(ani)

    # filmstrip preview (sampled) + animated GIF for delivery
    step = 1 if len(frames) <= 8 else 2
    strip_frames = [f.resize((160, 160), Image.Resampling.LANCZOS) for f in frames[::step]]
    strip = Image.new("RGB", (160 * len(strip_frames), 160), (250, 246, 249))
    for j, f in enumerate(strip_frames):
        bg = Image.new("RGBA", (160, 160), (255, 255, 255, 255))
        bg.alpha_composite(f)
        strip.paste(bg.convert("RGB"), (j * 160, 0))
    (ROOT / "previews").mkdir(exist_ok=True)
    strip.save(ROOT / "previews" / f"anim-{state}-strip.png")

    gif_frames = []
    for fr in frames:
        bgf = Image.new("RGBA", fr.size, (255, 255, 255, 255))
        bgf.alpha_composite(fr)
        gif_frames.append(bgf.convert("RGB").resize((200, 200), Image.Resampling.LANCZOS))
    gif_dir = out_dir / "anim-gif"
    gif_dir.mkdir(parents=True, exist_ok=True)
    gif_frames[0].save(gif_dir / f"{role}.gif", save_all=True, append_images=gif_frames[1:], duration=rate_ms, loop=0, disposal=2)

    return {"state": state, "role": role, "frames": len(frames), "rate_ms": rate_ms, "hotspot": list(hot), "bytes": len(ani), "max_layer_offset": max_offset, "sizes": list(ladder)}


def main() -> int:
    hotspots = json.loads((ROOT / "hotspots.json").read_text(encoding="utf-8"))
    out_dir = ROOT / "dist" / "windows"
    meta = {}
    for state in ("wait", "appstarting", "help", "pin", "no"):
        info = build_state(state, hotspots, out_dir)
        meta[state] = info
        parsed = parse_ani((out_dir / f"{info['role']}.ani").read_bytes())
        a = parsed.get("anih", {})
        print(f"{info['role']:<12} frames={info['frames']} rate={info['rate_ms']}ms bytes={info['bytes']} anih={a} seq_n={len(parsed['seq'])}")
        if a.get("nFrames") != info["frames"] or len(parsed["frames"]) != info["frames"]:
            raise ValueError(f"ani structure mismatch for {info['role']}")
    (out_dir / "ani-meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
