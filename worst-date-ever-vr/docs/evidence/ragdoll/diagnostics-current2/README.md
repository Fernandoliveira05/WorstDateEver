# Ragdoll diagnostics — current fix pass (2026-12-01)

Browser run against the current working tree with the real player hand API.
The seated actor starts **animation-only** (`rigs: 0`); the first interaction
creates the rig. No diagnostic rig is forced during the idle sample.

## Seated idle (600 animation ticks)

- `state: animation`, `seated: true`, `rigs: 0`.
- No rigid-body tremble, no collider/floor clipping, no auto-ragdoll on sit.
- The actor remains owned by the existing idle animation and seat IK.

## Player hand presets (bistro)

| Preset | First event | State after hit | Recovery / final | Max pelvis | Max head | Min self gap | Min floor gap | Deep contacts |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| tap 1.5 | chest, 1.44 / 1.60 sev (`push`) | `staggering` | animation 15.23 s | 0.070 m | 0.154 m | −0.009 m | −0.013 m | 0 |
| push 3.0 | chest, 3.08 / 3.38 sev (`slap`) | `ragdoll` | recovery 15.90 → animation 18.30 s | 0.092 m | 0.592 m | −0.015 m | −0.008 m | 0 |
| slap 5.0 | chest, 3.25 / 3.61 sev (`slap`) | `ragdoll` | recovery 15.83 → animation 18.23 s | 0.142 m | 0.622 m | −0.018 m | −0.009 m | 0 |
| punch 8.0 | chest, 4.13 / 4.46 sev (`slap`) | `ragdoll` | recovery 15.90 → animation 18.30 s | 0.112 m | 0.640 m | −0.013 m | −0.016 m | 0 |

`min self gap` and `min floor gap` are the worst over the hit and settle. No
contact was deeper than 2 cm (`deepSelf = deepEnv = 0`). The residual 1–2 cm
is the primitive-collider/penetration allowance, not whole-limb merging.

## Other current checks

- `tools/npc-qa/interaction.mjs`: bistro/sushi/bar/picnic start with `rigs: 0`.
  All enter `ragdoll`; bistro/bar/picnic recover to animation; sushi settles
  `downed` with `fastest: 0` (head on the floor, no fake lift).
- Slow sustained hand push: rig activated, chest moved 0.060 m, then returned
  to animation. No auto-rig and no clipping.
- Thrown prop: a real released bottle activates the rig and produces object
  impact events on the arm; state `ragdoll`.
- Far shove: the rig attempts recovery and either re-seats or settles downed;
  the current run re-seated and returned to animation.
- `npm test`: 184/184 passing.

Files: [diagnostics.json](diagnostics.json), [interaction-current.jsonl](../interaction-current.jsonl).
