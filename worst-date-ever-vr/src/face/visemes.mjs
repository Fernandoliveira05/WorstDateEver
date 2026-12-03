/**
 * Portuguese phoneme -> JALI viseme table.
 *
 * A viseme is a *pose target*, not a keyframe. The JALI engine overlaps these
 * targets with anticipation/decay envelopes, so a phoneme never snaps on.
 *
 * JALI (Edwards et al., SIGGRAPH 2016) separates speech into two control
 * axes: jaw activation (JA) and lip activation (LI). The table marks which
 * phonemes are lip-heavy (bilabial closures, labiodentals, rounded vowels and
 * post-alveolars) and which are tongue-only. Lip-heavy gestures are given more
 * priority in the engine so a bilabial closure is not smoothed away by a fast
 * neighbouring vowel.
 */
import { neutralFace, FACE_PARAMS } from './face-params.mjs';

const DURATION = {
  vowel: 0.12,
  nasalVowel: 0.125,
  glide: 0.06,
  stop: 0.07,
  fricative: 0.09,
  nasalConsonant: 0.075,
  liquid: 0.065,
  affricate: 0.095,
  uvular: 0.08,
  schwa: 0.09,
  pause: 0.16,
  longPause: 0.45
};

function make(kind, target, { lipHeavy = false, tongueOnly = false, closure = false, duration = 0.08 } = {}) {
  const pose = neutralFace();
  for (const param of FACE_PARAMS) {
    if (target[param] !== undefined) pose[param] = target[param];
  }
  return Object.freeze({
    kind,
    target: Object.freeze(pose),
    lipHeavy,
    tongueOnly,
    closure,
    duration
  });
}

export const VISEMES = Object.freeze({
  // Bilabial closure: m, b, p. Always the strongest lip gesture.
  m: make('bilabial', { jaw: 0.04, lipOpen: 0.02, lipWidth: 0.28, lipRound: 0.02,
    lipPress: 0.95, lowerLipTuck: 0.06, upperLipRaise: 0.04, tongueUp: 0.04 },
  { lipHeavy: true, closure: true, duration: DURATION.stop }),
  b: make('bilabial', { jaw: 0.05, lipOpen: 0.02, lipWidth: 0.28, lipRound: 0.02,
    lipPress: 0.95, lowerLipTuck: 0.06, upperLipRaise: 0.04, tongueUp: 0.04 },
  { lipHeavy: true, closure: true, duration: DURATION.stop }),
  p: make('bilabial', { jaw: 0.05, lipOpen: 0.02, lipWidth: 0.28, lipRound: 0.02,
    lipPress: 0.95, lowerLipTuck: 0.06, upperLipRaise: 0.04, tongueUp: 0.04 },
  { lipHeavy: true, closure: true, duration: DURATION.stop }),

  // Labiodental: lower lip tucks under the upper teeth.
  f: make('labiodental', { jaw: 0.10, lipOpen: 0.09, lipWidth: 0.40, lipPress: 0.34,
    lowerLipTuck: 0.86, upperLipRaise: 0.20, tongueUp: 0.05 },
  { lipHeavy: true, duration: DURATION.fricative }),
  v: make('labiodental', { jaw: 0.10, lipOpen: 0.09, lipWidth: 0.40, lipPress: 0.34,
    lowerLipTuck: 0.86, upperLipRaise: 0.20, tongueUp: 0.05 },
  { lipHeavy: true, duration: DURATION.fricative }),

  // Rounded vowels and post-alveolars: the lip corner gesture dominates.
  u: make('rounded', { jaw: 0.07, lipOpen: 0.13, lipWidth: 0.29, lipRound: 0.95,
    lipPress: 0.42, lowerLipTuck: 0.18, upperLipRaise: 0.10, tongueUp: 0.12 },
  { lipHeavy: true, duration: DURATION.vowel }),
  o: make('rounded', { jaw: 0.27, lipOpen: 0.33, lipWidth: 0.33, lipRound: 0.86,
    lipPress: 0.28, tongueUp: 0.14 },
  { lipHeavy: true, duration: DURATION.vowel }),
  'ɔ': make('rounded', { jaw: 0.46, lipOpen: 0.54, lipWidth: 0.39, lipRound: 0.72,
    lipPress: 0.18, tongueUp: 0.16 },
  { lipHeavy: true, duration: DURATION.vowel }),
  w: make('rounded', { jaw: 0.09, lipOpen: 0.11, lipWidth: 0.27, lipRound: 0.92,
    lipPress: 0.30, tongueUp: 0.12 },
  { lipHeavy: true, duration: DURATION.glide }),
  'ʃ': make('rounded', { jaw: 0.16, lipOpen: 0.11, lipWidth: 0.46, lipRound: 0.64,
    lipPress: 0.16, upperLipRaise: 0.10, tongueUp: 0.55 },
  { lipHeavy: true, duration: DURATION.fricative }),
  'ʒ': make('rounded', { jaw: 0.16, lipOpen: 0.11, lipWidth: 0.46, lipRound: 0.64,
    lipPress: 0.16, upperLipRaise: 0.10, tongueUp: 0.55 },
  { lipHeavy: true, duration: DURATION.fricative }),

  // Open vowels: jaw and lip width carry most of the shape.
  a: make('open', { jaw: 0.84, lipOpen: 0.80, lipWidth: 0.74, lipRound: 0.04,
    lipPress: 0.03, tongueUp: 0.12 },
  { duration: DURATION.vowel }),
  'ɛ': make('open', { jaw: 0.58, lipOpen: 0.56, lipWidth: 0.82, lipRound: 0.03,
    lipPress: 0.03, tongueUp: 0.18 },
  { duration: DURATION.vowel }),
  e: make('open', { jaw: 0.38, lipOpen: 0.34, lipWidth: 0.80, lipRound: 0.02,
    lipPress: 0.03, tongueUp: 0.24 },
  { duration: DURATION.vowel }),
  i: make('open', { jaw: 0.17, lipOpen: 0.12, lipWidth: 0.93, lipRound: 0.01,
    lipPress: 0.04, tongueUp: 0.36 },
  { duration: DURATION.vowel }),
  'ə': make('open', { jaw: 0.24, lipOpen: 0.21, lipWidth: 0.56, lipRound: 0.02,
    tongueUp: 0.12 },
  { duration: DURATION.schwa }),

  // Nasal vowels: the same mouth shape with a little less jaw excursion.
  'ã': make('nasal', { jaw: 0.66, lipOpen: 0.62, lipWidth: 0.74, lipRound: 0.05,
    lipPress: 0.03, tongueUp: 0.14 },
  { duration: DURATION.nasalVowel }),
  'ẽ': make('nasal', { jaw: 0.32, lipOpen: 0.28, lipWidth: 0.78, lipRound: 0.03,
    lipPress: 0.03, tongueUp: 0.22 },
  { duration: DURATION.nasalVowel }),
  'ĩ': make('nasal', { jaw: 0.15, lipOpen: 0.10, lipWidth: 0.88, lipRound: 0.01,
    lipPress: 0.04, tongueUp: 0.34 },
  { duration: DURATION.nasalVowel }),
  'õ': make('nasal', { jaw: 0.26, lipOpen: 0.25, lipWidth: 0.42, lipRound: 0.74,
    lipPress: 0.22, tongueUp: 0.18 },
  { duration: DURATION.nasalVowel }),
  'ũ': make('nasal', { jaw: 0.06, lipOpen: 0.12, lipWidth: 0.30, lipRound: 0.88,
    lipPress: 0.32, tongueUp: 0.14 },
  { duration: DURATION.nasalVowel }),

  j: make('glide', { jaw: 0.13, lipOpen: 0.10, lipWidth: 0.86, lipRound: 0.02,
    lipPress: 0.03, tongueUp: 0.42 },
  { duration: DURATION.glide }),

  // Tongue-only consonants: little lip involvement; the engine lends them the
  // lip shape of the neighbouring vowel.
  t: make('stop', { jaw: 0.22, lipOpen: 0.10, lipWidth: 0.58, lipPress: 0.06,
    upperLipRaise: 0.06, tongueUp: 0.84 },
  { tongueOnly: true, duration: DURATION.stop }),
  d: make('stop', { jaw: 0.24, lipOpen: 0.10, lipWidth: 0.58, lipPress: 0.06,
    upperLipRaise: 0.06, tongueUp: 0.82 },
  { tongueOnly: true, duration: DURATION.stop }),
  n: make('nasalConsonant', { jaw: 0.15, lipOpen: 0.06, lipWidth: 0.60,
    lipPress: 0.08, tongueUp: 0.80 },
  { tongueOnly: true, duration: DURATION.nasalConsonant }),
  l: make('liquid', { jaw: 0.23, lipOpen: 0.13, lipWidth: 0.62, tongueUp: 0.68 },
  { tongueOnly: true, duration: DURATION.liquid }),
  s: make('fricative', { jaw: 0.18, lipOpen: 0.06, lipWidth: 0.64, lipPress: 0.05,
    tongueUp: 0.74 },
  { tongueOnly: true, duration: DURATION.fricative }),
  z: make('fricative', { jaw: 0.18, lipOpen: 0.06, lipWidth: 0.64, lipPress: 0.05,
    tongueUp: 0.74 },
  { tongueOnly: true, duration: DURATION.fricative }),
  'ɾ': make('liquid', { jaw: 0.20, lipOpen: 0.11, lipWidth: 0.58, tongueUp: 0.64 },
  { tongueOnly: true, duration: DURATION.liquid }),
  'ʁ': make('uvular', { jaw: 0.27, lipOpen: 0.18, lipWidth: 0.50, lipRound: 0.12,
    tongueUp: 0.38 },
  { tongueOnly: true, duration: DURATION.uvular }),
  k: make('stop', { jaw: 0.31, lipOpen: 0.20, lipWidth: 0.52, lipPress: 0.04,
    tongueUp: 0.44 },
  { tongueOnly: true, duration: DURATION.stop }),
  g: make('stop', { jaw: 0.29, lipOpen: 0.18, lipWidth: 0.52, lipPress: 0.04,
    tongueUp: 0.40 },
  { tongueOnly: true, duration: DURATION.stop }),
  'ɲ': make('nasalConsonant', { jaw: 0.19, lipOpen: 0.08, lipWidth: 0.72,
    lipRound: 0.18, lipPress: 0.05, tongueUp: 0.62 },
  { tongueOnly: true, duration: DURATION.nasalConsonant }),
  'ʎ': make('liquid', { jaw: 0.20, lipOpen: 0.11, lipWidth: 0.74, lipRound: 0.14,
    tongueUp: 0.58 },
  { tongueOnly: true, duration: DURATION.liquid }),
  'tʃ': make('affricate', { jaw: 0.22, lipOpen: 0.11, lipWidth: 0.74, lipRound: 0.22,
    lipPress: 0.05, tongueUp: 0.62 },
  { tongueOnly: true, duration: DURATION.affricate }),
  'dʒ': make('affricate', { jaw: 0.23, lipOpen: 0.11, lipWidth: 0.74, lipRound: 0.20,
    lipPress: 0.05, tongueUp: 0.60 },
  { tongueOnly: true, duration: DURATION.affricate }),

  '|': make('pause', {}, { duration: DURATION.pause }),
  '‖': make('pause', {}, { duration: DURATION.longPause })
});

/** Phonemes grouped by the articulator class they exercise. */
export const VISEME_GROUPS = Object.freeze({
  bilabial: Object.freeze(['m', 'b', 'p']),
  labiodental: Object.freeze(['f', 'v']),
  rounded: Object.freeze(['u', 'o', 'ɔ', 'w', 'ʃ', 'ʒ']),
  openVowel: Object.freeze(['a', 'ɛ', 'e', 'i']),
  nasalVowel: Object.freeze(['ã', 'ẽ', 'ĩ', 'õ', 'ũ']),
  tongue: Object.freeze(['t', 'd', 'n', 'l', 's', 'z', 'ɾ', 'ʁ', 'k', 'g', 'ɲ', 'ʎ', 'tʃ', 'dʒ']),
  glide: Object.freeze(['j', 'w'])
});

const NEUTRAL_VISEME = make('neutral', {}, { duration: 0.08 });

/** Look up a viseme; unknown phonemes rest at neutral. */
export function visemeFor(ph) {
  return VISEMES[ph] ?? NEUTRAL_VISEME;
}

/** A fresh target pose for a phoneme (callers may mutate their copy). */
export function visemePose(ph) {
  return { ...visemeFor(ph).target };
}

export default VISEMES;
