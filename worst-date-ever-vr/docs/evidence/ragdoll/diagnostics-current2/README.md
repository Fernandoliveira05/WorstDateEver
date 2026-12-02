# Ragdoll diagnostics — current fix pass (2026-12-01)

Browser run against the current working tree with the real player hand API.
The seated actor starts **animation-only** (`rigs: 0`); the first interaction
creates the rig. No diagnostic rig is forced during the idle sample.

## Seated idle (600 animation ticks)

- `state: animation`, `seated: true`, `rigs: 0`.
- No rigid-body tremble, no collider/floor clipping, no auto-ragdoll on sit.
- The actor remains owned by the existing idle animation and seat IK.

## Player hand presets (bistro, ragdoll threshold 3.9)

| Preset | First event | State after hit | Recovery / final | Max pelvis | Max head | Min self gap | Min floor gap | Deep contacts |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| tap 1.5 | chest, 1.63 / 1.80 sev (`push`) | `staggering` | animation 15.23 s | 0.070 m | 0.175 m | −0.009 m | −0.005 m | 0 |
| push 3.0 | chest, 3.08 / 3.38 sev (`slap`) | `staggering` | animation 15.17 s | 0.070 m | 0.136 m | −0.009 m | −0.005 m | 0 |
| slap 5.0 | chest, 3.01 / 3.30 sev (`slap`) | `staggering` | animation 15.13 s | 0.070 m | 0.328 m | −0.011 m | −0.010 m | 0 |
| punch 8.0 | chest, 4.13 / 4.46 sev (`slap`) | `ragdoll` | recovery 15.93 → animation 18.33 s | 0.121 m | 0.594 m | −0.012 m | −0.012 m | 0 |

A horizontal 4 N·s chest impulse still crosses the ragdoll threshold; the
direction/lever tests remain valid. `min self gap` and `min floor gap` are the
worst over the hit and settle. No contact was deeper than 2 cm
(`deepSelf = deepEnv = 0`). The residual 1–2 cm is the primitive-collider
penetration allowance, not whole-limb merging.

## Interaction harness (all venues)

`tools/npc-qa/interaction.mjs` starts every seated actor with `rigs: 0`.
All enter `ragdoll` on the strong sweep. In the current run:

- **bar and picnic** recover through `recovery` to animation;
- **bistro and sushi** settle `downed` on the floor with `fastest: 0`.
  This is the deliberate policy: a body that cannot physically get up within
  the recovery budget is not yanked into the chair or teleported into
  animation. A new hit wakes it and resets the settle timer.

Additionally:

- Slow sustained hand push: rig activated, chest moved 0.060 m, then returned
  to animation. No auto-rig and no clipping.
- Thrown prop: a real released bottle activates the rig and produces object
  impact events on the arm; state `ragdoll`.
- Far shove: the rig attempts recovery and re-seated in the current run.
- `npm test`: 184/184 passing.

Files: [diagnostics.json](diagnostics.json), [interaction-current.jsonl](../interaction-current.jsonl).
