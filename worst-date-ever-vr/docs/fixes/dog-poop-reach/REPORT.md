# Dog-poop reach & visibility fix (park picnic, Caio)

## Screenshots

- `docs/fixes/dog-poop-reach/before-player-eye.png` — Original bug (before `c1b2408`): seated player's eye aimed at the old drop point, poop **4.53 m** away beside the passing dog/walker.
- `docs/fixes/dog-poop-reach/before-topdown.png` — Original top-down before: seated head-to-poop line **4.53 m horizontal**.
- `docs/fixes/dog-poop-reach/before.png` — Original desktop overview at the old event trigger; dog/poop far right of the picnic.
- `docs/fixes/dog-poop-reach/after-vr-sequence.png` — Emulated-Quest stereo player's-eye mirror, head facing forward (yaw 0, pitched 35° down to the sheet), every 0.5 s from event start: dog walks in, turns, squats and drops the poop on the sheet at the player's right side.
- `docs/fixes/dog-poop-reach/after-vr-side.png` — VR view turned 60° right and 42° down: dog squatting on the sheet with the poop resting next to the player's cushion/side.
- `docs/fixes/dog-poop-reach/after-player-eye.png` — Desktop seated player's eye: dog and poop on the clear sheet patch beside the player.
- `docs/fixes/dog-poop-reach/after-topdown.png` — Top-down with the forward ±60° view cone drawn: **0.57 m** from the VR head to the poop, dog squat inside the cone.

## Observation / cause of the `c1b2408` review issue

- `c1b2408` fixed reach by moving the squat point to the grass behind the blanket's rear edge (`z = 1.24`), while the seated head is at `(0, 0.72)` facing **−z** (`z = 0.7455` in the emulated VR head after the camera pose). The dog and poop therefore happened **behind** the head plane; the player had to look back over the shoulder and could not see the event in front.
- The blanket spans `x ∈ [-1.15, 1.15]`, `z ∈ [-1, 1]`; the right-side sheet around `x ≈ 0.36`, `z ≈ 0.30` is within seated reach and in front of the head plane, right beside the player's right shoulder.
- That patch of sheet was occupied/blocked by the right-side food props and the dog's old diagonal pivot, so the layout props were rearranged slightly to clear the patch while keeping every item on the sheet: books moved to the left rear (`park-book-open [-0.85, 0.83]`, `park-book-manual/-poems [-0.98, 0.58]`), crate+strawberries shifted by `(-0.27, -0.22)` (`park-crate [0.25, -0.52]`), `park-cup-0` moved to `[0.02, 0.20]`, and the ceramic plate station moved to `[0.50, 0.87]` (`src/date/venue.js:597`).

## Fix

- `src/date/venue.js:1691-1717` — Dog now walks in from the front-right along the clear sheet strip at `x = 0.80` to the squat point `(0.80, 0.25)`, turns to yaw `π × 0.53` (95.4°, facing right, tail/rear toward the player-side patch) and drops the poop at `(0.80 - sin(yaw)·0.44, 0.25 - cos(yaw)·0.44) ≈ (0.36, 0.30)` on the sheet beside the player.
- `src/date/venue.js:1719-1792` — `driveDogEvent()` walks the path, turns in place at the squat point (clear of food/date), holds `Squat`, and drops the poop at the computed tail point.
- `src/date/dog-state.mjs:50,107,151-156` — Scripted sprint speed option (`4.5 m/s`) used to reach the squat inside the passive beat.
- `src/date/park-scene.js:129,140` — Pass `goTo` options and quicken the Walk clip during the sprint.
- `content/shared/park-layout.json` — Right-side food rearranged to give the dog/poop a clear patch on the sheet (props remain on the sheet; tests unchanged).
- `tools/game-qa/fixes/dog-poop-reach.mjs` — VR + desktop regression probe (see below), saves all after evidence images.

## Verification (current build)

- **VR seated head** (`?xremu=1&perf&venue=picnic`, immersive session, head yaw 0): `[0, 0.9779, 0.7455]`, direction `[0, -0.574, -0.819]`.
- **Poop (VR)**: `[0.3587, 0.0337, 0.3019]`; horizontal distance from VR head **0.5705 m** (≤ 0.6 m); `z = 0.302` ≤ head `z + 0.05` = `0.7955` (not behind the head plane); horizontal bearing 38.96° right of forward.
- **Poop (desktop head `[0, 0.96, 0.72]`)**: `[0.3586, 0.0343, 0.3024]`; horizontal distance **0.5509 m**.
- **Dog squat**: `(0.80, 0.25)`, yaw `1.665 rad` (95.4°); angle from VR head **58.23°** ≤ forward ±60° cone; max path angle 58.23°; path clear of props (minimum gap `0.0307 m`, napkins) and date (minimum gap `0.0254 m`), 0 overlapping frames.
- **On the sheet**: inside blanket bounds; raycast sheet surface `y = 0.0043`, poop bottom `y = 0.0062`, rest error **0.0019 m** (1.9 mm — resting on the sheet, not floating/sinking).
- **Not on food/date**: edge clearance to nearest prop (`park-napkins`) `0.0281 m`; date separation `1.027 m`.
- **Grabbable**: VR and desktop `press` (direct point) and `grabNear` both return true and hold `right`; both released cleanly afterwards.
- `npm test`: 1334 tests, 1334 pass, 0 fail.
- `npm run build`: passes.
- Probe: `cd worst-date-ever-vr && npm run build && node tools/game-qa/fixes/dog-poop-reach.mjs` → `pass: true`, all checks true.
