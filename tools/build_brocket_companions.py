# Build the "Cat Cursor sticker" companion packages for cursor-butler.
# Frames are rendered offline by the upstream Windows C# renderer (brocketdesign/cat-cursor, windows/)
# through Exporter.cs (see brocket/Exporter.cs); this script packs per-character atlases + packages.
# Usage: python build_brocket_companions.py --frames <exported frames dir> [--out <cursor-themes root>]
import argparse, json, os, shutil
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

CROP = (20, 28, 20 + 251, 28 + 251)   # union bbox of all exported frames + 6px pad, squared
FRAME = 224
COLS = 12

# atlas rows (0-based), order fixed by Exporter.cs clips
ROWS = [
    ('idle', 12, 10.0, False),
    ('moveR', 10, 26.0, True),
    ('moveL', 10, 26.0, True),
    ('clickL', 10, 24.0, False),
    ('clickR', 10, 24.0, False),
    ('clickM', 12, 24.0, False),
    ('stretch', 12, 9.2, False),
    ('purr', 10, 8.3, False),
    ('roll', 10, 8.3, True),
    ('drag', 8, 10.0, True),
    ('fall', 10, 10.0, False),
    ('sit', 10, 7.7, True),
    ('sleep', 8, 4.4, True),
]

CHARS = [
    ('sticker-bunny', 'bunny', '兔兔', '白兔雪团 · 追光标蹦跳、挥爪拍地鼠、双击连拍、玩累打盹'),
    ('sticker-midnight', 'midnight', '黑猫 Midnight', '金瞳黑猫 · 追光标飞奔、点击挥爪、双击连拍、静止打盹'),
    ('sticker-marmalade', 'marmalade', '橘猫 Marmalade', '橘色虎斑 · 追光标飞奔、点击挥爪、双击连拍、静止打盹'),
    ('sticker-tuxedo', 'tuxedo', '燕尾猫 Tuxedo', '燕尾服+红领结 · 追光标飞奔、点击挥爪、双击连拍、静止打盹'),
    ('sticker-calico', 'calico', '三花 Calico', '三花猫 · 追光标飞奔、点击挥爪、双击连拍、静止打盹'),
    ('sticker-siamese', 'siamese', '暹罗 Siamese', '重点色蓝眼 · 追光标飞奔、点击挥爪、双击连拍、静止打盹'),
    ('sticker-smoke', 'smoke', '灰虎斑 Smoke', '灰虎斑+项圈 · 追光标飞奔、点击挥爪、双击连拍、静止打盹'),
    ('sticker-fox', 'fox', '小狐 Fox', '赤狐 · 追光标飞奔、点击挥爪、双击连拍、静止打盹'),
    ('sticker-bear', 'bear', '小熊 Bear', '棕熊 · 追光标飞奔、点击挥爪、双击连拍、静止打盹'),
    ('sticker-puppy', 'puppy', '小狗 Puppy', '花斑小狗+蓝项圈 · 追光标飞奔、点击挥爪、双击连拍、静止打盹'),
]

CFG = {
    'frame': FRAME, 'cols': COLS, 'zoom': 0.80, 'dirMode': 'lr',
    'speed': {'slow': 100, 'brisk': 220, 'run': 440, 'reverse': 70},
    'anims': {
        'idle': {'row': 0, 'frames': 12, 'fps': 10.0},
        'moveR': {'row': 1, 'frames': 10, 'fps': 26.0},
        'moveL': {'row': 2, 'frames': 10, 'fps': 26.0},
        'clickL': {'row': 3, 'frames': 10, 'fps': 24.0},
        'clickR': {'row': 4, 'frames': 10, 'fps': 24.0},
        'clickM': {'row': 5, 'frames': 12, 'fps': 24.0},
        'stretch': {'row': 6, 'frames': 12, 'fps': 9.2},
        'purr': {'row': 7, 'frames': 10, 'fps': 8.3},
        'roll': {'row': 8, 'frames': 10, 'fps': 8.3},
        'drag': {'row': 9, 'frames': 8, 'fps': 10.0},
        'fall': {'row': 10, 'frames': 10, 'fps': 10.0},
        'sit': {'row': 11, 'frames': 10, 'fps': 7.7},
        'sleep': {'row': 12, 'frames': 8, 'fps': 4.4},
    },
    'clips': {
        'idle': {'a': 'idle'}, 'rest': {'a': 'sit'}, 'sleep': {'a': 'sleep'}, 'grab': {'a': 'drag'},
        'clickL': {'a': 'clickL'}, 'clickR': {'a': 'clickR'}, 'clickM': {'a': 'clickM'},
        'scrollUp': {'a': 'stretch'}, 'scrollDown': {'a': 'purr'},
        'shake': {'a': 'roll', 'sec': 1.15},
    },
    'seqDouble': [{'a': 'clickL', 'sec': 0.42}, {'a': 'clickM', 'sec': 0.50}],
    'dropSeq': [{'a': 'fall', 'sec': 1.0}],
    'restAfter': 2.8, 'sleepAfter': 11.0, 'stopDist': 60, 'nearDist': 42,
}

NOTICE = """This companion package packs sprite frames rendered offline from
brocketdesign/cat-cursor (https://github.com/brocketdesign/cat-cursor), Windows C# edition.
The upstream repository has no license file; frames are included at the project owner's request
pending contact with the author. All character designs belong to their original author.
"""


def build_preview(atlas, row, col, outp):
    size = 512
    bg = Image.new('RGBA', (size, size), (16, 22, 36, 255))
    glow = Image.new('L', (size, size), 0)
    gd = ImageDraw.Draw(glow)
    gd.ellipse((size // 2 - 170, size // 2 - 170, size // 2 + 170, size // 2 + 170), fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(56))
    tint = Image.new('RGBA', (size, size), (96, 116, 190, 255))
    bg = Image.composite(tint, bg, glow.point(lambda v: int(v * 0.75)))
    px = bg.load()
    for yy in range(size):
        for xx in range(size):
            r, g, b, a = px[xx, yy]
            k = 0.86 + 0.14 * (1.0 - yy / float(size))
            px[xx, yy] = (int(r * k), int(g * k), int(b * k), a)
    cell = atlas.crop((col * FRAME, row * FRAME, (col + 1) * FRAME, (row + 1) * FRAME))
    box = 392
    sc = min(box / cell.width, box / cell.height)
    nw, nh = max(1, int(round(cell.width * sc))), max(1, int(round(cell.height * sc)))
    big = cell.resize((nw, nh), Image.LANCZOS)
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    sh = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.ellipse((size // 2 - nw * 0.30, oy + nh * 0.80, size // 2 + nw * 0.30, oy + nh * 0.92), fill=(0, 0, 0, 95))
    sh = sh.filter(ImageFilter.GaussianBlur(14))
    bg = Image.alpha_composite(bg, sh)
    bg.alpha_composite(big, (ox, oy))
    bg.convert('RGB').save(outp, optimize=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--frames', required=True)
    ap.add_argument('--out', default=ROOT)
    args = ap.parse_args()
    tpl = open(os.path.join(HERE, 'sprite_companion.js.tpl'), encoding='utf-8').read()
    js = tpl.replace('/*__CFG__*/ null', json.dumps(CFG, ensure_ascii=False, separators=(',', ':')))
    for cid, upid, name, desc in CHARS:
        src = os.path.join(args.frames, upid)
        dst = os.path.join(args.out, 'companions', cid)
        os.makedirs(dst, exist_ok=True)
        atlas = Image.new('RGBA', (FRAME * COLS, FRAME * len(ROWS)), (0, 0, 0, 0))
        for r, (clip, frames, fps, loop) in enumerate(ROWS):
            for i in range(frames):
                p = os.path.join(src, '%s_%02d.png' % (clip, i))
                cell = Image.open(p).convert('RGBA').crop(CROP).resize((FRAME, FRAME), Image.LANCZOS)
                atlas.paste(cell, (i * FRAME, r * FRAME))
        atlas.save(os.path.join(dst, 'atlas.png'), optimize=True)
        build_preview(atlas, 0, 2, os.path.join(dst, 'preview.png'))
        open(os.path.join(dst, 'companion.js'), 'w', encoding='utf-8', newline='\n').write(js)
        m = {
            'id': cid, 'name': name, 'version': '1.0.0',
            'summary': 'Cat Cursor 贴纸风 · ' + desc + '（brocketdesign/cat-cursor 美术）',
            'engine': 'js-sprite', 'main': 'companion.js', 'hint': 'ring',
            'atlas': 'atlas.png', 'cols': COLS, 'rows': len(ROWS), 'preview': 'preview.png',
            'license': 'NOASSERTION', 'credits': 'Sprite frames rendered offline from brocketdesign/cat-cursor (Windows C# edition)',
        }
        open(os.path.join(dst, 'companion.json'), 'w', encoding='utf-8', newline='\n').write(json.dumps(m, ensure_ascii=False, indent=2) + '\n')
        open(os.path.join(dst, 'NOTICE.txt'), 'w', encoding='utf-8', newline='\n').write(NOTICE)
        print('built', cid, 'atlas', atlas.size)


if __name__ == '__main__':
    main()
