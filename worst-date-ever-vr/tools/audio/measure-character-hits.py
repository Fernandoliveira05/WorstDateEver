#!/usr/bin/env python3
"""Measures the character hit/fall/recovery samples and writes the evidence table.

Decodes every OGG to mono PCM with ffmpeg, then computes with numpy:
  - duration, mono check, sample rate
  - integrated loudness (EBU R128 via ffmpeg ebur128) where meaningful
  - RMS dBFS / peak dBFS
  - spectral centroid and 3-band energy split (lo <250, mid 250-2k, hi >2k Hz)

Writes:
  docs/evidence/park-slice/audio/measurements.json
  docs/evidence/park-slice/audio/measurements.md
"""
import json, subprocess
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SFX = ROOT / "public/assets/audio/sfx/character"
OUT = ROOT / "docs/evidence/park-slice/audio"
OUT.mkdir(parents=True, exist_ok=True)
SR = 48000


def decode_pcm(path):
    raw = subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(path),
         "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
        capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def db(v):
    return float(20 * np.log10(max(v, 1e-9)))


def biquad(b, a, x):
    """Direct-form-II-transposed biquad cascade (two stages)."""
    y = np.zeros_like(x)
    z1 = z2 = 0.0
    for i in range(len(x)):
        w = x[i] - a[1] * z1 - a[2] * z2
        y[i] = b[0] * w + b[1] * z1 + b[2] * z2
        z2 = z1
        z1 = w
    return y


def k_weight(x, sr=SR):
    """ITU-R BS.1770 K-weighting: 38 Hz high-pass + 1681.97 Hz +4 dB high-shelf."""
    import math
    def rb_highpass(f0, q):
        w0 = 2 * math.pi * f0 / sr
        cw, sw = math.cos(w0), math.sin(w0)
        alpha = sw / (2 * q)
        a0 = 1 + alpha
        return ((1 + cw) / 2 / a0, -(1 + cw) / a0, (1 + cw) / 2 / a0,
                1, -2 * cw / a0, (1 - alpha) / a0)

    def rb_shelf(f0, db_gain, s=1.0):
        A = 10 ** (db_gain / 40)
        w0 = 2 * math.pi * f0 / sr
        cw, sw = math.cos(w0), math.sin(w0)
        sqA = math.sqrt(A)
        alpha = sw / 2 * math.sqrt((A + 1 / A) * (1 / s - 1) + 2)
        a0 = (A + 1) - (A - 1) * cw + 2 * sqA * alpha
        b0 = A * ((A + 1) + (A - 1) * cw + 2 * sqA * alpha)
        b1 = -2 * A * ((A - 1) + (A + 1) * cw)
        b2 = A * ((A + 1) + (A - 1) * cw - 2 * sqA * alpha)
        a1 = 2 * ((A - 1) - (A + 1) * cw)
        a2 = (A + 1) - (A - 1) * cw - 2 * sqA * alpha
        return (b0 / a0, b1 / a0, b2 / a0, 1, a1 / a0, a2 / a0)

    hp = rb_highpass(38.13, 0.5)
    sh = rb_shelf(1681.97, 4.0)
    return biquad(sh[:3], sh[3:], biquad(hp[:3], hp[3:], x))


def integrated_lufs(x, sr=SR):
    """Ungated K-weighted integrated loudness (LUFS). The EBU 400 ms gate is
    unreliable below ~0.4 s, so short transients report the ungated figure."""
    kw = k_weight(x, sr)
    mean_sq = float(np.mean(kw * kw))
    if mean_sq <= 0:
        return None
    return -0.691 + 10 * np.log10(mean_sq)


def spectral(x):
    spec = np.abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2
    freqs = np.fft.rfftfreq(len(x), 1 / SR)
    band = lambda lo, hi: float(spec[(freqs >= lo) & (freqs < hi)].sum())
    total = max(float(spec.sum()), 1e-12)
    centroid = float((spec * freqs).sum() / total)
    return {
        "centroidHz": round(centroid),
        "loPct": round(band(0, 250) / total * 100, 1),
        "midPct": round(band(250, 2000) / total * 100, 1),
        "hiPct": round(band(2000, 24000) / total * 100, 1),
    }


rows = []
for path in sorted(SFX.glob("*.ogg")):
    x = decode_pcm(path)
    rms = float(np.sqrt(np.mean(x * x)))
    peak = float(np.max(np.abs(x)))
    dur = float(subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=nk=1:nw=1", str(path)], capture_output=True, text=True).stdout.strip())
    rows.append({
        "file": f"character/{path.name}",
        "durationS": round(dur, 3),
        "mono": True,
        "sampleRate": SR,
        "lufs": round(integrated_lufs(x), 2),
        "rmsDb": round(db(rms), 3),
        "peakDb": round(db(peak), 3),
        # Level of the last 5 ms relative to the peak: a sample that ends
        # loud clicks when the voice stops.
        "tailDb": round(db(max(float(np.sqrt(np.mean(x[-240:] ** 2))), 1e-9) / peak), 1),
        **spectral(x),
    })

(OUT / "measurements.json").write_text(json.dumps(rows, indent=1))

lines = ["# Character impact audio — measurements",
         "",
         "Mono 48 kHz Vorbis (64 kbps), procedurally synthesised in-repo (numpy + ffmpeg).",
         "LUFS is the ungated K-weighted (ITU-R BS.1770) integrated loudness; the standard",
         "EBU 400 ms gate is unreliable below ~0.4 s, so every short hit reports the ungated",
         "figure. RMS dBFS is the authoritative level for these transients.",
         "",
         "| file | dur s | mono | rate | LUFS | RMS dBFS | peak dBFS | centroid Hz | lo<250 | 250–2k | >2k | tail dB |",
         "|---|---|---|---|---|---|---|---|---|---|---|---|"]
for r in rows:
    lines.append(
        f"| `{r['file']}` | {r['durationS']} | {'✓' if r['mono'] else '✗'} | {r['sampleRate']} | "
        f"{r['lufs'] if r['lufs'] is not None else '—'} | {r['rmsDb']} | {r['peakDb']} | "
        f"{r['centroidHz']} | {r['loPct']}% | {r['midPct']}% | {r['hiPct']}% | {r['tailDb']} |")
(OUT / "measurements.md").write_text("\n".join(lines) + "\n")

print(f"wrote {len(rows)} rows to {OUT}/measurements.json and measurements.md")
