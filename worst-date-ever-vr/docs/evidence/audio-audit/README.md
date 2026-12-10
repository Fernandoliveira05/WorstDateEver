# Audio audit (2026-12-07)

Every in-game sound checked for: where it plays (3D), how loud, whether walls
muffle it, and whether it sounds like what is happening.

## How it was measured

- `tools/game-qa/audio-audit.mjs <dist> <out> [venue...]` runs a production
  build (`?perf`) in headless Chromium. `lib/audio-tap.mjs` records each sound
  at its own HRTF panner (post-distance, post-occlusion), so one sound is
  measured without the rest of the mix. The listener pose is locked to the
  player's seat, with the emitter turned 90° left, 90° right, and from 1.2 m.
- `tools/audio-audit/measure.py`: level, interaural level difference (ILD) and
  high-frequency tilt per take.
- `tools/audio-audit/classify.py`: calls the audio-intelligence-mcp server
  (github.com/DNSdecoded/audio-intelligence-mcp 0.1.3, PANNs CNN14 on AudioSet)
  over MCP stdio: `detect_audio_events` + `extract_audio_features`.
  `judge.py` compares the labels with what each file is named after.

Files: `before-7e82ed0.json` (qa/comprehensive-revision, before fixes),
`after-main.json` (origin/main 8211a32 + fixes), `content-labels*.json`.

## Fixed

| Problem | Root cause | Fix |
|---|---|---|
| Kitchen behind the wall, street behind the window: heard as if nothing were in between | Venue emitters had no occlusion path (only bedroom/corridor did) | `src/date/venue-occlusion.js`: wall-only triangle grid (6-33 k tris), ray head→emitter, wall −12 dB/800 Hz, window −7 dB/2.6 kHz; lowpass+gain per emitter in `audio-design.mjs` |
| Bistro clock tick came from outside the room | `Relogio_Parede` anchor at z 6.94, 0.7 m behind the clock face (wall z 6.28-6.48) | `cantina.js`: anchor on the face (z 6.18) |
| Bar music came from the empty street | Catalogue anchor `jukebox` does not exist; fell back to [4.55, 1, -4.75] | Music from the counter (`boteco-counter`) |
| Eating played a drink sip | Bulk sample mapping (05bc23a) overrode the procedural chew | `eat`, `interaction_bite` → `synth:eat` |
| "Deu match" and every bedroom teleport played a horror stinger | Same bulk mapping | Sample removed; procedural chord / teleport tone |
| Date entrance chime was a UI click | Same | Sample removed; procedural chime |
| Picnic basket lid silent | `volume: 0` | 0.45 |

Regression tests: `tests/venue-occlusion.test.mjs`, `tests/audio-content-match.test.mjs`.

## Verified correct (runtime)

- Every positioned emitter in bistro/sushi/bar flips ear when the head turns
  (ILD sign matches geometry); NPC speech comes from the NPC head (±6 dB).
- Diegetic one-shot events are spatialised through pooled HRTF panners;
  non-diegetic UI is centred.
- The bedroom hum and horror-score oscillators running during dates are gated
  (<1 % of the mix); not audible.

## Open (needs a human ear or an asset)

- `bistro-fan-01` (PR #23) is labelled "Gong" for all 20 s; `bistro-kitchen-01`
  "Gong/Timpani". Both have a low-pass baked in; the kitchen one also fakes the
  wall, which is now done at runtime (double muffling). Re-export without the
  baked filter.
- `wind-leaves-01/02` labelled rain (0.74/0.63), `wind-leaves-03` dog (0.54).
- `drawer-open-02` (now used by the basket) "animal roar" 0.30;
  `rolling/wood-02` "roaring animal" 0.61; `scrape/plastic-02` "dog panting"
  0.68; `door-creak-02/03` animal / burping; `sip-01` burping.
- Park: the three bird emitters in the trees are `source: "todo"`; the park has
  no positioned sound at all.
- Never triggered and silent: `waiter_arrives`, `date_leaves`, `heartbeat`,
  `night_falls`, `phone_notification`, … (volume 0, no call site).
- 102 short clips (median 0.55 s) were inconclusive for the classifier.
