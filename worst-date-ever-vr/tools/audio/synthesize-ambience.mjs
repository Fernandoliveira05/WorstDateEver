#!/usr/bin/env node
/**
 * Procedural ambience-bed generator for the venue rooms (bar / bistro / sushi).
 *
 * The three venues previously shipped zero audible room beds (every ambience
 * entry was `todo` / volume 0). Rather than depend on a network download, these
 * beds are synthesised offline: filtered noise, enveloped transients and a
 * Karplus-Strong pluck, rendered to mono 48 kHz OGG Vorbis (64 kbps) with
 * ffmpeg, exactly like the rest of the recorded library.
 *
 * Each bed is authored to sit *under* the date's voice: loops are normalised to
 * a low RMS and the runtime fades them through the catalog's ducking bus.
 *
 *   node tools/audio/synthesize-ambience.mjs
 *
 * Output: public/assets/audio/sfx/ambience/*.ogg plus a summary line per file
 * (duration / RMS / peak) used to fill the `samples.files` metadata in
 * content/shared/audio-design.json. These files are CC0 / public domain — they
 * are generated from first principles and carry no external recording.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SR = 48000;
const root = fileURLToPath(new URL('../..', import.meta.url));
const OUT = path.join(root, 'public/assets/audio/sfx/ambience');
const TMP = path.join(root, 'tools/audio/.tmp');
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });

// --- deterministic PRNG -----------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- helpers ----------------------------------------------------------------
const seconds = n => Math.floor(n * SR);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** One-pole low-pass, applied in place (state carried through the array). */
function lowpass(buf, alpha) {
  let y = 0;
  for (let i = 0; i < buf.length; i++) y = buf[i] = y + alpha * (buf[i] - y);
  return buf;
}

/** One-pole high-pass: x - lowpass(x). */
function highpass(buf, alpha) {
  let y = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    y = y + alpha * (x - y);
    buf[i] = x - y;
  }
  return buf;
}

/** Approximate pink-ish noise by averaging three one-pole low-passed whites. */
function pink(rng, length) {
  const out = new Float32Array(length);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < length; i++) {
    const w = rng() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.0990460;
    b1 = 0.96300 * b1 + w * 0.2965164;
    b2 = 0.57000 * b2 + w * 1.0526913;
    out[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
  }
  return out;
}

/** Sum an exponentially-decaying transient (a "clink"/"tick"/"thock") into buf. */
function transient(buf, rng, at, { freq = 3000, decay = 0.04, level = 1, wave = 'sine' } = {}) {
  const start = Math.max(0, Math.floor(at));
  const n = Math.min(buf.length, start + Math.floor(decay * SR));
  const twoPi = Math.PI * 2;
  for (let i = start; i < n; i++) {
    const t = (i - start) / SR;
    const env = Math.exp(-t / decay);
    const phase = twoPi * freq * t;
    const partial = wave === 'noise'
      ? (rng() * 2 - 1)
      : Math.sin(phase) + 0.4 * Math.sin(phase * 2.01);
    buf[i] += partial * env * level;
  }
}

/** Karplus-Strong pluck (used for the koto bed). */
function pluck(buf, rng, at, freq, durationS, decay, level) {
  const N = Math.max(3, Math.floor(SR / freq));
  const line = new Float32Array(N);
  for (let i = 0; i < N; i++) line[i] = rng() * 2 - 1;
  let idx = 0;
  const len = Math.min(buf.length, Math.floor(at) + Math.floor(durationS * SR));
  for (let n = Math.floor(at); n < len; n++) {
    const out = line[idx];
    line[idx] = (line[idx] + line[(idx + 1) % N]) * 0.5 * decay;
    buf[n] += out * level;
    idx = (idx + 1) % N;
  }
}

// --- individual beds --------------------------------------------------------

/** Outdoor crowd murmur with slow movement and occasional laughs (bar). */
function barCrowd(rng, length) {
  const buf = pink(rng, length);
  lowpass(buf, 0.02);                    // body ~ up to ~600 Hz
  // Slow "many voices" movement: two unrelated LFOs.
  for (let i = 0; i < length; i++) {
    const t = i / SR;
    const lfo = 0.6 + 0.4 * Math.sin(t * 0.37 + 1.3) * Math.sin(t * 0.11 + 0.7);
    buf[i] *= lfo;
  }
  // Occasional laughs: a short formant-ish burst of band-limited noise.
  for (let at = 2; at < length / SR - 1; ) {
    const burst = pink(rng, seconds(0.35));
    lowpass(burst, 0.06);
    highpass(burst, 0.02);
    for (let i = 0; i < burst.length; i++) {
      const t = i / SR;
      const env = Math.sin(Math.PI * Math.min(1, t / 0.35)) ** 2;
      burst[i] *= env * (0.5 + 0.5 * Math.sin(t * 45));
    }
    const start = seconds(at);
    for (let i = 0; i < burst.length && start + i < length; i++) buf[start + i] += burst[i] * 0.9;
    at += 3 + rng() * 6;
  }
  return buf;
}

/** Clinking bottles/glasses at the counter (bar). */
function barClinks(rng, length) {
  const buf = new Float32Array(length);
  for (let at = 0.4; at < length / SR; ) {
    const n = 1 + Math.floor(rng() * 3); // sometimes a small cluster
    for (let k = 0; k < n; k++) {
      const freq = 2200 + rng() * 4200;
      transient(buf, rng, seconds(at), { freq, decay: 0.05 + rng() * 0.06, level: 0.5 + rng() * 0.4 });
      at += 0.03 + rng() * 0.05;
    }
    at += 0.7 + rng() * 2.4;
  }
  return buf;
}

/** Distant pagode/radio: muffled two-chord loop with a soft shaker (bar). */
function barRadio(rng, length) {
  const buf = new Float32Array(length);
  const midi = n => 440 * 2 ** ((n - 69) / 12);
  const chords = [[57, 60, 64, 67], [53, 57, 60, 64]]; // Am7 -> F
  const bar = seconds(4.0);
  let chord = 0;
  for (let barStart = 0; barStart < length; barStart += bar) {
    const notes = chords[chord % chords.length];
    chord++;
    for (const note of notes) {
      const start = barStart;
      const dur = bar;
      const freq = midi(note);
      for (let i = start; i < Math.min(length, start + dur); i++) {
        const t = (i - start) / SR;
        const env = Math.min(1, t / 0.3) * Math.min(1, (dur / SR - t) / 0.5);
        buf[i] += (Math.sin(2 * Math.PI * freq * t) * 0.5 + Math.sin(2 * Math.PI * freq * 2 * t) * 0.12) * env * 0.05;
      }
    }
    // soft shaker ticks on the off-beat
    for (let b = 0; b < 8; b++) {
      const at = barStart + Math.floor(bar / 8) * b + Math.floor(bar / 16);
      transient(buf, rng, at, { freq: 6000, decay: 0.008, level: 0.18 });
    }
  }
  lowpass(buf, 0.008); // muffled, as if through a wall
  return buf;
}

/** Indoor restaurant murmur (bistro). */
function bistroMurmur(rng, length) {
  const buf = pink(rng, length);
  lowpass(buf, 0.012); // darker and more enclosed than the street bar
  for (let i = 0; i < length; i++) {
    const t = i / SR;
    buf[i] *= 0.65 + 0.35 * Math.sin(t * 0.29 + 0.4) * Math.sin(t * 0.09 + 2.1);
  }
  for (let at = 4; at < length / SR - 0.5; ) {
    const burst = pink(rng, seconds(0.25));
    lowpass(burst, 0.05);
    for (let i = 0; i < burst.length; i++) burst[i] *= Math.sin(Math.PI * Math.min(1, i / burst.length)) ** 2;
    const start = seconds(at);
    for (let i = 0; i < burst.length && start + i < length; i++) buf[start + i] += burst[i] * 0.6;
    at += 4 + rng() * 7;
  }
  return buf;
}

/** Cutlery on plates and kitchen clatter (bistro). */
function bistroCutlery(rng, length) {
  const buf = new Float32Array(length);
  for (let at = 0.6; at < length / SR; ) {
    const cluster = rng() < 0.35 ? 3 + Math.floor(rng() * 4) : 1;
    for (let k = 0; k < cluster; k++) {
      const freq = 2600 + rng() * 4800;
      const metallic = rng() < 0.4;
      transient(buf, rng, seconds(at), { freq, decay: 0.025 + rng() * 0.05, level: 0.35 + rng() * 0.3 });
      if (metallic) transient(buf, rng, seconds(at) + 20, { freq: freq * 1.4, decay: 0.02, level: 0.2 });
      at += 0.04 + rng() * 0.07;
    }
    at += 0.9 + rng() * 3.2;
  }
  return buf;
}

/** Quiet room tone + a breath of murmur (sushi). */
function sushiRoom(rng, length) {
  const buf = pink(rng, length);
  lowpass(buf, 0.006); // almost a pure room tone
  for (let i = 0; i < length; i++) buf[i] *= 0.8 + 0.2 * Math.sin(i / SR * 0.13);
  return buf;
}

/** Knife tapping the board behind the counter (sushi). */
function sushiKnife(rng, length) {
  const buf = new Float32Array(length);
  let at = 0.5;
  while (at < length / SR - 0.1) {
    const double = rng() < 0.3;
    // Low "thock" body plus a fast attack click and a bright tap.
    transient(buf, rng, seconds(at), { freq: 170 + rng() * 120, decay: 0.045, level: 0.8 });
    transient(buf, rng, seconds(at), { freq: 900 + rng() * 700, decay: 0.015, level: 0.3 });
    transient(buf, rng, seconds(at), { freq: 2600, decay: 0.008, level: 0.16, wave: 'noise' });
    if (double) transient(buf, rng, seconds(at) + 90, { freq: 170 + rng() * 120, decay: 0.045, level: 0.7 });
    at += 0.55 + rng() * 0.75;
  }
  return buf;
}

/** Soft koto / shamisen-ish plucked pentatonic melody (sushi). */
function sushiKoto(rng, length) {
  const buf = new Float32Array(length);
  const scale = [0, 3, 5, 7, 10]; // minor pentatonic
  const root = 62; // D4
  let at = 0.4;
  while (at < length / SR - 2) {
    const deg = scale[Math.floor(rng() * scale.length)];
    const octave = rng() < 0.3 ? 12 : 0;
    const freq = 440 * 2 ** ((root + deg + octave - 69) / 12);
    pluck(buf, rng, seconds(at), freq, 1.8, 0.9965, 0.5 + rng() * 0.3);
    at += 0.7 + rng() * 1.4;
  }
  lowpass(buf, 0.02); // soft, distant
  return buf;
}

/** Ceiling fan: low motor hum with a slow blade wobble (bistro). */
function bistroFan(rng, length) {
  const buf = pink(rng, length);
  lowpass(buf, 0.004); // air roar around the blades
  for (let i = 0; i < length; i++) {
    const t = i / SR;
    const wobble = 0.82 + 0.18 * Math.sin(2 * Math.PI * 0.7 * t);
    buf[i] = buf[i] * 0.22 + wobble * (
      0.055 * Math.sin(2 * Math.PI * 58 * t) +
      0.024 * Math.sin(2 * Math.PI * 116 * t) +
      0.009 * Math.sin(2 * Math.PI * 174 * t)
    );
  }
  return buf;
}

/** Kitchen: distant clatter and pot clanks. */
function bistroKitchen(rng, length) {
  const buf = new Float32Array(length);
  for (let at = 0.7; at < length / SR - 0.2; ) {
    if (rng() < 0.62) {
      transient(buf, rng, seconds(at), { freq: 120 + rng() * 90, decay: 0.07, level: 0.45 });
      transient(buf, rng, seconds(at) + 40, { freq: 1700 + rng() * 1400, decay: 0.03, level: 0.24 });
    }
    at += 1.3 + rng() * 3.4;
  }
  lowpass(buf, 0.05);
  return buf;
}

/** Spring door: low thumps with short creaks at the pass-through. */
function bistroKitchenDoor(rng, length) {
  const buf = new Float32Array(length);
  for (const at of [5.4, 15.8]) {
    transient(buf, rng, seconds(at), { freq: 78, decay: 0.16, level: 0.75 });
    transient(buf, rng, seconds(at) + 120, { freq: 320, decay: 0.09, level: 0.22, wave: 'noise' });
  }
  lowpass(buf, 0.05); // heard through the wall
  return buf;
}

/** Nonverbal, vowel-like syllables for background diner and waiter cues. */
function npcMurmur(rng, length) {
  const buf = new Float32Array(length);
  const vowels = [[350, 1900], [500, 1150], [730, 1380], [450, 850]];
  let start = 0;
  for (const [first, second] of vowels) {
    const duration = seconds(.18 + .16 * rng());
    const pitch = 105 + rng() * 65;
    let phase = 0;
    for (let i = 0; i < duration && start + i < length; i++) {
      const progress = i / duration;
      phase += 2 * Math.PI * pitch * (1 + .09 * Math.sin(progress * Math.PI)) / SR;
      const envelope = Math.sin(progress * Math.PI) ** 2;
      let sample = 0;
      for (let harmonic = 1; harmonic <= 16; harmonic++) {
        const hz = harmonic * pitch;
        const formants = Math.exp(-(((hz - first) / 155) ** 2) / 2) +
          .45 * Math.exp(-(((hz - second) / 220) ** 2) / 2);
        sample += Math.sin(phase * harmonic) * formants / harmonic;
      }
      buf[start + i] = sample * envelope;
    }
    start += duration + seconds(.04);
  }
  return buf;
}

/** Cash register: drawer thump, mechanical keys and a chime (bistro). */
function bistroRegister(rng, length) {
  const buf = new Float32Array(length);
  for (const at of [2.4, 11.6, 21.2]) {
    transient(buf, rng, seconds(at), { freq: 128, decay: 0.1, level: 0.8 });
    transient(buf, rng, seconds(at) + 70, { freq: 900 + rng() * 300, decay: 0.02, level: 0.2 });
    transient(buf, rng, seconds(at) + 160, { freq: 1680, decay: 0.26, level: 0.32 });
    transient(buf, rng, seconds(at) + 200, { freq: 2240, decay: 0.2, level: 0.16 });
  }
  lowpass(buf, 0.09);
  return buf;
}

/** Wall clock: alternating tick/tock once per second (bistro). */
function bistroClock(rng, length) {
  const buf = new Float32Array(length);
  for (let at = 0.3, n = 0; at < length / SR; at += 1, n++) {
    const freq = n % 2 === 0 ? 3100 : 2350;
    transient(buf, rng, seconds(at), { freq, decay: 0.012, level: 0.22 });
    transient(buf, rng, seconds(at), { freq: freq * 0.5, decay: 0.02, level: 0.08 });
  }
  lowpass(buf, 0.12);
  return buf;
}

// --- normalisation / encoding -------------------------------------------------

function measure(buf) {
  let sum = 0, peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    sum += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  const rms = Math.sqrt(sum / buf.length) || 1e-9;
  return { rms, peak };
}

/** Scale the buffer so its RMS hits the target (clamped to avoid clipping). */
function normalise(buf, targetRms) {
  const { rms, peak } = measure(buf);
  const scale = targetRms / rms;
  for (let i = 0; i < buf.length; i++) buf[i] = clamp(buf[i] * scale, -0.99, 0.99);
  return measure(buf);
}

function writeWav(file, samples) {
  const n = samples.length;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(clamp(samples[i], -1, 1) * 32767 | 0, 44 + i * 2);
  writeFileSync(file, b);
}

const toDb = v => 20 * Math.log10(v);

function render(name, gen, { rng, seconds: secs, rms }) {
  const length = seconds(secs);
  const buf = gen(rng, length);
  const { rms: rmsAfter, peak } = normalise(buf, rms);
  const wav = path.join(TMP, name + '.wav');
  const ogg = path.join(OUT, name + '.ogg');
  writeWav(wav, buf);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav,
    '-c:a', 'libvorbis', '-b:a', '64k', '-ar', '48000', '-ac', '1', ogg]);
  rmSync(wav, { force: true });
  return { file: `ambience/${name}.ogg`, durationS: secs, rmsDb: +toDb(rmsAfter).toFixed(3), peakDb: +toDb(peak).toFixed(3) };
}

const BEDS = [
  { name: 'bar-crowd-murmur-01', gen: barCrowd, seconds: 24, rms: 0.039, seed: 11 },
  { name: 'bar-clinks-01', gen: barClinks, seconds: 20, rms: 0.020, seed: 12 },
  { name: 'bar-radio-01', gen: barRadio, seconds: 20, rms: 0.040, seed: 13 },
  { name: 'bistro-murmur-01', gen: bistroMurmur, seconds: 24, rms: 0.039, seed: 21 },
  { name: 'bistro-cutlery-01', gen: bistroCutlery, seconds: 20, rms: 0.020, seed: 22 },
  { name: 'sushi-room-tone-01', gen: sushiRoom, seconds: 24, rms: 0.025, seed: 31 },
  { name: 'sushi-knife-board-01', gen: sushiKnife, seconds: 20, rms: 0.028, seed: 32 },
  { name: 'sushi-koto-01', gen: sushiKoto, seconds: 24, rms: 0.040, seed: 33 },
  // Point sources of the bistro room (fans, pass-through kitchen, register,
  // and wall clock). Low RMS keeps them under the voices.
  { name: 'bistro-fan-01', gen: bistroFan, seconds: 20, rms: 0.018, seed: 41 },
  { name: 'bistro-kitchen-01', gen: bistroKitchen, seconds: 20, rms: 0.014, seed: 42 },
  { name: 'bistro-kitchen-door-01', gen: bistroKitchenDoor, seconds: 20, rms: 0.014, seed: 43 },
  { name: 'bistro-register-01', gen: bistroRegister, seconds: 24, rms: 0.010, seed: 44 },
  { name: 'bistro-clock-01', gen: bistroClock, seconds: 20, rms: 0.008, seed: 45 },
  { name: 'diner-murmur-01', gen: npcMurmur, seconds: 1.5, rms: 0.038, seed: 46 },
  { name: 'waiter-murmur-01', gen: npcMurmur, seconds: 1.5, rms: 0.055, seed: 47 }
];

console.log('name\tdurationS\trmsDb\tpeakDb');
const requested = new Set(process.argv.slice(2));
const beds = requested.size ? BEDS.filter(bed => requested.has(bed.name)) : BEDS;
for (const bed of beds) {
  const result = render(bed.name, bed.gen, { rng: mulberry32(bed.seed), seconds: bed.seconds, rms: bed.rms });
  console.log([bed.name, result.durationS, result.rmsDb, result.peakDb].join('\t'));
}
rmSync(TMP, { recursive: true, force: true });
console.log('wrote', beds.length, 'beds to', OUT);
