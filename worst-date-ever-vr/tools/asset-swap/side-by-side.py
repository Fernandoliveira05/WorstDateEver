"""Compose an in-game capture next to its lighting target.

python3 tools/asset-swap/side-by-side.py target.png ingame.png out.png
"""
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

target, ingame, out = sys.argv[1:4]
a, b = Image.open(target).convert('RGB'), Image.open(ingame).convert('RGB')
w, h = 960, 540
canvas = Image.new('RGB', (w * 2 + 12, h + 40), (24, 20, 26))
for i, (image, label) in enumerate([(a, 'Alvo (Blender)'), (b, 'No jogo (build de produção)')]):
    canvas.paste(image.resize((w, h), Image.LANCZOS), (i * (w + 12), 40))
    ImageDraw.Draw(canvas).text((i * (w + 12) + 10, 12), label, fill=(240, 230, 220), font=label_font())
canvas.save(out)
