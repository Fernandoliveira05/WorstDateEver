#!/usr/bin/env python3
"""Compose side-by-side BLEND | GLB comparison images + metrics.

Usage: python3 tools/bedroom-export/compare_evidence.py <glb_render_dir> [evidence_dir]

Reads the blend renders in docs/pietra-bedroom/evidence/blender/*.png and the
fresh GLB renders from <glb_render_dir>, writes
docs/pietra-bedroom/evidence/blender/compare/<view>.png (1920x720 side-by-side
with a title strip) and compare-metrics.json (mean absolute RGB difference 0..255).
"""
import os
import sys
from pathlib import Path

# tools/bedroom-export contains helper scripts named inspect*.py; when this
# file is run directly Python puts its directory first on sys.path, which would
# shadow the stdlib `inspect` module that Pillow imports.  Drop it before
# importing Pillow.
_HERE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path
            if os.path.abspath(p or os.curdir) != _HERE_DIR]

import json  # noqa: E402

from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageStat  # noqa: E402

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
EVIDENCE = ROOT / 'docs/pietra-bedroom/evidence/blender'

VIEWS = [
    'room_corner_SE', 'room_corner_SW', 'room_corner_NW', 'room_corner_NE',
    'room_top_down',
]
OPENABLES = [
    'Criado_Mudo_Gaveta', 'Comoda_Gaveta_1', 'Comoda_Gaveta_2',
    'Escrivaninha_Gaveta_1', 'Escrivaninha_Gaveta_2', 'Escrivaninha_Gaveta_3',
    'Guarda_Roupa_Gaveta', 'Guarda_Roupa_Porta_Esq', 'Guarda_Roupa_Porta_Dir',
]
for name in OPENABLES:
    VIEWS += [f'openable_{name}_closed', f'openable_{name}_open']


def font(size):
    for p in ('/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
              '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'):
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            pass
    return ImageFont.load_default()


def main():
    glb_dir = Path(sys.argv[1])
    evidence = Path(sys.argv[2]) if len(sys.argv) > 2 else EVIDENCE
    out_dir = evidence / 'compare'
    out_dir.mkdir(parents=True, exist_ok=True)
    f = font(18)
    metrics = {}
    for view in VIEWS:
        blend_path = evidence / f'{view}.png'
        glb_path = glb_dir / f'{view}.png'
        if not blend_path.exists() or not glb_path.exists():
            print('MISSING', view, blend_path.exists(), glb_path.exists())
            continue
        a = Image.open(blend_path).convert('RGB')
        b = Image.open(glb_path).convert('RGB')
        diff = ImageChops.difference(a, b)
        stat = ImageStat.Stat(diff)
        metrics[view] = {
            'mean_abs_diff_0_255': round(sum(stat.mean) / 3.0, 2),
            'rms_diff_0_255': round((sum(m * m for m in stat.rms) / 3.0) ** 0.5, 2),
            'blend_size': list(a.size), 'glb_size': list(b.size),
        }
        W, H, bar = a.width, a.height, 34
        canvas = Image.new('RGB', (W * 2 + 8, H + bar), (24, 24, 28))
        canvas.paste(a, (0, bar))
        canvas.paste(b, (W + 8, bar))
        draw = ImageDraw.Draw(canvas)
        draw.text((12, 7), f'BLEND  bedroom.blend  |  {view}', fill=(255, 255, 255), font=f)
        draw.text((W + 8 + 12, 7), f'GLB  bedroom.glb (baked)  |  {view}', fill=(255, 255, 255), font=f)
        draw.line([(W + 3, 0), (W + 3, H + bar)], fill=(255, 255, 255), width=2)
        canvas.save(out_dir / f'{view}.png', optimize=True)
        print('COMPARE', view, metrics[view]['mean_abs_diff_0_255'])
    out = evidence / 'compare-metrics.json'
    out.write_text(json.dumps(metrics, indent=1))
    print('WROTE', out, 'views', len(metrics))


if __name__ == '__main__':
    main()
