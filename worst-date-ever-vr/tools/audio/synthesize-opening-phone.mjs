#!/usr/bin/env node
/**
 * Procedural phone sounds for the opening cinematic (original, CC0 — generated
 * here, no third-party samples):
 *
 *   ring-first.ogg   short, gentle chime phrase (first ring, plays once)
 *   ring-second.ogg  insistent alarm/call pattern, seamless loop (second ring)
 *   buzz-soft.ogg    vibration motor rattling on wood, one first-ring burst
 *   buzz-strong.ogg  harder rattle, one second-ring burst
 *   tap.ogg          COMEÇAR press feedback
 *
 * Burst lengths match VIBRATION_PROFILES in src/cinematic/phone-vibration.js.
 *
 *   node tools/audio/synthesize-opening-phone.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { VIBRATION_PROFILES } from '../../src/cinematic/phone-vibration.js';

const SR = 48000;
const root = fileURLToPath(new URL('../..', import.meta.url));
const OUT = path.join(root, 'public/assets/audio/opening');
const TMP = path.join(root, 'tools/audio/.tmp-opening');
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const n = seconds => Math.round(seconds * SR);
const TAU = Math.PI * 2;

/** FM bell / marimba-like voice. */
function bell(out, start, freq, duration, gain, { ratio = 3.5, index = 2.2, decay = 4.5 } = {}) {
  const s0 = n(start), len = n(duration);
  for (let i = 0; i < len && s0 + i < out.length; i++) {
    const t = i / SR;
    const env = Math.min(1, t / .004) * Math.exp(-t * decay);
    const mod = Math.sin(TAU * freq * ratio * t) * index * Math.exp(-t * decay * 1.6);
    out[s0 + i] += gain * env * (Math.sin(TAU * freq * t + mod) + .18 * Math.sin(TAU * freq * 2.01 * t));
  }
}

/** Bright, slightly square beep (alarm voice), with soft edges. */
function beep(out, start, freq, duration, gain) {
  const s0 = n(start), len = n(duration);
  for (let i = 0; i < len && s0 + i < out.length; i++) {
    const t = i / SR;
    const edge = Math.min(1, t / .006, (duration - t) / .012);
    const tone = Math.sin(TAU * freq * t) + .32 * Math.sin(TAU * freq * 3 * t) / 3 * 3 * .33 + .2 * Math.sin(TAU * freq * 2 * t);
    out[s0 + i] += gain * Math.max(0, edge) * tone;
  }
}

/** Phone motor buzz rattling on a wooden top: motor partials + resonant clatter. */
function buzz(out, duration, gain, seed, { motor = 165, rattle = .55 } = {}) {
  const rng = mulberry32(seed);
  const len = n(duration);
  // Two resonators for the tabletop (wood body) excited by the rattle.
  const res = [[230, .985], [470, .975], [1150, .955]].map(([f, r]) => ({ c: 2 * r * Math.cos(TAU * f / SR), r2: r * r, y1: 0, y2: 0 }));
  let wobble = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const env = Math.min(1, t / .035, (duration - t) / .05);
    wobble += (rng() - .5) * .002;
    wobble *= .999;
    const f = motor * (1 + wobble);
    const phase = TAU * f * t;
    const motorTone = Math.sin(phase) * .5 + Math.sin(2 * phase) * .28 + Math.sin(3 * phase + .4) * .14;
    // Contact clatter: short impulses once per motor cycle, jittered.
    const cycle = (t * f) % 1;
    const impulse = cycle < .06 && rng() < .9 ? (rng() * 2 - 1) * rattle : 0;
    let wood = 0;
    for (const k of res) {
      const y = impulse + k.c * k.y1 - k.r2 * k.y2;
      k.y2 = k.y1; k.y1 = y;
      wood += y;
    }
    out[i] += gain * Math.max(0, env) * (motorTone * .35 + wood * .06);
  }
}

function normalize(buffer, peak = .89) {
  let max = 0;
  for (const v of buffer) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < buffer.length; i++) buffer[i] *= peak / max;
  return buffer;
}

function writeOgg(name, buffer, { quality = 5 } = {}) {
  const wav = path.join(TMP, name + '.wav');
  const data = Buffer.alloc(44 + buffer.length * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + buffer.length * 2, 4); data.write('WAVE', 8);
  data.write('fmt ', 12); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(SR, 24); data.writeUInt32LE(SR * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(buffer.length * 2, 40);
  for (let i = 0; i < buffer.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buffer[i])) * 32767), 44 + i * 2);
  writeFileSync(wav, data);
  const out = path.join(OUT, name + '.ogg');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libvorbis', '-q:a', String(quality), out]);
  console.log('wrote', path.relative(root, out), (buffer.length / SR).toFixed(2) + ' s');
}

// First ring: a gentle rising phrase, played twice, ~2.8 s.
{
  const out = new Float32Array(n(2.9));
  const phrase = [[0, 1046.5], [.16, 1318.5], [.32, 1568], [.48, 1318.5]];
  for (const repeat of [0, 1.35]) for (const [at, f] of phrase) bell(out, repeat + at, f, 1.1, repeat ? .8 : 1);
  writeOgg('ring-first', normalize(out, .7));
}

// Second ring: insistent, 2 bursts per loop matching the strong vibration.
{
  const { on, off } = VIBRATION_PROFILES.strong;
  const period = on + off;
  const out = new Float32Array(n(period * 2));
  for (let b = 0; b < 2; b++) {
    const base = b * period;
    // Rapid trill pairs, rising on the second burst: reads as "can't ignore it".
    const notes = b === 0 ? [1568, 1975.5] : [1760, 2217.5];
    for (let k = 0; k < 8; k++) {
      const at = base + k * (on / 8);
      if (at + .1 > base + on) break;
      beep(out, at, notes[k % 2], on / 8 - .018, .9);
    }
  }
  // Soft low bell under it so it is not thin on the Quest speakers.
  for (let b = 0; b < 2; b++) bell(out, b * period, 784, .9, .35, { decay: 3.5 });
  writeOgg('ring-second', normalize(out, .78));
}

{
  const soft = new Float32Array(n(VIBRATION_PROFILES.soft.on));
  buzz(soft, VIBRATION_PROFILES.soft.on, 1, 11, { motor: 158, rattle: .38 });
  writeOgg('buzz-soft', normalize(soft, .5));
  const strong = new Float32Array(n(VIBRATION_PROFILES.strong.on));
  buzz(strong, VIBRATION_PROFILES.strong.on, 1, 29, { motor: 172, rattle: .8 });
  writeOgg('buzz-strong', normalize(strong, .72));
}

// Press: a short soft click + small two-note confirmation.
{
  const out = new Float32Array(n(.42));
  const rng = mulberry32(5);
  for (let i = 0; i < n(.012); i++) out[i] += (rng() * 2 - 1) * Math.exp(-i / n(.002)) * .6;
  bell(out, .01, 1318.5, .3, .7, { decay: 14, index: 1.2 });
  bell(out, .085, 1975.5, .33, .6, { decay: 12, index: 1.1 });
  writeOgg('tap', normalize(out, .6));
}

rmSync(TMP, { recursive: true, force: true });
