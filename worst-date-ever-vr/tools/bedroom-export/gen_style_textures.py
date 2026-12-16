#!/usr/bin/env python3
"""Generate the stylised 'warm Rio apartment' texture set for the bedroom.

Run with system python3 (PIL + numpy):
    python3 tools/bedroom-export/gen_style_textures.py

Everything here is original procedurally generated art/texture (CC0, no
third-party files). Outputs:

  assets/source/props/bedroom/textures/style/
      parede_marfim.jpg, parede_terracota.jpg, teto.jpg, piso_madeira.jpg,
      pintura_branca.jpg, porta_painel.jpg, janela_madeira.jpg        (room shell)
      mural_fotos.jpg, polaroid_strip.jpg, relogio_face.jpg           (wall decor)
      style_manifest.json                                             (rects + palette)
  assets/source/props/bedroom/artwork/
      Lua.jpg, Paisagem.jpg, Paisagem_Grande.jpg, Por_do_Sol.jpg      (Rio posters,
      pasted into the existing artwork manifest rects; Gato.jpg (PD Louis Wain) stays)
  assets/source/props/bedroom/textures/props/
      style_*_{basecolor.jpg,normal.png,rough.png}                    (PBR sets for new props)
"""
import json
import math
import sys
from pathlib import Path

if sys.path and Path(sys.path[0]).name == 'bedroom-export':
    sys.path.pop(0)  # inspect.py on sys.path shadows stdlib inspect used by PIL
import numpy as np  # noqa: E402
from PIL import Image, ImageDraw, ImageFilter  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
STYLE_DIR = ROOT / 'assets/source/props/bedroom/textures/style'
ART_DIR = ROOT / 'assets/source/props/bedroom/artwork'
PROP_TEX = ROOT / 'assets/source/props/bedroom/textures/props'
for d in (STYLE_DIR, ART_DIR, PROP_TEX):
    d.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Palette (sRGB hex) — documented in docs/pietra-bedroom/STYLE.md
# ---------------------------------------------------------------------------
PALETTE = {
    'wall_ivory': '#DECAAC',
    'wall_terracotta': '#B26C5A',
    'ceiling_warm_white': '#F6E9CF',
    'trim_white': '#EFE4CF',
    'door_panel': '#DFD0B4',
    'floor_oak': '#96633A',
    'floor_oak_dark': '#7E4E2C',
    'floor_seam': '#4E2F1B',
    'window_wood': '#6E4128',
    'brass': '#C5964F',
    'teal': '#2F6B61',
    'terracotta': '#BC6C52',
    'cream': '#F0E2C8',
    'sun_yellow': '#F2C14E',
    'rust': '#A9573D',
    'sky_coral': '#F0906B',
    'sky_peach': '#F7C08A',
    'sky_blue': '#7FB4B8',
    'sea_teal': '#2F7F80',
}


def rgb(h):
    if isinstance(h, str):
        h = h.lstrip('#')
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    return tuple(int(round(max(0, min(255, c)))) for c in h[:3])


def srgb_to_lin(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * (c ** (1 / 2.4)) - 0.055)


def save_jpg(arr, path, quality=90):
    """arr: float array HxWx3 in sRGB 0..1 or uint8."""
    if arr.dtype != np.uint8:
        arr = (np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(arr, 'RGB').save(path, quality=quality, optimize=True, subsampling=1)
    return path.stat().st_size


def tile_noise(res, seed, octaves=(1, 2, 3, 5, 8), weights=(0.34, 0.26, 0.18, 0.13, 0.09),
               direction=None):
    """Seamless periodic noise from random Fourier modes (mean 0.5)."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:res, 0:res].astype(np.float64) / res
    acc = np.zeros((res, res))
    for k, w in zip(octaves, weights):
        fx = int(rng.integers(-k, k + 1))
        fy = int(rng.integers(-k, k + 1))
        if fx == 0 and fy == 0:
            fx = 1
        ph = rng.uniform(0, 2 * np.pi)
        acc += w * np.sin(2 * np.pi * (fx * x + fy * y) + ph)
    acc -= acc.min()
    acc /= max(1e-9, acc.max())
    return acc


def blur_tile(arr, radius):
    """Wrap-around gaussian blur (keeps seamlessness)."""
    r = int(max(1, round(radius)))
    pad = np.pad(arr, ((r, r), (r, r), (0, 0)) if arr.ndim == 3 else ((r, r), (r, r)), mode='wrap')
    if arr.ndim == 3:
        im = Image.fromarray((np.clip(pad, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')
    else:
        im = Image.fromarray((np.clip(pad, 0, 1) * 255 + 0.5).astype(np.uint8), 'L')
    im = im.filter(ImageFilter.GaussianBlur(radius))
    out = np.asarray(im, dtype=np.float64) / 255.0
    return out[r:-r, r:-r]


# ---------------------------------------------------------------------------
# 1. Room shell: clean painted plaster / stylised planks
# ---------------------------------------------------------------------------
def plaster(name, base_hex, res=512, variation=0.022, hue_shift=0.006, seed=1):
    base = srgb_to_lin(np.array(rgb(base_hex), dtype=np.float64) / 255.0)
    n_low = tile_noise(res, seed, octaves=(1, 2, 3), weights=(0.45, 0.35, 0.20))
    n_fine = tile_noise(res, seed + 77, octaves=(14, 24, 40), weights=(0.45, 0.35, 0.20))
    # low-frequency plaster clouding only, +-variation; micro grain +-0.35 %
    lum = 1.0 + (n_low - 0.5) * 2.0 * variation + (n_fine - 0.5) * 0.008
    out = base[None, None, :] * lum[..., None]
    # tiny warm/cool drift across the large clouds (keeps it alive, not dirty)
    warmth = (tile_noise(res, seed + 33, octaves=(1, 2), weights=(0.6, 0.4)) - 0.5) * 2.0 * hue_shift
    out[..., 0] *= 1.0 + warmth
    out[..., 2] *= 1.0 - warmth
    out = lin_to_srgb(out)
    path = STYLE_DIR / name
    size = save_jpg(out, path, quality=90)
    print('STYLE', name, res, 'bytes', size)
    return str(path)


def make_floor():
    res = 1024
    rows, cols = 8, 2  # 1.6 m tile: 8 planks x 0.20 m wide, boards 0.80 m long (staggered)
    row_h = res // rows
    col_w = res // cols
    base = np.array(rgb(PALETTE['floor_oak']), dtype=np.float64) / 255.0
    base_lin = srgb_to_lin(base)
    rng = np.random.default_rng(21)
    img = np.zeros((res, res, 3), dtype=np.float64)  # linear
    # per-board tone palette (honey / amber / warm walnut drift, never stripey)
    tones = [
        (1.00, 1.00, 1.00), (1.06, 1.02, 0.96), (0.93, 0.94, 0.97),
        (1.03, 0.985, 0.93), (0.97, 0.96, 0.94), (1.02, 1.02, 1.04),
        (0.95, 0.92, 0.88), (1.05, 1.03, 1.00),
    ]
    # long soft grain field along x (stretched noise), computed tileable
    gy, gx = np.mgrid[0:res, 0:res].astype(np.float64) / res
    grain = np.zeros((res, res))
    for k, (fx, fy, w) in enumerate([(1, 3, .45), (2, 7, .28), (4, 13, .17), (7, 23, .10)]):
        ph = rng.uniform(0, 2 * np.pi)
        grain += w * np.sin(2 * np.pi * (fx * gx + fy * gy) + ph)
    grain = (grain - grain.min()) / (grain.max() - grain.min()) - 0.5
    for r in range(rows):
        offset = (r % 2) * (col_w // 2)
        for c in range(cols + 1):
            x0 = c * col_w - offset
            x1 = x0 + col_w
            tone_idx = (r * 3 + c * 5) % len(tones)
            tone = np.array(tones[tone_idx])
            tone *= 1.0 + rng.uniform(-0.045, 0.045)
            for x in range(max(0, x0), min(res, x1)):
                xx = x % res
                board = np.roll(grain[:, xx], 0)
                # per-board vertical phase so neighbouring boards don't line up
                phase = (x - x0) / col_w
                swirl = 0.5 * np.sin(2 * np.pi * (gy[:, 0] * 1.6 + phase * 2.2 + r * 0.37))
                streak = np.clip(1.0 + board * 0.24 + swirl * 0.055, 0.76, 1.24)
                img[:, xx, :] = base_lin[None, :] * tone[None, :] * streak[:, None] * (1.0 + (rng.uniform(-.012, .012)))
    # seams: dark thin rows + butt joints, slightly lighter bevel line beside
    seam = np.array(rgb(PALETTE['floor_seam']), dtype=np.float64) / 255.0
    seam_lin = srgb_to_lin(seam)
    for i in range(res):
        img[i, :, :] *= 1.0
    dark = 0.32
    for r in range(rows):
        y = (r * row_h) % res
        for dy in (-1, 0, 1):
            yy = (y + dy) % res
            img[yy, :, :] = seam_lin[None, :] * 0.92
        # bevel highlight just under seam
        for dy, mul in ((2, 1.08), (-2, 0.93)):
            yh = (y + dy) % res
            img[yh, :, :] *= mul
    for r in range(rows):
        offset = (r % 2) * (col_w // 2)
        for c in range(cols + 1):
            x = (c * col_w - offset) % res
            y0 = r * row_h
            for dx in (-1, 0, 1):
                xx = (x + dx) % res
                img[y0:y0 + row_h, xx, :] = seam_lin[None, :] * 0.92
            # highlight right of butt joint
            xx = (x + 2) % res
            img[y0:y0 + row_h, xx, :] *= 1.05
    # soften the seam aliasing slightly while keeping the planks crisp
    out = lin_to_srgb(img)
    out = np.clip(out, 0, 1)
    path = STYLE_DIR / 'piso_madeira.jpg'
    size = save_jpg(out, path, quality=92)
    print('STYLE piso_madeira.jpg bytes', size)


def make_trim(name, base_hex, res=256, seed=5, streak=0.012):
    base_lin = srgb_to_lin(np.array(rgb(base_hex), dtype=np.float64) / 255.0)
    n = tile_noise(res, seed, octaves=(10, 22, 40), weights=(0.4, 0.35, 0.25))
    n2 = tile_noise(res, seed + 9, octaves=(2, 4), weights=(0.6, 0.4))
    lum = 1.0 + (n - 0.5) * 2.0 * streak + (n2 - 0.5) * 0.012
    out = lin_to_srgb(base_lin[None, None, :] * lum[..., None])
    size = save_jpg(out, STYLE_DIR / name, quality=90)
    print('STYLE', name, res, 'bytes', size)


def make_window_wood():
    res = 256
    base_lin = srgb_to_lin(np.array(rgb(PALETTE['window_wood']), dtype=np.float64) / 255.0)
    y, x = np.mgrid[0:res, 0:res].astype(np.float64) / res
    grain = (np.sin(2 * np.pi * (y * 22 + 0.35 * np.sin(2 * np.pi * x))) * 0.5 +
             np.sin(2 * np.pi * (y * 9 + 0.2 * np.sin(2 * np.pi * x * 2))) * 0.5)
    lum = 1.0 + grain * 0.055
    out = lin_to_srgb(base_lin[None, None, :] * lum[..., None])
    save_jpg(out, STYLE_DIR / 'janela_madeira.jpg', quality=90)
    print('STYLE janela_madeira.jpg')


# ---------------------------------------------------------------------------
# 2. Vector-poster artwork (Rio de Janeiro) — supersampled, flat/painterly
# ---------------------------------------------------------------------------
SS = 3


def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def gradient(img, top, bottom, y0=0.0, y1=1.0):
    w, h = img.size
    d = ImageDraw.Draw(img)
    ya, yb = int(y0 * h), int(y1 * h)
    for y in range(ya, yb):
        t = (y - ya) / max(1, yb - ya - 1)
        d.line([(0, y), (w, y)], fill=rgb(lerp(rgb(top), rgb(bottom), t)))
    return img


def grad3(img, stops):
    """stops: [(pos, '#hex'), ...] vertical multi-stop gradient."""
    w, h = img.size
    d = ImageDraw.Draw(img)
    st = [(p, rgb(c)) for p, c in stops]
    for y in range(h):
        t = y / max(1, h - 1)
        c = st[-1][1]
        for (p0, c0), (p1, c1) in zip(st, st[1:]):
            if p0 <= t <= p1:
                c = lerp(c0, c1, (t - p0) / max(1e-9, p1 - p0))
                break
        d.line([(0, y), (w, y)], fill=rgb(c))
    return img


def poly(d, pts, color, W, H):
    d.polygon([(x * W, y * H) for x, y in pts], fill=rgb(color) if not isinstance(color, tuple) else color)


def ellipse(d, cx, cy, rx, ry, color, W, H):
    d.ellipse([(cx - rx) * W, (cy - ry) * H, (cx + rx) * W, (cy + ry) * H],
              fill=rgb(color) if not isinstance(color, tuple) else color)


def rgba(color, alpha):
    r, g, b = rgb(color)
    return (r, g, b, alpha)


def draw_sun(img, cx, cy, r, color, glow):
    W, H = img.size
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for k, a in [(3.2, 26), (2.3, 46), (1.55, 80)]:
        ellipse(d, cx, cy, r * k, r * k, rgba(glow, a), W, H)
    layer = layer.filter(ImageFilter.GaussianBlur(W * 0.02))
    if img.mode == 'RGBA':
        img.alpha_composite(layer)
    else:
        img.paste(Image.alpha_composite(img.convert('RGBA'), layer).convert('RGB'))
    d = ImageDraw.Draw(img)
    ellipse(d, cx, cy, r, r, color, W, H)


def sugarloaf_pts(cx, base, w, h, lean=0.0):
    # iconic rounded cone: broad base, steep sides, soft rounded summit
    pts = [(cx - w * 0.5, base)]
    for i in range(15):
        t = i / 14.0
        ang = math.pi * t
        # half-ellipse-ish with flatter base shoulders then steep rise
        x = cx - math.cos(ang) * w * 0.5 - lean * math.sin(ang) * 0.2
        y = base - (math.sin(ang) ** 0.72) * h
        pts.append((x, y))
    pts.append((cx + w * 0.5, base))
    return pts


def hill_pts(y_base, amp, freq, phase, x0=0.0, x1=1.0, n=40, dy=0.4):
    pts = []
    for i in range(n + 1):
        t = i / n
        x = x0 + (x1 - x0) * t
        y = y_base + amp * math.sin(2 * math.pi * freq * t + phase) + amp * .35 * math.sin(2 * math.pi * freq * 2.3 * t + phase * 1.7)
        pts.append((x, y))
    return pts + [(x1, y_base + dy), (x0, y_base + dy)]


def draw_christ(d, cx, base_y, s, color, W, H):
    """Stylised Christ the Redeemer silhouette; cx/base_y normalised, s height."""
    c = rgb(color) if not isinstance(color, tuple) else color
    # pedestal
    d.rectangle([(cx - s * .16) * W, (base_y - s * .16) * H, (cx + s * .16) * W, base_y * H], fill=c)
    # body (slightly tapering robe)
    poly(d, [(cx - s * .085, base_y - s * .16), (cx + s * .085, base_y - s * .16),
             (cx + s * .060, base_y - s * .78), (cx - s * .060, base_y - s * .78)], c, W, H)
    # outstretched arms with draped sleeves
    poly(d, [(cx - s * .46, base_y - s * .76), (cx - s * .44, base_y - s * .70),
             (cx - s * .05, base_y - s * .64), (cx + s * .05, base_y - s * .64),
             (cx + s * .44, base_y - s * .70), (cx + s * .46, base_y - s * .76),
             (cx + s * .43, base_y - s * .81), (cx + s * .07, base_y - s * .78),
             (cx - s * .07, base_y - s * .78), (cx - s * .43, base_y - s * .81)], c, W, H)
    # head
    ellipse(d, cx, base_y - s * .88, s * .075, s * .075, c, W, H)
    # halo / light behind head
    ellipse(d, cx, base_y - s * .89, s * .105, s * .02, (255, 245, 214, 255), W, H)


def palm(d, x, base_y, h, lean, color, W, H, frond_color=None):
    """Curved trunk with a crown of fronds."""
    c = rgb(color)
    fc = rgb(frond_color or color)
    # trunk as chain of segments along a quadratic curve
    px, py = x, base_y
    segs = 10
    pts = []
    for i in range(segs + 1):
        t = i / segs
        tx = x + lean * (t ** 1.7)
        ty = base_y - h * t
        pts.append((tx, ty))
    for i in range(segs):
        w0 = 0.016 * (1 - i / segs * 0.45)
        w1 = 0.016 * (1 - (i + 1) / segs * 0.45)
        (ax, ay), (bx, by) = pts[i], pts[i + 1]
        d.polygon([((ax - w0) * W, ay * H), ((ax + w0) * W, ay * H),
                   ((bx + w1) * W, by * H), ((bx - w1) * W, by * H)], fill=c)
    tx, ty = pts[-1]
    # fronds: drooping tapered leaves around the crown
    for k in range(7):
        ang = math.radians(-165 + k * 25)
        length = h * (0.34 if k not in (0, 6) else 0.28)
        droop = 0.16
        p0 = (tx, ty)
        p1 = (tx + math.cos(ang) * length * 0.55, ty + math.sin(ang) * length * 0.45 - 0.03)
        p2 = (tx + math.cos(ang) * length, ty + math.sin(ang) * length * 0.35 + droop * length)
        # leaf outline as two arcs
        left, right = [], []
        for i in range(9):
            t = i / 8.0
            x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0]
            y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]
            wdt = 0.045 * math.sin(math.pi * t) * (h / 0.35) * 0.55
            left.append((x, y - wdt))
            right.append((x, y + wdt * 0.55))
        d.polygon([(px * W, py * H) for px, py in left + right[::-1]], fill=fc)


def add_paper_grain(img, seed=3, amount=0.035):
    arr = np.asarray(img.convert('RGB'), dtype=np.float64) / 255.0
    rng = np.random.default_rng(seed)
    h, w = arr.shape[:2]
    noise = rng.normal(0, 1, (h // 2, w // 2))
    noise = np.repeat(np.repeat(noise, 2, axis=0), 2, axis=1)
    if noise.shape != (h, w):
        noise = np.asarray(Image.fromarray(((noise - noise.min()) / (noise.max() - noise.min()) * 255).astype(np.uint8)).resize((w, h)), dtype=np.float64) / 255.0 - 0.5
    if noise.ndim == 2:
        noise = noise[..., None]
    arr = np.clip(arr * (1.0 + noise * amount), 0, 1)
    return Image.fromarray((arr * 255 + 0.5).astype(np.uint8), 'RGB')


def art_christ(w, h):
    W, H = w * SS, h * SS
    img = Image.new('RGBA', (W, H), rgb('#F0906B') + (255,))
    grad3(img, [(0.0, '#5E5A8A'), (0.22, '#B0708A'), (0.45, '#F0906B'), (0.66, '#F7C08A'), (0.82, '#FBE0AE'), (1.0, '#2F7F80')])
    draw_sun(img, 0.62, 0.50, 0.20, '#FFE1A0', '#FFD48F')
    d = ImageDraw.Draw(img)
    # far mountains
    poly(d, hill_pts(0.63, 0.035, 1.3, 0.6, 0, 1, 40, 0.15), '#8C6C8E', W, H)
    poly(d, hill_pts(0.68, 0.035, 1.8, 2.1, 0, 1, 40, 0.15), '#6D667F', W, H)
    # bay
    poly(d, [(0, 0.74), (1, 0.72), (1, 1), (0, 1)], '#2F7F80', W, H)
    # sun reflection streaks on water
    for i in range(9):
        yy = 0.75 + i * 0.024
        ww = 0.10 + i * 0.022
        ellipse(d, 0.62, yy, ww, 0.007, rgba('#F7C98F', 150 - i * 10), W, H)
    # Corcovado mountain with Christ
    corc = [(0.08, 0.86), (0.14, 0.72), (0.24, 0.60), (0.34, 0.48), (0.46, 0.40), (0.56, 0.41),
            (0.64, 0.48), (0.74, 0.60), (0.86, 0.70), (0.95, 0.86)]
    poly(d, corc, '#3E5A66', W, H)
    poly(d, [(0.34, 0.48), (0.46, 0.40), (0.56, 0.41), (0.52, 0.50), (0.40, 0.52)], '#4E7480', W, H)
    draw_christ(d, 0.47, 0.415, 0.30, '#F8E7C2', W, H)
    # city lights / buildings at base
    rng = np.random.default_rng(11)
    for i in range(26):
        bx = 0.04 + rng.uniform(0, 0.92)
        bw = rng.uniform(0.025, 0.05)
        bh = rng.uniform(0.02, 0.06)
        by = 0.86
        col = ['#F4E2C4', '#E8B79A', '#D7C9B5', '#F2D18B'][i % 4]
        d.rectangle([bx * W, (by - bh) * H, (bx + bw) * W, by * H], fill=rgb(col))
        for k in range(3):
            wx = bx + 0.008 + k * (bw - 0.012) / 3
            d.rectangle([wx * W, (by - bh + 0.008) * H, (wx + 0.006) * W, (by - bh + 0.018) * H], fill=rgb('#3E5A66'))
    # foreground palm silhouettes at the left corner
    palm(d, 0.06, 1.02, 0.46, 0.16, '#223F45', W, H, '#2A4F50')
    palm(d, 0.93, 1.02, 0.34, -0.12, '#223F45', W, H, '#2A4F50')
    # sea front band
    poly(d, [(0, 0.92), (1, 0.90), (1, 1), (0, 1)], '#25646A', W, H)
    img = img.resize((w, h), Image.LANCZOS)
    return add_paper_grain(img, 11)


def art_sugarloaf(w, h):
    W, H = w * SS, h * SS
    img = Image.new('RGBA', (W, H), rgb('#F7C08A') + (255,))
    grad3(img, [(0.0, '#3F6F8E'), (0.18, '#7FA3A8'), (0.36, '#F2B27E'), (0.52, '#F7C98F'), (0.64, '#F6DDAE'), (0.66, '#2E7C82'), (1.0, '#1F5D67')])
    draw_sun(img, 0.72, 0.44, 0.13, '#FFE7B0', '#FFD48F')
    d = ImageDraw.Draw(img)
    # distant mountain range
    poly(d, hill_pts(0.58, 0.025, 1.4, 1.1, 0, 1, 30, 0.10), '#6C7F93', W, H)
    poly(d, hill_pts(0.61, 0.02, 2.2, 0.2, 0, 1, 30, 0.10), '#5B7386', W, H)
    # Sugarloaf + companion hill
    poly(d, sugarloaf_pts(0.46, 0.70, 0.44, 0.30), '#2F4E5C', W, H)
    poly(d, sugarloaf_pts(0.40, 0.70, 0.30, 0.26), '#3A5F6B', W, H)  # lit flank
    poly(d, [(0.06, 0.72), (0.12, 0.66), (0.20, 0.62), (0.27, 0.66), (0.31, 0.73)], '#355663', W, H)
    # sea
    poly(d, [(0, 0.69), (1, 0.66), (1, 1), (0, 1)], '#2E7C82', W, H)
    poly(d, [(0, 0.82), (1, 0.78), (1, 1), (0, 1)], '#256970', W, H)
    # sun road on the water
    for i in range(12):
        yy = 0.70 + i * 0.022
        xx = 0.72 - i * 0.008
        ww = 0.035 + i * 0.014
        ellipse(d, xx, yy, ww, 0.006, rgba('#FFE7B0', 170 - i * 11), W, H)
    # little boats & wave glints
    for (bx, by, s) in [(0.30, 0.82, 0.035), (0.58, 0.75, 0.028), (0.84, 0.86, 0.03)]:
        poly(d, [(bx - s, by), (bx + s, by), (bx + s * .7, by + s * .32), (bx - s * .7, by + s * .32)], '#F4E4C8', W, H)
        poly(d, [(bx, by - s * .8), (bx + s * .55, by), (bx - s * .55, by)], '#F2C14E', W, H)
    # city strip along the shore (Botafogo / Urca)
    rng = np.random.default_rng(5)
    for i in range(24):
        bx = 0.02 + i * 0.042 + rng.uniform(-0.008, 0.008)
        bw = rng.uniform(0.022, 0.036)
        bh = rng.uniform(0.018, 0.052)
        col = ['#F4E2C4', '#EBA88A', '#EFD7AC', '#F6E7CE', '#D9C3A8'][i % 5]
        d.rectangle([bx * W, (0.70 - bh) * H, (bx + bw) * W, 0.70 * H], fill=rgb(col))
        d.rectangle([bx * W, (0.70 - bh) * H, (bx + bw) * W, (0.70 - bh + 0.006) * H], fill=rgb('#B5644B'))
        for k in range(2):
            wx = bx + 0.005 + k * (bw - 0.01) / 2
            d.rectangle([wx * W, (0.70 - bh + 0.010) * H, (wx + 0.005) * W, (0.70 - bh + 0.020) * H], fill=rgb('#3E5A66'))
    # foreground palm fronds framing left & bottom
    palm(d, 0.05, 1.04, 0.62, 0.18, '#1F3D44', W, H, '#254C4D')
    palm(d, 0.97, 1.04, 0.42, -0.15, '#1F3D44', W, H, '#254C4D')
    # sandy foreground corner
    poly(d, [(0, 0.95), (0.35, 0.99), (0, 1.0)], '#E8CE9C', W, H)
    img = img.resize((w, h), Image.LANCZOS)
    return add_paper_grain(img, 7)


def art_panorama(w, h):
    W, H = w * SS, h * SS
    img = Image.new('RGBA', (W, H), rgb('#F5C48E') + (255,))
    grad3(img, [(0.0, '#3C6C8C'), (0.22, '#7FB0B4'), (0.42, '#F2C08A'), (0.55, '#F8D7A2'), (0.60, '#2E7C82'), (1.0, '#1E5B66')])
    draw_sun(img, 0.78, 0.34, 0.085, '#FFE9B8', '#FFD48F')
    d = ImageDraw.Draw(img)
    # soft clouds
    for (cx, cy, rx, ry) in [(0.18, 0.16, 0.09, 0.03), (0.26, 0.14, 0.07, 0.025), (0.62, 0.20, 0.08, 0.025), (0.55, 0.18, 0.06, 0.022)]:
        ellipse(d, cx, cy, rx, ry, rgba('#FBEFD8', 170), W, H)
    # far mountains
    poly(d, hill_pts(0.50, 0.035, 2.0, 0.5, 0, 1, 40, 0.10), '#7B8A9A', W, H)
    poly(d, hill_pts(0.53, 0.03, 3.2, 2.0, 0, 1, 40, 0.10), '#62778B', W, H)
    # Corcovado with Christ on the right
    corc = [(0.60, 0.60), (0.66, 0.50), (0.74, 0.43), (0.80, 0.40), (0.86, 0.43), (0.93, 0.52), (1.0, 0.58)]
    poly(d, corc, '#3F5C68', W, H)
    draw_christ(d, 0.80, 0.415, 0.17, '#FAEBC8', W, H)
    # Sugarloaf on the left
    poly(d, sugarloaf_pts(0.17, 0.60, 0.22, 0.26), '#2F4F5E', W, H)
    poly(d, sugarloaf_pts(0.15, 0.60, 0.14, 0.22), '#3B606C', W, H)
    poly(d, [(0.30, 0.62), (0.35, 0.56), (0.41, 0.55), (0.46, 0.62)], '#36596A', W, H)
    # sea/bay
    poly(d, [(0, 0.60), (1, 0.58), (1, 1), (0, 1)], '#2E7C82', W, H)
    poly(d, [(0, 0.74), (1, 0.70), (1, 1), (0, 1)], '#246970', W, H)
    for i in range(10):
        ellipse(d, 0.78 - i * 0.006, 0.60 + i * 0.021, 0.03 + i * 0.012, 0.005, rgba('#FFE7B0', 150 - i * 10), W, H)
    # boats
    for (bx, by, s) in [(0.52, 0.68, 0.022), (0.63, 0.72, 0.018), (0.36, 0.77, 0.020), (0.88, 0.68, 0.016)]:
        poly(d, [(bx - s, by), (bx + s, by), (bx + s * .7, by + s * .36), (bx - s * .7, by + s * .36)], '#F4E4C8', W, H)
        poly(d, [(bx, by - s * .85), (bx + s * .5, by), (bx - s * .5, by)], '#F2C14E', W, H)
    # curved Copacabana beach strip + calçadão wave pattern
    beach = [(0.18, 0.86), (0.38, 0.76), (0.62, 0.70), (0.86, 0.68), (1.0, 0.70), (1.0, 0.82), (0.84, 0.79), (0.60, 0.81), (0.40, 0.89), (0.22, 0.97)]
    poly(d, beach, '#EAD3A3', W, H)
    # city blocks along the shore right / mid
    rng = np.random.default_rng(9)
    for i in range(34):
        bx = 0.05 + i * 0.028 + rng.uniform(-0.006, 0.006)
        bw = rng.uniform(0.016, 0.026)
        base_y = 0.86 - 0.18 * math.sin(min(1.0, bx * 0.9) * math.pi * 0.55)
        bh = rng.uniform(0.035, 0.085) * (0.7 + 0.5 * math.sin(bx * 5))
        col = ['#F6E7CE', '#EDA98C', '#E8CDA8', '#F4D27A', '#D8C3AE', '#F1B79C'][i % 6]
        d.rectangle([bx * W, (base_y - bh) * H, (bx + bw) * W, base_y * H], fill=rgb(col))
        d.rectangle([bx * W, (base_y - bh) * H, (bx + bw) * W, (base_y - bh + 0.007) * H], fill=rgb('#B5644B'))
        for k in range(3):
            for j in range(2):
                wx = bx + 0.004 + k * (bw - 0.008) / 3
                wy = base_y - bh + 0.016 + j * 0.024
                d.rectangle([wx * W, wy * H, (wx + 0.0045) * W, (wy + 0.012) * H], fill=rgb('#3E5A66'))
    # foreground palm trees at both corners
    palm(d, 0.06, 1.03, 0.50, 0.12, '#1E3B42', W, H, '#254C4D')
    palm(d, 0.95, 1.03, 0.40, -0.10, '#1E3B42', W, H, '#254C4D')
    poly(d, [(0, 0.96), (0.2, 1.0), (0, 1.0)], '#E8CE9C', W, H)
    img = img.resize((w, h), Image.LANCZOS)
    return add_paper_grain(img, 13)


def art_beach(w, h):
    W, H = w * SS, h * SS
    img = Image.new('RGB', (W, H), rgb('#F7C98F'))
    grad3(img, [(0.0, '#5C8FA8'), (0.28, '#9FC1C2'), (0.48, '#F5C891'), (0.56, '#F8DCAA'), (0.58, '#3A9592'), (0.80, '#7FC5BA'), (0.82, '#EED5A2'), (1.0, '#E2C08A')])
    draw_sun(img, 0.28, 0.30, 0.085, '#FFE9B8', '#FFD48F')
    d = ImageDraw.Draw(img)
    # distant headland
    poly(d, [(0.62, 0.55), (0.72, 0.44), (0.82, 0.40), (0.92, 0.45), (1.0, 0.55), (1.0, 0.58), (0.62, 0.58)], '#3F6B72', W, H)
    # sea waves
    for k in range(4):
        yy = 0.62 + k * 0.045
        poly(d, [(0, yy), (0.25, yy - 0.02), (0.5, yy + 0.012), (0.75, yy - 0.018), (1, yy + 0.01), (1, yy + 0.02), (0.75, yy - 0.006), (0.5, yy + 0.024), (0.25, yy - 0.008), (0, yy + 0.012)], rgba('#EAF6EE', 150), W, H)
    # sand
    poly(d, [(0, 0.80), (0.35, 0.83), (0.7, 0.80), (1, 0.82), (1, 1), (0, 1)], '#EED5A2', W, H)
    poly(d, [(0, 0.86), (0.6, 0.90), (1, 0.86), (1, 1), (0, 1)], '#E4C38D', W, H)
    # beach umbrella
    ux, uy = 0.70, 0.72
    d.line([(ux * W, uy * H), ((ux + 0.02) * W, 0.92 * H)], fill=rgb('#8A5A3A'), width=int(W * 0.008))
    for k, col in enumerate(['#E8795E', '#F6E7CE', '#E8795E', '#F6E7CE']):
        poly(d, [(ux, uy - 0.05), (ux + (k - 2) * 0.055, uy + 0.03), (ux + (k - 1) * 0.055, uy + 0.03)], col, W, H)
    ellipse(d, ux, uy - 0.055, 0.011, 0.011, '#F2C14E', W, H)
    # towel + ball
    poly(d, [(0.48, 0.88), (0.63, 0.91), (0.60, 0.95), (0.45, 0.92)], '#3E8C88', W, H)
    ellipse(d, 0.42, 0.90, 0.035, 0.022, '#F2C14E', W, H)
    ellipse(d, 0.42, 0.90, 0.035, 0.008, '#E8795E', W, H)
    # palm leaning from the right
    palm(d, 0.94, 1.02, 0.66, -0.24, '#23464A', W, H, '#2C5952')
    img = img.resize((w, h), Image.LANCZOS)
    return add_paper_grain(img, 17)


def write_frame_art(key, art_img):
    manifest = json.loads((ART_DIR / 'artwork_manifest.json').read_text())
    entry = manifest[key]
    res = entry['res']
    u0, u1 = entry['art_u']
    v0, v1 = entry['art_v']
    ox, tw = int(round(u0 * res)), int(round((u1 - u0) * res))
    oy_top = int(round((1 - v1) * res))
    th = int(round((v1 - v0) * res))
    art = art_img.resize((tw, th), Image.LANCZOS)
    canvas = Image.new('RGB', (res, res), rgb('#F3E7CF'))
    canvas.paste(art, (ox, oy_top))
    # edge-extend bleed into the passepartout area (never sampled, but tidy)
    arr = np.asarray(canvas).copy()
    arr[:oy_top, ox:ox + tw] = arr[oy_top:oy_top + 1, ox:ox + tw]
    arr[oy_top + th:, ox:ox + tw] = arr[oy_top + th - 1:oy_top + th, ox:ox + tw]
    arr[oy_top:oy_top + th, :ox] = arr[oy_top:oy_top + th, ox:ox + 1]
    arr[oy_top:oy_top + th, ox + tw:] = arr[oy_top:oy_top + th, ox + tw - 1:ox + tw]
    arr = np.clip(arr.astype(np.float64), 0, 255) / 255.0
    canvas = Image.fromarray((arr * 255 + 0.5).astype(np.uint8), 'RGB')
    out = ART_DIR / entry['file']
    canvas.save(out, quality=92, optimize=True)
    print('ART', key, out.name, res, 'bytes', out.stat().st_size)


# ---------------------------------------------------------------------------
# 3. Memo board / polaroid / clock textures
# ---------------------------------------------------------------------------
def mini_photo(kind, w, h, seed=0):
    W, H = w * 2, h * 2
    img = Image.new('RGBA', (W, H), rgb('#F7C98F') + (255,))
    if kind == 'sugarloaf':
        grad3(img, [(0, '#4E7F9A'), (.5, '#F5B78A'), (.56, '#F7D9A8'), (.57, '#2E7C82'), (1, '#1F5D67')])
        draw_sun(img, 0.68, 0.42, 0.13, '#FFE7B0', '#FFD48F')
        d = ImageDraw.Draw(img)
        poly(d, sugarloaf_pts(0.36, 0.68, 0.42, 0.34), '#2F4E5C', W, H)
        poly(d, [(0.62, 0.68), (0.72, 0.58), (0.82, 0.62), (0.9, 0.68)], '#36596A', W, H)
        ellipse(d, 0.68, 0.76, 0.12, 0.012, rgba('#FFE7B0', 150), W, H)
    elif kind == 'christ':
        grad3(img, [(0, '#6A5E92'), (.35, '#D98488'), (.62, '#F7C08A'), (.68, '#2F7F80'), (1, '#1F5D67')])
        draw_sun(img, 0.5, 0.60, 0.18, '#FFE1A0', '#FFD48F')
        d = ImageDraw.Draw(img)
        poly(d, [(0.2, 0.78), (0.34, 0.54), (0.5, 0.44), (0.66, 0.54), (0.8, 0.78)], '#3E5A66', W, H)
        draw_christ(d, 0.5, 0.45, 0.34, '#F8E7C2', W, H)
    elif kind == 'beach':
        grad3(img, [(0, '#6399B0'), (.45, '#F5C891'), (.55, '#3A9592'), (.72, '#7FC5BA'), (.73, '#EED5A2'), (1, '#E2C08A')])
        draw_sun(img, 0.3, 0.3, 0.11, '#FFE9B8', '#FFD48F')
        d = ImageDraw.Draw(img)
        palm(d, 0.78, 0.92, 0.55, -0.16, '#23464A', W, H, '#2C5952')
    elif kind == 'city':
        grad3(img, [(0, '#4A7C95'), (.5, '#F5C891'), (1, '#E8B79A')])
        d = ImageDraw.Draw(img)
        for i, (x, hh, c) in enumerate([(0.08, .42, '#F4E2C4'), (0.26, .55, '#EBA88A'), (0.46, .38, '#F4D27A'), (0.63, .60, '#D8C3AE'), (0.80, .48, '#F6E7CE')]):
            d.rectangle([x * W, (0.92 - hh) * H, (x + 0.14) * W, 0.92 * H], fill=rgb(c))
            for r in range(3):
                for k in range(2):
                    d.rectangle([(x + 0.025 + k * 0.055) * W, (0.92 - hh + 0.05 + r * 0.1) * H, (x + 0.05 + k * 0.055) * W, (0.92 - hh + 0.085 + r * 0.1) * H], fill=rgb('#3E5A66'))
    elif kind == 'sunset':
        grad3(img, [(0, '#5E5A8A'), (.35, '#D98488'), (.62, '#F7C08A'), (1, '#B5644B')])
        draw_sun(img, 0.5, 0.55, 0.22, '#FFE1A0', '#FFD48F')
        d = ImageDraw.Draw(img)
        poly(d, sugarloaf_pts(0.5, 0.92, 0.7, 0.34), '#2F4E5C', W, H)
    elif kind == 'cat':
        d = ImageDraw.Draw(img)
        ellipse(d, 0.5, 0.62, 0.34, 0.38, '#E8B27A', W, H)
        poly(d, [(0.2, 0.45), (0.26, 0.14), (0.44, 0.34)], '#E8B27A', W, H)
        poly(d, [(0.8, 0.45), (0.74, 0.14), (0.56, 0.34)], '#E8B27A', W, H)
        ellipse(d, 0.38, 0.56, 0.05, 0.07, '#2E2A33', W, H)
        ellipse(d, 0.62, 0.56, 0.05, 0.07, '#2E2A33', W, H)
        ellipse(d, 0.5, 0.72, 0.06, 0.045, '#B5644B', W, H)
    elif kind == 'food':
        d = ImageDraw.Draw(img)
        ellipse(d, 0.5, 0.55, 0.42, 0.36, '#3E6F6A', W, H)
        ellipse(d, 0.5, 0.55, 0.34, 0.28, '#F4E7CE', W, H)
        ellipse(d, 0.42, 0.52, 0.16, 0.11, '#F2C14E', W, H)
        ellipse(d, 0.60, 0.58, 0.14, 0.10, '#E8795E', W, H)
        ellipse(d, 0.5, 0.4, 0.1, 0.06, '#4F8F4A', W, H)
    img = add_paper_grain(img.resize((w, h), Image.LANCZOS), seed + 40, 0.03)
    return img


def polaroid(photo, card_w, card_h, border=10, caption=True, seed=0):
    card = Image.new('RGB', (card_w, card_h), rgb('#F8F3E8'))
    pw, ph = card_w - border * 2, card_w - border * 2
    p = photo.resize((pw, ph), Image.LANCZOS)
    card.paste(p, (border, border))
    d = ImageDraw.Draw(card)
    if caption:
        rng = np.random.default_rng(seed)
        y = border + ph + int((card_h - border - ph) * 0.42)
        x = border + 4
        while x < card_w - border - 12:
            seg = int(rng.integers(12, 28))
            d.line([(x, y), (min(x + seg, card_w - border - 4), y + int(rng.integers(-3, 4)))], fill=rgb('#5A5560'), width=2)
            x += seg + 8
    return card


def sticky_note(color, text_color, w=96, h=96, seed=0):
    card = Image.new('RGB', (w, h), rgb(color))
    arr = np.asarray(card, dtype=np.float64)
    # subtle top-edge curl shading
    yy = np.linspace(0, 1, h)[:, None, None]
    arr = arr * (1.04 - 0.10 * yy)
    card = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGB')
    d = ImageDraw.Draw(card)
    rng = np.random.default_rng(seed)
    for i in range(3):
        y = 26 + i * 20
        x = 12
        while x < w - 14:
            seg = int(rng.integers(10, 22))
            d.line([(x, y), (min(x + seg, w - 12), y + int(rng.integers(-2, 3)))], fill=rgb(text_color), width=2)
            x += seg + 7
    return card


def make_decor_textures():
    # ---- wire memo board atlas (512x512) with named card rects ----
    sheet = Image.new('RGB', (512, 512), rgb('#F2E6CF'))
    cards = {}
    defs = [
        ('polaroid_sugarloaf', 12, 12, 118, 146, 'sugarloaf', 1),
        ('polaroid_beach', 142, 12, 118, 146, 'beach', 2),
        ('polaroid_christ', 272, 12, 118, 146, 'christ', 3),
        ('sticky_yellow', 402, 20, 98, 98, None, 4),
        ('polaroid_city', 12, 176, 118, 146, 'city', 5),
        ('sticky_mint', 402, 138, 98, 98, None, 6),
        ('postcard_rio', 142, 186, 230, 128, 'sugarloaf', 7),
        ('sticky_coral', 402, 256, 98, 98, None, 8),
    ]
    for name, x, y, w, h, kind, seed in defs:
        if name.startswith('polaroid'):
            card = polaroid(mini_photo(kind, w - 20, w - 20, seed), w, h, border=10, caption=True, seed=seed)
        elif name == 'postcard_rio':
            card = polaroid(mini_photo(kind, w - 12, h - 12, seed), w, h, border=6, caption=False, seed=seed)
        else:
            col = '#F2CE55' if 'yellow' in name else ('#A8D5C2' if 'mint' in name else '#F2A48E')
            card = sticky_note(col, '#4A4550', w, h, seed)
        sheet.paste(card, (x, y))
        cards[name] = [round(x / 512, 5), round((y + h) / 512, 5), round((x + w) / 512, 5), round(y / 512, 5)]
    # a strip of washi tape samples at the bottom
    for i, col in enumerate(['#E8795E', '#3E8C88', '#F2C14E', '#F0E2C8']):
        t = Image.new('RGB', (100, 22), rgb(col))
        d = ImageDraw.Draw(t)
        for k in range(0, 100, 14):
            d.line([(k, 4), (k + 8, 18)], fill=rgb('#FFFFFF'), width=2)
        sheet.paste(t, (20 + i * 118, 470))
        cards[f'tape_{i}'] = [round((20 + i * 118) / 512, 5), round(492 / 512, 5), round((120 + i * 118) / 512, 5), round(470 / 512, 5)]
    sheet.save(STYLE_DIR / 'mural_fotos.jpg', quality=92, optimize=True)
    print('STYLE mural_fotos.jpg bytes', (STYLE_DIR / 'mural_fotos.jpg').stat().st_size)

    # ---- hanging polaroid strip atlas (4 cards) ----
    strip = Image.new('RGB', (512, 512), rgb('#F2E6CF'))
    strip_cards = {}
    for i, (kind, seed) in enumerate([('sunset', 21), ('food', 22), ('beach', 23), ('city', 24)]):
        card = polaroid(mini_photo(kind, 96, 96, seed), 116, 142, border=10, caption=True, seed=seed)
        x, y = 8 + i * 124, 20
        strip.paste(card, (x, y))
        strip_cards[f'strip_{i}'] = [round(x / 512, 5), round((y + 142) / 512, 5), round((x + 116) / 512, 5), round(y / 512, 5)]
    strip.save(STYLE_DIR / 'polaroid_strip.jpg', quality=92, optimize=True)
    print('STYLE polaroid_strip.jpg bytes', (STYLE_DIR / 'polaroid_strip.jpg').stat().st_size)

    # ---- wall clock face (256x256) ----
    N = 256
    SSz = 4
    im = Image.new('RGB', (N * SSz, N * SSz), rgb('#F5EDDC'))
    d = ImageDraw.Draw(im)
    S = N * SSz
    cx = cy = S / 2
    d.ellipse([cx - S * .49, cy - S * .49, cx + S * .49, cy + S * .49], fill=rgb('#F5EDDC'))
    d.ellipse([cx - S * .455, cy - S * .455, cx + S * .455, cy + S * .455], outline=rgb('#D8C8AE'), width=int(S * .012))
    for i in range(60):
        ang = 2 * math.pi * i / 60 - math.pi / 2
        inner = 0.40 if i % 5 == 0 else 0.425
        outer = 0.455
        wdt = int(S * (0.018 if i % 5 == 0 else 0.006))
        col = rgb('#3A3A48') if i % 5 == 0 else rgb('#9A8F7D')
        d.line([(cx + math.cos(ang) * S * inner, cy + math.sin(ang) * S * inner),
                (cx + math.cos(ang) * S * outer, cy + math.sin(ang) * S * outer)], fill=col, width=wdt)
    # hands at 10:09
    def hand(angle_deg, length, width, color):
        a = math.radians(angle_deg - 90)
        d.line([(cx - math.cos(a) * S * 0.03, cy - math.sin(a) * S * 0.03),
                (cx + math.cos(a) * S * length, cy + math.sin(a) * S * length)], fill=rgb(color), width=int(S * width))
        d.ellipse([cx - S * width * .72, cy - S * width * .72, cx + S * width * .72, cy + S * width * .72], fill=rgb(color))
    hand(305, 0.25, 0.040, '#2E3440')
    hand(54, 0.36, 0.028, '#2E3440')
    hand(140, 0.40, 0.014, '#C06A4E')
    d.ellipse([cx - S * .035, cy - S * .035, cx + S * .035, cy + S * .035], fill=rgb('#C5964F'))
    im = im.resize((N, N), Image.LANCZOS)
    im.save(STYLE_DIR / 'relogio_face.jpg', quality=92, optimize=True)
    print('STYLE relogio_face.jpg bytes', (STYLE_DIR / 'relogio_face.jpg').stat().st_size)

    return {'mural_cards': cards, 'polaroid_cards': strip_cards}


# ---------------------------------------------------------------------------
# 4. PBR sets for the new small props
# ---------------------------------------------------------------------------
def height_to_normal(h, strength=1.5):
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    nx = -dx * strength * h.shape[0] / 8.0
    ny = dy * strength * h.shape[0] / 8.0
    nz = np.ones_like(h)
    n = np.stack([nx, ny, nz], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return np.clip(n * 0.5 + 0.5, 0, 1)


def save_gray_png(arr, path):
    mode = 'RGB' if arr.ndim == 3 else 'L'
    Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), mode).save(path, optimize=True)


def pbr_base(name, base_hex, res=256, kind='matte', seed=1, contrast=0.05):
    base_lin = srgb_to_lin(np.array(rgb(base_hex), dtype=np.float64) / 255.0)
    if kind == 'paper':
        n = tile_noise(res, seed, octaves=(6, 14, 30), weights=(0.4, 0.35, 0.25))
    elif kind == 'wood':
        y, x = np.mgrid[0:res, 0:res].astype(np.float64) / res
        n = 0.5 + 0.5 * (0.6 * np.sin(2 * np.pi * (y * 10 + 0.3 * np.sin(2 * np.pi * x))) +
                         0.4 * np.sin(2 * np.pi * (y * 24 + 0.2 * np.sin(2 * np.pi * x * 2)) + 1.1))
    elif kind == 'fabric':
        n = 0.5 + 0.5 * np.sin(2 * np.pi * (np.mgrid[0:res, 0:res][1] / res * 48 + np.mgrid[0:res, 0:res][0] / res * 48)) * 0.5
        n = n * 0.5 + tile_noise(res, seed, octaves=(4, 9), weights=(0.6, 0.4)) * 0.5
    else:
        n = tile_noise(res, seed, octaves=(3, 7, 16), weights=(0.45, 0.35, 0.20))
    lum = 1.0 + (n - 0.5) * 2.0 * contrast
    out = lin_to_srgb(base_lin[None, None, :] * lum[..., None])
    path = PROP_TEX / f'style_{name}_basecolor.jpg'
    save_jpg(out, path, quality=90)
    return path.stat().st_size


def write_prop_pbr():
    # shared subtle normal/rough maps
    res = 256
    h = tile_noise(res, 301, octaves=(5, 11, 22), weights=(0.5, 0.3, 0.2))
    save_gray_png(height_to_normal(h, 1.1), PROP_TEX / 'style_smooth_normal.png')
    save_gray_png(np.clip(0.42 + (tile_noise(res, 302, (3, 8), (0.6, 0.4)) - 0.5) * 0.14, 0, 1),
                  PROP_TEX / 'style_smooth_rough.png')
    h2 = tile_noise(res, 303, octaves=(8, 18, 36), weights=(0.45, 0.35, 0.2))
    save_gray_png(height_to_normal(h2, 1.8), PROP_TEX / 'style_matte_normal.png')
    save_gray_png(np.clip(0.78 + (tile_noise(res, 304, (3, 7), (0.6, 0.4)) - 0.5) * 0.12, 0, 1),
                  PROP_TEX / 'style_matte_rough.png')
    specs = [
        ('ceramic_cream', '#EFE4D0', 'matte', 11, 0.035),
        ('ceramic_white', '#F6F1E7', 'matte', 12, 0.03),
        ('terracotta', '#C2704F', 'matte', 13, 0.06),
        ('paper_cream', '#F0E5D0', 'paper', 14, 0.04),
        ('paper_yellow', '#F2CE55', 'paper', 15, 0.04),
        ('paper_kraft', '#C49A6C', 'paper', 16, 0.06),
        ('canvas_teal', '#3E7F78', 'fabric', 17, 0.06),
        ('canvas_cream', '#E6D8BC', 'fabric', 18, 0.05),
        ('wood_light', '#C6945F', 'wood', 19, 0.07),
        ('wood_walnut', '#7A4A2E', 'wood', 20, 0.08),
        ('leaf_green', '#4F8F4A', 'matte', 21, 0.09),
        ('leaf_dark', '#356B3F', 'matte', 22, 0.09),
        ('ink_red', '#D24E3E', 'matte', 23, 0.02),
        ('ink_teal', '#2E8C86', 'matte', 24, 0.02),
        ('ink_navy', '#2E3A5C', 'matte', 25, 0.02),
        ('ink_mustard', '#E0A83C', 'matte', 26, 0.02),
        ('gold_paint', '#D2A24C', 'matte', 27, 0.03),
        ('cat_white', '#F7F2E8', 'matte', 28, 0.03),
    ]
    for name, hexcol, kind, seed, contrast in specs:
        pbr_base(name, hexcol, res=256, kind=kind, seed=seed, contrast=contrast)
    print('STYLE prop PBR basecolors', len(specs))


def main():
    plaster('parede_marfim.jpg', PALETTE['wall_ivory'], res=512, variation=0.022, seed=2)
    plaster('parede_terracota.jpg', PALETTE['wall_terracotta'], res=512, variation=0.050, hue_shift=0.012, seed=6)
    plaster('teto.jpg', PALETTE['ceiling_warm_white'], res=512, variation=0.010, hue_shift=0.003, seed=9)
    make_floor()
    make_trim('pintura_branca.jpg', PALETTE['trim_white'], res=256, seed=5, streak=0.010)
    make_trim('porta_painel.jpg', PALETTE['door_panel'], res=256, seed=8, streak=0.008)
    make_window_wood()
    write_frame_art('Lua', art_christ(512, 652))
    write_frame_art('Paisagem', art_sugarloaf(512, 655))
    write_frame_art('Paisagem_Grande', art_panorama(1024, 612))
    write_frame_art('Por_do_Sol', art_beach(512, 398))
    decor = make_decor_textures()
    write_prop_pbr()
    manifest = {
        'generated_by': 'tools/bedroom-export/gen_style_textures.py',
        'license': 'Original procedurally generated artwork and textures (CC0 / public domain). '
                   'Gato.jpg retains the original public-domain Louis Wain painting (see raw/artwork/commons-meta.json).',
        'palette': PALETTE,
        'room_textures': {
            'QT_Parede_Lilas': 'parede_marfim.jpg', 'QT_Parede_Acento': 'parede_terracota.jpg',
            'QT_Teto': 'teto.jpg', 'QT_Piso': 'piso_madeira.jpg', 'QT_Rodape': 'pintura_branca.jpg',
            'QT_Creme': 'pintura_branca.jpg', 'QT_Porta_Painel': 'porta_painel.jpg',
            'QT_Janela_Madeira': 'janela_madeira.jpg', 'QT_Mural_Fotos': 'mural_fotos.jpg',
            'QT_Polaroides': 'polaroid_strip.jpg', 'QT_Relogio_Face': 'relogio_face.jpg',
        },
        'artworks': {
            'Lua': 'Christ the Redeemer at sunset (generated)', 'Paisagem': 'Sugarloaf Bay poster (generated)',
            'Paisagem_Grande': 'Rio wide panorama (generated)', 'Por_do_Sol': 'Little beach picture (generated)',
            'Gato': 'Louis Wain cat painting (public domain, unchanged)',
        },
        **decor,
    }
    (STYLE_DIR / 'style_manifest.json').write_text(json.dumps(manifest, indent=2))
    print('WROTE style_manifest.json')


if __name__ == '__main__':
    main()
