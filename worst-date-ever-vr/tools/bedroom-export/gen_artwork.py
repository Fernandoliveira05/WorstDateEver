#!/usr/bin/env python3
"""Prepare CC0/public-domain wall-art textures (square power-of-two) for the
upgraded bedroom frames. Run with system python3 (PIL + numpy).

Reads : assets/source/props/bedroom/raw/artwork/*.jpg
Writes: assets/source/props/bedroom/artwork/<key>.jpg  (512 or 1024 square)
        assets/source/props/bedroom/artwork/artwork_manifest.json
"""
import json
import sys
from pathlib import Path

# tools/bedroom-export/inspect.py shadows the stdlib `inspect` module used by
# PIL when this directory is first on sys.path; drop it before importing PIL.
if sys.path and Path(sys.path[0]).name == 'bedroom-export':
    sys.path.pop(0)
from PIL import Image  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'assets/source/props/bedroom/raw/artwork'
OUT = ROOT / 'assets/source/props/bedroom/artwork'
OUT.mkdir(parents=True, exist_ok=True)

# key -> source file, texture resolution, frame outer (w, h), frame moulding width, mat width (left/right)
SPECS = {
    'Gato':            dict(src='cat.jpg',            res=512,  outer=(0.26, 0.32), frame_w=0.028, mat_h=0.022),
    'Lua':             dict(src='moon.jpg',           res=512,  outer=(0.43, 0.55), frame_w=0.032, mat_h=0.032),
    'Paisagem':        dict(src='wanderer.jpg',       res=512,  outer=(0.40, 0.50), frame_w=0.024, mat_h=0.028),
    'Paisagem_Grande': dict(src='landscape_large.jpg', res=1024, outer=(0.68, 0.50), frame_w=0.030, mat_h=0.045),
    'Por_do_Sol':      dict(src='sunset.jpg',         res=512,  outer=(0.36, 0.26), frame_w=0.022, mat_h=0.035),
}


def center_crop_aspect(im, aspect):
    w, h = im.size
    if w / h > aspect:
        nw = int(round(h * aspect))
        x0 = (w - nw) // 2
        return im.crop((x0, 0, x0 + nw, h))
    nh = int(round(w / aspect))
    y0 = (h - nh) // 2
    return im.crop((0, y0, w, y0 + nh))


def main():
    manifest = {}
    for key, sp in SPECS.items():
        src = Image.open(RAW / sp['src']).convert('RGB')
        ow, oh = sp['outer']
        fw = sp['frame_w']
        mh = sp['mat_h']
        art_w = ow - 2 * (fw + mh)
        # art height is derived from the source aspect: fill the mat vertically
        # (mat width top/bottom is then what remains inside the frame).
        aspect = src.width / src.height
        art_h = art_w / aspect
        mv = (oh - 2 * fw - art_h) / 2
        if mv < 0.008:
            # shrink horizontally to keep vertical mat >= 8 mm
            art_h = oh - 2 * fw - 0.016
            art_w = art_h * aspect
            mh = (ow - 2 * fw - art_w) / 2
            mv = 0.008
        res = sp['res']
        img = center_crop_aspect(src, aspect)
        if aspect >= 1.0:
            tw, th = res, int(round(res / aspect))
        else:
            tw, th = int(round(res * aspect)), res
        img = img.resize((tw, th), Image.LANCZOS)
        canvas = Image.new('RGB', (res, res), (0, 0, 0))
        # edge-mirrored padding so any bilinear bleed samples related colour
        pad = Image.new('RGB', (res, res), (0, 0, 0))
        ox, oy = (res - tw) // 2, (res - th) // 2
        pad.paste(img, (ox, oy))
        # fill borders by extending edge pixels
        px = pad.load()
        for y in range(res):
            for x in range(res):
                if ox <= x < ox + tw and oy <= y < oy + th:
                    continue
                sx = min(max(x, ox), ox + tw - 1)
                sy = min(max(y, oy), oy + th - 1)
                px[x, y] = px[sx, sy] if (sx, sy) != (x, y) else px[x, y]
        # second pass for the fill-from-filled corners
        fill = pad.copy()
        fpx = fill.load()
        for y in range(res):
            for x in range(res):
                if ox <= x < ox + tw and oy <= y < oy + th:
                    continue
                sx = min(max(x, ox), ox + tw - 1)
                sy = min(max(y, oy), oy + th - 1)
                fpx[x, y] = pad.load()[sx, sy]
        out = OUT / f'{key}.jpg'
        fill.save(out, quality=92, optimize=True)
        manifest[key] = dict(
            file=out.name, src=sp['src'], res=res,
            source_aspect=round(aspect, 5),
            art_u=[round(ox / res, 6), round((ox + tw) / res, 6)],
            art_v=[round(oy / res, 6), round((oy + th) / res, 6)],
            art_size=[round(art_w, 4), round(art_h, 4)],
            mat_size=[round(mh, 4), round(mv, 4)],
            outer=[ow, oh], frame_w=fw,
        )
        print('ART', key, out.name, f'{res}px', 'art', round(art_w, 3), 'x', round(art_h, 3),
              'mat', round(mh, 3), round(mv, 3), 'bytes', out.stat().st_size)
    (OUT / 'artwork_manifest.json').write_text(json.dumps(manifest, indent=2))
    print('WROTE', OUT / 'artwork_manifest.json')


if __name__ == '__main__':
    main()
