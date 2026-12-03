import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FACE_PARAMS, FACE_PARAM_COUNT, neutralFace, blendFace, scaleFace, addFace, clampFace,
  isNeutralFace
} from '../src/face/face-params.mjs';
import { g2p, SHORT_PAUSE, LONG_PAUSE } from '../src/face/ptbr-g2p.mjs';
import { VISEMES, VISEME_GROUPS, visemeFor } from '../src/face/visemes.mjs';
import {
  createJaliTrack, emotionLayer, createBlinker, EMOTION_LAYERS
} from '../src/face/jali.mjs';

const phones = text => g2p(text).map(item => item.ph).join(' ');
const sampleAt = (track, time, options) => {
  const out = neutralFace();
  track.sample(time, out, options);
  return out;
};
const maxParam = (track, param, step = 0.002) => {
  const out = neutralFace();
  let best = 0;
  for (let t = 0; t <= track.duration + 0.2; t += step) {
    track.sample(t, out);
    if (out[param] > best) best = out[param];
  }
  return best;
};
const closeTo = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance,
  `${a} not within ${tolerance} of ${b}`);

function seededRandom(seed = 1234567) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test('face parameter contract is flat, normalised and neutral by default', () => {
  assert.equal(FACE_PARAMS.length, FACE_PARAM_COUNT);
  assert.deepEqual(FACE_PARAMS, [
    'jaw', 'lipOpen', 'lipWidth', 'lipRound', 'lipPress', 'lowerLipTuck',
    'upperLipRaise', 'tongueUp', 'smile', 'frown', 'sneer', 'blinkL', 'blinkR',
    'browRaise', 'browFurrow', 'browSad', 'cheekPuff'
  ]);

  const face = neutralFace();
  assert.equal(Object.keys(face).length, FACE_PARAM_COUNT);
  for (const param of FACE_PARAMS) assert.equal(face[param], 0);
  assert.ok(isNeutralFace(face));

  const a = neutralFace();
  a.jaw = 0.2;
  a.smile = 0.4;
  const b = neutralFace();
  b.jaw = 0.8;
  b.smile = 0;
  const out = neutralFace();
  blendFace(out, a, b, 0.5);
  closeTo(out.jaw, 0.5);
  closeTo(out.smile, 0.2);

  scaleFace(out, b, 0.5);
  closeTo(out.jaw, 0.4);

  addFace(out, a, 0.5);
  closeTo(out.jaw, 0.5);
  closeTo(out.smile, 0.2);

  out.jaw = 2;
  out.smile = -1;
  clampFace(out);
  assert.equal(out.jaw, 1);
  assert.equal(out.smile, 0);
});

test('pt-BR g2p handles digraphs, nasals, palatalisation, accents and pauses', () => {
  assert.equal(phones('Oi, tudo bem?'), 'o j | t u d u b ẽ j ‖');
  assert.equal(phones('Chega. Eu vou embora.'), 'ʃ e g a ‖ e w v o w ẽ b o ɾ a ‖');
  assert.equal(phones('Que lugar bonito!'), 'k i l u g a ɾ b o n i t u ‖');
  assert.equal(phones('pão'), 'p ã w');
  assert.equal(phones('trabalho'), 't ɾ a b a ʎ u');
  assert.equal(phones('senhor'), 's e ɲ o ɾ');
  assert.equal(phones('carro'), 'k a ʁ u');
  assert.equal(phones('cidade'), 's i d a dʒ i');
  assert.equal(phones('noite'), 'n o j tʃ i');

  // Accents and nasal codas.
  assert.equal(phones('você'), 'v o s e');
  assert.equal(phones('coração'), 'k o ɾ a s ã w');
  assert.equal(phones('água'), 'a g w a');
  assert.equal(phones('mãe'), 'm ã j');
  assert.equal(phones('também'), 't ã b ẽ j');
  assert.equal(phones('bem'), 'b ẽ j');
  assert.equal(phones('sim'), 's ĩ j');
  assert.equal(phones('bom'), 'b õ w');
  assert.equal(phones('falam'), 'f a l ã w');
  assert.equal(phones('feliz'), 'f e l i s', 'final z devoices');
  assert.equal(phones('casa'), 'k a z a', 'intervocalic s voices');
  assert.equal(phones('já'), 'ʒ a', 'j is a post-alveolar fricative');
  assert.equal(phones('feijão'), 'f e j ʒ ã w');
  assert.equal(phones('gato'), 'g a t u', 'final o raises to u');
  assert.equal(phones('país'), 'p a i s', 'accented i is a vowel, not a glide');

  // Numbers are a neutral schwa run rather than invented text.
  assert.equal(phones('sala 2'), 's a l a ə');
});

test('g2p char spans map back to the original caption', () => {
  const text = 'Oi, tudo bem?';
  const result = g2p(text);
  assert.equal(result.length, 11);
  assert.equal(text.slice(...result[2].chars), ',');
  assert.equal(result[2].ph, SHORT_PAUSE);
  assert.equal(text.slice(...result[10].chars), '?');
  assert.equal(result[10].ph, LONG_PAUSE);

  for (const item of result) {
    assert.ok(item.chars[0] >= 0 && item.chars[1] <= text.length);
    assert.ok(item.chars[1] > item.chars[0]);
    assert.ok(text.slice(...item.chars).length > 0);
  }

  const digraphs = g2p('trabalho senhor carro');
  const lh = digraphs.find(item => item.ph === 'ʎ');
  const nh = digraphs.find(item => item.ph === 'ɲ');
  const rr = digraphs.find(item => item.ph === 'ʁ');
  assert.equal('trabalho senhor carro'.slice(...lh.chars), 'lh');
  assert.equal('trabalho senhor carro'.slice(...nh.chars), 'nh');
  assert.equal('trabalho senhor carro'.slice(...rr.chars), 'rr');
});

test('viseme table separates lip-heavy and tongue-only gestures', () => {
  for (const ph of VISEME_GROUPS.bilabial) {
    const viseme = visemeFor(ph);
    assert.equal(viseme.lipHeavy, true);
    assert.equal(viseme.closure, true);
    assert.ok(viseme.target.lipPress > 0.9, `${ph} needs a hard lip closure`);
  }

  for (const ph of VISEME_GROUPS.labiodental) {
    const viseme = visemeFor(ph);
    assert.equal(viseme.lipHeavy, true);
    assert.ok(viseme.target.lowerLipTuck > 0.8);
  }

  for (const ph of VISEME_GROUPS.rounded) {
    assert.ok(visemeFor(ph).target.lipRound > 0.6, `${ph} should round the lips`);
  }

  for (const ph of VISEME_GROUPS.tongue) {
    const viseme = visemeFor(ph);
    assert.equal(viseme.tongueOnly, true);
    assert.ok(viseme.target.jaw > 0);
    assert.ok(viseme.target.tongueUp > 0);
    assert.ok(viseme.target.lipPress < 0.15);
  }

  // Open vowels: jaw aperture descends a > ɛ > e > i, width does the opposite.
  assert.ok(VISEMES.a.target.jaw > VISEMES['ɛ'].target.jaw);
  assert.ok(VISEMES['ɛ'].target.jaw > VISEMES.e.target.jaw);
  assert.ok(VISEMES.e.target.jaw > VISEMES.i.target.jaw);
  assert.ok(VISEMES.i.target.lipWidth > VISEMES.a.target.lipWidth);

  // Nasal vowels use slightly less jaw than their oral counterparts.
  assert.ok(VISEMES['ã'].target.jaw < VISEMES.a.target.jaw);
  assert.ok(VISEMES['ẽ'].target.jaw < VISEMES.e.target.jaw);
  assert.ok(VISEMES['ĩ'].target.jaw < VISEMES.i.target.jaw);
  assert.ok(VISEMES['õ'].target.jaw < VISEMES.o.target.jaw);
  assert.ok(VISEMES['ũ'].target.jaw < VISEMES.u.target.jaw);

  for (const ph of Object.keys(VISEMES)) {
    assert.equal(VISEMES[ph].target.smile, 0, 'visemes never drive emotions');
    assert.ok(VISEMES[ph].duration > 0);
  }
});

test('duplicate gestures merge and very short gestures attenuate without vanishing', () => {
  const merged = createJaliTrack('mmm', null, { duration: 0.3 });
  assert.equal(merged.visemes.length, 1, 'three identical adjacent gestures become one');
  assert.equal(merged.phonemes.length, 3, 'the caption phonemes are still exposed');

  const short = createJaliTrack('a', { characters: ['a'], starts: [0], ends: [0.005] });
  const shortPose = sampleAt(short, 0.0025);
  const long = createJaliTrack('a', { characters: ['a'], starts: [0], ends: [0.2] });
  const longPose = sampleAt(long, 0.1);
  assert.ok(shortPose.jaw > 0.05, 'a short vowel still moves the mouth');
  assert.ok(shortPose.jaw < longPose.jaw * 0.85, 'a 5 ms vowel is attenuated');

  const rounded = createJaliTrack('você', {
    characters: [...'você'],
    starts: [0, 0.12, 0.24, 0.36],
    ends: [0.12, 0.24, 0.36, 0.56]
  });
  const s = rounded.phonemes.find(item => item.ph === 's');
  const tonguePose = sampleAt(rounded, (s.start + s.end) / 2);
  assert.ok(tonguePose.lipRound > 0.1,
    'the tongue-only /s/ inherits the neighbouring rounded vowel shape');
});

test('bilabial closure survives fast character-level alignment', () => {
  const text = 'mamãe';
  const characters = [...text];
  const starts = [0, 0.03, 0.06, 0.09, 0.12];
  const ends = [0.03, 0.06, 0.09, 0.12, 0.15];
  const track = createJaliTrack(text, { characters, starts, ends });

  const closures = track.phonemes.filter(item => item.ph === 'm');
  assert.equal(closures.length, 2);
  for (const closure of closures) {
    const pose = sampleAt(track, (closure.start + closure.end) / 2);
    assert.ok(pose.lipPress > 0.8,
      `expected lipPress > .8 at ${closure.start}-${closure.end}, got ${pose.lipPress}`);
    assert.ok(pose.lipOpen < 0.1);
  }
  assert.ok(maxParam(track, 'lipPress') > 0.9);
});

test('rounded vowels round the lips for "você"', () => {
  const text = 'você';
  const track = createJaliTrack(text, {
    characters: [...text],
    starts: [0, 0.12, 0.24, 0.36],
    ends: [0.12, 0.24, 0.36, 0.56]
  });
  const rounded = track.phonemes.find(item => item.ph === 'o');
  const pose = sampleAt(track, (rounded.start + rounded.end) / 2);
  assert.ok(pose.lipRound > 0.4);
  assert.ok(pose.lipWidth < 0.45);
  assert.ok(maxParam(track, 'lipRound') > 0.55);
  assert.ok(maxParam(createJaliTrack(text), 'lipRound') > 0.55,
    'estimated timing also rounds the lips');
});

test('sample is smooth, allocation-friendly and stays inside the face contract', () => {
  const track = createJaliTrack('Chega. Eu vou embora.');
  const out = neutralFace();
  const previous = neutralFace();
  let maxDelta = 0;

  track.sample(-0.3, previous);
  for (let t = -0.3; t <= track.duration + 0.4; t += 0.001) {
    assert.equal(track.sample(t, out), out, 'sample writes into the supplied pose');
    for (const param of FACE_PARAMS) {
      assert.ok(out[param] >= 0 && out[param] <= 1, `${param} out of range at ${t}`);
      maxDelta = Math.max(maxDelta, Math.abs(out[param] - previous[param]));
    }
    for (const param of FACE_PARAMS) previous[param] = out[param];
  }

  assert.ok(maxDelta < 0.05, `pose jumped by ${maxDelta.toFixed(4)} in 1 ms`);
});

test('track relaxes to neutral before the start and after the end', () => {
  const track = createJaliTrack('Oi, tudo bem?');
  assert.ok(isNeutralFace(sampleAt(track, -1), 1e-5));
  assert.ok(isNeutralFace(sampleAt(track, track.duration + 1), 1e-5));

  const last = track.phonemes.filter(item => item.ph !== SHORT_PAUSE && item.ph !== LONG_PAUSE)
    .at(-1);
  assert.ok(isNeutralFace(sampleAt(track, last.end + 0.2), 0.01),
    'the release envelope ends within ~150 ms of the last phoneme');
});

test('alignment drives timing; otherwise durations are estimated at ~13 phonemes/s', () => {
  const text = 'mamãe';
  const aligned = createJaliTrack(text, {
    characters: [...text],
    starts: [1, 1.1, 1.2, 1.3, 1.4],
    ends: [1.1, 1.2, 1.3, 1.4, 1.5]
  });
  assert.ok(Math.abs(aligned.phonemes[0].start - 1) < 1e-6);
  assert.ok(Math.abs(aligned.duration - 1.5) < 1e-6);
  assert.ok(sampleAt(aligned, 1.01).lipPress > 0.8);
  assert.ok(isNeutralFace(sampleAt(aligned, 0.05), 1e-3),
    'caption time before the first aligned character is silent');

  const estimated = createJaliTrack(text);
  const speechCount = estimated.phonemes.filter(item =>
    item.ph !== SHORT_PAUSE && item.ph !== LONG_PAUSE).length;
  closeTo(estimated.duration, speechCount / 13, 1e-6);
  const faster = createJaliTrack(text, null, { rate: 2 });
  closeTo(estimated.duration / faster.duration, 2, 1e-6);

  const fitted = createJaliTrack(text, null, { duration: 2.5 });
  closeTo(fitted.duration, 2.5);
  closeTo(fitted.phonemes.at(-1).end, 2.5, 1e-6);
});

test('JA/LI style axes and runtime loudness shape the mouth', () => {
  const text = 'você';
  const alignment = {
    characters: [...text],
    starts: [0, 0.12, 0.24, 0.36],
    ends: [0.12, 0.24, 0.36, 0.56]
  };
  const track = createJaliTrack(text, alignment);
  const vowel = track.phonemes.find(item => item.ph === 'o');
  const middle = (vowel.start + vowel.end) / 2;

  const loud = sampleAt(track, middle, { level: 1 });
  const quiet = sampleAt(track, middle, { level: 0.1 });
  assert.ok(loud.jaw > quiet.jaw * 1.3, 'louder speech recruits more jaw');
  assert.ok(quiet.lipRound > loud.lipRound, 'quiet speech leans on lip gestures');

  const lipHeavy = createJaliTrack(text, alignment, { style: { ja: 0, li: 1 } });
  const jawHeavy = createJaliTrack(text, alignment, { style: { ja: 1, li: 0 } });
  assert.ok(jawHeavy.sample(middle, neutralFace()).jaw >
    lipHeavy.sample(middle, neutralFace()).jaw);
  assert.ok(lipHeavy.sample(middle, neutralFace()).lipWidth >
    jawHeavy.sample(middle, neutralFace()).lipWidth);
});

test('emotionLayer only adds expression for known gestures and emotions', () => {
  const laugh = emotionLayer('laugh', 0.8, neutralFace());
  assert.ok(laugh.smile > 0.6);
  assert.ok(laugh.browRaise > 0.15);
  assert.equal(laugh.jaw, 0, 'emotion layer does not drive speech');
  assert.equal(laugh.blinkL, 0);

  const startle = emotionLayer('startle', 1, neutralFace());
  assert.ok(startle.browRaise > 0.7);

  const rude = emotionLayer('middle_finger', 1, neutralFace());
  assert.ok(rude.sneer > 0.5);
  assert.ok(rude.browFurrow > 0.4);

  const annoyed = emotionLayer('annoyed', 0.5, neutralFace());
  assert.ok(annoyed.browFurrow > 0.2 && annoyed.browFurrow < 0.4);

  assert.ok(isNeutralFace(emotionLayer('none', 1)));
  assert.ok(isNeutralFace(emotionLayer('not-a-gesture', 1)));
  for (const name of ['laugh', 'smile', 'startle', 'look_away', 'wave', 'sip', 'eat',
    'impact', 'middle_finger', 'warm', 'curious', 'surprised', 'awkward', 'annoyed',
    'embarrassed']) {
    assert.ok(EMOTION_LAYERS[name], `${name} should have an expression layer`);
  }
});

test('blinker produces natural blink statistics over a minute', () => {
  const blinker = createBlinker({ random: seededRandom(42) });
  const out = neutralFace();
  const dt = 1 / 60;
  let previous = 0;
  let blinks = 0;
  let peak = 0;
  let lastRise = -Infinity;
  const baseGaps = [];
  const startGaps = [];

  for (let frame = 0; frame < 60 * 60; frame++) {
    const time = frame * dt;
    blinker.update(dt, out);
    assert.ok(out.blinkL >= 0 && out.blinkL <= 1);
    assert.ok(out.blinkR >= 0 && out.blinkR <= 1);
    if (out.blinkL > 0.5 && previous <= 0.5) {
      blinks++;
      peak = Math.max(peak, out.blinkL);
      if (lastRise >= 0) {
        const gap = time - lastRise;
        (time < 6 ? startGaps : baseGaps).push(gap);
      } else {
        startGaps.push(time);
      }
      lastRise = time;
    }
    previous = out.blinkL;
  }

  assert.ok(blinks >= 8 && blinks <= 40, `unexpected blink count: ${blinks}`);
  assert.ok(peak > 0.7, 'blinks should fully close the eyes');
  for (const gap of baseGaps) {
    assert.ok(gap >= 0.05 && gap <= 6.5, `implausible blink gap ${gap}`);
  }
  assert.ok(startGaps[0] >= 1.5 && startGaps[0] <= 6.5, 'first blink after 2-6 s');
});

test('a deterministic blinker can perform a double blink', () => {
  const blinker = createBlinker({ random: () => 0 });
  const out = neutralFace();
  const rises = [];
  let previous = 0;
  for (let frame = 0; frame < 12 * 60; frame++) {
    blinker.update(1 / 60, out);
    if (out.blinkL > 0.5 && previous <= 0.5) rises.push(frame / 60);
    previous = out.blinkL;
  }
  const shortGap = rises.some((time, index) =>
    index > 0 && time - rises[index - 1] < 0.4);
  assert.ok(shortGap, 'expected an occasional double blink');
});
