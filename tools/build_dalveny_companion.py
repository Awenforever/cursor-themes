# Build the Dalveny plush-bunny companion package (js-sprite) from pepperannie/dalveny-pet.
# Upstream sprite sheet: 1536x2288, 8 cols x 11 rows, 192x208 cells (first 9 rows are the poses).
# Usage: python build_dalveny_companion.py --sheet <Dalveny-sprites.png> [--out <cursor-themes root>]
import argparse, json, os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

COLS = 8
ROWS = 9
CW, CH = 192, 208      # upstream cell
PAD = 8                # pad width to 208 square
FRAME = CH             # 208

CFG = {
    'frame': FRAME, 'cols': COLS, 'zoom': 0.72, 'dirMode': 'lr',
    'speed': {'slow': 90, 'brisk': 190, 'run': 380, 'reverse': 60},
    'anims': {
        'idle': {'row': 0, 'frames': 6, 'fps': 5.0},
        'moveR': {'row': 1, 'frames': 8, 'fps': 12.0},
        'moveL': {'row': 2, 'frames': 8, 'fps': 12.0},
        'wave': {'row': 3, 'frames': 4, 'fps': 8.0},
        'jump': {'row': 4, 'frames': 5, 'fps': 12.0},
        'failed': {'row': 5, 'frames': 8, 'fps': 12.0},
        'waiting': {'row': 6, 'frames': 6, 'fps': 5.0},
        'focus': {'row': 7, 'frames': 6, 'fps': 10.0},
        'review': {'row': 8, 'frames': 6, 'fps': 3.0},
    },
    'clips': {
        'idle': {'a': 'idle'}, 'rest': {'a': 'waiting'}, 'sleep': {'a': 'review'}, 'grab': {'a': 'wave'},
        'clickL': {'a': 'wave'}, 'clickR': {'a': 'failed'}, 'clickM': {'a': 'jump'},
        'scrollUp': {'a': 'focus'}, 'scrollDown': {'a': 'waiting'},
        'shake': {'a': 'jump', 'sec': 0.9},
    },
    'seqDouble': [{'a': 'wave', 'sec': 0.5}, {'a': 'jump', 'sec': 0.42}],
    'dropSeq': [{'a': 'jump', 'sec': 0.5}],
    'restAfter': 2.8, 'sleepAfter': 11.0, 'stopDist': 58, 'nearDist': 40,
}

NOTICE = """Dalveny plush bunny sprite sheet from pepperannie/dalveny-pet (https://github.com/pepperannie/dalveny-pet).
The upstream repository has no license file; its README states that rights to the referenced character
belong to the original rights holder. Included at the project owner's request pending author contact.
"""


def build_preview(atlas, outp):
    size = 512
    bg = Image.new('RGBA', (size, size), (16, 22, 36, 255))
    glow = Image.new('L', (size, size), 0)
    gd = ImageDraw.Draw(glow)
    gd.ellipse((size // 2 - 170, size // 2 - 170, size // 2 + 170, size // 2 + 170), fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(56))
    tint = Image.new('RGBA', (size, size), (120, 110, 170, 255))
    bg = Image.composite(tint, bg, glow.point(lambda v: int(v * 0.75)))
    px = bg.load()
    for yy in range(size):
        for xx in range(size):
            r, g, b, a = px[xx, yy]
            k = 0.86 + 0.14 * (1.0 - yy / float(size))
            px[xx, yy] = (int(r * k), int(g * k), int(b * k), a)
    cell = atlas.crop((1 * FRAME, 0, 2 * FRAME, FRAME))
    box = 392
    sc = min(box / cell.width, box / cell.height)
    nw, nh = max(1, int(round(cell.width * sc))), max(1, int(round(cell.height * sc)))
    big = cell.resize((nw, nh), Image.LANCZOS)
    ox, oy = (size - nw) // 2, (size - nh) // 2
    sh = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.ellipse((size // 2 - nw * 0.30, oy + nh * 0.82, size // 2 + nw * 0.30, oy + nh * 0.94), fill=(0, 0, 0, 95))
    sh = sh.filter(ImageFilter.GaussianBlur(14))
    bg = Image.alpha_composite(bg, sh)
    bg.alpha_composite(big, (ox, oy))
    bg.convert('RGB').save(outp, optimize=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sheet', required=True)
    ap.add_argument('--out', default=ROOT)
    args = ap.parse_args()
    tpl = open(os.path.join(HERE, 'sprite_companion.js.tpl'), encoding='utf-8').read()
    sheet = Image.open(args.sheet).convert('RGBA')
    assert sheet.size == (COLS * CW, 11 * CH), sheet.size
    atlas = Image.new('RGBA', (COLS * FRAME, ROWS * FRAME), (0, 0, 0, 0))
    for r in range(ROWS):
        for c in range(COLS):
            cell = sheet.crop((c * CW, r * CH, (c + 1) * CW, (r + 1) * CH))
            atlas.paste(cell, (c * FRAME + PAD, r * FRAME))
    dst = os.path.join(args.out, 'companions', 'dalveny')
    os.makedirs(dst, exist_ok=True)
    atlas.save(os.path.join(dst, 'atlas.png'), optimize=True)
    build_preview(atlas, os.path.join(dst, 'preview.png'))
    open(os.path.join(dst, 'companion.js'), 'w', encoding='utf-8', newline='\n').write(
        tpl.replace('/*__CFG__*/ null', json.dumps(CFG, ensure_ascii=False, separators=(',', ':'))))
    m = {
        'id': 'dalveny', 'name': '达芙妮 Dalveny', 'version': '1.0.0',
        'summary': '粉白毛绒兔玩偶 · 蹦跳跟随、挥手、委屈、开心跳、安静发呆（dalveny-pet 图集）',
        'engine': 'js-sprite', 'main': 'companion.js', 'hint': 'ring',
        'atlas': 'atlas.png', 'cols': COLS, 'rows': ROWS, 'preview': 'preview.png',
        'license': 'NOASSERTION', 'credits': 'Sprite sheet from pepperannie/dalveny-pet',
    }
    open(os.path.join(dst, 'companion.json'), 'w', encoding='utf-8', newline='\n').write(json.dumps(m, ensure_ascii=False, indent=2) + '\n')
    open(os.path.join(dst, 'NOTICE.txt'), 'w', encoding='utf-8', newline='\n').write(NOTICE)
    print('built dalveny', atlas.size)


if __name__ == '__main__':
    main()
