#!/usr/bin/env python3
"""Procedurally synthesises the character hit / fall / recovery sample banks.

Every sample is original, generated from scratch with numpy + ffmpeg (no
third-party recordings), so the whole set is CC0. The result is a mono 48 kHz
Vorbis OGG (64 kbps) per file under public/assets/audio/sfx/character/.

Runs deterministically (fixed seeds) so a re-run reproduces the exact files.

  python3 tools/audio/synthesize-character-hits.py
"""
import subprocess, wave
from pathlib import Path
import numpy as np

SR = 48000
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/assets/audio/sfx/character"
TMP = ROOT / "tools/audio/.tmp-char"
OUT.mkdir(parents=True, exist_ok=True)
TMP.mkdir(parents=True, exist_ok=True)


def rng_for(seed):
    return np.random.default_rng(seed)


def seconds(n):
    return int(round(n * SR))


# --- DSP helpers -----------------------------------------------------------
def one_pole_lowpass(x, alpha):
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc += alpha * (x[i] - acc)
        y[i] = acc
    return y


def one_pole_highpass(x, alpha):
    return x - one_pole_lowpass(x, alpha)


def bandpass_noise(rng, n, lo, hi):
    """White noise band-limited to [lo, hi] Hz via an FFT brick-wall."""
    spec = np.fft.rfft(rng.standard_normal(n))
    freqs = np.fft.rfftfreq(n, 1 / SR)
    spec[(freqs < lo) | (freqs > hi)] = 0.0
    out = np.fft.irfft(spec, n)
    return out


def env_exp(n, decay):
    """Exponential decay envelope, normalised to peak 1."""
    t = np.arange(n) / SR
    e = np.exp(-t / decay)
    return e / e.max()


def attack(n, ms=3.0):
    """Raised-cosine attack ramp (samples), returns a multiplier array."""
    k = max(1, seconds(ms / 1000.0))
    k = min(k, n)
    ramp = 0.5 - 0.5 * np.cos(np.pi * np.arange(k) / k)
    out = np.ones(n)
    out[:k] = ramp
    return out


def noise_burst(rng, dur, lo, hi, decay, gain, attack_ms=3.0):
    n = seconds(dur)
    x = bandpass_noise(rng, n, lo, hi)
    x = x * env_exp(n, decay) * attack(n, attack_ms)
    return x * gain


def thump(dur, f0, f1, decay, gain, attack_ms=2.0):
    """Damped sinusoid with a downward pitch chirp (f0 -> f1)."""
    n = seconds(dur)
    t = np.arange(n) / SR
    freq = np.linspace(f0, f1, n)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    x = np.sin(phase)
    x = x * env_exp(n, decay) * attack(n, attack_ms)
    return x * gain


def grunt(rng, dur, pitch, formants, gain, breath=0.35):
    """Voiced effort grunt: harmonic stack shaped by formant gaussians + breath noise."""
    n = seconds(dur)
    t = np.arange(n) / SR
    # slight pitch fall and vibrato for effort
    freq = pitch * (1.0 - 0.06 * (t / (dur + 1e-6))) * (1.0 + 0.02 * np.sin(2 * np.pi * 6.0 * t))
    phase = 2 * np.pi * np.cumsum(freq) / SR
    out = np.zeros(n)
    for h in range(1, 22):
        hz = h * pitch
        formant = sum(amp * np.exp(-(((hz - f) / 260.0) ** 2) / 2.0)
                      for f, amp in formants)
        out += np.sin(phase * h) * formant / h
    # guttural envelope
    env = np.sin(np.pi * np.minimum(1.0, t / (dur * 0.25))) ** 2 * \
          np.exp(-t / (dur * 0.75))
    out = out * env
    # breathy noise layer
    noise = bandpass_noise(rng, n, 500, 2800) * env_exp(n, dur * 0.6)
    out = out + noise * breath
    out = out * attack(n, 6.0)
    return out * gain


def breath(rng, dur, lo, hi, gain):
    """Short exhale: filtered noise with a slower attack."""
    n = seconds(dur)
    x = bandpass_noise(rng, n, lo, hi)
    x = one_pole_lowpass(x, 0.04)
    env = np.sin(np.pi * np.minimum(1.0, np.arange(n) / (n * 0.35))) ** 2 * \
          np.exp(-np.arange(n) / (n * 0.55))
    x = x * env
    return x * gain


# --- normalisation / encoding ---------------------------------------------
def measure(x):
    rms = float(np.sqrt(np.mean(x * x)) or 1e-9)
    peak = float(np.max(np.abs(x)) or 1e-9)
    return rms, peak


def normalise_peak(x, target_peak):
    """Scale so the peak lands on `target_peak` (a fixed, consistent ceiling).

    Peak normalisation keeps the three tier levels monotone and identical across
    variations regardless of a sample's crest factor, and the ~ -2 dBFS ceiling
    leaves headroom for the lossy Vorbis overshoot on decode."""
    rms, peak = measure(x)
    if peak <= 0:
        return x
    return x * (target_peak / peak)


def db(v):
    return 20.0 * np.log10(v)


def release(x, ms=25.0):
    """Raised-cosine fade over the last `ms`. The torso thud's duration is only
    ~2.4x its thump decay, so without this every torso sample stopped dead
    ~20 dB under its peak (an audible click on the most common hit; QA run 2)."""
    k = min(len(x), max(1, seconds(ms / 1000.0)))
    out = x.copy()
    out[-k:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(k) / k)
    return out


def render(name, x, target_peak):
    x = normalise_peak(release(x), target_peak)
    rms, peak = measure(x)
    wav = TMP / f"{name}.wav"
    ogg = OUT / f"{name}.ogg"
    with wave.open(str(wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav),
                    "-c:a", "libvorbis", "-b:a", "64k", "-ar", "48000", "-ac", "1",
                    str(ogg)], check=True)
    wav.unlink()
    return {"file": f"character/{name}.ogg", "durationS": round(len(x) / SR, 3),
            "rmsDb": round(db(rms), 6), "peakDb": round(db(peak), 1)}


# --- recipes ---------------------------------------------------------------
def flesh_slap(rng, dur, decay, thump_f, thump_decay, level, bright):
    """A slap: band-limited noise crack + a soft low body thump."""
    n = seconds(dur)
    x = np.zeros(n)
    x += noise_burst(rng, dur, 700, bright, decay * 0.6, level, 2.0)
    x += noise_burst(rng, dur, 2000, bright * 1.4, decay * 0.35, level * 0.35, 1.0)
    x += thump(dur, thump_f, thump_f * 0.72, thump_decay, level * 0.5)
    return x


def head_hit(rng, dur, decay, level, ring=False):
    n = seconds(dur)
    x = np.zeros(n)
    x += noise_burst(rng, dur, 1200, 8000, decay * 0.5, level, 1.5)
    x += noise_burst(rng, dur, 4000, 9500, decay * 0.3, level * 0.4, 1.0)
    x += thump(dur, 165, 130, decay * 1.2, level * 0.42)
    if ring:
        # short resonant "crack" ring on hard head hits
        n2 = seconds(min(0.16, dur))
        t = np.arange(n2) / SR
        x[:n2] += np.sin(2 * np.pi * 2650 * t) * env_exp(n2, 0.05) * level * 0.22
    return x


def torso_thud(rng, dur, decay, thump_f, level):
    n = seconds(dur)
    x = np.zeros(n)
    x += noise_burst(rng, dur, 160, 1100, decay, level * 0.8, 4.0)
    x += thump(dur, thump_f, thump_f * 0.6, decay * 1.3, level * 0.95)
    return x


def fall(rng, dur, level):
    n = seconds(dur)
    x = np.zeros(n)
    x += thump(dur, 78, 52, 0.11, level * 1.0)
    x += thump(dur, 130, 92, 0.07, level * 0.5)
    x += noise_burst(rng, dur, 300, 2200, 0.09, level * 0.5, 3.0)  # grass/fabric
    x += noise_burst(rng, dur, 500, 1600, 0.05, level * 0.3, 1.5)  # initial slap
    return x


# Parameter tables. Each entry: (name, x, target_peak). The peak is a linear
# amplitude; the tier levels are monotone (light -6, medium -4, hard -2 dBFS)
# and the runtime gain curve adds the perceptual severity scaling on top.
def peak_amp(dbfs):
    return 10.0 ** (dbfs / 20.0)


TIER_PEAK = {"light": peak_amp(-6.0), "medium": peak_amp(-4.0), "hard": peak_amp(-2.0)}

ENTRIES = []

# head / torso / arm / leg × light / medium / hard  (3 variations each)
for region, recipe_fn in (("head", head_hit), ("torso", torso_thud),
                          ("arm", flesh_slap), ("leg", flesh_slap)):
    for tier in ("light", "medium", "hard"):
        for variant in (1, 2, 3):
            seed = 1000 + (("head", "torso", "arm", "leg").index(region) * 100 +
                           ("light", "medium", "hard").index(tier) * 10 + variant)
            rng = rng_for(seed)
            if region == "head":
                dur = {"light": 0.12, "medium": 0.16, "hard": 0.20}[tier]
                decay = {"light": 0.028, "medium": 0.040, "hard": 0.055}[tier]
                x = head_hit(rng, dur, decay, 0.8 + 0.1 * variant, ring=(tier == "hard"))
            elif region == "torso":
                dur = {"light": 0.14, "medium": 0.18, "hard": 0.22}[tier]
                decay = {"light": 0.05, "medium": 0.07, "hard": 0.09}[tier]
                thump_f = {"light": 118, "medium": 104, "hard": 90}[tier]
                x = torso_thud(rng, dur, decay, thump_f, 0.8 + 0.1 * variant)
            else:  # arm / leg — flesh slap
                dur = {"light": 0.11, "medium": 0.14, "hard": 0.17}[tier]
                decay = {"light": 0.024, "medium": 0.034, "hard": 0.046}[tier]
                bright = 6200 if region == "arm" else 5400
                thump_f = 150 if region == "arm" else 130
                x = flesh_slap(rng, dur, decay, thump_f, decay * 1.8, 0.8 + 0.1 * variant, bright)
            ENTRIES.append((f"{region}-{tier}-{variant:02d}", x, TIER_PEAK[tier]))

# fall (3 variations)
for variant in (1, 2, 3):
    rng = rng_for(2000 + variant)
    x = fall(rng, 0.34 + 0.02 * variant, 0.85 + 0.08 * variant)
    ENTRIES.append((f"fall-{variant:02d}", x, peak_amp(-2.0)))

# recovery (3 variations: two grunts + one breath)
for variant in (1, 2):
    rng = rng_for(3000 + variant)
    x = grunt(rng, 0.28 + 0.03 * variant, 118 + 8 * variant,
              [(430, 1.0), (980, 0.55), (1500, 0.3)], 0.85 + 0.08 * variant)
    ENTRIES.append((f"recovery-{variant:02d}", x, peak_amp(-5.0)))
rng = rng_for(3003)
x = breath(rng, 0.34, 250, 1400, 0.9)
ENTRIES.append(("recovery-03", x, peak_amp(-6.0)))


if __name__ == "__main__":
    print("name\tdurationS\trmsDb\tpeakDb")
    results = {}
    for name, x, target in ENTRIES:
        r = render(name, x, target)
        results[name] = r
        print(f"{name}\t{r['durationS']}\t{r['rmsDb']}\t{r['peakDb']}")
    print(f"\nwrote {len(ENTRIES)} files to {OUT}")
    import shutil
    shutil.rmtree(TMP, ignore_errors=True)
