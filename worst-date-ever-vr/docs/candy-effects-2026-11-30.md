# Candy-induced perception effects — 2026-11-30

## Profiles
| Candy | Effect | Exclusive content |
| --- | --- | --- |
| Paçoca | `nightmare` | Darkness, table spotlight, monster-face proxy on the date |
| Tamarindo | `psychedelic` | Hue/saturation shift, rainbow particles, monster hallucinations |
| Morango | `dreamlike` | Pastel palette, pink particles, soft glow |
| Hortelã | `potion` | Mint/teal palette, magic particles, cool light |

The registry is data-driven in `src/date/candy-effects.mjs`. Every profile has
its own onset, fog, particle kind, light priority and module flags. No candy is a
recolored copy of another profile.

## Lifecycle
- Effects are created only inside `createVenue` from the date handoff candy.
- States: `pending` → `activating` → `active`; `dispose()` sets `inactive`.
- The effect is ticked from the date venue and removed with the venue.
- Cleanup restores captured light intensities/colors, material colors, emissive
  values, opacity/transparency, scene fog and background, removes the face,
  spotlight, particles and hallucinations, and disposes cloned materials.
- `dispose()` is idempotent; calling it twice leaves `state = inactive`.

## Monster face
The Paçoca profile attaches a dark proxy face to the date's existing `Head` bone,
with the amber eyes/grin/teeth vocabulary of the existing corridor creature. The
proxy inherits head/neck animation and the procedural physical reactions; the
date's body, clothing, voice and dialogue are untouched.

## Hallucinations
Tamarindo preloads two `buildCorridorCreature` proxies. They are perception-only:
no colliders, no navigation impact, no damage. Spawning is interval-based,
positioned around the room, faded with material opacity and bounded to two.
Default interval is ~4–7 s; reduced-effects mode spaces it further.

## Accessibility
`reducedEffects()` lowers particle counts, fog density and effect strength,
and slows hallucination spawning. The manager still follows the same lifecycle.

## Debug
Open a date with a candy:
`?venue=bistro&candy=pacoca|tamarindo|morango|hortela`

The active stage exposes `candyEffects`, including `state`, `intensity` and
`debug` counters. `window.__wde.date.active().candyEffects.dispose()` tests
cleanup.

## Evidence
- [Candy effect contact sheet](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/evidence/candy/contact-sheet.png)
- [Paçoca](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/evidence/candy/02-pacoca.png)
- [Tamarindo](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/evidence/candy/02-tamarindo.png)
- [Morango](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/evidence/candy/02-morango.png)
- [Hortelã](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/evidence/candy/02-hortela.png)

## Verification
- `npm test`: 148/148 passing (two new candy registry tests)
- `npm run build`: success
- Chromium: all four profiles reached `active`, intensity `1`.
- Paçoca: fog density `0.058`, `faceVisible: true`, 396 environment materials,
  13 lights.
- Tamarindo: 1 particle system, 2 hallucination proxies (spawn lifecycle).
- Cleanup: state `inactive`, fog `null`, particles `0`, hallucinations `0`.

## Limitations
- These are desktop Chromium captures; WebXR stereo/comfort is not hardware
  validated.
- The monster face is a proxy, not a skinned facial replacement; it follows the
  head but does not drive facial blendshapes.
- The nightmare screenshot does not show the date's face because the date is
  still in its pre-seating “waiting” state in the headless session; the face
  proxy was confirmed present and visible in the manager debug state.
- Particle systems are simple `THREE.Points`, not GPU-instanced sprite sheets.
- No fullscreen post-processing; effects are world-space/material/light based.
