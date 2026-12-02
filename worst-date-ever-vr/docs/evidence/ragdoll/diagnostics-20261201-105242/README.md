# Ragdoll browser diagnostics — 2026-12-01

Run against **c1bbedf** (`fix: sample fresh XR hand joints across reused frames`) in a
detached worktree, because the root checkout had uncommitted trigger/solver edits.
Those in-progress edits are **not** part of these numbers. Rerun after they land.

- Browser: Chromium 156 headless, ANGLE/SwiftShader, 1280×720
- Server/CDP: private ports `5391` / `9391`
- Sim step: `date.tick(1/30)`, Cannon `world.step(1/90, dt, 5)`; all times below are
  simulation seconds (`world.time`), not wall clock
- Scene: `?venue=bistro&debug=ragdoll`, date rig only, menu closed

## Headless regression

`node --test tests/npc-ragdoll.test.mjs tests/date-seating.test.mjs tests/npc-physical.test.mjs tests/venue-impacts.test.mjs`
→ **14 pass / 0 fail**, 0.49 s (`headless-tests.log`).

## Seated idle (20 s, 600 ticks)

| Metric | Observed |
|---|---|
| State / seated flag | `active` / `seated=true`, no transitions |
| Pelvis drift | **0.1 mm** |
| Head / chest travel (idle animation) | 0.249 m / 0.193 m |
| Max COM offset vs support | 0.169 m (support radius 0.31 m) |
| Instability | 0.0 |
| Peak angular speed | **26 rad/s clamp**, upperArmR |
| Physics-vs-reference error at end | footL 0.381 m, handL 0.322 m, head 0.181 m, chest 0.117 m, pelvis 0.074 m |

**Clipping during idle:** footL dipped to **y = −0.0283 m** (2.8 cm through the
floor) transiently; upperArmR overlapped a static wood collider by up to
**2.3 cm**; 2 deep environment contacts total. Final sample is clean
(footL bottom −0.0002 m). No ragdoll self-contacts during idle.

## Player hand hits (sweep through chest, 5 kg hand proxy)

| Preset | First contact | Latency | Contact impulse / severity | Contacts | Ragdoll→recovery | Recovery→seated | Impact→seated |
|---|---|---|---|---|---|---|---|
| tap 1.5 m/s | chest | 200 ms (6 ticks) | 4.84 / 5.55 (`punch`) | 1 | 1.93 s | 2.40 s | **4.33 s** |
| push 3.0 | handL | 133 ms (4) | 1.40 / 4.17 (`slap`), then chest 10.41 / 11.54, chest 3.80 / 3.83 | 3 | 2.53 s | 2.40 s | **4.93 s** |
| slap 5.0 | handL | 100 ms (3) | 1.10 / 3.30 (`slap`), then chest 10.28 / 11.81, chest 4.35 / 4.86 | 3 | 2.23 s | 2.40 s | **4.63 s** |
| punch 8.0 | handL | 133 ms (4) | 0.78 / 2.33 (`slap`), then chest 8.30 / 8.92, head 2.27 / 4.47, neck 1.16 / 3.54 | 4 | 2.30 s | 2.40 s | **4.70 s** |

- Every preset (**including the 1.5 m/s tap**) entered `ragdoll` immediately.
  The tap's 5 kg proxy against the 8 kg chest produced severity 5.55, above the
  3.2 ragdoll limit, so the event is classified `punch` even though the hand
  speed classifier called it a `tap`.
- Peak pelvis / head displacement: tap 0.158 / 0.602 m, push 0.222 / 0.752 m,
  slap 0.120 / 0.470 m, punch 0.207 / 0.622 m.
- Recovery always ended `seated`, seat anchor re-attached, but the recovered
  pelvis is **0.09–0.11 m lower** and **0.10–0.20 m away** from the pre-hit
  pose (tap 0.102 m, push 0.101 m, slap 0.204 m, punch 0.098 m).
- Post-recovery reference error remains large: footL 0.28–0.57 m, torso/head
  0.14–0.25 m.

**Clipping during hits:** floor/foot up to −1.5 cm, static wood up to −1.9 cm,
and transient self-overlap up to **−9.0 cm (handL↔chest, push)** with 10 deep
self-contacts on the impact frame. Self-overlap resolves as the body settles.

## Visual harness (existing `video.mjs`)

| Scenario | Result |
|---|---|
| `fall` (3×55 pelvis impulse) | ragdoll at frame 1, recovery at frame 36, still `recovery` at frame 40 on the floor (pelvis y 0.23, head y 0.49) |
| `push` (30-tick hand push) | ragdoll at frame 6, still `ragdoll` at frame 49 (head y 1.01, pelvis y 0.54) |
| `gravity` (muscles off) | ragdoll at frame 1, head descends 1.09 → 0.90 m over 80 ticks |
| `walking` (fast hand hit before a rig exists) | sensor path created the rig at frame 1 and entered `ragdoll`; standing pelvis y 0.96, head y 1.49 |

## Acceptance / impulse / object / direction snapshots

- `A_gravity`: state after 90 ticks `ragdoll` (not recovered), head 1.083 → 0.115 m, drop 0.969 m.
- `B/C` ±4 chest impulse: `ragdoll`, chest Δ +0.037 / +0.015 / −0.005 m; immediate chest velocity ±0.5 m/s.
- `G` sustained push: `ragdoll`, chest Δz −0.098 m, head Δz −0.096 m, pelvis Δz +0.003 m.
- `I` objects: wine glass (0.16 kg) → `partial`, chest impulse 0.95; bar bottle (0.31 kg) → `ragdoll`, chest 1.76 + head 2.10.
- `L` recovery: ragdoll→recovery at tick 5, recovery→seated at tick 77, final seated pelvis `[0.16, 0.53, −1.29]`.
- `O` animation ownership: worst angle error 0.00022 rad, pass.

## Evidence files

- `summary.json` — condensed machine-readable results
- `diagnostics.json` — per-tick idle series, every hit row/event, recovery series
- `acceptance.json`, `impulse-results.json`, `object-results.json`, `direction-results.json`
- `idle/000-start.png`, `idle/020-end.png`
- `hit-{tap,push,slap,punch}/{000-idle,010-contact,020-recovered}.png`
- `{fall,push,gravity,walking}/frames.json`, `contact.png`, `clip.mp4`
- `*-run.log`, `headless-tests.log`

## Method caveats

- Clipping is a signed contact gap read from `world.contacts` after each tick.
  Values below −0.02 m are counted as deep and include transient solver slop.
- Self-gap only covers non-adjacent ragdoll bodies; directly jointed bodies have
  connected collision disabled by design.
- Hit sweep speeds are controller/target speeds; contact impulse/severity come
  from the solver and can hit several parts in one sweep.
- Recovery drift is expected to be partly persistent because the rig re-anchors
  the seat at the recovered pelvis position.
