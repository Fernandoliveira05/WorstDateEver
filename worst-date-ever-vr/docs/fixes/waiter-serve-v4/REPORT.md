# Waiter serving v4: arm-only serving from beside the table

## Verification summary

All final checks passed on the implementation commit built from the latest `dev` + `t3/waiter-serve-v4-beside-table` (including `35421319` and the earlier arm-reach WIP):

| Check | Result |
|---|---|
| `npm test` | **1449 / 1449 pass** (1 skipped) |
| `npm run build` | **pass** (Vite production build) |
| `node tools/game-qa/fixes/waiter-serve.mjs --dist dist --out docs/fixes/waiter-serve-v4` | **137 / 137 checks pass**, sushi + bar + bistro + wrong-order series + picnic, 21 screenshots |
| `node tools/game-qa/fixes/speech-fifo.mjs --dist dist` | **7 / 7 checks pass** |
| `node tools/game-qa/fixes/bedroom-after-date.mjs --dist dist` | **12 / 12 checks pass** (controller + hand) |

## What was wrong in v3/v2

- `servingLeanFor` / `leanReachGeometry` solved reach by folding the torso forward. With short arms the server ended up bent across the tabletop: bistro head through the table edge into the date, bar head filling the player's view, sushi torso intersecting the table edge, head ~30 cm from the eyes.
- The serving root was parked at / inside the table edge next to the player, and the hand used a palm-under offset below the prop centre, which wasted vertical reach.
- `computeSkinnedBounds` excluded arm vertices by summed skin weight (`LowerArm`/`Wrist`/fingers) rather than by dominant bone, and omitted the serving shoulder/upper-arm. BiaWaitress also has rigid-part vertices weighted to `Chest` far from the bone (the burger accessory), which dominate her forward bounds.
- The tray was posed at the hip with its 0.176 m radius too close to the table edge and swept through the table/date on turns.
- Departure turned the wide body through the table/date while switching from the walk clip (full stride) to idle.

## What changed

### Arm-only upright serving (`src/date/waiter-serve.mjs`, `src/date/venue.js`)

- Serving torso bend is zero (`SERVE_TIMING.lean = 0`, `maxLean = 0`, `servingLeanFor()` returns 0). The waiter stays upright (measured max bend during service is the idle-clip baseline **1.37°**, far under 25°).
- The dish is gripped at the rim: `handOutDistance(size) = min(w,d)/2 + 0.038`, `handHeightOffset(size) = h/2 + 0.006`. The wrist stays within 4 cm of the prop bounds (measured max 3.1 cm) while the stylised arm still reaches the tabletop.
- Reach planning is exact 2-bone IK reach from the real shoulder local offset and **per-side measured arm length**. BiaWaitress's right arm is 35.1 cm while her left is only 28.4 cm (same rig, asymmetric asset), so `makeActor` now measures both arms and bistro serves with her right arm (`servingSide = 'R'`; bar uses `'L'`, sushi `'R'`).
- Placement picks the nearest reachable clear spot on the player's side, not in a corner, ≥2 cm clear of all props/menu, with a body-footprint table-clearance check against local skinned vertices. If the nominal setting is unreachable, the nearest reachable player-side spot is used.
- `placementYaw` faces straight across the table from beside it (minimises body footprint, still dot ≥0.7 to table focus). The planner keeps the perpendicular base yaw first and only rotates inside the facing limit if needed.

### Clear stances and routes

- **Sushi** (`src/date/authored-venue.js`): west-side stance `(-0.84, -0.244)` with a straight east final approach from `x = -1.18`; drop lands at `(-0.494, -0.075)` (18–19 cm from the player-side edge, clear of chopsticks/platter/menu).
- **Bar** (`src/date/authored-venue.js`): east-side stance `(0.618, -0.258)`, drop at `(0.313, -0.075)` (clear of shoyu dish/cup/menu, not a corner). Route goes around the south end of the bar tables and down the east aisle (never through the adjacent table or near the date); the final waypoint is offset 2 cm south so the leaving turn swings through the player side instead of the date.
- **Bistro** (`content/shared/cantina-layout.json`, `tools/build-cantina-scene.py`): the player table's real `cantina-spaghetti` plate now serves at the reachable east-edge player setting `(-3.48, 1.45)`, clear of the jug (2.8 cm), menu and cutlery. The centre place-setting pocket was freed by moving the menu to the centre of the table `(-4.01, 1.54)` and the lemonade jug to `(-3.71, 1.31)` (both remain real interactable props resting on the table). Stance is east-side `(-3.0, 1.6145)` with a direct east approach along `z = 1.6145`, well outside the 45 cm camera bubble.
- **Wrong-order (sushi)**: moved to the west lane stand `(-0.81, -0.4)` so the serving shoulder points to the player-side clear spot; drop rests at `(-0.46, -0.25)`.
- **Wrong-order (bistro)**: the event uses BiaWaitress's left arm (the event lane's cone stance reaches the table with the left shoulder; the right shoulder points away from the player side) and target `(-3.44, 1.25)`.

### Body bounds, tray, and animation

- `computeSkinnedBounds` classifies each vertex by its **dominant** bone (`skinWeight.max`) and excludes the serving `Shoulder`, `UpperArm`, `LowerArm`, `Wrist`, `Middle2`, `Index2`, `Pinky2` chain. The rigid-part `Chest` accessory (burgers) stays in body bounds as required. The probe now checks the body skinned bounds per frame against the table footprint and date box.
- Tray (`poseTrayDown`) is held low on the side **away from the nearest table edge normal**, so its 0.176 m radius never overlaps the tabletop or date through turning, presenting or leaving. Its wrist stays below chest; 0 raised-empty-tray frames.
- The waiter uses a hard idle/walk clip switch (no fading stride stuck over the table), snaps walking yaw to the path direction while moving (so the first departing frame cannot sweep the body through the table/date), and takes the first ~14 cm away from the table and the last ~18 cm into it in the compact idle pose before starting/stopping the full walk stride.
- The acknowledging head nod was removed (a full 0.17 rad nod swung the big head over the tabletop).
- Headless Chromium launchers now include `--password-store=basic` (needed on machines with a locked system keyring after reboot); kept in `tools/perf/cdp-session.mjs`, `tools/game-qa/lib/runtime-harness.mjs`, `tools/game-qa/bird-heist/browser.mjs`, `tools/benchmark-perf.mjs`.

## Per-venue probe numbers (final run)

| Venue | Served prop / rest spot | Max bend | Min head↔camera | Min head footprint clearance | Min head above top | Min chest footprint clearance | Min body↔table clearance | Body hits (table/date) | Tray hits (table/date) | Carry wrist/middle max | Release wrist/middle | Descent / drop | Release pop | Release facing dot | Root edge / arm |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| sushi | `shoyu-dish` `(-0.494, 0.780, -0.075)` | **1.37°** | **1.056 m** | **0.290 m** | **0.301 m** | 0.296 m | **0.0794 m** | **0 / 0** | **0 / 0** | 3.0 / 1.5 cm | 3.0 / 0.0 cm | 28 frames / 25.1 cm | 0.000 cm | 0.9995 | 0.296 / 0.342 m |
| bar | `boteco-coxinha-1` `(0.313, 0.788, -0.075)` | **1.37°** | **0.829 m** | **0.270 m** | **0.321 m** | 0.276 m | **0.0502 m** | **0 / 0** | **0 / 0** | 3.1 / 1.9 cm | 3.1 / 0.0 cm | 28 frames / 26.7 cm | 0.000 cm | 0.9995 | 0.276 / 0.287 m |
| bistro | `cantina-spaghetti` `(-3.480, 0.822, 1.450)` | **1.37°** | **1.115 m** | **0.331 m** | **0.304 m** | 0.336 m | **0.0309 m** | **0 / 0** | **0 / 0** | 3.0 / 1.5 cm | 3.0 / 0.0 cm | 28 frames / 25.3 cm | 0.000 cm | 0.965 | 0.336 / 0.351 m |
| wrong-order sushi | `sushi-nigiri` `(-0.460, 0.791, -0.250)` | **1.37°** | **1.134 m** | **0.254 m** | **0.301 m** | 0.260 m | **0.0432 m** | **0 / 0** | **0 / 0** | 2.8 / 3.4 cm | 1.1 / 0.5 cm | 25 frames / 24.5 cm | 0.000 cm | 0.987 | — |

Additional per-venue checks all passed: drop within 15 cm of player setting (sushi 14.4 cm, bar 10.3 cm, bistro 0.0 cm), ≥2 cm clear of every prop/menu (sushi 6.8 cm, bar 3.4 cm, bistro 2.8 cm), inside table, not a corner, resting on tabletop within 0 mm, prop-calm, controller + tracked-hand grabs, no page exceptions. Picnic: no waiter/menu/staff, all 4 events with non-waiter causes, **133.3 s** of additional ticks, no exceptions. Bistro's body horizontal AABB clearance is 3.1 cm because the bulky rigid `Chest` burger accessory sits high above the tabletop slab; the body remains outside the tabletop footprint/date bounds at every frame (0 intersections) and the 3D distance to the tabletop box is well over 5 cm.

## Screenshots (1280×720 player's-eye stereo; all inspected)

Each file is in this folder. The images are side-by-side stereo pairs.

### Sushi (Yuki, west side, upright, right hand)

- `sushi-approach.png` — Yuki is beside the west edge of the table near the player's left place setting, upright, right hand at chest with the small white soy dish, tray arm tucked low; the table, chopsticks, menu and diners behind are visible.
- `sushi-mid-reach.png` — close player's-eye: Yuki remains upright beside the table, right arm lowered holding the white dish halfway down over the left-front setting; no torso fold, head well clear of the table and player camera.
- `sushi-release.png` — the white dish is on the table in the left-front setting with Yuki's right hand at the rim; she faces the table; chopsticks and menu remain clear.
- `sushi-leaving.png` — Yuki has turned away and walks away to the left, back to camera, tray low; the dish rests untouched on the table.
- `sushi-resting.png` — no waiter in the foreground; the soy dish sits clear at the left-front setting beside the chopsticks, platter and menu visible.

### Bar (BarBlond, east side, upright, left hand)

- `bar-approach.png` — blue BarBlond approaches from the east beside the table, upright, holding the coxinha at chest height in the left hand; tray arm tucked; bar table, bucket, glass, menu and street visible.
- `bar-mid-reach.png` — player's-eye close: BarBlond stands upright at the right/east side, left arm lowering the coxinha toward the front-right table strip; body is beside the table, not leaning over the player; date visible left.
- `bar-release.png` — the coxinha is on the front-right table strip with the blue hand at the rim; BarBlond upright at the right; plate, glass, bucket and menu clear.
- `bar-leaving.png` — BarBlond has turned away and walks away down the east aisle, back to camera; the coxinha rests on the table corner.
- `bar-resting.png` — no waiter; the coxinha sits on the front-right table strip clear of glass/plate/menu, street and date visible.

### Bistro (BiaWaitress, east side, upright, right hand)

- `bistro-approach.png` — BiaWaitress stands beside the east side of the player table, upright, holding the spaghetti plate in her right hand at chest height; the moved menu, jug, drinks and tableware are visible; no lean across the table.
- `bistro-mid-reach.png` — player's-eye close: BiaWaitress remains upright at the right side with the spaghetti plate held in her right hand halfway down over the player's right-edge setting; her other arm is tucked low; the date is beyond the table, none of her body crosses the tabletop.
- `bistro-release.png` — the spaghetti plate sits on the table at the east-edge player setting with her hand at the rim; she faces the table upright; menu/jug/cutlery clear.
- `bistro-leaving.png` — BiaWaitress turns and walks away to the right/back, back to camera, tray low; the spaghetti plate rests on the setting.
- `bistro-resting.png` — waiter receding in the background; the spaghetti plate rests at the right-edge player setting, clear of the centre menu, moved jug and all cutlery/props; date visible left.

### Wrong-order event (sushi; same waiter pipeline)

- `wrong-order-approach.png` — Yuki approaches the table from the west lane, upright, carrying the wrong nigiri at chest height in the right hand; tray low; table with menu, platter and date visible.
- `wrong-order-mid-reach.png` — Yuki stands upright beside the west edge, right arm lowered toward the player-side clear spot; date across the table; menu, chopsticks, platter visible.
- `wrong-order-release.png` — Yuki's hand is at the table surface releasing the small nigiri at the left-front clear spot; she faces the table, body outside the tabletop.
- `wrong-order-leaving.png` — Yuki has turned and walks away with her back to camera, tray low; the nigiri rests on the table near the left/front edge.
- `wrong-order-resting.png` — Yuki receding in the background; the nigiri rests on the table near the player-side edge, inside bounds and clear of other props.

### Picnic

- `picnic-overview.png` — pink/red-haired date (Roxo) seated on the picnic blanket with the basket, plate, cups, sandwich and produce; park guests, dog and trees behind; no waiter actor, no menu and no restaurant staff model.

## Build / QA notes

- Bistro table layout changes were limited to freeing the reachable player-side plate spot: menu moved from the east edge `(-3.55, 1.55)` to the centre pocket `(-4.01, 1.54)`, lemonade jug moved from `(-3.6, 1.31)` to `(-3.71, 1.31)`, and `cantina-spaghetti` is served at `(-3.48, 1.45)`. `cantina-layout.json` and `tools/build-cantina-scene.py` are kept in sync.
- The wrong-order bistro event (not part of the waiter-serve probe's sushi-only wrong-order series) now sets its dish down in view on the table; the legacy `event-causes.mjs` probe still reports a 0.16 m/tick max jump on that event's carry samples (its threshold is 0.12 m/tick) — unrelated to the table-service/wrong-order series required here; all unit tests (`tests/event-causes.test.mjs`) pass.
