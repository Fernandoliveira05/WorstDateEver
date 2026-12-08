"""Tile the 4-view close-ups of every character into one sheet per venue.

python3 tools/asset-swap/contact-sheet.py <capture dir> <venue> <out.png>
"""
import glob
import os
import re
import sys
from PIL import Image, ImageDraw, ImageFont


def label_font(size=18):
    # PIL's bitmap default has no accents ("produção"); use a system TTF.
    for name in ('DejaVuSans.ttf', 'NotoSans-Regular.ttf', 'LiberationSans-Regular.ttf', 'Arial.ttf'):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()

directory, venue, out = sys.argv[1:4]
actors = {}
for path in sorted(glob.glob(os.path.join(directory, f'{venue}-closeup-*-v[0-3].png'))):
    match = re.search(r'closeup-(\d+)-(.+)-v(\d)\.png$', path)
    actors.setdefault((int(match[1]), match[2]), {})[int(match[3])] = path
w, h = 320, 180
sheet = Image.new('RGB', (w * 4 + 150, h * len(actors)), (24, 20, 26))
draw = ImageDraw.Draw(sheet)
for row, ((index, name), views) in enumerate(sorted(actors.items())):
    draw.text((8, row * h + h // 2), f'{index}: {name}', fill=(240, 230, 220), font=label_font())
    for view, path in views.items():
        sheet.paste(Image.open(path).convert('RGB').resize((w, h)), (150 + view * w, row * h))
sheet.save(out)
print(out, len(actors), 'actors')
