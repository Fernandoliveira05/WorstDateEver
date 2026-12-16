#!/usr/bin/env python3
"""Generate PBR fabric / prop texture sets for the upgraded bedroom and props.

Sources: Poly Haven CC0 scans in assets/source/props/bedroom/raw/textures/
(rough_linen, cotton_jersey, knitted_fleece, wool_boucle, hessian_230,
velour_velvet, oak_veneer_01, plywood).  Cardboard is generated procedurally.

Outputs
  assets/source/props/bedroom/textures/room/<set>_{normal,rough}.png
  assets/source/props/bedroom/textures/props/<name>_{basecolor,normal,rough}.(jpg|png)
  assets/source/props/bedroom/textures/texture_manifest.json

Run: python3 tools/bedroom-export/gen_textures.py
"""
import json
import sys
from pathlib import Path

if sys.path and Path(sys.path[0]).name == 'bedroom-export':
    sys.path.pop(0)  # tools/bedroom-export/inspect.py shadows stdlib inspect (PIL)
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'assets/source/props/bedroom/raw/textures'
OUT_ROOM = ROOT / 'assets/source/props/bedroom/textures/room'
OUT_PROPS = ROOT / 'assets/source/props/bedroom/textures/props'
OUT_ROOM.mkdir(parents=True, exist_ok=True)
OUT_PROPS.mkdir(parents=True, exist_ok=True)


def srgb_to_lin(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * (c ** (1 / 2.4)) - 0.055)


def hex_lin(h):
    return srgb_to_lin([(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255])


def load(asset, kind):
    for ext in ('jpg', 'png'):
        p = RAW / f'{asset}_{kind}.{ext}'
        if p.exists():
            return Image.open(p)
    raise FileNotFoundError((asset, kind))


def resize_rgb(im, res):
    return np.asarray(im.convert('RGB').resize((res, res), Image.LANCZOS), dtype=np.float64) / 255.0


def resize_gray(im, res):
    return np.asarray(im.convert('L').resize((res, res), Image.LANCZOS), dtype=np.float64) / 255.0


def save_rgb(arr, path, quality=91):
    im = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')
    if path.suffix == '.jpg':
        im.save(path, quality=quality, optimize=True, subsampling=1)
    else:
        im.save(path, optimize=True)


def save_gray(arr, path):
    im = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), 'L')
    im.save(path, optimize=True)


def make_normal(asset, res, strength=1.0):
    # Poly Haven nor_gl maps are tangent-space OpenGL (+Y up) = glTF convention.
    rgb = resize_rgb(load(asset, 'nor_gl'), res)
    if strength != 1.0:
        n = rgb * 2 - 1
        n[..., 0] *= strength
        n[..., 1] *= strength
        n[..., 2] = np.sqrt(np.clip(1 - n[..., 0] ** 2 - n[..., 1] ** 2, 0.0, 1.0))
        n /= np.maximum(1e-6, np.linalg.norm(n, axis=-1, keepdims=True))
        rgb = n * 0.5 + 0.5
    return rgb, (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)


def make_rough(asset, res, lo, hi, gamma=1.0, invert=False):
    g = resize_gray(load(asset, 'Rough'), res)
    if invert:
        g = 1.0 - g
    # normalize to full range then map into [lo, hi]
    p2, p98 = np.percentile(g, 2), np.percentile(g, 98)
    g = np.clip((g - p2) / max(1e-6, p98 - p2), 0, 1) ** gamma
    return lo + g * (hi - lo)


def tint_base(asset, res, color_hex, contrast=0.8, grain=False, brightness=1.0, proc=None):
    """Return linear-friendly sRGB basecolour array tinted to color_hex.

    The source scan luminance modulates the target colour so mean colour is
    preserved while keeping the real weave/grain variation.
    """
    if proc is not None:
        lum = proc
    else:
        rgb = resize_rgb(load(asset, 'Diffuse'), res)
        lin = srgb_to_lin(rgb)
        lum = 0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2]
    mean = lum.mean()
    rel = np.maximum(lum / max(mean, 1e-6), 1e-4) ** contrast
    rel = rel / rel.mean()
    target = hex_lin(color_hex) * brightness
    out_lin = rel[..., None] * target[None, None, :]
    return lin_to_srgb(out_lin)


def tile_noise(res, seed, octaves=(4, 8, 16, 32), weights=(0.5, 0.3, 0.15, 0.05)):
    """Tileable periodic value-ish noise built from random Fourier series."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:res, 0:res] / res
    acc = np.zeros((res, res))
    for _,(k, w) in enumerate(zip(octaves, weights)):
        fx = rng.integers(-k, k + 1)
        fy = rng.integers(-k, k + 1)
        ph = rng.uniform(0, 2 * np.pi)
        acc += w * np.sin(2 * np.pi * (fx * x + fy * y) + ph)
    acc = (acc - acc.min()) / max(1e-6, acc.max() - acc.min())
    return acc


def normal_from_height(h, strength=2.0):
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    # image row 0 is top -> OpenGL normal +Y points up in texture space
    nx = -dx * strength * h.shape[0] / 8.0
    ny = dy * strength * h.shape[0] / 8.0
    nz = np.ones_like(h)
    n = np.stack([nx, ny, nz], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    rgb = n * 0.5 + 0.5
    return rgb, (rgb * 255 + 0.5).astype(np.uint8)


manifest = {'room': {}, 'props': {}}

# ---------------------------------------------------------------------------
# A. Room fabric PBR sets (normal + roughness only; base colour stays the
#    Cycles-baked authored swatch from export.py).
# ---------------------------------------------------------------------------
ROOM_SETS = {
    'linen':   dict(asset='rough_linen',      nres=512, rres=256, rough=(0.78, 0.96), strength=1.0),
    'jersey':  dict(asset='cotton_jersey',    nres=512, rres=256, rough=(0.74, 0.93), strength=1.1),
    'knit':    dict(asset='knitted_fleece',   nres=512, rres=256, rough=(0.82, 0.98), strength=1.25),
    'hessian': dict(asset='hessian_230',      nres=512, rres=256, rough=(0.82, 0.97), strength=1.3),
    'velvet':  dict(asset='velour_velvet',    nres=256, rres=256, rough=(0.55, 0.86), strength=0.9),
}
for name, sp in ROOM_SETS.items():
    _, n8 = make_normal(sp['asset'], sp['nres'], sp['strength'])
    nrim = Image.fromarray(n8, 'RGB')
    npath = OUT_ROOM / f'{name}_normal.png'
    nrim.save(npath, optimize=True)
    r = make_rough(sp['asset'], sp['rres'], *sp['rough'])
    rpath = OUT_ROOM / f'{name}_rough.png'
    save_gray(r, rpath)
    manifest['room'][name] = dict(asset=sp['asset'], normal=npath.name, rough=rpath.name,
                                  normal_res=sp['nres'], rough_res=sp['rres'],
                                  rough_mean=round(float(r.mean()), 3))
    print('ROOM', name, npath.stat().st_size, rpath.stat().st_size, 'rough_mean', round(float(r.mean()), 3))

# ---------------------------------------------------------------------------
# B. Prop texture sets (baseColor + normal + rough, 256 px unless noted).
# ---------------------------------------------------------------------------
# shared normal/rough maps per material family
def prop_set(prefix, asset, res=256, nstrength=1.0, rough=(0.78, 0.95)):
    _, n8 = make_normal(asset, res, nstrength)
    npath = OUT_PROPS / f'{prefix}_normal.png'
    Image.fromarray(n8, 'RGB').save(npath, optimize=True)
    r = make_rough(asset, res, *rough)
    rpath = OUT_PROPS / f'{prefix}_rough.png'
    save_gray(r, rpath)
    manifest['props'].setdefault(prefix, {})['normal'] = npath.name
    manifest['props'][prefix]['rough'] = rpath.name
    manifest['props'][prefix]['normal_res'] = res
    manifest['props'][prefix]['rough_res'] = res
    manifest['props'][prefix]['rough_mean'] = round(float(r.mean()), 3)
    return rpath, npath


def prop_base(name, asset, res, color_hex, contrast=0.75, grain=False, proc=None):
    arr = tint_base(asset, res, color_hex, contrast=contrast, grain=grain, proc=proc)
    p = OUT_PROPS / f'{name}_basecolor.jpg'
    save_rgb(arr, p, quality=91)
    manifest['props'].setdefault(name, {})['basecolor'] = p.name
    manifest['props'][name]['basecolor_res'] = res
    manifest['props'][name]['mean_srgb'] = [round(float(x), 3) for x in arr.reshape(-1, 3).mean(axis=0)]
    return p


# cotton shirting (cotton_jersey scan) - shirts
prop_set('cotton', 'cotton_jersey', 256, 1.0, (0.78, 0.94))
for key, hx, con in [('cloth_plum', 0x594255, 0.7), ('cloth_cream', 0xe9d7b9, 0.55),
                     ('cloth_rose', 0xbc7584, 0.65), ('cloth_teal', 0x4c7370, 0.65),
                     ('cloth_honey', 0xb57c45, 0.65)]:
    prop_base(key, 'cotton_jersey', 256, hx, contrast=con)
    manifest['props'][key]['normal'] = 'cotton_normal.png'
    manifest['props'][key]['rough'] = 'cotton_rough.png'
    manifest['props'][key]['normal_res'] = 256
    manifest['props'][key]['rough_res'] = 256
    manifest['props'][key]['rough_mean'] = manifest['props']['cotton']['rough_mean']

# wool felt (hat)
prop_set('wool', 'wool_boucle', 256, 0.9, (0.82, 0.96))
prop_base('hat_plum', 'wool_boucle', 256, 0x3c2b3f, contrast=0.55)
manifest['props']['hat_plum'].update(normal='wool_normal.png', rough='wool_rough.png', normal_res=256, rough_res=256,
                                     rough_mean=manifest['props']['wool']['rough_mean'])
# knitted scarf
prop_set('knit', 'knitted_fleece', 256, 1.35, (0.84, 0.97))
prop_base('scarf_clay', 'knitted_fleece', 256, 0x7a5c4a, contrast=0.85)
manifest['props']['scarf_clay'].update(normal='knit_normal.png', rough='knit_rough.png', normal_res=256, rough_res=256,
                                       rough_mean=manifest['props']['knit']['rough_mean'])
# painted oak boxes + natural hanger
prop_set('oak', 'oak_veneer_01', 256, 0.8, (0.42, 0.72))
for key, hx, con in [('wood_plum', 0x6a577c, 0.45), ('wood_pink', 0xd48aa3, 0.4),
                     ('wood_natural', 0xc79d6f, 0.6)]:
    prop_base(key, 'oak_veneer_01', 256, hx, contrast=con)
    manifest['props'][key].update(normal='oak_normal.png', rough='oak_rough.png', normal_res=256, rough_res=256,
                                  rough_mean=manifest['props']['oak']['rough_mean'])
# cardboard (procedural kraft paper: subtle random fibre grain, flecks, no
# periodic stripes) for the shoe box
res = 256


def periodic_noise(res, cutoff, seed):
    """Tileable smooth random noise via FFT gaussian low-pass."""
    rng = np.random.default_rng(seed)
    white = rng.normal(size=(res, res))
    F = np.fft.fft2(white)
    fy = np.fft.fftfreq(res)[:, None]
    fx = np.fft.fftfreq(res)[None, :]
    G = np.exp(-((fx * fx + fy * fy) / (2.0 * cutoff * cutoff)))
    out = np.real(np.fft.ifft2(F * G))
    out -= out.min()
    return out / max(1e-9, out.max())


def periodic_streaks(res, cutoff_x, cutoff_y, seed):
    rng = np.random.default_rng(seed)
    white = rng.normal(size=(res, res))
    F = np.fft.fft2(white)
    fy = np.fft.fftfreq(res)[:, None]
    fx = np.fft.fftfreq(res)[None, :]
    G = np.exp(-((fx * fx) / (2.0 * cutoff_x * cutoff_x) + (fy * fy) / (2.0 * cutoff_y * cutoff_y)))
    out = np.real(np.fft.ifft2(F * G))
    out -= out.min()
    return out / max(1e-9, out.max())


c_lo = periodic_noise(res, 0.018, 71)
c_mid = periodic_noise(res, 0.055, 72)
c_fine = periodic_noise(res, 0.16, 73)
fib = periodic_streaks(res, 0.035, 0.26, 74)   # subtle short paper fibres
rng = np.random.default_rng(75)
fleck = rng.random((res, res))
dark_flecks = (fleck > 0.988).astype(np.float64)
light_flecks = (fleck < 0.006).astype(np.float64)
h = 0.46 * c_lo + 0.30 * c_mid + 0.12 * c_fine + 0.12 * fib
h = (h - h.min()) / (h.max() - h.min())
# low-contrast kraft base with subtle fibre variation (no striped pattern)
card_lum = 0.86 + 0.055 * (h - h.mean()) + 0.055 * (fib - 0.5) - 0.045 * dark_flecks + 0.035 * light_flecks
prop_base('cardboard', None, res, 0xa17e58, contrast=0.85, proc=card_lum)
n_rgb, n8 = normal_from_height(h, 0.08)
Image.fromarray(n8, 'RGB').save(OUT_PROPS / 'cardboard_normal.png', optimize=True)
card_rough = 0.84 + 0.10 * (c_mid - 0.5) + 0.08 * dark_flecks
save_gray(card_rough, OUT_PROPS / 'cardboard_rough.png')
manifest['props']['cardboard'].update(normal='cardboard_normal.png', rough='cardboard_rough.png',
                                      normal_res=res, rough_res=res,
                                      rough_mean=round(float(card_rough.mean()), 3))

(ROOT / 'assets/source/props/bedroom/textures/texture_manifest.json').write_text(json.dumps(manifest, indent=1))
print('WROTE texture manifest')
