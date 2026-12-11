# Character impact audio (T7b) — mapping & evidence

Character hits now play a per-region, per-severity flesh bank instead of the old
constant wood knock, driven by the authoritative `ImpactEvent`
(`src/date/impact-event.mjs`). Ragdoll falls and get-up effort get their own
short banks. All samples are procedurally synthesised in-repo (numpy + ffmpeg),
CC0, mono 48 kHz Vorbis — see `measurements.md` for per-file numbers and the
`spectrogram-*.png` contact sheets for the head / torso / leg spectral shapes.

## Region × severity → bank

`src/date/character-hit-audio.mjs` maps the six actor regions onto four recorded
groups and the normalised 0..1 severity onto three tiers:

| region (event) | group | light | medium | hard |
|---|---|---|---|---|
| head | `head` | `character.head.light` | `character.head.medium` | `character.head.hard` |
| torso / pelvis / hips | `torso` | `character.torso.light` | `character.torso.medium` | `character.torso.hard` |
| armL / armR / handL / handR | `arm` | `character.arm.light` | `character.arm.medium` | `character.arm.hard` |
| legL / legR / feet | `leg` | `character.leg.light` | `character.leg.medium` | `character.leg.hard` |

Severity thresholds: `< 1/3` light · `< 2/3` medium · `≥ 2/3` hard. Gain curve
`0.30 + 0.70 · severity^0.70` (monotone, bounded 0..1).

Ragdoll sounds: `character.fall` (trunk ground impact) and `character.recovery`
(get-up effort grunt/breath).

## What was removed / changed

- `src/date/npc-physical.mjs`: the `audio('impact', …)` call no longer passes a
  speed-based `intensity` guess — it forwards the frozen `ImpactEvent`, and the
  hit point is a three.js vector so the HRTF path never trips on a cannon vec3.
- `src/date/venue-impacts.js`: a prop striking a ragdoll body no longer plays its
  own material knock (the duplicate "wood" sound). The character flesh bank owns
  that contact.
- `src/audio-design.mjs`: new `playCharacterHit(event)` / `playCharacterCue(bank)`
  play the `character.*` bank HRTF-positioned at the hit point, with a cloth-thud
  fallback when a bank is missing.
- `src/main.js` `venueSound`: routes `impact`+event, `ragdoll_fall` and
  `ragdoll_recovery` to those methods.
- `src/date/npc-ragdoll.mjs`: emits `onRagdollSound` on trunk ground contact and
  on entering `recovery` (physics behaviour unchanged).

## Files

- code: `src/date/character-hit-audio.mjs`, edits above
- samples: `public/assets/audio/sfx/character/` (42 files)
- catalog: `content/shared/audio-design.json` (`samples.files` + `samples.banks`)
- credits: `public/assets/audio/ATTRIBUTION.md`
- generators/measurement: `tools/audio/synthesize-character-hits.py`,
  `tools/audio/measure-character-hits.py`
- tests: `tests/character-hit-audio.test.mjs`
