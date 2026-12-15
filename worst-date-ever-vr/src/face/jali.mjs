/**
 * JALI-style lip-sync engine for Brazilian Portuguese.
 *
 * This is an independent implementation of the model published in
 * Edwards, Landreth, Fiume & Singh, "JALI: An Animator-Centric Viseme Model
 * for Expressive Lip Synchronization" (SIGGRAPH 2016). JALI's commercial
 * software is not used here.
 *
 * The engine turns captions (plus optional ElevenLabs character timestamps)
 * into an overlapping set of viseme gestures. `sample(t)` evaluates those
 * gestures at frame time without allocating, using:
 *
 *   - per-gesture anticipation (~120 ms) and decay (~150 ms);
 *   - priority so lip-heavy gestures survive fast speech;
 *   - tongue-only gestures that borrow neighbouring vowel lip shapes;
 *   - JA (jaw activation) / LI (lip activation) style axes, optionally
 *     modulated per frame by a loudness envelope.
 *
 * All times are seconds from the start of the audio clip.
 */
import { FACE_PARAMS, neutralFace } from './face-params.mjs';
import { g2p, PAUSE_DURATIONS } from './ptbr-g2p.mjs';
import { visemeFor } from './visemes.mjs';

const PARAM_COUNT = FACE_PARAMS.length;
const LIP_PARAMS = ['lipWidth', 'lipRound', 'lipPress', 'lowerLipTuck', 'upperLipRaise'];

const VOWEL_PHONEMES = new Set(['a', 'ɛ', 'e', 'i', 'o', 'ɔ', 'u', 'ã', 'ẽ', 'ĩ', 'õ', 'ũ', 'ə']);
const DEFAULT_PHONEMES_PER_SECOND = 13;
const MERGE_GAP = 0.05;

const clamp01 = value => value < 0 ? 0 : value > 1 ? 1 : value;
const finite = value => typeof value === 'number' && Number.isFinite(value);

function styleAxes(style) {
  return {
    ja: clamp01(style?.ja ?? 0.8),
    li: clamp01(style?.li ?? 0.9)
  };
}

function scaledDuration(viseme, scale) {
  return Math.max(0.012, (viseme.duration || 0.08) * scale);
}

/**
 * Build per-phoneme times from ElevenLabs character timestamps.
 * `alignment.characters` may differ in length from the source (some providers
 * drop or add whitespace), so indices are mapped proportionally.
 */
function alignmentMapper(textLength, alignment) {
  if (!alignment || !Array.isArray(alignment.characters)) return null;
  const characters = alignment.characters;
  const starts = alignment.starts;
  const ends = alignment.ends;
  if (!characters.length || !starts || !ends) return null;

  const alignedLength = characters.length;
  const mapIndex = index => alignedLength === textLength
    ? index
    : Math.max(0, Math.min(alignedLength - 1,
      Math.floor(index * alignedLength / Math.max(1, textLength))));

  function startAt(index) {
    const from = mapIndex(Math.max(0, Math.min(textLength - 1, index)));
    for (let i = from; i < alignedLength; i++) {
      if (finite(starts[i])) return starts[i];
    }
    for (let i = from - 1; i >= 0; i--) {
      if (finite(ends[i])) return ends[i];
    }
    return NaN;
  }

  function endAt(index) {
    const from = mapIndex(Math.max(0, Math.min(textLength - 1, index)));
    for (let i = from; i >= 0; i--) {
      if (finite(ends[i])) return ends[i];
    }
    for (let i = from + 1; i < alignedLength; i++) {
      if (finite(starts[i])) return starts[i];
    }
    return NaN;
  }

  let lastEnd = 0;
  for (let i = 0; i < alignedLength; i++) {
    if (finite(ends[i])) lastEnd = Math.max(lastEnd, ends[i]);
  }

  return { startAt, endAt, lastEnd };
}

function estimateTimes(phonemes, duration, rate) {
  const speed = finite(rate) && rate > 0 ? rate : 1;
  let speechWeight = 0;
  let speechCount = 0;
  let pauseSeconds = 0;

  for (const phoneme of phonemes) {
    const viseme = visemeFor(phoneme.ph);
    if (viseme.kind === 'pause') {
      pauseSeconds += (PAUSE_DURATIONS[phoneme.ph] ?? viseme.duration) / speed;
    } else {
      speechWeight += viseme.duration || 0.08;
      speechCount++;
    }
  }

  let scale;
  let speechDuration;
  if (finite(duration) && duration > 0) {
    // Fit the whole utterance (pauses included) to the known audio duration.
    const totalWeight = speechWeight + pauseSeconds;
    scale = totalWeight > 0 ? duration / totalWeight : 0;
    speechDuration = speechWeight * scale;
    pauseSeconds *= scale;
  } else {
    speechDuration = speechCount / DEFAULT_PHONEMES_PER_SECOND / speed;
    scale = speechWeight > 0 ? speechDuration / speechWeight : 0;
  }

  let clock = 0;
  for (const phoneme of phonemes) {
    const viseme = visemeFor(phoneme.ph);
    const length = viseme.kind === 'pause'
      ? (finite(duration) && duration > 0
        ? (PAUSE_DURATIONS[phoneme.ph] ?? viseme.duration) * scale
        : (PAUSE_DURATIONS[phoneme.ph] ?? viseme.duration) / speed)
      : scaledDuration(viseme, scale);
    phoneme.start = clock;
    phoneme.end = clock + length;
    clock += length;
  }

  return {
    duration: finite(duration) && duration > 0
      ? duration
      : speechDuration + pauseSeconds,
    lastEnd: clock
  };
}

function applyAlignmentTimes(phonemes, textLength, mapper, duration) {
  let lastNonPauseEnd = 0;
  for (const phoneme of phonemes) {
    const [from, to] = phoneme.chars;
    const start = mapper.startAt(from);
    let end = mapper.endAt(to - 1);
    if (!finite(start) || !finite(end) || end <= start) {
      const fallback = visemeFor(phoneme.ph).duration || 0.08;
      phoneme.start = finite(start) ? start : lastNonPauseEnd;
      phoneme.end = phoneme.start + fallback;
    } else {
      phoneme.start = start;
      phoneme.end = end;
    }
    if (phoneme.start < 0) phoneme.start = 0;
    if (phoneme.end < phoneme.start + 0.012) phoneme.end = phoneme.start + 0.012;
    if (visemeFor(phoneme.ph).kind !== 'pause') {
      lastNonPauseEnd = Math.max(lastNonPauseEnd, phoneme.end);
    }
  }

  // Pauses are the silent gaps between words. Use the real gap rather than
  // trusting punctuation timestamps, and never extend past the audio end.
  const hardEnd = finite(duration) && duration > 0 ? duration : mapper.lastEnd;
  for (let i = 0; i < phonemes.length; i++) {
    if (visemeFor(phonemes[i].ph).kind !== 'pause') continue;
    let previousEnd = 0;
    for (let j = i - 1; j >= 0; j--) {
      if (visemeFor(phonemes[j].ph).kind !== 'pause') { previousEnd = phonemes[j].end; break; }
    }
    let nextStart = hardEnd;
    for (let j = i + 1; j < phonemes.length; j++) {
      if (visemeFor(phonemes[j].ph).kind !== 'pause') { nextStart = phonemes[j].start; break; }
    }
    const start = Math.max(previousEnd, phonemes[i].start);
    const end = Math.max(start, Math.min(nextStart, hardEnd));
    phonemes[i].start = start;
    phonemes[i].end = end;
  }

  let lastEnd = 0;
  for (const phoneme of phonemes) lastEnd = Math.max(lastEnd, phoneme.end);
  return Math.max(mapper.lastEnd, lastEnd);
}

function mergeDuplicates(entries) {
  const merged = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const last = merged[merged.length - 1];
    if (last && last.ph === entry.ph && entry.start - last.end <= MERGE_GAP
      && entry.start >= last.start) {
      last.end = Math.max(last.end, entry.end);
      last.count++;
    } else {
      merged.push(entry);
    }
  }
  return merged;
}

/**
 * Give tongue-only gestures the lip shape of nearby vowels so /t/ or /s/
 * between two rounded vowels does not reset the lips to a neutral spread.
 */
function inheritLipShapes(entries) {
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry.viseme.tongueOnly) continue;
    let total = 0;
    const inherited = {};
    for (const param of LIP_PARAMS) inherited[param] = 0;

    for (let direction = -1; direction <= 1; direction += 2) {
      for (let step = 1; step <= 3; step++) {
        const neighbour = entries[i + direction * step];
        if (!neighbour || !VOWEL_PHONEMES.has(neighbour.ph)) continue;
        const distance = direction < 0
          ? entry.start - neighbour.end
          : neighbour.start - entry.end;
        if (distance > 0.25) break;
        const weight = 1 / (Math.max(0, distance) + 0.035);
        total += weight;
        for (const param of LIP_PARAMS) {
          inherited[param] += neighbour.target[PARAM_INDEX[param]] * weight;
        }
        break;
      }
    }

    if (total <= 0) continue;
    for (const param of LIP_PARAMS) {
      const index = PARAM_INDEX[param];
      const borrowed = inherited[param] / total;
      entry.target[index] = entry.target[index] * 0.3 + borrowed * 0.7;
    }
  }
}

const PARAM_INDEX = Object.fromEntries(FACE_PARAMS.map((param, index) => [param, index]));

function assignTargets(entries) {
  for (const entry of entries) {
    const target = new Float64Array(PARAM_COUNT);
    for (let i = 0; i < PARAM_COUNT; i++) {
      target[i] = entry.viseme.target[FACE_PARAMS[i]] ?? 0;
    }
    entry.target = target;
  }
}

function buildSegments(entries) {
  const segments = [];
  for (const entry of entries) {
    const target = entry.target;
    const viseme = entry.viseme;

    const core = Math.max(0.012, entry.end - entry.start);
    // Short gestures are attenuated, never removed. A bilabial closure keeps
    // full amplitude because its target is enforced after the blend.
    const amplitude = viseme.closure
      ? 1
      : Math.min(1, 0.55 + 0.45 * Math.min(1, core / 0.08));
    let weight = 0.45 + 0.55 * Math.min(1, core / 0.08);
    let priority = 1;
    let anticipation = 0.12;
    let decay = 0.15;

    if (viseme.closure) {
      weight = 1;
      priority = 3;
      // A closure is a short, hard target: a long attack/release would smear
      // lipPress across the neighbouring vowel at fast rates.
      anticipation = 0.04;
      decay = 0.04;
    } else if (viseme.kind === 'labiodental') {
      weight = Math.max(weight, 0.9);
      priority = 1.35;
      anticipation = 0.12;
      decay = 0.08;
    } else if (viseme.lipHeavy) {
      weight = Math.max(weight, 0.9);
      priority = 1.6;
      anticipation = 0.12;
      decay = 0.15;
    } else if (viseme.tongueOnly) {
      priority = 0.7;
      anticipation = 0.07;
      decay = 0.09;
    } else {
      priority = 1.1;
      anticipation = 0.12;
      decay = 0.15;
    }

    segments.push({
      start: entry.start,
      end: entry.end,
      onset: entry.start - anticipation,
      offset: entry.end + decay,
      attack: anticipation,
      release: decay,
      weight: weight * priority,
      amplitude,
      closure: viseme.closure,
      target
    });
  }
  return segments;
}

function envelope(segment, time) {
  if (time <= segment.onset || time >= segment.offset) return 0;
  if (time < segment.start) {
    const u = (time - segment.onset) / Math.max(1e-6, segment.start - segment.onset);
    return segment.amplitude * u * u * (3 - 2 * u);
  }
  if (time <= segment.end) return segment.amplitude;
  const u = (time - segment.end) / Math.max(1e-6, segment.offset - segment.end);
  return segment.amplitude * (1 - u * u * (3 - 2 * u));
}

function finishFace(out, ja, li, level) {
  let jaEffective = ja;
  let liEffective = li;
  if (finite(level)) {
    const loudness = clamp01(level);
    // Louder speech recruits the jaw; quiet/whispered speech leans on lips.
    jaEffective = ja * (0.35 + 0.65 * loudness);
    liEffective = li * (1.05 - 0.35 * loudness);
  }

  const jawScale = 0.15 + 0.85 * clamp01(jaEffective);
  const lipScale = 0.15 + 0.85 * clamp01(liEffective);
  out.jaw = clamp01(out.jaw * jawScale);
  out.lipOpen = clamp01(out.lipOpen * (0.55 * jawScale + 0.45 * lipScale));
  for (const param of LIP_PARAMS) out[param] = clamp01(out[param] * lipScale);
  // Tongue articulation is not one of the JALI visual axes; keep it present.
  out.tongueUp = clamp01(out.tongueUp * (0.55 + 0.45 * Math.max(jawScale, lipScale)));
  return out;
}

function applyClosure(out, segments, time) {
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (!segment.closure) continue;
    const c = envelope(segment, time);
    if (c <= 0) continue;
    // A bilabial closure is a hard target, even when the viseme is only a few
    // milliseconds long at a fast rate.
    out.lipPress = Math.max(out.lipPress, 0.94 * c);
    out.lipOpen = Math.min(out.lipOpen, out.lipOpen * (1 - 0.8 * c) + 0.02 * c);
    out.lipWidth = out.lipWidth + (0.30 - out.lipWidth) * 0.6 * c;
    out.lipRound = out.lipRound * (1 - 0.6 * c);
    out.lowerLipTuck = Math.max(out.lowerLipTuck, 0.06 * c);
  }
}

/**
 * Create a mouth track for `text`.
 *
 * @param {string} text caption in Brazilian Portuguese
 * @param {{characters:string[],starts:number[],ends:number[]}|null} alignment
 *        optional ElevenLabs /with-timestamps character alignment (seconds)
 * @param {{duration?:number, rate?:number, style?:{ja?:number,li?:number}}} options
 */
export function createJaliTrack(text, alignment = null, options = null) {
  const source = String(text ?? '');
  let align = alignment;
  let opts = options ?? {};
  // Convenience: createJaliTrack(text, { style, duration, rate }).
  if (align && !Array.isArray(align.characters)
    && (align.style !== undefined || align.duration !== undefined || align.rate !== undefined)) {
    opts = align;
    align = null;
  }
  const phonemes = g2p(source);
  const { ja, li } = styleAxes(opts.style);
  const requestedDuration = finite(opts.duration) && opts.duration > 0
    ? opts.duration
    : undefined;

  let duration;
  const mapper = alignmentMapper(source.length, align);
  if (mapper) {
    duration = applyAlignmentTimes(phonemes, source.length, mapper, requestedDuration);
    if (requestedDuration !== undefined) duration = Math.max(duration, requestedDuration);
  } else {
    const estimated = estimateTimes(phonemes, requestedDuration, opts.rate);
    duration = estimated.duration;
  }

  const entries = [];
  for (const phoneme of phonemes) {
    const viseme = visemeFor(phoneme.ph);
    if (viseme.kind === 'pause') continue;
    entries.push({
      ph: phoneme.ph,
      chars: phoneme.chars,
      start: phoneme.start,
      end: phoneme.end,
      viseme,
      target: null,
      count: 1
    });
  }
  const merged = mergeDuplicates(entries);
  assignTargets(merged);
  inheritLipShapes(merged);
  const segments = buildSegments(merged);

  function sample(time, out = null, sampleOptions = null) {
    const t = finite(time) ? time : 0;
    if (!out) out = neutralFace();
    for (let i = 0; i < PARAM_COUNT; i++) out[FACE_PARAMS[i]] = 0;
    let total = 0;
    let presence = 0;

    for (let s = 0; s < segments.length; s++) {
      const segment = segments[s];
      const env = envelope(segment, t);
      if (env <= 0) continue;
      if (env > presence) presence = env;
      const w = env * segment.weight;
      total += w;
      const target = segment.target;
      for (let i = 0; i < PARAM_COUNT; i++) {
        out[FACE_PARAMS[i]] += target[i] * w;
      }
    }

    if (total > 0) {
      // Weighted blend, then a smooth presence fade at gesture boundaries.
      // This keeps full amplitude at the core while avoiding a pop when the
      // last active envelope reaches zero.
      const scale = presence / total;
      for (let i = 0; i < PARAM_COUNT; i++) out[FACE_PARAMS[i]] *= scale;
    }

    finishFace(out, ja, li, sampleOptions?.level);
    applyClosure(out, segments, t);

    for (let i = 0; i < PARAM_COUNT; i++) {
      const param = FACE_PARAMS[i];
      out[param] = clamp01(out[param]);
    }
    return out;
  }

  return {
    text: source,
    duration,
    style: { ja, li },
    phonemes: phonemes.map(phoneme => ({
      ph: phoneme.ph,
      chars: phoneme.chars,
      start: phoneme.start,
      end: phoneme.end
    })),
    visemes: merged.map(entry => ({ ph: entry.ph, start: entry.start, end: entry.end })),
    sample
  };
}

/* ------------------------------------------------------------------------- *
 * Emotion overlay
 * ------------------------------------------------------------------------- */

const emotion = values => Object.freeze(values);

export const EMOTION_LAYERS = Object.freeze({
  none: emotion({}),
  neutral: emotion({}),
  smile: emotion({ smile: 0.7, browRaise: 0.1 }),
  laugh: emotion({ smile: 0.95, browRaise: 0.3 }),
  startle: emotion({ browRaise: 0.85, browSad: 0.15 }),
  look_away: emotion({ browSad: 0.25, browFurrow: 0.18 }),
  wave: emotion({ smile: 0.5, browRaise: 0.25 }),
  sip: emotion({ smile: 0.12, browRaise: 0.08 }),
  eat: emotion({ smile: 0.25, browRaise: 0.05 }),
  // Pain: inner brows down and together, eyes squeezed, mouth pulled open and
  // flat. Reached by the catalog's pain action (`faceLayer: "impact"`).
  // The squeeze stays under .5: the modelled rig squashes the whole dark
  // region (brows included) toward the eyes on a blink, and at .65 the brows
  // flattened into thin lines that hid the furrow (QA run 2). The corners
  // pull down so the open mouth reads as a wince, not surprise.
  impact: emotion({ browFurrow: 1, blinkL: 0.45, blinkR: 0.45, jaw: 0.55, lipOpen: 0.45, frown: 0.55 }),
  // Disgust: a one-sided sneer (upper lip + nose side up), a squint, the
  // corners pulled down and the lips tight. On Roxo the rig turns `sneer`
  // into the moustache hike, an eyes-only squint and asymmetric brows
  // (createModelledFaceRig disgustDetail). The furrow stays light on purpose:
  // a full symmetric V plus an open mouth read as ANGER at 1.38 m (VISUAL-QA
  // §3/§4); `angry` keeps the V and no lip press, so the two stay apart.
  disgust: emotion({ browFurrow: 0.35, browSad: 0.2, sneer: 1, frown: 0.6, lipPress: 0.55, blinkR: 0.12 }),
  middle_finger: emotion({ browFurrow: 0.55, sneer: 0.65, smile: 0.1 }),
  nod: emotion({ smile: 0.1 }),
  shrug: emotion({ browRaise: 0.2, browSad: 0.1 }),
  clap: emotion({ smile: 0.5, browRaise: 0.15 }),
  reach: emotion({ browRaise: 0.1 }),

  // Director emotions.
  warm: emotion({ smile: 0.55, browRaise: 0.12 }),
  curious: emotion({ browRaise: 0.38, browFurrow: 0.06 }),
  surprised: emotion({ browRaise: 0.8, browSad: 0.1 }),
  annoyed: emotion({ browFurrow: 0.55, sneer: 0.25 }),
  embarrassed: emotion({ browSad: 0.45, smile: 0.15 }),
  awkward: emotion({ browSad: 0.3, browFurrow: 0.2 }),
  sad: emotion({ browSad: 0.7, frown: 0.45 }),
  angry: emotion({ browFurrow: 0.75, frown: 0.4, sneer: 0.3 }),
  concerned: emotion({ browSad: 0.45, browFurrow: 0.25 }),
  excited: emotion({ browRaise: 0.55, smile: 0.75 })
});

function emotionKey(name) {
  return String(name ?? 'none').toLowerCase().replace(/[\s-]+/g, '_');
}

/**
 * Add the facial-expression part of a gesture or emotion into `out`.
 * Brows, smile/frown/sneer and — for the pain layer — eye squeeze (blink) and
 * jaw are written; ordinary speech articulation is left to the lip-sync track.
 */
export function emotionLayer(name, intensity = 1, out = null) {
  const layer = EMOTION_LAYERS[emotionKey(name)];
  if (!out) out = neutralFace();
  if (!layer) return out;
  const weight = clamp01(finite(intensity) ? intensity : 1);
  for (const param of ['smile', 'frown', 'sneer', 'browRaise', 'browFurrow', 'browSad',
    'blinkL', 'blinkR', 'jaw', 'lipOpen', 'lipPress']) {
    const value = layer[param];
    if (value !== undefined) out[param] = clamp01((out[param] ?? 0) + value * weight);
  }
  return out;
}

/* ------------------------------------------------------------------------- *
 * Natural blinking
 * ------------------------------------------------------------------------- */

/**
 * A small stateful blinker. `update(dt, out)` writes blinkL/blinkR.
 * Blinks occur every 2-6 s, last ~150 ms, with an occasional double blink.
 */
export function createBlinker(options = null) {
  const random = options?.random ?? Math.random;
  const rnd = typeof random === 'function'
    ? random
    : typeof random?.random === 'function' ? random.random.bind(random) : Math.random;
  let untilBlink = 2 + rnd() * 4;
  let phase = -1;
  let blinkDuration = 0;
  let secondPending = false;
  let scheduledSecond = false;
  let amplitudeL = 1;
  let amplitudeR = 1;

  function gap() {
    return 2 + rnd() * 4;
  }

  function start(second) {
    blinkDuration = second ? 0.11 + rnd() * 0.04 : 0.13 + rnd() * 0.05;
    phase = 0;
    amplitudeL = 0.97 + rnd() * 0.03;
    amplitudeR = 0.94 + rnd() * 0.06;
    secondPending = !second && rnd() < 0.16;
  }

  function update(dt, out = null) {
    if (!out) out = neutralFace();
    let remaining = finite(dt) && dt > 0 ? dt : 0;

    if (phase >= 0) {
      phase += remaining;
      remaining = 0;
      if (phase >= blinkDuration) {
        phase = -1;
        if (secondPending) {
          untilBlink = 0.08 + rnd() * 0.05;
          scheduledSecond = true;
          secondPending = false;
        } else {
          untilBlink = gap();
          scheduledSecond = false;
        }
      }
    } else if (remaining > 0) {
      if (remaining < untilBlink) {
        untilBlink -= remaining;
      } else {
        remaining -= untilBlink;
        start(scheduledSecond);
        scheduledSecond = false;
        if (remaining > 0) {
          // A long dt can contain the whole blink; advance to its end.
          const extra = Math.min(remaining, blinkDuration);
          phase += extra;
          if (phase >= blinkDuration) {
            phase = -1;
            if (secondPending) {
              untilBlink = 0.08 + rnd() * 0.05;
              scheduledSecond = true;
              secondPending = false;
            } else {
              untilBlink = gap();
              scheduledSecond = false;
            }
          }
        }
      }
    }

    let value = 0;
    if (phase >= 0) {
      const u = clamp01(phase / blinkDuration);
      value = Math.pow(Math.sin(Math.PI * u), 1.1);
    }
    out.blinkL = clamp01(value * amplitudeL);
    out.blinkR = clamp01(value * amplitudeR);
    return out;
  }

  return { update };
}

export default { createJaliTrack, emotionLayer, createBlinker };
