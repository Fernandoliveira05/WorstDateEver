# JALI lip-sync engine for Brazilian Portuguese

Date: 2026-12-02
Scope: `src/face/face-params.mjs`, `src/face/ptbr-g2p.mjs`,
`src/face/visemes.mjs`, `src/face/jali.mjs`
Tests: `tests/jali.test.mjs`

## What this is

A pure-JavaScript, DOM-free, three.js-free lip-sync engine for the WebXR
date scenes. It turns a Brazilian Portuguese caption (plus optional
character-level timestamps from ElevenLabs `/with-timestamps`) into a stream
of face-parameter values that a rig can consume every frame.

The design follows the published JALI model:

> Pif Edwards, Chris Landreth, Eugene Fiume, Karan Singh.
> "JALI: An Animator-Centric Viseme Model for Expressive Lip Synchronization."
> ACM SIGGRAPH 2016.

This is an independent implementation of that published model. **JALI's
commercial animation software is not used anywhere in this project.**

JALI's central idea is that speech motion is driven by two animator-facing
control axes rather than by raw phoneme keyframes:

- **JA — jaw activation**: how much the jaw opens. High in loud, projected
  speech; low in quiet or whispered speech.
- **LI — lip activation**: how much the lips shape the sound. High in precise,
  whispered or exaggerated speech.

Visemes are *targets* articulated by these two controls, and neighbouring
gestures overlap. The result keeps bilabial closures readable at fast rates
while still allowing the mouth to sound "loud" or "quiet" without re-recording
animation.

## Files and responsibilities

| File | Responsibility |
| --- | --- |
| `src/face/face-params.mjs` | Shared flat 0..1 parameter contract and blend helpers. |
| `src/face/ptbr-g2p.mjs` | Rule-based pt-BR grapheme-to-phoneme with source character spans. |
| `src/face/visemes.mjs` | Phoneme → viseme target table with JALI attributes. |
| `src/face/jali.mjs` | Co-articulation, JA/LI style, sampling, emotion overlay, blinking. |
| `tests/jali.test.mjs` | G2P, viseme, timing, continuity, style and blink tests. |

Everything is an ES module (`.mjs`). `sample()` does not read the DOM and does
not import three.js, so the same code runs in browser and `node --test`.

## Face parameter contract

`FACE_PARAMS` is the single flat list every subsystem writes to:

```
jaw, lipOpen, lipWidth, lipRound, lipPress, lowerLipTuck, upperLipRaise,
tongueUp, smile, frown, sneer, blinkL, blinkR, browRaise, browFurrow,
browSad, cheekPuff
```

All values are normalised to `0..1`. `neutralFace()` returns all zeros.
Helpers (`blendFace`, `scaleFace`, `addFace`, `clampFace`) write into a
caller-owned pose, which keeps the hot path allocation-light.

```js
import { neutralFace, blendFace } from './src/face/face-params.mjs';

const mouth = neutralFace();
const smiling = { ...neutralFace(), smile: .6 };
blendFace(mouth, mouth, smiling, .35); // writes into `mouth`
```

## Brazilian Portuguese G2P

`g2p(text)` returns an array of `{ ph, chars: [start, end) }`. `chars` indexes
the **original** caption string, so a phoneme can be timed directly from
ElevenLabs character timestamps. Digraphs occupy both source characters;
nasal vowels span the vowel plus its coda letter.

Handled rules:

- digraphs: `lh → ʎ`, `nh → ɲ`, `ch → ʃ`, `rr → ʁ`, `ss → s`;
- `qu/gu` before `e/i` loses the `u` (`que → k i`), otherwise it becomes a
  `k w` / `g w` sequence;
- `ç → s`; `c` before `e/i → s`; `g` before `e/i → ʒ`;
- `x` variants approximately: word-initial and post-vocalic `x → ʃ`,
  `ex-` before a vowel `→ z`, otherwise `→ s`;
- intervocalic `s` and `s` before a voiced consonant `→ z`; final `z → s`;
- silent initial/standalone `h`;
- nasals `ã õ` and coda `am/em/im/om/um` (`cantar → k ã t a ɾ`,
  `bem → b ẽ j`, `pão → p ã w`);
- final `-e → i` and `-o → u` (`cidade → s i d a dʒ i`, `gato → g a t u`);
- `t/d` before final `e` or before `i` palatalise: `noite → n o j tʃ i`,
  `cidade → s i d a dʒ i`;
- accents: `á é ê í ó ô ú` (plus `à â ã õ ü`);
- punctuation becomes a pause phoneme: `|` for commas/short marks,
  `‖` for `. ? ! …` and long marks;
- a digit becomes one neutral `ə` run instead of inventing a reading of
  "R$ 1.299".

The exact phoneme inventory is documented at the top of
`src/face/ptbr-g2p.mjs`.

Example:

```js
g2p('Oi, tudo bem?');
// o j | t u d u b ẽ j ‖
// with chars spans such as "em" -> [10, 12)
```

## Viseme table

Each viseme has a target pose over `FACE_PARAMS` plus JALI attributes:

- `lipHeavy`: bilabial, labiodental, rounded and post-alveolar gestures;
- `tongueOnly`: consonants whose lips should follow neighbouring vowels;
- `closure`: a hard bilabial closure;
- `duration`: the base duration used when no alignment is available.

| Class | Phonemes | Main pose | JALI attributes |
| --- | --- | --- | --- |
| Bilabial | `m b p` | `lipPress .95`, `lipOpen .02`, `lipWidth .28` | lip-heavy, hard closure |
| Labiodental | `f v` | `lowerLipTuck .86`, `lipPress .34` | lip-heavy |
| Rounded | `u o ɔ w` | `lipRound .72–.95`, narrow width | lip-heavy |
| Post-alveolar | `ʃ ʒ` | `lipRound .64`, `tongueUp .55` | lip-heavy |
| Open vowels | `a ɛ e i` | jaw `.84 .58 .38 .17`, width `i > a` | jaw/lip |
| Nasal vowels | `ã ẽ ĩ õ ũ` | oral shape with slightly less jaw | jaw/lip |
| Glide | `j` | narrow opening, wide spread | jaw/lip |
| Stops | `t d k g` | `jaw .22–.31`, `tongueUp .40–.84` | tongue-only |
| Nasal consonants | `n ɲ` | low jaw, high `tongueUp` | tongue-only |
| Liquids | `l ɾ ʎ` | `tongueUp .58–.68` | tongue-only |
| Fricatives | `s z` | `tongueUp .74`, minimal lips | tongue-only |
| Uvular | `ʁ` | `tongueUp .38`, small jaw | tongue-only |
| Affricates | `tʃ dʒ` | spread + `tongueUp`, light rounding | tongue-only |
| Neutral digit | `ə` | gentle open jaw | jaw/lip |
| Pauses | `|` `‖` | neutral | pause |

Tongue-only gestures deliberately start with small lip values. The engine
lends them the lip shape of the nearest vowel within 250 ms, so `/s/` between
two rounded vowels does not reset the mouth to a spread shape.

## Timing and co-articulation

### With alignment

`createJaliTrack(text, alignment)` uses
`alignment.characters/starts/ends` (seconds). Each phoneme's `chars` span maps
to the first and last source character with a finite timestamp. If the
alignment array length differs from the caption (some providers drop spaces),
indices are mapped proportionally.

Punctuation pauses use the real silent gap between the previous and next
phoneme, capped at the audio end. Leading silence before the first aligned
character is preserved.

### Without alignment

`createJaliTrack(text)` estimates speech at **13 phonemes per second**, then
adds the explicit punctuation pauses. `{ duration }` fits the full utterance
(including pauses) to a known audio length; `{ rate: 2 }` halves the estimated
duration. With alignment, timestamps are audio truth and `duration` only acts
as a lower bound.

### Gesture envelopes

Every viseme becomes a segment with:

- anticipation before its phoneme (about 120 ms for lip-heavy gestures and
  vowels, 70 ms for tongue-only gestures);
- a hold across the phoneme;
- decay after it (about 150 ms lip-heavy, 90 ms tongue-only).

The envelopes are smoothstep curves, so velocity is continuous at both ends.
Lip-heavy segments get higher blend priority. Labiodentals release early
(about 80 ms) so a /v/ does not unround the following /o/. Bilabial closures
get the highest priority *and* a post-blend closure pass (`lipPress ≥ .94`,
`lipOpen` forced nearly shut, `lipWidth → .30`) so an `m/b/p` remains readable
even when a fast alignment gives it only 30 ms. Closures use a tighter
40 ms attack/release for that forced pass, otherwise the hard `lipPress`
target would smear across the neighbouring vowel.

Other rules:

- duplicate adjacent phonemes merge when the gap is under 50 ms;
- very short gestures reduce their blend weight and amplitude instead of
  being dropped;
- tongue-only gestures inherit nearby vowel lip targets;
- a weighted average is faded by the strongest active envelope, which removes
  boundary pops without damping the core pose.

### JA / LI

`style: { ja, li }` sets the static axes (defaults 0.8/0.9, clamped to
0..1). At sample time, `{ level }` (speech RMS, 0..1) modulates them:

- louder → higher effective JA, so more jaw opening;
- quieter/whispered → lower effective JA and higher effective LI, so the
  lips do more of the work.

`jaw` and `lipOpen` follow the jaw scale; `lipWidth`, `lipRound`, `lipPress`,
`lowerLipTuck` and `upperLipRaise` follow the lip scale. `tongueUp` is kept
because tongue articulation is not one of JALI's two visual axes.

## API

```js
import {
  createJaliTrack, emotionLayer, createBlinker
} from './src/face/jali.mjs';
import { neutralFace } from './src/face/face-params.mjs';

// alignment is optional; null/undefined means "estimate from text".
const track = createJaliTrack('Oi, tudo bem?', {
  characters: ['O','i',',',' ','t','u','d','o',' ','b','e','m','?'],
  starts: [0, .09, .18, .24, .30, .38, .45, .53, .60, .66, .74, .84, .98],
  ends:   [.09, .18, .24, .30, .38, .45, .53, .60, .66, .74, .84, .98, 1.10]
}, {
  duration: 1.10,
  rate: 1,
  style: { ja: .8, li: .9 }
});

const face = neutralFace();
track.sample(0.42, face, { level: 0.7 }); // writes the mouth pose
track.sample(track.duration + 0.2, face);  // relaxed to neutral
```

`track` exposes:

- `duration` — seconds;
- `sample(t, out, { level })` — fills `out` and returns it; no per-call array
  allocation when `out` is supplied;
- `phonemes` — `{ ph, chars, start, end }` for debugging and tests;
- `visemes` — merged viseme segments;
- `style` — effective `{ ja, li }`.

### Emotion overlay

```js
emotionLayer('laugh', .8, face); // adds smile/brow raise; does not touch jaw
emotionLayer('startle', 1, face); // brow raise + slight brow sad
emotionLayer('middle_finger', 1, face);
emotionLayer('none', 1, face); // no-op
```

Only `smile`, `frown`, `sneer`, `browRaise`, `browFurrow` and `browSad` are
written, so the expression layer can be combined with the speech pose. Layers
exist for the director's emotions (`neutral`, `curious`, `warm`, `awkward`,
`surprised`, `annoyed`, `embarrassed`) and the animation gestures (`laugh`,
`smile`, `startle`, `look_away`, `wave`, `sip`, `eat`, `impact`,
`middle_finger`, `nod`, `shrug`, `clap`, `reach`, `none`).

### Blinker

```js
const blinker = createBlinker({ random: Math.random });
blinker.update(dt, face); // writes blinkL / blinkR
```

Blinks occur every 2–6 seconds, last 130–180 ms, and have a 16% chance of a
double blink about 80–130 ms after the first. The two eyes differ by a few
percent in amplitude so they do not look mechanical.

## Tests

`tests/jali.test.mjs` covers:

- G2P for every required example plus digraph spans, nasals and accents;
- viseme classes, nasal-vs-oral jaw differences and lip/tongue separation;
- bilabial `lipPress > .8` for "mamãe" under a 30 ms-per-character alignment;
- rounded lips for "você";
- 1 ms sample continuity over a full caption;
- relaxation to neutral before/after the clip;
- alignment-driven vs estimated timing, rate and explicit duration;
- JA/LI style axes and runtime loudness;
- blink statistics over a simulated minute and a deterministic double blink.

Run:

```sh
npm test
npm run build
```
