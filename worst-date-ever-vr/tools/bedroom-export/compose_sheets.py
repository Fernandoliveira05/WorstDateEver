#!/usr/bin/env python3
"""Compose contact sheets for the asset evidence folders (system python3 + PIL)."""
import sys
from pathlib import Path

if sys.path and Path(sys.path[0]).name == 'bedroom-export':
    sys.path.pop(0)  # avoid tools/bedroom-export/inspect.py shadowing stdlib inspect
from PIL import Image, ImageDraw  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'docs/pietra-bedroom/evidence/assets'

ORDER = ['front_studio', 'front_orthographic', 'back_studio', 'left_studio', 'right_studio',
         'top_studio', 'three_quarter_studio', 'in_room', 'in_room_front', 'in_room_back',
         'detail', 'before', 'after', 'pair']


def compose(folder, out_name='contact_sheet.png', cols=3, cell=420):
    files = sorted([p for p in folder.glob('*.png') if p.name != out_name])
    order = {n: i for i, n in enumerate(ORDER)}
    files.sort(key=lambda p: (order.get(p.stem, 99), p.stem))
    if not files:
        return
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * cell, rows * (cell + 22)), (246, 246, 248))
    dr = ImageDraw.Draw(sheet)
    for i, p in enumerate(files):
        im = Image.open(p).convert('RGB')
        im.thumbnail((cell, cell), Image.LANCZOS)
        x = (i % cols) * cell + (cell - im.width) // 2
        y = (i // cols) * (cell + 22)
        sheet.paste(im, (x, y + 22))
        dr.text(((i % cols) * cell + 6, y + 4), p.stem, fill=(30, 30, 35))
    sheet.save(folder / out_name, optimize=True)
    print('SHEET', folder.relative_to(ROOT), len(files), 'images')


if __name__ == '__main__':
    targets = sys.argv[1:]
    if targets:
        folders = [ASSETS / t for t in targets]
    else:
        folders = [p for p in sorted(ASSETS.iterdir()) if p.is_dir()]
    for f in folders:
        if f.is_dir():
            compose(f)
