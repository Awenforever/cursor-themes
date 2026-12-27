# Build the atlas-sprite companion packages (orbit / galleon) from the MIT-licensed
# enorsona/cat-cursor example skins into cursor-themes/companions/<id>/.
# Usage: python build_sprite_companions.py --upstream <path to cat-cursor clone> [--out <cursor-themes root>]
import argparse, json, os, shutil, sys
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

CFG = {
    'orbit': {
        'frame': 112, 'cols': 12, 'rows': 9, 'zoom': 1.38, 'dirMode': 'lr',
        'speed': {'slow': 85, 'brisk': 155, 'run': 450, 'reverse': 62},
        'anims': {
            'idle': {'row': 0, 'frames': 12, 'fps': 6},
            'moveR': {'row': 1, 'frames': 12, 'fps': 14},
            'moveL': {'row': 7, 'frames': 12, 'fps': 14},
            'clickL': {'row': 2, 'frames': 12, 'fps': 32},
            'clickR': {'row': 3, 'frames': 12, 'fps': 32},
            'rest': {'row': 4, 'frames': 12, 'fps': 4},
            'sleep': {'row': 4, 'frames': 12, 'fps': 1.5},
            'clickM': {'row': 5, 'frames': 12, 'fps': 26},
            'scrollUp': {'row': 5, 'frames': 12, 'fps': 24},
            'scrollDown': {'row': 8, 'frames': 12, 'fps': 24},
            'shake': {'row': 5, 'frames': 12, 'fps': 18},
            'grab': {'row': 6, 'frames': 12, 'fps': 20},
        },
        'clips': {
            'idle': {'a': 'idle'}, 'rest': {'a': 'rest'}, 'sleep': {'a': 'sleep'}, 'grab': {'a': 'grab'},
            'clickL': {'a': 'clickL'}, 'clickR': {'a': 'clickR'}, 'clickM': {'a': 'clickM'},
            'scrollUp': {'a': 'scrollUp'}, 'scrollDown': {'a': 'scrollDown'},
            'shake': {'a': 'shake', 'sec': 1.1},
        },
        'seqDouble': [{'a': 'clickL', 'sec': 0.375}, {'a': 'clickM', 'sec': 0.46}],
        'dropSeq': [{'a': 'clickL', 'sec': 0.4}],
        'restAfter': 2.6, 'sleepAfter': 10.0, 'stopDist': 62, 'nearDist': 42,
        'flip_rows': {7: 1, 8: 5},
        'preview_frame': (0, 0),
        'manifest': {
            'id': 'orbit', 'name': '小行星 Orbit', 'version': '1.0.0',
            'summary': '漂浮的小行星 · 追着光标跑，点击跃动眨眼，停下来打盹（MIT · enorsona/cat-cursor）',
        },
    },
    'galleon': {
        'frame': 160, 'cols': 12, 'rows': 24, 'zoom': 1.22, 'dirMode': '8',
        'dir8': ['moveE', 'moveSE', 'moveS', 'moveSW', 'moveW', 'moveNW', 'moveN', 'moveNE'],
        'speed': {'slow': 46, 'brisk': 82, 'run': 155, 'reverse': 31},
        'anims': {
            'idle': {'row': 0, 'frames': 12, 'fps': 2.5},
            'moveW': {'row': 1, 'frames': 12, 'fps': 8},
            'moveNW': {'row': 2, 'frames': 12, 'fps': 8},
            'moveSW': {'row': 3, 'frames': 12, 'fps': 8},
            'moveN': {'row': 4, 'frames': 12, 'fps': 8},
            'moveS': {'row': 5, 'frames': 12, 'fps': 8},
            'moveE': {'row': 21, 'frames': 12, 'fps': 8},
            'moveNE': {'row': 22, 'frames': 12, 'fps': 8},
            'moveSE': {'row': 23, 'frames': 12, 'fps': 8},
            'rest': {'row': 6, 'frames': 12, 'fps': 2.5},
            'sleep': {'row': 6, 'frames': 12, 'fps': 1.2},
            'clickL': {'row': 7, 'frames': 8, 'fps': 22},
            'clickR': {'row': 8, 'frames': 8, 'fps': 22},
            'clickM': {'row': 9, 'frames': 8, 'fps': 18},
            'stretch': {'row': 10, 'frames': 12, 'fps': 9},
            'scrollUp': {'row': 11, 'frames': 12, 'fps': 13},
            'scrollDown': {'row': 12, 'frames': 12, 'fps': 13},
            'shake': {'row': 13, 'frames': 12, 'fps': 10},
            'loading': {'row': 14, 'frames': 12, 'fps': 7},
            'meow': {'row': 15, 'frames': 12, 'fps': 11},
            'grin': {'row': 16, 'frames': 12, 'fps': 10},
            'dance': {'row': 17, 'frames': 12, 'fps': 8},
            'blink': {'row': 18, 'frames': 8, 'fps': 12},
            'probe': {'row': 19, 'frames': 6, 'fps': 25},
            'backstep': {'row': 20, 'frames': 12, 'fps': 6},
            'grab': {'row': 19, 'frames': 6, 'fps': 14},
        },
        'clips': {
            'idle': {'a': 'idle'}, 'rest': {'a': 'rest'}, 'sleep': {'a': 'sleep'}, 'grab': {'a': 'grab'},
            'clickL': {'a': 'clickL'}, 'clickR': {'a': 'clickR'}, 'clickM': {'a': 'clickM'},
            'scrollUp': {'a': 'scrollUp'}, 'scrollDown': {'a': 'scrollDown'},
            'shake': {'a': 'shake', 'sec': 1.2},
        },
        'seqDouble': [{'a': 'idle', 'sec': 0.28}, {'a': 'grin', 'sec': 1.2}, {'a': 'dance', 'sec': 1.5}, {'a': 'blink', 'sec': 0.67}],
        'dropSeq': [{'a': 'dance', 'sec': 1.2}],
        'restAfter': 3.0, 'sleepAfter': 11.0, 'stopDist': 66, 'nearDist': 46,
        'flip_rows': {21: 1, 22: 2, 23: 3},
        'preview_frame': (16, 3),
        'manifest': {
            'id': 'galleon', 'name': '土龙·加莱翁', 'version': '1.0.0',
            'summary': '慢悠悠的土龙 · 八向踱步、挥手咧嘴，双击跳舞（MIT · enorsona/cat-cursor）',
        },
    },
}


def build_atlas(src_png, frame, cols, flip_rows):
    im = Image.open(src_png).convert('RGBA')
    w, h = im.size
    src_rows = h // frame
    rows = src_rows + len(flip_rows)
    atlas = Image.new('RGBA', (cols * frame, rows * frame), (0, 0, 0, 0))
    atlas.paste(im, (0, 0))
    for dst_row, src_row in flip_rows.items():
        for c in range(cols):
            cell = im.crop((c * frame, src_row * frame, (c + 1) * frame, (src_row + 1) * frame)).transpose(Image.FLIP_LEFT_RIGHT)
            atlas.paste(cell, (c * frame, dst_row * frame))
    return atlas, rows


def build_preview(atlas, frame, cols, row, col, outp):
    size = 512
    bg = Image.new('RGBA', (size, size), (16, 22, 36, 255))
    # soft neutral glow behind the character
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
    cell = atlas.crop((col * frame, row * frame, (col + 1) * frame, (row + 1) * frame))
    box = 392
    sc = min(box / cell.width, box / cell.height)
    nw, nh = max(1, int(round(cell.width * sc))), max(1, int(round(cell.height * sc)))
    big = cell.resize((nw, nh), Image.LANCZOS)
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    # soft ground shadow
    sh = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.ellipse((size // 2 - nw * 0.30, oy + nh * 0.80, size // 2 + nw * 0.30, oy + nh * 0.92), fill=(0, 0, 0, 95))
    sh = sh.filter(ImageFilter.GaussianBlur(14))
    bg = Image.alpha_composite(bg, sh)
    bg.alpha_composite(big, (ox, oy))
    bg.convert('RGB').save(outp, optimize=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--upstream', required=True)
    ap.add_argument('--out', default=ROOT)
    ap.add_argument('--only', default='')
    args = ap.parse_args()
    tpl = open(os.path.join(HERE, 'sprite_companion.js.tpl'), encoding='utf-8').read()
    for cid, cfg in CFG.items():
        if args.only and cid != args.only:
            continue
        src_dir = os.path.join(args.upstream, 'examples', cid)
        src_png = os.path.join(src_dir, 'sprite.png')
        dst = os.path.join(args.out, 'companions', cid)
        os.makedirs(dst, exist_ok=True)
        atlas, rows = build_atlas(src_png, cfg['frame'], cfg['cols'], cfg['flip_rows'])
        assert rows == cfg['rows'], (rows, cfg['rows'])
        atlas.save(os.path.join(dst, 'atlas.png'), optimize=True)
        js_cfg = {k: cfg[k] for k in ('frame', 'cols', 'zoom', 'dirMode', 'dir8', 'speed', 'anims', 'clips', 'seqDouble', 'dropSeq', 'restAfter', 'sleepAfter', 'stopDist', 'nearDist') if k in cfg}
        js_cfg['rows'] = rows
        js = tpl.replace('/*__CFG__*/ null', json.dumps(js_cfg, ensure_ascii=False, separators=(',', ':')))
        open(os.path.join(dst, 'companion.js'), 'w', encoding='utf-8', newline='\n').write(js)
        pr, pc = cfg['preview_frame']
        build_preview(atlas, cfg['frame'], cfg['cols'], pr, pc, os.path.join(dst, 'preview.png'))
        m = dict(cfg['manifest'])
        m.update({
            'engine': 'js-sprite', 'main': 'companion.js', 'hint': 'ring',
            'atlas': 'atlas.png', 'cols': cfg['cols'], 'rows': rows, 'preview': 'preview.png',
            'license': 'MIT', 'credits': 'Sprite art from enorsona/cat-cursor examples (MIT, Copyright (c) 2026 aria)',
        })
        order = ['id', 'name', 'version', 'summary', 'engine', 'main', 'hint', 'atlas', 'cols', 'rows', 'preview', 'license', 'credits']
        m = {k: m[k] for k in order}
        open(os.path.join(dst, 'companion.json'), 'w', encoding='utf-8', newline='\n').write(json.dumps(m, ensure_ascii=False, indent=2) + '\n')
        lic = os.path.join(args.upstream, 'LICENSE')
        if os.path.isfile(lic):
            shutil.copyfile(lic, os.path.join(dst, 'LICENSE-MIT.txt'))
        print('built', cid, 'atlas', atlas.size, 'rows', rows, 'files', sorted(os.listdir(dst)))


if __name__ == '__main__':
    main()
