# Dog-poop reach fix (park picnic, Caio)

## Screenshots

- `docs/fixes/dog-poop-reach/before-player-eye.png` — Seated player's eye aimed at the old drop point: the poop is **4.53 m** away beside the passing dog/walker.
- `docs/fixes/dog-poop-reach/before-topdown.png` — Top-down before: seated head-to-poop line is **4.53 m horizontal**.
- `docs/fixes/dog-poop-reach/before.png` — Desktop overview at the old event trigger; the dog/poop are far right of the picnic.
- `docs/fixes/dog-poop-reach/after-player-eye.png` — Seated player's eye aimed over the right shoulder after the fix: the poop is now on the grass right beside the cushion/dog.
- `docs/fixes/dog-poop-reach/after-topdown.png` — Top-down after: same viewpoint with the seated head-to-poop line at **0.54 m horizontal**.

## Observation (before)

- Venue: `venue=picnic` (Caio, venues.json `cafe` with `sceneVariant: "picnic"`), loaded as `?perf&venue=picnic`.
- Player seat anchor: `content/shared/park-layout.json` `seats.player.position = [0, 0.1615, 0.72]`; the desktop camera seats at `[0, 0.96, 0.72]`, so the seated head/shoulder horizontal position is `(0, 0.72)`.
- Blanket world bounds (measured in the live scene): `x ∈ [-1.150, 1.150]`, `z ∈ [-1.000, 1.000]`. The player sits inside the rear half of that footprint, so all grass to the front/sides starts at least 1.15 m away; the only grass within 0.6 m is the strip just behind `z = 1.0`.
- Old `driveDogEvent` placed the squat point relative to the dog walker's frozen lane position: `owner.x + 0.4, owner.z + 1.15`, then dropped the poop at `dog.z + 0.25`. The walker loops the far lanes at `z ≈ -3.08 / -3.72`, so after the deterministic 18 s warm-up (`540 × 1/30` ticks) the dog squatted at `(3.35, -2.59)` and the poop landed at `(3.35, -2.33)`.
- Measured horizontal distance from the seated head `(0, 0.72)` to the old poop `(3.352, -2.334)`: **4.535 m** (comfortable seated reach ≈ 0.55 m). The player could not reach it from the seat.
- Root cause: the event was anchored to the roving dog walker instead of the seated player, and the old fallback (`age >= 2.2`) could squat the dog mid-route; the physical blanket also sits between the seat and any front/side grass.

## Fix

- `src/date/venue.js:1691-1720` — Define the dog-poop geometry from `PARK_LAYOUT.blanket` edge bounds: run along the side at `x = ±(blanket half-width + 0.48)`, cross the grass behind the rear edge at `z = half-depth + 0.265`, and squat sideways at `x = ∓0.10` so the tail/rear points to the right-side grass at `x = +0.12, z = 1.24`. `dogPoopPath()` routes from either lane around the blanket's front/side corner (never across the blanket, props or date).
- `src/date/venue.js:1726-1790` — `driveDogEvent()` now walks the waypoint path, pauses/pivots at each corner (`DOG_EVENT_TURN_RATE`), squats only after arriving at the final waypoint, and drops the poop at the computed tail point (`drop` x/z at line 1753, applied at 1790). Removed the old 2.2 s mid-route squat fallback.
- `src/date/dog-state.mjs:107,151-156` — `goTo(point, { speed })` supports the scripted sprint speed (4.5 m/s) used to cover the lane-to-picnic detour inside the passive beat window.
- `src/date/park-scene.js:129,138-140` — Pass the `goTo` options through and speed up the Walk clip during the scripted sprint so the dog does not slide.
- `tools/game-qa/fixes/dog-poop-reach.mjs` — Regression probe: asserts horizontal head-to-poop distance ≤ 0.6 m, poop is fully on grass, clear of date/props, the dog OBB never overlaps the blanket footprint, and both hand grab paths (`press` and `grabNear`) hold the poop. Saves the after screenshots.

## Verification (after)

- Seated eye/head: `[0, 0.96, 0.72]` / horizontal `(0, 0.72)`.
- Poop body: `(0.117, 0.027, 1.250)` → **0.5425 m horizontal** from the seated head (`dx = 0.117 m`, `dz = 0.530 m`).
- On grass: `z = 1.25 > blanket max z = 1.00` (0.25 m clear of the blanket); date separation 1.91 m; nearest non-poop prop is the menu at 0.73 m.
- Dog path: 0 frames overlapping the blanket OBB; minimum clearance gap 0.020 m; squats at age 1.75 s, poop appears at 2.92 s.
- Grab check: `press(..., directPoint=poop, grab=true)` returned true and `holding('right')` was true; `grabNear(...)` also returned true and held.
- `npm test`: 1334 tests, 1334 pass, 0 fail.
- `npm run build`: passes.
- Probe command: `cd worst-date-ever-vr && npm run build && node tools/game-qa/fixes/dog-poop-reach.mjs` → `pass: true`, all checks true.
