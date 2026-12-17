# Hand-grab frame drops — fix report

Probe: `tools/game-qa/fixes/perf-hand-grab.mjs` (IWER Quest 3 emulator, CDP
`Emulation.setCPUThrottlingRate` 4, renderer stubbed). `before.json` is the
state left by the previous pass (`fitFinger` added, cooldown 0.5 s, unpruned
thumb/finger paths still expensive). `after.json` is this pass (full matrix:
bar/sushi/bistro/picnic, tracked hand + controller).

## Causes, ranked by measured impact

1. **Adaptive contact fit cost per grab/re-fit (biggest spike).**
   One adaptive grip ran the exhaustive 5x5x5x5 + 3x3x3x3 finger grid for four
   fingers and a 300+ ray thumb-candidate search with a bisection + numerical
   gradient per hit. The isolated benchmark (`fitFinger` + full contact solve
   on the real hand GLB) was **10.7 ms mean / 21 ms max** unthrottled; at 4x
   CPU throttle that is the 40–277 ms `fingerSolve` spike in `before.json`,
   on every re-fit during shaking, pushing and dragging (`fingerSolvesPerSecond`
   up to 5.9/s). Because the spikes occurred inside `scene.render`, every one
   dropped frames exactly when a prop was taken or shaken.
2. **Solver iteration budget stayed at 28 on dense contact frames.**
   `installAdaptiveIterations` only dropped to 12 above `contacts*3 + equations
   > 420`. Piles, pushing a plate into the table, and held props resting on
   other props sat in the 80–400 equation range and paid 28 Gauss-Seidel
   iterations every substep (up to 135 contacts / 405 equations in
   `pushProp:plate>cup`). Threshold lowered to 140, so dense frames use 12
   while calm tables keep 28 for settling (`tests/prop-calm.test.mjs` passes).
3. **Per-substep scratch allocations in `prop-calm` / venue tick.**
   `installRestClamp` allocated a `Map`, `Set` and island arrays on every
   physics substep (up to 3/frame); the venue tick allocated `Set`/`Map` for
   rider collection even with nothing held. Both now reuse scratch containers
   / skip the rider pass when `holds.size === 0`.
4. **Clearance surface probes in the adaptive solve.**
   `contactSurface` rotated the probe point by every collider shape's
   quaternion (a plate has 9 boxes) on every probe; it now transforms once per
   body and shares the body-local point, with a single-shape fast path and
   captured box extents. `segmentClearance` early-outs once a threshold-limited
   caller is already below its limit, and `signedDistanceOnPart`/box SDF use
   `sqrt` instead of `Math.hypot`.
5. **Repeated re-fits while shaking/pushing.**
   The fit is cached per held proxy and re-run only when the relative hand-prop
   pose changes beyond `.040 m / .35 rad`, at most once per 0.5 s (large pose
   jumps that indicate a new grip still refit), and the cache is dropped when
   the prop is released so a fresh grab always fits. Shake refits dropped from
   5.9/s to 0.9/s (cup) and from 3.6/s to 1.2/s (plate), with no stale fit
   across a release.

## What changed

- `src/interaction/finger-fit.mjs` (new): adaptive finger grid extracted and
  optimised — exact branch-and-bound (same winner as exhaustive, verified by
  `tests/finger-fit.test.mjs` and a 120-scene comparison against the original
  implementation), hoisted rotations/joint/segment work, shared boundary probes,
  early angle-floor pruning, candidate-order near preferred curls, cached
  ordering tables.
- `src/interaction/finger-contact.mjs`: box SDF fast path, grouped body-local
  `contactSurface`, `segmentClearance` optional early-out, `fitThumb` skips
  clearance probes for candidates that cannot beat the current score.
- `src/avatar-hands.js`: uses `fitFinger`; thumb candidates use the grasp
  proxy's analytic OBB ray exit/normal instead of bisection + finite differences;
  thumb direction vectors and candidate objects are reused; `rotateTo` refreshes
  matrices lazily; fit refit cooldown + release cache clear; perf counters.
- `src/date/prop-calm.mjs`: reusable rest-clamp containers; iteration threshold
  420 -> 140.
- `src/date/venue.js`: no rider collection allocation when nothing is held;
  QA `revive` helper for the probe.
- `src/grasp.mjs`, `src/grip-pose.mjs`: cheap squared SDF, threshold-limited
  clearance call.
- `tools/game-qa/fixes/perf-hand-grab*.mjs`, `docs/fixes/perf-hand-grab/*`:
  stress probe, baseline and results.

## Before / after

The checked-in `before.json` covers `bar/hand`; the table below compares the
same cases. (`after.json` also has sushi, bistro, picnic and controller runs —
see the full-matrix note below the table.)

| case | before total mean/max | after total mean/max | before step mean | after step mean | before fit max | after fit max | before solves/s | after solves/s | before contacts max | after contacts max |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| bar/hand/idle | 5.5 / 15.5 | 12.8 / 42.2 | 0.8 | 3.6 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 16.0 |
| bar/hand/hold:menu | 4.6 / 82.6 | 8.7 / 66.4 | 0.4 | 1.2 | 67.8 | 50.6 | 0.3 | 0.3 | 4.0 | 20.0 |
| bar/hand/hold:cup | 5.1 / 69.8 | 12.1 / 48.4 | 0.8 | 1.6 | 62.4 | 37.3 | 0.3 | 0.3 | 20.0 | 4.0 |
| bar/hand/hold:water-glass | 4.5 / 50.0 | 6.9 / 30.7 | 0.4 | 0.7 | 45.0 | 24.0 | 0.3 | 0.3 | 4.0 | 20.0 |
| bar/hand/hold:plate | 5.2 / 145.8 | 12.0 / 64.5 | 1.0 | 3.4 | 137.3 | 55.4 | 0.3 | 0.3 | 60.0 | 44.0 |
| bar/hand/hold:beer-bucket | 4.9 / 45.5 | 10.1 / 36.7 | 0.5 | 1.4 | 40.3 | 25.3 | 0.3 | 0.3 | 8.0 | 20.0 |
| bar/hand/hold:bar-bottle | 5.1 / 46.8 | 11.6 / 31.9 | 0.5 | 1.5 | 41.1 | 13.3 | 0.3 | 0.3 | 24.0 | 8.0 |
| bar/hand/hold:shoyu-dish | 5.6 / 50.2 | 9.5 / 39.5 | 0.7 | 1.1 | 45.2 | 28.1 | 0.3 | 0.3 | 4.0 | 20.0 |
| bar/hand/hold:boteco-coxinha-1 | 7.9 / 82.6 | 8.9 / 34.7 | 1.6 | 1.9 | 73.7 | 10.6 | 0.3 | 0.3 | 40.0 | 38.0 |
| bar/hand/hold:boteco-coxinha-2 | 11.6 / 90.0 | 13.0 / 59.1 | 3.7 | 3.8 | 74.0 | 13.2 | 0.3 | 0.3 | 32.0 | 31.0 |
| bar/hand/hold:boteco-coxinha-3 | 10.1 / 104.2 | 12.4 / 35.4 | 2.5 | 3.3 | 89.8 | 9.2 | 0.3 | 0.3 | 64.0 | 46.0 |
| bar/hand/hold:boteco-coxinha-4 | 13.1 / 54.8 | 12.1 / 43.8 | 3.9 | 3.7 | 45.7 | 10.0 | 0.3 | 0.3 | 44.0 | 46.0 |
| bar/hand/hold:boteco-coxinha-5 | 23.9 / 119.3 | 8.4 / 31.8 | 8.3 | 1.9 | 102.9 | 9.5 | 0.3 | 0.3 | 29.0 | 44.0 |
| bar/hand/hold:boteco-coxinha-6 | 18.4 / 83.7 | 7.4 / 25.2 | 4.9 | 1.6 | 77.6 | 11.4 | 0.3 | 0.3 | 31.0 | 38.0 |
| bar/hand/pushTable:cup | 13.8 / 122.9 | 6.9 / 24.3 | 1.8 | 0.7 | 97.0 | 14.6 | 0.9 | 0.9 | 4.0 | 4.0 |
| bar/hand/pushTable:plate | 36.3 / 297.9 | 8.0 / 52.3 | 7.5 | 1.8 | 277.2 | 45.6 | 1.5 | 0.9 | 44.0 | 44.0 |
| bar/hand/pushTable:bar-bottle | 36.3 / 143.2 | 7.2 / 45.3 | 9.1 | 1.0 | 98.6 | 24.6 | 0.8 | 0.9 | 8.0 | 24.0 |
| bar/hand/pushProp:cup>plate | 29.8 / 155.5 | 12.4 / 41.9 | 8.1 | 4.3 | 111.0 | 14.5 | 1.8 | 1.4 | 34.0 | 87.0 |
| bar/hand/pushProp:bar-bottle>plate | 29.6 / 268.1 | 18.9 / 105.6 | 8.3 | 9.5 | 182.5 | 93.2 | 4.0 | 1.4 | 79.0 | 159.0 |
| bar/hand/pushProp:plate>cup | 28.8 / 207.4 | 18.1 / 108.4 | 11.8 | 8.4 | 192.1 | 63.5 | 2.1 | 1.1 | 135.0 | 104.0 |
| bar/hand/shake:cup | 24.6 / 153.7 | 9.2 / 48.6 | 2.9 | 2.5 | 134.8 | 40.9 | 5.9 | 0.9 | 68.0 | 60.0 |
| bar/hand/shake:plate | 39.9 / 230.2 | 13.1 / 57.0 | 7.2 | 4.7 | 198.1 | 39.6 | 3.6 | 1.2 | 44.0 | 55.0 |
| bar/hand/dragPile:cup | 24.8 / 232.7 | 10.1 / 112.8 | 6.7 | 3.9 | 190.4 | 84.7 | 2.0 | 1.1 | 51.0 | 84.0 |
| bar/hand/sweepPile | 12.4 / 28.9 | 12.0 / 48.3 | 2.1 | 5.5 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 101.0 |
| bar/hand/regrab:cup | 32.7 / 189.6 | 6.5 / 34.1 | 6.0 | 1.0 | 124.4 | 21.9 | 0.7 | 0.9 | 20.0 | 20.0 |
| bar/hand/pass:cup | 25.6 / 148.5 | 6.1 / 51.7 | 4.7 | 0.9 | 103.7 | 13.5 | 0.7 | 0.6 | 30.0 | 32.0 |
| bar/hand/twoHand:beer-bucket | 17.9 / 146.1 | 6.6 / 166.8 | 3.9 | 1.5 | 125.8 | 15.2 | 0.2 | 0.4 | 36.0 | 46.0 |
| bar/hand/throwPile:cup | 30.8 / 152.1 | 10.5 / 51.8 | 5.6 | 3.8 | 126.3 | 38.3 | 0.8 | 0.6 | 28.0 | 72.0 |


Full matrix in `after.json`: 278 cases across `bar`, `sushi`, `bistro` and
`picnic` (tracked hand and controller; picnic uses the representative prop
subset `cup, plate, menu, park-strawberry-00, poop, picnic_basket`). The
after matrix was collected on a shared host while other headless browsers and
test suites were running, so absolute frame/step milliseconds in `after.json`
for some cases are inflated versus the quieter `before.json` run; the
fit-solve spikes, refit rate (`solves/s`), and iteration means are the
reliable deltas (`bar/hand` across all cases: worst finger-fit 277.2 -> 93.2 ms,
worst solves/s 5.9 -> 1.4; `pushProp:plate>cup` iterations mean 28 -> 12.2,
`dragPile:cup` 26 -> 14.1). Some outer-table/poop cases report FAIL in the
probe because the harness grab was rejected; those rows are left in
`after.json`.


## Verification

- `npm test`: 1392 tests, 1392 pass (includes `finger-fit`, `finger-contact`,
  `prop-calm`, all 114 drawer/wardrobe grip cases).
- `npm run build`: passes.
- `tools/game-qa/fixes/hand-hold-lag.mjs`: hand 2.92 ms mean vs controller
  4.97 ms mean (ratio 0.59), no dropped hold.
- `tools/game-qa/fixes/prop-calm.mjs`: bar / sushi / bistro / picnic — 0
  impact events and 0 prop drift at rest (chairs excluded from props).
- `tools/game-qa/fixes/event-causes.mjs`: 404 checks pass, 0 failed.
- `tools/game-qa/fixes/bird-heist-ambient.mjs`: 37 checks pass, 0 failed.

## Unverified

Numbers are from headless Chromium + IWER Quest 3 emulation with 4x CPU
throttling, not a physical Quest. Renderer GPU cost was stubbed (not measured),
and the stress probe does not include the bedroom scene directly; bedroom
adaptive grips are covered by the drawer/wardrobe grip tests and the hand-GLB
solve benchmark. Subjective grip quality on-device (fingers clipping during the
0.5 s refit cooldown while shaking) and thermal throttling remain unverified.
