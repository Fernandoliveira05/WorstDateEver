#!/usr/bin/env python3
"""Compose Round-2 side-by-side style comparisons:
bedroom (day/night) vs current bar/sushi venue captures and vs ref-02.

Run from worst-date-ever-vr/:
    python3 tools/bedroom-build/compose-style-comparisons.py
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
STYLE = ROOT / 'docs/pietra-bedroom/evidence/style'
ROUND2 = STYLE / 'round2'
VENUES = STYLE / 'venues-current'
REFS = ROOT / 'docs/pietra-bedroom/references'
OUT = ROUND2 / 'comparisons'
OUT.mkdir(parents=True, exist_ok=True)


def load(path, height):
    img = Image.open(path).convert('RGB')
    w = round(img.width * height / img.height)
    return img.resize((w, height), Image.LANCZOS)


def labelled(img, label):
    canvas = Image.new('RGB', (img.width, img.height + 34), (24, 18, 24))
    canvas.paste(img, (0, 34))
    d = ImageDraw.Draw(canvas)
    d.text((12, 10), label, fill=(244, 232, 214))
    return canvas


def row(panels, height=400, gap=8):
    items = [labelled(load(p, height), label) for label, p in panels]
    width = sum(i.width for i in items) + gap * (len(items) - 1)
    canvas = Image.new('RGB', (width, height + 34), (24, 18, 24))
    x = 0
    for item in items:
        canvas.paste(item, (x, 0))
        x += item.width + gap
    return canvas


def stack(rows, gap=10):
    width = max(r.width for r in rows)
    height = sum(r.height for r in rows) + gap * (len(rows) - 1)
    canvas = Image.new('RGB', (width, height), (24, 18, 24))
    y = 0
    for r in rows:
        canvas.paste(r, (0, y))
        y += r.height + gap
    return canvas


def save(img, name):
    path = OUT / name
    img.save(path, optimize=True)
    print('COMPARE', path.relative_to(ROOT), img.size)


# 1) Day: bedroom vs bar vs sushi (wide room view + ceiling/string lights)
save(stack([
    row([
        ('Bedroom day - east / bed / mirror (Round 2)', ROUND2 / '03_day_room_east_bed_mirror.png'),
        ('Boteco da Esquina - wide patio', VENUES / 'bar_02_wide_patio.png'),
        ('Koi Torto (sushi) - wide from entry', VENUES / 'sushi_02_wide_from_entry.png'),
    ], 380),
    row([
        ('Bedroom day - spawn (window / desk)', ROUND2 / '01_day_spawn.png'),
        ('Boteco - ceiling string lights', VENUES / 'bar_06_ceiling_string_lights.png'),
        ('Koi Torto - ceiling lanterns', VENUES / 'sushi_04_ceiling_lanterns.png'),
    ], 380),
]), 'compare_day_bedroom_bar_sushi.png')

# 2) Night: lamp-lit bedroom vs bar string lights vs sushi lanterns
save(row([
    ('Bedroom night - lamp-lit spawn', ROUND2 / '20_night_spawn.png'),
    ('Boteco - ceiling string lights', VENUES / 'bar_06_ceiling_string_lights.png'),
    ('Koi Torto - ceiling lanterns', VENUES / 'sushi_04_ceiling_lanterns.png'),
], 420), 'compare_night_bedroom_bar_sushi.png')

# 3) Bedroom (Round 2) side by side with ref-02 mood board
save(stack([
    row([
        ('Bedroom Round 2 - warm afternoon sun shaft, lamps, south wall decor', ROUND2 / '04_day_room_south_wardrobe_bed.png'),
        ('ref-02 - cozy Rio bedroom mood (reference; feminine/heart items excluded)', REFS / 'ref-02-cozy-rio-bedroom-mood.png'),
    ], 560),
]), 'compare_day_bedroom_vs_ref02.png')

# 4) Mood grid: bedroom vs venues (day + night) + ref-02
grid_rows = [
    row([
        ('Bedroom day - east / bed / mirror', ROUND2 / '03_day_room_east_bed_mirror.png'),
        ('Boteco day/dusk - wide patio', VENUES / 'bar_02_wide_patio.png'),
        ('Koi Torto - interior', VENUES / 'sushi_02_wide_from_entry.png'),
    ], 340),
    row([
        ('Bedroom night - bed / lamps', ROUND2 / '23_night_room_south_wardrobe_bed.png'),
        ('Boteco dusk - string lights', VENUES / 'bar_06_ceiling_string_lights.png'),
        ('Koi Torto - lanterns', VENUES / 'sushi_04_ceiling_lanterns.png'),
    ], 340),
    row([
        ('Bedroom day - spawn', ROUND2 / '01_day_spawn.png'),
        ('Boteco - seated default', VENUES / 'bar_01_seated_default.png'),
        ('ref-02 - target mood (adapted, no hearts/makeup)', REFS / 'ref-02-cozy-rio-bedroom-mood.png'),
    ], 340),
]
save(stack(grid_rows), 'compare_mood_grid.png')
