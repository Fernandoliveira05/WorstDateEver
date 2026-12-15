"""Compose labeled PNG sheets (front row over side row) from render_tiles.py output.

Run: python3 tools/blender/roxo-qa/compose_sheets.py <tiles_dir> <framing.json> <out_dir>
Writes <out_dir>/<Clip>.png (front strip above side strip) and, for clips
rendered with --all-frames, labeled single frames to <out_dir>/frames/<Clip>/.
"""
import json
import os
import shutil
import sys
from PIL import Image, ImageDraw, ImageFont

TILES, FRAMING, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
FONT_B = '/usr/share/fonts/liberation/LiberationSans-Bold.ttf'
FONT_R = '/usr/share/fonts/liberation/LiberationSans-Regular.ttf'

framing = json.load(open(FRAMING))
try:
    f_big = ImageFont.truetype(FONT_B, 19)
    f_small = ImageFont.truetype(FONT_R, 12)
except Exception:
    f_big = f_small = ImageFont.load_default()


def label_tile(path, clip, view, frame, fps=24.0, total=None, side_from=''):
    im = Image.open(path).convert('RGB')
    w, h = im.size
    d = ImageDraw.Draw(im, 'RGBA')
    main = 'f %03d   %.2fs' % (frame, frame / fps)
    if total is not None:
        main += '  /%d' % total
    sub = '%s · %s' % (clip, 'FRONT (cam z=1.20m, 1.38m)' if view == 'front' else 'SIDE %s (z=1.20m, 1.38m)' % side_from)
    tb = d.textbbox((0, 0), main, font=f_big)
    ts = d.textbbox((0, 0), sub, font=f_small)
    bw = max(tb[2] - tb[0], ts[2] - ts[0]) + 14
    bh = (tb[3] - tb[1]) + (ts[3] - ts[1]) + 16
    d.rectangle([0, 0, min(w, bw), min(h, bh)], fill=(10, 12, 16, 205))
    d.text((7, 3), main, font=f_big, fill=(255, 255, 255, 255))
    d.text((7, tb[3] + 6), sub, font=f_small, fill=(200, 225, 255, 255))
    return im


os.makedirs(OUT, exist_ok=True)
for clip, info in framing.items():
    f0, f1 = info['f0'], info['f1']
    total = f1 - f0 + 1
    rows = []
    for view in ('front', 'side'):
        tiles = []
        for f in info['strip_frames']:
            p = os.path.join(TILES, clip, '%s_f%03d.png' % (view, f))
            tiles.append(label_tile(p, clip, view, f, total=total, side_from=info['views'][view]['side_from']))
        tw, th = tiles[0].size
        strip = Image.new('RGB', (tw * len(tiles), th), (20, 20, 20))
        for i, t in enumerate(tiles):
            strip.paste(t, (i * tw, 0))
            if i:
                ImageDraw.Draw(strip).line([(i * tw, 0), (i * tw, th - 1)], fill=(255, 210, 80), width=2)
        rows.append(strip)
    sheet = Image.new('RGB', (rows[0].width, rows[0].height * 2), (20, 20, 20))
    sheet.paste(rows[0], (0, 0))
    sheet.paste(rows[1], (0, rows[0].height))
    sheet.save(os.path.join(OUT, '%s.png' % clip), optimize=True)
    if info.get('all_frames'):
        d = os.path.join(OUT, 'frames', clip)
        os.makedirs(d, exist_ok=True)
        for view in ('front', 'side'):
            for f in range(f0, f1 + 1):
                p = os.path.join(TILES, clip, '%s_f%03d.png' % (view, f))
                im = label_tile(p, clip, view, f, total=total, side_from=info['views'][view]['side_from'])
                im.save(os.path.join(d, '%s_f%03d.png' % (view, f)))
    print('strips', clip)
print('DONE')
