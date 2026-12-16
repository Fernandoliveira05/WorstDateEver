#!/usr/bin/env python3
"""Compose before/after pairs of the room corners + plan and metrics."""
import json
import sys
from pathlib import Path

if sys.path and Path(sys.path[0]).name == 'bedroom-export':
    sys.path.pop(0)  # avoid tools/bedroom-export/inspect.py shadowing stdlib inspect
import numpy as np  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
BEFORE = ROOT / 'docs/pietra-bedroom/evidence/blender'
AFTER = ROOT / 'docs/pietra-bedroom/evidence/assets/before_after'
VIEWS = ['room_corner_SE', 'room_corner_SW', 'room_corner_NW', 'room_corner_NE', 'room_top_down']

metrics = {}
for v in VIEWS:
    bpath = AFTER / f'before_{v}.png'
    if not bpath.exists():
        bpath = BEFORE / f'{v}.png'
    apath = AFTER / f'after_{v}.png'
    if not bpath.exists() or not apath.exists():
        print('MISSING', v, bpath.exists(), apath.exists())
        continue
    b = Image.open(bpath).convert('RGB')
    a = Image.open(apath).convert('RGB')
    if b.size != a.size:
        a = a.resize(b.size, Image.LANCZOS)
    ba = np.asarray(b, dtype=np.float32)
    aa = np.asarray(a, dtype=np.float32)
    diff = np.abs(ba - aa)
    metrics[v] = {
        'mean_abs_diff_0_255': round(float(diff.mean()), 3),
        'pixels_changed_gt_12_pct': round(float((diff.max(axis=2) > 12).mean() * 100), 2),
    }
    w, h = b.size
    pair = Image.new('RGB', (w * 2 + 8, h + 26), (246, 246, 248))
    pair.paste(b, (0, 26))
    pair.paste(a, (w + 8, 26))
    dr = ImageDraw.Draw(pair)
    dr.text((10, 6), f'BEFORE  {v}', fill=(30, 30, 35))
    dr.text((w + 18, 6), f'AFTER  {v}  (exported GLB)', fill=(30, 30, 35))
    pair.save(AFTER / f'pair_{v}.png', optimize=True)
    print('PAIR', v, metrics[v])

(AFTER / 'before-after-metrics.json').write_text(json.dumps(metrics, indent=2))

# contact sheet of pairs
pairs = [AFTER / f'pair_{v}.png' for v in VIEWS if (AFTER / f'pair_{v}.png').exists()]
if pairs:
    ims = [Image.open(p).convert('RGB') for p in pairs]
    for im in ims:
        im.thumbnail((960, 400), Image.LANCZOS)
    cols = 2
    rows = (len(ims) + cols - 1) // cols
    cw = max(im.width for im in ims)
    ch = max(im.height for im in ims)
    sheet = Image.new('RGB', (cols * cw, rows * ch), (246, 246, 248))
    for i, im in enumerate(ims):
        sheet.paste(im, ((i % cols) * cw, (i // cols) * ch))
    sheet.save(AFTER / 'contact_sheet.png', optimize=True)
    print('WROTE', AFTER / 'contact_sheet.png')
