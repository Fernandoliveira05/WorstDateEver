# Tracked-hand hold lag in the venue

## Evidence screenshots

- [before-frame-times.png](before-frame-times.png) — Per-frame scene tick cost while holding the cup in the bar with a tracked hand vs. a controller **before** the fix (hand mean 7.48 ms / p95 11.9 ms; controller mean 1.65 ms / p95 2.4 ms).
- [before-hold-hand.png](before-hold-hand.png) — Player-eye stereo screenshot mid-hold with Quest hand tracking in the bar before the fix.
- [before-hold-controller.png](before-hold-controller.png) — Player-eye stereo screenshot mid-hold with a controller in the same bar view before the fix.
- [after-frame-times.png](after-frame-times.png) — Per-frame scene tick cost while holding the same cup **after** the fix (hand mean 1.76 ms / p95 2.5 ms; controller mean 1.60 ms / p95 2.4 ms).
- [after-hold-hand.png](after-hold-hand.png) — Player-eye stereo screenshot mid-hold with Quest hand tracking in the bar after the fix (same viewpoint).
- [after-hold-controller.png](after-hold-controller.png) — Player-eye stereo screenshot mid-hold with a controller in the same bar view after the fix.

## Measured numbers

Probe: `node tools/game-qa/fixes/hand-hold-lag.mjs dist` (from `worst-date-ever-vr/`, after `npm run build`). It boots `?xremu=1&opening=off&venue=bar`, enters VR through the real button, grabs the bar `cup` through the real IWER hand/controller input path, then measures `bedroom.tick` for 3 s while moving the hand/controller gently. Renderer `render()` is stubbed during timing so numbers are main-thread scene tick cost.

| Build | Tracked hand mean (median / p95 / max) | Controller mean (median / p95 / max) | Hand / controller |
| --- | --- | --- | --- |
| Base (before) | **7.479 ms** (8.9 / 11.9 / 15.1) | **1.651 ms** (1.4 /2.4 / 6.0) | **4.53×** |
| Base + one-line `bedroom-physics.js` TDZ fix only | **8.422 ms** (9.8 / 13.6 / 15.6) | **2.408 ms** (2.3 / 3.7 / 6.8) | **3.50×** |
| **After this fix** | **1.756 ms** (1.7 / 2.5 / 6.3) | **1.599 ms** (1.5 / 2.4 / 4.3) | **1.10×** |

The one-line TDZ fix in `src/bedroom-physics.js:1019` (`rotation: orientation`) was measured separately by building base + that line only. The venue bar path still spent ~8 ms per hand-held tick afterwards, so that was not the remaining cause here; this branch does not duplicate that change.

A CPU profile of the base hand-hold path (`dist-prof`, 0.5 ms sampling) showed `poseAvatar` in ~78% of scene-tick samples (2296 / 2923) and `solveContact` in ~76% (2230 samples), dominated by its finger-grid `evaluate()` and `fitThumb()` loops and `proxy.partDistance` surface checks.

## Root cause

With Quest hand tracking in a venue, a held prop takes the adaptive-hold path:

1. `src/main.js:2718-2719` clears `tracked: null` for a tracked hand holding a dated prop.
2. `src/date/venue.js:3996-3999` returns the adaptive hold's `heldProxy` (`prop.grasp`) for that pose.
3. `src/avatar-hands.js:697-718` (base) sees `heldBody + heldProxy + !tracked` and synthesizes a fitted `contactGrip { fit: true }`. When its cache misses, `src/avatar-hands.js:725-726` calls `solveContact()`.

`solveContact()` brute-forces each finger over `5³ × 5` flexion/splay candidates plus a `3⁴` fine search, a 10-azimuth thumb contact search with bisection, and repeated surface/clearance samples. That is acceptable once at grab time, but the adaptive-grip cache invalidated almost every frame:

- base `src/avatar-hands.js:709-710` considered the prop moved when the relative position changed by more than **1 mm** (`distanceToSquared > 1e-6`) or the relative rotation by more than **~0.026°** (`|dot| < 1 - 1e-7`).
- The held prop is driven by its Cannon physics body, so it trails the tracked wrist by sub-centimetre/sub-degree tracking error every frame during a normal hold. In the probe the relative pose jitter reached ~2.1 cm / 0.15 rad over normal motion, so the cache missed continually and the full finger solver ran every frame.
- Controller holds never enter this synthetic adaptive-grip branch (they use the authored/non-adaptive path), which is why controller holding stayed fast.

## Fix

`src/avatar-hands.js:272-277` and `src/avatar-hands.js:715-719`: keep the existing cached fitted grip for adaptive holds and compute the actual relative rotation angle, only re-running `solveContact()` when the prop visibly settles/slips relative to the hand beyond **4 cm** or **0.35 rad (~20°)**. This covers measured physics/tracking jitter, retains re-fitting for real slips or mode changes, and leaves the controller path untouched.

## Probe

`tools/game-qa/fixes/hand-hold-lag.mjs` accepts an optional build directory (`dist` by default), `--json <file>` for raw per-frame samples, and `--shots <dir> --label before|after` for the mid-hold screenshots. Run from `worst-date-ever-vr/`:

```sh
npm run build
node tools/game-qa/fixes/hand-hold-lag.mjs dist
node tools/game-qa/fixes/hand-hold-lag.mjs dist --shots docs/fixes/hand-hold-lag --label after
```
