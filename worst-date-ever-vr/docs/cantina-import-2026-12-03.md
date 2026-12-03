# Cantina da Nonna — bistro venue import (2026-12-03)

Isa's authored restaurant scene (`assets/source/scenarios/restaurante.blend`) now
backs the `?venue=bistro` date. The procedural bistro shell is still built for
the other venues; the bistro branch replaces its shell, furniture, tableware and
lighting with the authored cantina.

## Import / transform

* Source: Blender 5.3, metres, Z-up, 494 meshes / ~302k tris / 196 materials.
* Game mapping: `x = x_blend`, `y = z_blend`, `z = -y_blend - 0.72`. The
  cantina's north wall lands on the old bistro's far wall (`z = -7.92`); the
  room extends to `z = +6.48` behind the player, so the entrance is a real
  doorway rather than a backdrop.
* The authored `Mesa_Jogador` stays on the game's date table
  `(-4.02, 1.28)`. The player's chair was pulled out 18 cm so the seated eye
  matches Isa's `Camera_Jogador`; the date chair, other tables and all chairs
  keep their authored positions.
* Static room: 53,972 triangles, 16 materials, 9 textures, 17 nodes,
  **1.33 MB** (meshopt + WebP; 6.09 MB raw).
* Live props: 33,752 triangles, 3 shared materials, 33 nodes, **627 KB**
  (2.73 MB raw). The build script runs `tools/optimize-cantina.mjs`.

## Render budget (`?venue=bistro`, headless Chromium/SwiftShader)

| | draw calls | triangles |
|---|---:|---:|
| before (procedural bistro) | 172 | 71,708 |
| after (Cantina, seated, 6 actors) | 109 | 113,320 |

Targets were calls ≤ 160 and scene triangles ≤ ~140k; both hold. Draw calls
dropped because the static room is merged per material. Triangles rise because
the authored room is much richer than the old procedural shell.

## Static-room optimisation

* Hidden `00_Modelos_Base` prototypes dropped.
* All static geometry merged per material. Flat colours are baked into vertex
  colours on three shared PBR materials (flat / metal / glass); the checked
  tablecloths use one generated gingham texture; textures are capped at 1024 px
  (512 for small frames), except the brick wall/sign at 1024.
* The 15 authored lights are not realtime. Four point lights are declared and
  `selectNearestLights` keeps three near the table; the lamp shades export as an
  emissive mesh, and the key light is re-aimed over the player's table with a
  tighter shadow frustum.
* The floor's 15.5k-triangle tile grid is replaced by a two-triangle plane with a
  generated tile+grout texture.
* Background props (the other 290 authored tableware pieces) are decimated and
  merged into the room; only the interactive set below stays live.
* Curtains and tablecloths are shader-swayed with per-vertex weights (the same
  cheap technique as `src/date/park-wind.mjs`). The two ceiling fans are
  separate nodes and rotate in `update()`.

## Interactive objects

Every object has an `audio-design.json` entry (material fallback for hit / drop,
plus use cues), a grip prior and a rest transform in
`content/shared/cantina-layout.json`. All dynamic bodies spawn asleep.

| Object | Grip | Breakable | Edible | Sounds |
|---|---|---|---|---|
| `cantina-bread-basket` | power | — | não | place (todo); wood hit/drop |
| `cantina-lemonade-jug` | power | glass 3.05 | não | pour (todo); glass hit/drop |
| `cantina-lemonade-glass-1` | power | glass 2.95 | não | drink (todo); toast (synth:venue); glass hit/drop |
| `cantina-lemonade-glass-2` | power | glass 2.95 | não | drink (todo); toast (synth:venue); glass hit/drop |
| `cantina-salt` | pinch | glass 3 | não | shake (todo); glass hit/drop |
| `cantina-pepper` | pinch | glass 3 | não | shake (todo); glass hit/drop |
| `cantina-cheese-shaker` | power | glass 3 | não | shake (todo); glass hit/drop |
| `cantina-flower-vase` | power | ceramic 3.4 | não | place (todo); ceramic hit/drop |
| `cantina-spaghetti` | lateral | ceramic 3.4 | sim | eat (synth:eat); scrape (todo); ceramic hit/drop |
| `cantina-lasagna` | lateral | ceramic 3.4 | sim | eat (synth:eat); ceramic hit/drop |
| `cantina-napkin-1` | pinch | — | não | unfold (todo); cloth hit/drop |
| `cantina-napkin-2` | pinch | — | não | unfold (todo); cloth hit/drop |
| `cantina-fork-1` | pinch | — | não | tap (todo); pick (todo); metal hit/drop |
| `cantina-fork-2` | pinch | — | não | tap (todo); pick (todo); metal hit/drop |
| `cantina-knife-1` | pinch | — | não | tap (todo); pick (todo); metal hit/drop |
| `cantina-knife-2` | pinch | — | não | tap (todo); pick (todo); metal hit/drop |
| `cantina-spoon-1` | pinch | — | não | tap (todo); pick (todo); metal hit/drop |
| `cantina-spoon-2` | pinch | — | não | tap (todo); pick (todo); metal hit/drop |
| `cantina-caprese` | lateral | ceramic 3.4 | sim | eat (synth:eat); ceramic hit/drop |
| `cantina-gnocchi` | lateral | ceramic 3.4 | sim | eat (synth:eat); ceramic hit/drop |
| `cantina-neighbour-wine-bottle` | power | glass 3 | não | pour (todo); open (todo); glass hit/drop |
| `cantina-neighbour-wine-glass-1` | power | glass 2.85 | não | drink (todo); toast (synth:venue); glass hit/drop |
| `cantina-neighbour-wine-glass-2` | power | glass 2.85 | não | drink (todo); toast (synth:venue); glass hit/drop |
| `cantina-tiramisu` | lateral | ceramic 3.35 | sim | eat (synth:eat); ceramic hit/drop |
| `cantina-bar-glass` | power | glass 2.85 | não | drink (todo); toast (synth:venue); glass hit/drop |
| `cantina-bruschetta` | pinch | — | sim | eat (synth:eat); ceramic hit/drop |
| `cantina-parmegiana` | pinch | — | sim | eat (synth:eat); ceramic hit/drop |
| `cantina-wine-bottle` | power | glass 3 | não | pour (todo); open (todo); glass hit/drop |
| `cantina-wine-glass` | power | glass 2.85 | não | drink (todo); toast (synth:venue); glass hit/drop |
| `cantina-pizza-slice` | pinch | — | sim | eat (synth:eat); ceramic hit/drop |
| `cantina-bread-slice` | pinch | — | sim | eat (synth:eat); ceramic hit/drop |
| `cantina-olive-oil` | power | glass 3 | não | pour (todo); glass hit/drop |
| `cantina-vinegar` | power | glass 3 | não | pour (todo); glass hit/drop |

The game's shared `cup` and `plate` aliases point at the lemonade glass and the
spaghetti plate so the toast and table-service events keep working. The menu book
is still the game's own mechanic; its closed cover now uses the authored
`cardapio_capa.png`, and `cardapio_dentro.png` is copied for future page art.

Runtime checks exercised over CDP (`window.__wde`):

* pizza slice grabbed at the table and eaten at the mouth (crumbs + `synth:eat`);
* wine glass grabbed, dropped from 1.5 m, shattered (`prop_break`, glass);
* spaghetti plate placed back gently (did not break).

## Game wiring

* `src/date/cantina.js` loads the two GLBs with `MeshoptDecoder`, builds the room
  group, keeps the fans outside the frozen/batched architecture, patches the
  cloth/curtain sway uniforms, and returns stable audio anchors.
* Bistro-only branches in `src/date/venue.js`:
  * skip `dressVenueShell` and the procedural furniture/decor;
  * use the cantina's table/chair transforms for the player and date seats;
  * keep the other authored tables and chairs as NPC seats
    (`chat_near`, `chat_far`, `entry_guest`, `spare_1/2`);
  * add wall/table/bar/banquette physics colliders (doorway gap in the south
    wall, WC door on the east wall);
  * new waiter / arrival / entry / visitor / restroom routes
    (`npc-traffic` unchanged; route data lives in the cantina layout);
  * bistro light target, 3 kept point lights, QTE cup on the new table, table
    surface height 0.767, prop reset bounds covering the deeper room;
  * menu closed cover, player seat height 1.24.
* Audio: the bistro ambience now lists the room's point emitters with stable
  anchors: `Ventilador_1_Pas`, `Ventilador_2_Pas`, `Caixa_Registradora`,
  `Porta_Vaivem_Cozinha`, `Relogio_Parede`, `Radio_Cantina`; the pass-through,
  bar and west-window street cues carry `Passa_Pratos`, `Bar_Balcao_e_Adega` and
  `Janela_Oeste_2` anchors. All are `todo` with pt-BR notes until recordings
  exist.

## Files

* `tools/build-cantina-scene.py` — Blender import/merge/decimate/export.
* `tools/optimize-cantina.mjs` — glTF-Transform quantize + meshopt + WebP.
* `src/date/cantina.js` — loader, sway/fans, stable anchors.
* `content/shared/cantina-layout.json` — tables, chairs, seats, routes,
  colliders, live props, lights, bounds.
* `public/assets/cantina/cantina-room.glb`, `cantina-props.glb`,
  `cardapio_capa.png`, `cardapio_dentro.png`, `floor-tile.png`, `gingham.png`.
* `src/date/venue.js` — BISTRO-only wiring.
* `src/food-eating.js` — additive cantina edible ids.
* `content/shared/audio-design.json` — additive object entries and bistro
  emitter list.
* `tests/cantina.test.mjs` — 8 tests (layout, grips, audio, breakables,
  edibles, 3D spawn overlap, seat alignment, routes, GLB budgets/emitters).
* `docs/evidence/cantina-2026-12-03/` — screenshots.

## Verification

* `npm test`: 429 pass, 0 fail.
* `npm run build`: OK.
* Headless screenshots: `docs/evidence/cantina-2026-12-03/seat.png`,
  `date.png`, `table.png`, `wide.png`, `bar.png`, `back.png`, `fan.png`;
  baseline `before-seat.png`.
* Console: only A-Frame's pre-existing `shadow type "pcfsoft" is not supported`
  warning; no application errors or exceptions.

## Known issues / notes

* The date enters through the static authored doorway; the wooden door leaf is
  part of the merged facade, so the date can walk through the closed door if
  the player looks back during arrival. The gameplay route itself is walkable.
* The bar, cash register, kitchen door and street are merged static geometry;
  their audio anchors are invisible `Object3D` nodes in the room group.
* The authored scene has no restroom; the WC door and sign are a procedural
  stand-in on the east wall for the `bathroom_mishap` event.
* The waiter is only shown during table service / water spill events, so the
  wide reference screenshot shows the patrons and the entry guest, not the
  waiter.
* The room is deeper than the old bistro shell because the authored cantina is
  14.4 m long. Props reset inside the new bounds; the player starts at the
  authored camera position near the west windows.
* Most new diegetic cues are `todo` by design (no recordings yet); the existing
  procedural eat/clink/impact/break voices are wired and audible.
