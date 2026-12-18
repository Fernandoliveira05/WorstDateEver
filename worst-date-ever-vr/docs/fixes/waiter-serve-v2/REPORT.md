# Waiter serving v2: hand-attached placement, tray, drop spot, floating props, speech merge

## Verification summary

All final checks were run on the merged branch (`t3/waiter-serve-speech-placement-fix`):

| Check | Result |
|---|---|
| `npm test` | **1425 / 1425 pass** |
| `npm run build` | **pass** (Vite production build) |
| `node tools/game-qa/fixes/waiter-serve.mjs --dist dist --out docs/fixes/waiter-serve-v2` | **109 / 109 checks pass**, 3 restaurants + picnic + wrong-order series, 21 screenshots |
| `node tools/game-qa/fixes/speech-fifo.mjs --dist dist` | **7 / 7 checks pass** (~33 s, no hang) |
| `node tools/game-qa/fixes/bedroom-after-date.mjs --dist dist` | **12 / 12 checks pass** (controller + hand) |

## 1. Speech regression after merging the waiter branch

The waiter branch (`723b8f25`) is based on `878a7a4f`, before dev commit `4e17ec61` ("restore bedroom movement on return and queue date speech"). That commit added `src/date/speech-queue.js` and changed `src/date/venue.js`:

- `speechKey` leaves `view.speechRef` out of the key;
- `speech.say(view, ..., { role: 'date', event: eventLine })` marks beat / reaction-sequence lines as event lines;
- the date owns a `createSpeechQueue()` instance.

`speech-queue.js` itself expects event lines to lock the queue and to be cancelled/dropped only through the queue hooks. The hang observed after merging is an integration/build problem, not a queue algorithm bug: keeping the waiter branch's pre-`4e17ec61` `venue.js` (or a `dist` built from it) drops the `speechQueue`/`role`/`event` wiring from dev, while `npc-speech.js` expects the new queue/event contract, so an event line can remain pending/locked forever and the probe stops right after dialogue. Merging `t3/waiter-serve-cast-placement` onto `dev` (keeping dev's `createSpeechQueue`, `speechKey` change and `eventLine` call intact alongside the waiter serving code) and rebuilding `dist` fixes it. I did not weaken `speech-fifo.mjs`; it passes all 7 checks on the final build (twice: initial merged build and after all waiter changes).

## 2. Waiter pose: reach, hand attachment, continuous descent, release, facing

Files: `src/date/venue.js`, `src/date/waiter-serve.mjs`, `src/date/npc-animation.js` (uses existing `reach`, `alignHand`, `lean` helpers), `src/date/npc-traffic.mjs`, `src/date/authored-venue.js`, `content/shared/cantina-layout.json`, `tools/build-cantina-scene.py`.

- **Serving hand**: the waiter uses the hand on the diner/table-front side of the stance: right hand for the west-side sushi server, left hand for the east-side bistro/bar servers. The other hand holds the tray lowered/tucked.
- **Carry**: the served object is a real prop, bone-attached to the serving hand every tick (`poseCarryProp`), sitting on top of the open palm so it stays visible from the player's eye. The wrist AND middle/palm bone stay within 4 cm of the prop bounds for the whole carry and at release (max values below).
- **Reach/placement**: `posePlacement` moves the prop and serving hand on one monotonic path from the carry pose down to the planned table spot; `arcHeight` is 0. No upward arc, no teleport at release (prop is already at the rest pose when `releaseServingProp` hands it to physics). The waiter bends using `animation.lean`; `servingLeanFor` in `waiter-serve.mjs` models the rig's real distributed lean (Abdomen 52%, Torso 35%, Chest 13% segment arcs) so the hand actually reaches the target instead of falling short.
- **Root / proximity**: the waiter navigation got an optional `bodyRadius`/`arriveRadius` (defaults unchanged for all other NPCs). The server has radius `0.06 m` and arrival tolerance `0.015 m` so she stops adjacent to the table edge instead of stopping 0.235 m away. Service stops/routes were moved accordingly:
  - sushi: `[-0.615, -0.075]`, approaching from the north-west;
  - bistro: `[-3.27, 1.6]`, approaching from the east;
  - bar: `[0.41, 0.04]`, approaching from the east/north.
  During `presenting` she makes a small step-in toward the drop point (up to 8 cm, smooth in/out) so the short arm reaches without clipping through the table; she returns to the stance before leaving.
- **Facing**: `placementYaw` now faces the drop point while keeping the table-facing dot >= 0.82 (clamped against table centre) and puts the target on the serving-shoulder side; turn completion requires yaw error < 0.08 rad before presenting. `releaseFacingDot` is > 0.82 in every venue; the turn away happens only in `leaving`.
- **Release**: the object is released exactly at `state.place.rest` (body bottom on tabletop); frame-before -> frame-after pop is 0 cm in every venue (threshold 2 cm). After release the arm retracts/straightens, then she turns and leaves.

## 3. Tray

- The tray is never carried raised empty. It is posed in the non-serving hand at hip height (`Wrist` target local y 0.70, below chest 0.867) and rotated vertically (`rotation.z = PI/2`) so it is tucked against the side instead of sticking horizontally into the table.
- During the whole table service and after release/leaving, the tray hand stays below chest. In the wrong-order event the same lowered tray pose is used. The other waiter-driven event (`water_spill`) hides the tray (`trayRig.visible` only for table service / wrong-order).
- `serveQA.state()` now exposes `trayVisible`, `trayY` and `trayWrist`; the probe asserts 0 raised-empty-tray frames in all sampled frames including leaving.

## 4. Drop spots / real prop mapping

`PLACE_CLEARANCE` is now **0.02 m** (2 cm) and `findTableSpot` also samples a grid so a real pocket behind blockers is found. `PLAYER_PLACE_SETTING` in `waiter-serve.mjs` defines the player's place-setting centre per venue:

| Venue | Order | Served real prop | Player place-setting centre | Final rest spot | Anchor distance |
|---|---|---|---|---|---|
| sushi | `sushi-edamame` | `shoyu-dish` (small soy dish) | `[-0.30, -0.075]` (left of menu, by chopsticks) | `[-0.30, 0.78025, -0.075]` | 0.0 cm |
| bistro | `bistro-massa` | `cantina-spaghetti` (real pasta plate) | `[-4.01, 1.60]` (in front of player seat) | `[-4.01, 0.82195, 1.60]` | 0.0 cm |
| bar | `bar-mandioca` | `boteco-coxinha-1` | `[0.17, 0.04]` (front-right clear plate strip) | `[0.17, 0.788, 0.04]` | 0.0 cm |

- **Bistro**: `bistro-massa` now serves the real `cantina-spaghetti` plate (semantic pasta match, and it is the actual plate occupying the player's place setting). It is re-delivered centred in front of the player, not at the corner. To give a real >=2 cm gap around the plate, `cantina-napkin-1` and `cantina-fork-1` were shifted 3 cm left (fork stays on the napkin); knife/spoon kept their original positions after checking the clearances, so the cantina no-overlap test still passes. Minimum clearance at rest is 2.20 cm (to `cantina-knife-1`).
- **Sushi**: `sushi-edamame` serves the real `shoyu-dish` (100 mm dish) rather than the 190 mm ramen bowl, because no 2 cm-clear spot for the bowl exists near the player and the bowl is too large to fit the left place setting. The dish lands on the player's left-front setting next to the chopsticks, 3.00 cm clear of the sushi platter and >2 cm clear of everything else.
- **Bar**: coxinha lands at the front-right free place strip, 3.43 cm clear of the cup, >2 cm clear of the menu and all other props, not at a corner.
- `SERVING_PROP_MAP.bistro['bistro-massa']` updated (spaghetti first, fallback parmegiana); `sushi-edamame` starts with `shoyu-dish` (ramen fallback); `EVENT_CAUSE_STAGES` wrong-order preferences updated for the new nearest-spot search (`sushi` `[.44, -.25]`).
- Wrong-order event now also uses the bone-attached carry/place pipeline (`poseWaiter` handles it with the same prop path, lean, hand, facing, tray rules). For sushi, the wrong-order prop candidates are `['sushi-nigiri', 'shoyu-dish', 'sushi-ramen']`: the old first choice `plate` was not actually claimable because `sake-flask` rests on its rim (the old run silently fell through to `sushi-ramen`, which had no reachable clear spot from the east-side event stand and left the hand 14–30 cm away). The probe captures a sushi wrong-order series. **Note:** the bar has no `wrong_order` event stage at all (bar's persona `luiza` is not in `wrong_order.personaIds`; `EVENT_CAUSE_STAGES.bar` contains `water_spill`, `dropped_menu`, `loud_guest`, `awkward_friend`), so there is no bar wrong-order waiter scenario to capture.

## 5. Floating table props

The probe checks every main-table prop's bottom against its real support (tabletop, static cruet-tray collider, or a prop under a rider), within 5 mm. Results:

- sushi: 16 props, max error **1.00 mm**;
- bar: 13 props, max error **2.20 mm**;
- bistro: 25 props, max error **0.50 mm** (the cruet tray's top is included as a static support; napkin/fork/olive-oil/vinegar all rest on the tray/table within tolerance).

No floating prop needed moving; the earlier apparent "floating burger/edge" issue was captured by the stronger support check and is now asserted at rest. Picnic has no table; its blanket produce is an authored stack, so the tabletop support assertion applies to the three restaurant tables.

## 6. Probe (`tools/game-qa/fixes/waiter-serve.mjs`) — 109 checks

New/strengthened assertions, per restaurant (sushi, bar, bistro):

- cast/menu/staff checks (kept);
- every main-table prop rests within 5 mm of its real support;
- serving hand (wrist AND middle/palm bone) to object bounds < 4 cm during the whole carry and at release; sampled every tick while frozen;
- prop height descends monotonically over >=10 sampled frames (28 frames in all venues), max rise 0.00 mm, reaches tabletop rest height;
- release pop < 2 cm (0.000 cm in all venues);
- tray never raised empty while visible (wrist/tray hand height below chest; 0 violations across thousands of sampled frames, including leaving);
- waiter root distance to table edge <= arm reach at release;
- waiter faces the table throughout placement/release (dot > 0.7; actual release dots 0.992/0.947/0.992);
- drop point within 15 cm of player place-setting centre, inside table, >=2 cm clear of menu AND every other prop using real XZ bounds (menu yaw included), not at a corner;
- resting prop registered interactable, on tabletop within 5 mm, prop-calm (sleeping/velocity 0), grab via controller `press` and tracked-hand `grabNear`;
- screenshots captured while the simulation tick is frozen so the PNG is the exact sampled frame.

Wrong-order series: same carry/descent/release/facing/tray assertions. Picnic: no waiter actor, no menu, no restaurant staff model, order hook refuses; all four picnic events run with non-waiter cause + 133.3 s of additional date ticks without page exceptions.

### Numeric probe results

| Venue | Prop | Carry wrist / middle max | Release wrist / middle | Descent frames / drop | Release pop | Release facing dot | Root edge / arm reach | Min clearance | Place-setting distance |
|---|---|---|---|---|---|---|---|---|---|
| sushi | `shoyu-dish` | 1.8 / 1.5 cm | 1.5 / 0.0 cm | 28 / 24.5 cm | 0.000 cm | 1.000 | 6.5 / 34.2 cm | 3.00 cm (platter) | 0.0 cm |
| bistro | `cantina-spaghetti` | 2.6 / 1.5 cm | 2.6 / 0.0 cm | 28 / 25.2 cm | 0.000 cm | 0.992 | 0.0 / 35.1 cm | 2.20 cm (knife) | 0.0 cm |
| bar | `boteco-coxinha-1` | 3.1 / 1.9 cm | 2.2 / 1.6 cm | 28 / 26.5 cm | 0.000 cm | 0.947 | 6.5 / 28.7 cm | 3.43 cm (cup) | 0.0 cm |
| wrong-order sushi | `sushi-nigiri` | 2.8 / 2.8 cm | 0.2 / 1.8 cm | 25 / 24.5 cm | 0.000 cm | 0.820 | — | — | — |

## 7. Screenshots (1280×720 player's-eye stereo, HUD hidden; all inspected)

Each file is in this folder. All are stereo VR mirror side-by-side images; the text describes the visible scene.

### Sushi (Yuki, west side, right serving hand; tray tucked in left hand)

- `sushi-approach.png` — Yuki walks in from the north-west behind the date, facing the table, holding the small white `shoyu-dish` on her right hand at chest height; the tray is lowered/tucked at her left side; Topete and the sushi table with menu/platter remain visible.
- `sushi-mid-reach.png` — player's-eye across the table: Yuki bends in from the left, right arm lowered with the white dish halfway down between chest and the table; her hand is over the left-front place setting, Topete across the table, menu in the foreground.
- `sushi-release.png` — the white dish is on the tabletop in the player's left-front setting next to the chopsticks; Yuki's right hand is at the dish rim (releasing), facing the table; no plate at her chest.
- `sushi-leaving.png` — Yuki has turned her back and walks north-west away; tray stays low/tucked at her side, the dish rests untouched on the table, date and table visible.
- `sushi-resting.png` — no waiter in the foreground; the white soy dish sits centred in the left place setting beside the chopsticks, clear of the menu and platter; Topete across the table.

### Bar (BarBlond, east side, left serving hand; tray tucked in right hand)

- `bar-approach.png` — blue waitress approaches from the north-east holding a coxinha on her left hand at chest height, tray tucked at her side; Cowgirl at left, bar table/menu/plate/bucket in foreground.
- `bar-mid-reach.png` — close player's-eye view: the blue waitress bends in from the right over the front edge of the table, the coxinha is visibly on top of her blue hand halfway down above the front-right place spot; Cowgirl sits to the left, table props in foreground.
- `bar-release.png` — coxinha at the front-right table spot with the blue hand directly on/under it, blue torso to the right, Cowgirl left; no dish at chest.
- `bar-leaving.png` — the waitress walks away in the background right/behind the date; the coxinha rests alone at the front-right edge of the table, with the petiscos plate, glass, menu and bucket visible.
- `bar-resting.png` — table clear of waiter; the coxinha sits on the front-right free strip, clear of plate/cup/menu, date across.

### Bistro (BiaWaitress, east side, left serving hand; tray tucked in right hand)

- `bistro-approach.png` — BiaWaitress walks in from the east holding the spaghetti plate at chest height in her left hand, red tray tucked at her right hip; bistro table, menu, date and room visible.
- `bistro-mid-reach.png` — close player's-eye view: BiaWaitress bends over the table from the right, left arm lowered with the spaghetti plate halfway down toward the player's setting; date visible beyond; the plate is no longer at her chest.
- `bistro-release.png` — the spaghetti plate is on the table centred in front of the player seat, left hand/arm at the plate rim; the waiter faces the table (top/back of her head visible because she faces away from the player toward the table), date across the table with phone.
- `bistro-leaving.png` — BiaWaitress has turned her back and walks away to the right, tray low/tucked, the spaghetti plate rests in the foreground place setting, no corner/near-menu placement.
- `bistro-resting.png` — waiter gone; spaghetti plate sits centred in the player place setting between napkin/cutlery, clear of menu and all other props; date and bistro table visible.

### Wrong-order event (sushi; same waiter pipeline)

- `wrong-order-approach.png` — Yuki walks in from the right/east carrying a nigiri piece at chest height in her serving hand, tray lowered/tucked, other diners and table visible.
- `wrong-order-mid-reach.png` — Yuki stands at the right side facing the table, right arm extended down with the nigiri piece over the front-right table edge, Topete across the table; hand and dish visible.
- `wrong-order-release.png` — Yuki's hand is at the table surface releasing the nigiri near the front-right; no dish left at chest, faces the table.
- `wrong-order-leaving.png` — Yuki turns and walks away with the tray low; the small nigiri rests on the table near the right edge; date/table foreground.
- `wrong-order-resting.png` — table without waiter, nigiri resting near the right-front edge between plate and table edge, inside bounds and clear of other props; date across.

### Picnic

- `picnic-overview.png` — park blanket scene with date Roxo (Roxo/CD `caio` model) and picnic props; no waiter actor, no menu; park guests/joggers in the background. No restaurant staff model appears.

## 8. Notes / not fixed

- The bar still uses its own `BarBlond`/`BarGuest` models; there is still no dedicated bar waiter GLB in the repository (unchanged from the previous report).
- `wrong_order` has no bar stage because bar persona `luiza` is not eligible in `events.json`; the waiter wrong-order series was therefore captured on sushi (`sushi-nigiri`).
- Bistro release/placement uses the existing `cantina-spaghetti` plate as the served `bistro-massa` dish (the authored table only has that single real plate at the player setting); the menu and other tableware remain clear by >=2.2 cm.
