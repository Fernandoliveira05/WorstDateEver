"""Measures the takes recorded by tools/game-qa/audio-audit.mjs.

ILD (left minus right, dB): the sign says which ear the sound reached first.
HF tilt (dB): energy 2.5-8 kHz minus 150-900 Hz; walls and doors remove highs.
Usage: python measure.py <out-dir>   (writes <out-dir>/measure.json)
"""
import json, sys
from pathlib import Path
import numpy as np
import soundfile as sf

def db(x):
    return float(10 * np.log10(max(x, 1e-12)))

def measure(path, skip=0.15):
    data, rate = sf.read(path, always_2d=True)
    data = data[int(skip * rate):]
    if len(data) < rate * 0.2:
        return {"error": "too short"}
    left, right = data[:, 0], data[:, 1]
    mono = data.mean(axis=1)
    spectrum = np.abs(np.fft.rfft(mono * np.hanning(len(mono)))) ** 2
    freqs = np.fft.rfftfreq(len(mono), 1 / rate)
    band = lambda lo, hi: spectrum[(freqs >= lo) & (freqs < hi)].sum()
    rms = lambda x: float(np.mean(x ** 2))
    return {
        "rmsDb": round(db(rms(mono)), 1),
        "peakDb": round(db(float(np.max(np.abs(data))) ** 2), 1),
        "leftDb": round(db(rms(left)), 1), "rightDb": round(db(rms(right)), 1),
        "ildDb": round(db(rms(left)) - db(rms(right)), 1),
        "hfTiltDb": round(db(band(2500, 8000)) - db(band(150, 900)), 1),
        "centroidHz": round(float((spectrum * freqs).sum() / max(spectrum.sum(), 1e-12))),
    }

out = Path(sys.argv[1])
manifest = json.loads((out / "manifest.json").read_text())
for key in ("recordings", "events", "speech", "mix"):
    for row in manifest.get(key, []):
        if row.get("file"):
            row["m"] = measure(row["file"])
(out / "measure.json").write_text(json.dumps(manifest, indent=1))
