#!/usr/bin/env node
/**
 * Procedural bird and street one-shots for the opening flight (original, CC0 —
 * generated here, no third-party samples). The city beds themselves reuse the
 * game's CC0 field recordings (sfx/ambience/street-traffic-01, wind-leaves-01).
 *
 *   wing-flap.ogg       one downstroke + feather flutter (one Fly_Flap beat)
 *   chirp-a.ogg         short sabiá-like whistled phrase
 *   chirp-b.ogg         two-note call
 *   foot-tap.ogg        tiny claws on painted concrete
 *   feather-rustle.ogg  wings folding / settling
 *   car-pass.ogg        a car passing below (tyre noise + engine hum, swept)
 *
 *   node tools/audio/synthesize-opening-city.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SR = 48000;
const root = fileURLToPath(new URL('../..', import.meta.url));
const OUT = path.join(root, 'public/assets/audio/opening');
const TMP = path.join(root, 'tools/audio/.tmp-opening-city');
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });
const TAU = Math.PI * 2;
const n = seconds => Math.round(seconds * SR);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One-pole low/high pass helpers over a whole buffer. */
function lowpass(buffer, cutoff) {
  const a = Math.exp(-TAU * cutoff / SR);
  let y = 0;
  for (let i = 0; i < buffer.length; i++) { y = (1 - a) * buffer[i] + a * y; buffer[i] = y; }
  return buffer;
}
function highpass(buffer, cutoff) {
  const a = Math.exp(-TAU * cutoff / SR);
  let y = 0, x0 = 0;
  for (let i = 0; i < buffer.length; i++) { const x = buffer[i]; y = a * (y + x - x0); x0 = x; buffer[i] = y; }
  return buffer;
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

// Wing flap: a soft "whump" (band-limited noise burst with a low thump) and a
// short papery flutter of the primaries.
{
  const rand = mulberry32(11);
  const out = new Float32Array(n(.36));
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const whump = Math.exp(-((t - .05) ** 2) / (2 * .022 ** 2));
    const flutter = t > .05 ? Math.exp(-(t - .05) * 18) * (.6 + .4 * Math.sin(TAU * 38 * t)) : 0;
    out[i] = (rand() * 2 - 1) * (whump * .9 + flutter * .45) + Math.sin(TAU * 70 * t) * whump * .35;
  }
  highpass(lowpass(out, 2600), 120);
  writeOgg('wing-flap', normalize(out, .8));
}

/** Whistled glide (sabiá timbre: pure tone with a little breath and vibrato). */
function whistle(out, start, f0, f1, duration, gain, rand) {
  const s0 = n(start), len = n(duration);
  let phase = 0;
  for (let i = 0; i < len && s0 + i < out.length; i++) {
    const t = i / SR, u = t / duration;
    const f = f0 + (f1 - f0) * (u * u * (3 - 2 * u)) + Math.sin(TAU * 21 * t) * f0 * .012;
    phase += TAU * f / SR;
    const env = Math.min(1, t / .012) * Math.min(1, (duration - t) / .03) ** 1.5;
    out[s0 + i] += gain * env * (Math.sin(phase) + .12 * Math.sin(2 * phase) + (rand() - .5) * .05);
  }
}
{
  const rand = mulberry32(21);
  const out = new Float32Array(n(1.25));
  whistle(out, 0, 2350, 2800, .16, .8, rand);
  whistle(out, .2, 2900, 2500, .14, .75, rand);
  whistle(out, .4, 2200, 3100, .22, .9, rand);
  whistle(out, .72, 3300, 2700, .12, .6, rand);
  whistle(out, .9, 2600, 2650, .2, .7, rand);
  writeOgg('chirp-a', normalize(highpass(out, 900), .75));
}
{
  const rand = mulberry32(22);
  const out = new Float32Array(n(.6));
  whistle(out, 0, 3100, 3600, .1, .8, rand);
  whistle(out, .18, 3500, 2600, .26, .85, rand);
  writeOgg('chirp-b', normalize(highpass(out, 900), .7));
}

// Foot contact: two tiny claw ticks and a soft body settle.
{
  const rand = mulberry32(31);
  const out = new Float32Array(n(.25));
  for (const [at, g] of [[0, 1], [.035, .7]]) {
    const s0 = n(at);
    for (let i = 0; i < n(.02); i++) out[s0 + i] += g * (rand() * 2 - 1) * Math.exp(-i / SR * 380);
  }
  for (let i = n(.04); i < out.length; i++) out[i] += (rand() * 2 - 1) * .12 * Math.exp(-(i / SR - .04) * 30);
  writeOgg('foot-tap', normalize(highpass(out, 1500), .6));
}

// Feathers folding: a few overlapping soft noise swishes.
{
  const rand = mulberry32(41);
  const out = new Float32Array(n(.7));
  for (const [at, len, g] of [[0, .22, .8], [.14, .2, .6], [.32, .3, .5]]) {
    const s0 = n(at);
    for (let i = 0; i < n(len); i++) {
      const u = i / n(len);
      out[s0 + i] += g * (rand() * 2 - 1) * Math.sin(Math.PI * u) ** 2;
    }
  }
  writeOgg('feather-rustle', normalize(highpass(lowpass(out, 5200), 600), .55));
}

// Car passing: tyre roar + engine hum, amplitude swell and a slight pitch drop.
{
  const rand = mulberry32(51);
  const out = new Float32Array(n(2.6));
  let phase = 0, lp = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, u = t / 2.6;
    const swell = Math.exp(-((u - .45) ** 2) / (2 * .16 ** 2));
    const cutoff = 600 + 2600 * swell;
    const a = Math.exp(-TAU * cutoff / SR);
    lp = (1 - a) * (rand() * 2 - 1) + a * lp;
    const f = 92 - 18 * Math.tanh((u - .45) * 6);
    phase += TAU * f / SR;
    out[i] = swell * (lp * 1.6 + .25 * Math.sin(phase) + .1 * Math.sin(2 * phase));
  }
  writeOgg('car-pass', normalize(highpass(out, 50), .8));
}

rmSync(TMP, { recursive: true, force: true });
