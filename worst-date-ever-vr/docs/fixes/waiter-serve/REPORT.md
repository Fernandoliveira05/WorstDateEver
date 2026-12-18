# Waiter / waitress serving, placement, facing, casts and picnic menu removal

## Root causes

1. **Wrong staff casts per venue.** `venue.js` had one global `cast` table that
   borrowed `Kenji`/`Tiago` in the bar and `BiaWaitress`/`Yuki` in the picnic, so
   the same staff model appeared as staff in multiple venues (and the picnic had
   a table waitress at all). The bar borrowed a waitress from another venue
   instead of using its own models.
2. **Served objects were decorative copies.** `physical-scene.js` built
   procedural `createMenuFood` meshes (spheres/cylinders) on a synthetic
   `trayMount` or parented them to the plate mesh; the wrong-order event built a
   separate `wrongDish` mesh/body. None were registered in `props`, none had
   real grip zones, and they were not grabbable by the existing hand/controller
   paths. Their rest positions were hard-coded and floated/intersected the table.
3. **Wrong facing.** Table service passed a fixed `-Math.PI / 2` yaw to
   `updateActor` for every venue. That is correct for the sushi/bistro servers
   (east of the table) but turns the bar server (west of the table) to face
   away from the table/diners while their back is to the player.
4. **Wrong stop points/reach.** Service stops (`authored-venue.js` /
   `cantina-layout.json`) were too far from the table edge for the short stylized
   arms, and the presentation animation advanced the actor root with a hard-coded
   world offset (`x - .096`, `z + .27`) that moved away from the table in the
   bar. The place animation started immediately on arrival without waiting for
   the turn to complete.
5. **Picnic still ran the restaurant ordering flow.** The generic layout branch
   created a `menu` prop, and the venue kept `tableService`, the server actor
   (slot 5), the service route, order HUD hints, menu speech and server-side
   cafe ordering. The picnic `water_spill` event was also staged with
   `actor: 'waiter'`.
6. **Waitress animation polish.** The first clip played on a newly-visible actor
   used `fadeIn` from weight 0 (brief bind/T-pose / snap), and the wrong-order
   event began the hand overlap before the waiter had turned; the event hold
   was too short for turn → place → retract → leave.

## What changed

- `src/date/venue-cast.mjs` (new): per-venue cast table, staff roles (counter
  slot 4, server slot 5), picnic jogger models and `castProblems()` rules.
- `src/date/waiter-serve.mjs` (new): pure placement math (actual collider
  surface, blocker-aware `findTableSpot`, rest height, diner preference and
  arm reach), facing math (`yawToward`, `servingYawForDiners`, `facingDot`),
  serving timings and the menu-item → existing-prop mapping.
- `src/date/venue.js`:
  - uses the per-venue cast; no slot-5 actor for the picnic;
  - builds the tabletop surface from the actual table collider;
  - servers claim the **real existing prop** (from `props`), carry it on the
    tray/hand with its kinematic body, and release it at a blocker-free spot
    inside the table edges, bottom exactly on the surface, then hand it back
    sleeping (`releaseDynamic` + `sleep`) so `prop-calm` stays happy;
  - walks to a stop close enough for the arms, stops, turns to face the
    table/diners (dot > 0.7 to the table), reaches the drop point, releases,
    retracts/straightens, then turns and leaves;
  - wrong-order event uses a real existing interactable prop, waits for the
    turn, places it with the same placement math, and keeps the prop resting;
  - guards all menu UI/order/state code so the picnic has no menu prop, no
    order HUD/hints/service notices and no table service;
  - first clip on a new actor plays at full weight (no T-pose flash), later
    transitions crossfade 0.16 s; walk playback is time-scaled to the measured
    stride speed;
  - adds `serveQA()` (cast, menu, full-cycle state) and extends `eventQA`.
- `src/date/physical-scene.js`: removed decorative `prepareOrder`/`serveOrder`
  food models; `markServed` only enables the real-prop food actions.
  `src/date/menu-food.js` deleted (no decorative food copy remains).
- `src/date/event-causes.mjs`: picnic `water_spill` cause actor is now `visitor`
  (foot kick), wrong-order hold extended and drop preference moved to the
  player side.
- `src/date/authored-venue.js`, `content/shared/cantina-layout.json`,
  `tools/build-cantina-scene.py`: closer service stops (sushi `.82,-.44`, bar
  `-.62,-.26`, bistro `-3.08,1.28`).
- `src/date/npc-traffic.mjs`, `content/shared/park-layout.json`,
  `tools/build-park-scene.py`, tests: picnic has no service route at all.
- `src/date/voice.js`, `src/date/coordinator.js`, `server/src/first-date.mjs`:
  ordering disabled for the park picnic (no menu-held mode, no order turn, no
  order hints/messages, no menu item acceptance on the server).
- `tools/character-spec.json`: BarGuest/BarBlond are the bar's staff rigs
  (tested by the existing staff `alignHand` test).
- Tests: `tests/waiter-serve.test.mjs` (placement math, facing logic, cast
  rules, mapping existence/reachability), updated `tests/npc-traffic.test.mjs`,
  `tests/park-props.test.mjs`, `tests/park-ambience.test.mjs`,
  `tests/physical-interactions.test.mjs`.
- Probe: `tools/game-qa/fixes/waiter-serve.mjs`.

## Staff cast per venue

| Venue | Date (0) | Extras (1–3) | Counter (4) | Server (5) | Visitor | Park joggers |
|---|---|---|---|---|---|---|
| sushi | Topete | ParkRedhead, ParkCap, Bia | **Kenji** | **Yuki** | Roxo | — |
| bistro | Bia | ParkRedhead, ParkCap, Cowgirl | **Tiago** | **BiaWaitress** | Topete | — |
| bar | Cowgirl | ParkRedhead, ParkCap, Bia | **BarGuest** | **BarBlond** | Topete | — |
| picnic | Roxo | ParkRedhead, Bia, ParkCap (vendor: Cowgirl) | — (no staff) | **— (no server)** | Topete | Kenji, Yuki |

Staff models belong to one venue only and never repeat inside a scene. The
picnic uses no restaurant staff model, no slot-5 actor and no menu. No
bar-specific waiter/waitress model exists anywhere in the repo (only
`bar-01-cliente.blend` / `bar-02-cliente-loira.blend` and their GLBs; no
armature/character in `assets/source/scenarios/bar-de-rua.blend`, no other
character GLB/blend in git history), so the bar uses its own BarBlond as the
table server and BarGuest at the counter. **A bar-specific waiter/waitress
model still needs to be supplied by the team.**

## Reused existing interactable props (no decorative copies)

| Venue | Menu item | Existing interactable prop brought |
|---|---|---|
| sushi | `sushi-edamame` | `sushi-ramen` (sourced ceramic bowl) |
| sushi | `sushi-sunomono` | `shoyu-dish` |
| sushi | `sushi-cha-verde` | `cup` |
| sushi | `sushi-limonada` | `sake-cup` |
| sushi | `sushi-omakase` | `sushi-nigiri` |
| sushi | `sushi-combinado` | `plate` |
| sushi | `sushi-mochi` | `sushi-onigiri` |
| sushi | `sushi-tempura-doce` | `sushi-maki-2` |
| bistro | `bistro-bruschetta` | `cantina-bruschetta` |
| bistro | `bistro-caprese` | `cantina-parmegiana` (closest smaller plated dish; caprese plate is too large for a reachable free spot) |
| bistro | `bistro-limonada` | `cantina-lemonade-glass-1` |
| bistro | `bistro-cha` | `cantina-lemonade-glass-2` |
| bistro | `bistro-risoto` | `cantina-parmegiana` (closest smaller plated dish; gnocchi plate is too large for a reachable free spot) |
| bistro | `bistro-massa` | `cantina-pizza-slice` (closest smaller pasta/pizza prop; spaghetti/lasagna are too large) |
| bistro | `bistro-tiramisu` | `cantina-tiramisu` |
| bistro | `bistro-panna` | `cantina-tiramisu` (only dessert prop) |
| bar | `bar-mandioca` | `boteco-coxinha-1` |
| bar | `bar-pastel` | `boteco-coxinha-2` |
| bar | `bar-cerveja` | `cup` (beer tulip) |
| bar | `bar-soda` | `water-glass` |
| bar | `bar-espetinho` | `boteco-coxinha-3` |
| bar | `bar-queijo-coalho` | `boteco-coxinha-4` |
| bar | `bar-pudim` | `boteco-coxinha-5` |
| bar | `bar-doce-leite` | `boteco-coxinha-6` |
| wrong-order event | sushi | `plate` |
| wrong-order event | bistro | `cantina-parmegiana` |
| wrong-order event | bar | `shoyu-dish` |

Fallbacks in `servingCandidates()` are other existing venue props (e.g.
`side-plate`, `sake-cup`, `cantina-bar-glass`, `shoyu-dish`). Props that
support riders (the sushi platter, bar petiscos plate, etc.) are skipped by
`claimServingProp` so the waiter never drags a plate out from under its food.
Every delivered object keeps its original prop record, mesh, physics body,
profile, damage/liquid/container modules and grip zones; it is grabbed through
the same `press`/`grabNear`/`grabAdaptive` paths.

## Verification

- `npm test`: **1417 tests, 1417 pass, 0 fail** (includes the new
  `tests/waiter-serve.test.mjs` placement/facing/cast suite and the updated
  picnic/no-route/physical-scene tests).
- `npm run build`: passes (`dist/index.html` + assets built).
- `node tools/game-qa/fixes/waiter-serve.mjs --dist dist --out docs/fixes/waiter-serve`:
  **63 checks, 63 pass, 0 fail** (results in `probe-results.json`).

Per-venue probe results:

| Venue | Server model | Served real prop | Rest bottom / table top | Inside table | Release facing dot | Rest state (sleep/speed) | Controller `press` | Hand `grabNear` |
|---|---|---|---|---|---|---|---|---|
| sushi | Yuki | `sushi-ramen` | `.770 / .770` m | yes | `0.853` | sleep 2 / 0 | pass | pass |
| bar | BarBlond | `boteco-coxinha-1` | `.750 / .750` m | yes | `0.763` | sleep 2 / 0 | pass | pass |
| bistro | BiaWaitress | `cantina-pizza-slice` | `.767 / .767` m | yes | `0.783` | sleep 2 / 0 | pass | pass |

- Right-hand reach at the place moment: sushi `0.131 m`, bar `0.175 m`,
  bistro `0.102 m` from the served prop (the hand tracks the drop point).
- Picnic: no slot-5 server actor, no menu prop (`serveQA.menu().present=false`,
  no `Venue actor 5`), no restaurant staff model in the cast, order hook
  returns false; all four picnic events (`water_spill`, `dropped_menu`,
  `bathroom_mishap`, `awkward_friend`) ran with `causeActor = visitor` (never
  `waiter`); 133.3 s of additional date ticks ran with no errors/exceptions.

Screenshots (1280x720 player's-eye, stereo VR mirror; HUD hidden while
rendering, first-person hand shown on the grab capture):

- `sushi-approach.png`, `sushi-place.png`, `sushi-resting.png`, `sushi-grab.png`
- `bar-approach.png`, `bar-place.png`, `bar-resting.png`, `bar-grab.png`
- `bistro-approach.png`, `bistro-place.png`, `bistro-resting.png`, `bistro-grab.png`
- `picnic-overview.png`

All screenshots were inspected: the servers approach facing the table, turn
toward the table/diners (face visible), reach the real prop with the right hand
while holding the tray on the left, release it resting on the table, and the
first-person hand visibly holds/lifts the delivered prop. The picnic overview
shows the date and blanket setup with no waitress and no menu.

### Not fixed / needs team

- The bar still has no bar-specific waiter/waitress model in the repository;
  it currently uses its own **BarBlond** as server and **BarGuest** at the
  counter (not another venue's staff model). The team should supply a
  dedicated bar staff model and it can be dropped into `venue-cast.mjs`.
