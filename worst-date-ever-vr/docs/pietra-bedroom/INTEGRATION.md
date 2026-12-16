# INTEGRATION — Pietra bedroom in the game

This document records the in-place replacement of the old Unity-exported bedroom by the
new `assets/source/scenarios/bedroom.glb` + 11 wardrobe prop GLBs, the fixes made in the
integration pass, every old interactive object's parity status, the physics/static
profiles, spawn/bounds, the old-vs-new performance numbers, and what remains
unverified. `quarto_v1.blend` was never touched. Nothing was committed.

Related documents: `MAPPING.md` (source model mapping and proposed placements),
`ASSETS.md` (asset upgrades, Rounds 1–3), `AUDIT-DRAWERS.md`,
`AUDIT-MATERIAL-SOUND.md`, `AUDIT-OPENING.md`, `GRIP-QA.md`.

---

## 1. What was built and how to rebuild

### 1.1 Pipeline

Run from `worst-date-ever-vr/`:

```bash
# 1. (one-time, already checked in) extract legacy exterior/content source from an old
#    scene.glb.gz; tools/bedroom-build/legacy-exterior.glb.gz + legacy-scene.json
node tools/bedroom-build/extract-legacy.mjs /path/to/old/scene.glb.gz

# 2. merge the new room + the 11 wardrobe prop GLBs into the shipped scene
node tools/bedroom-build/build-bedroom.mjs
#    reads: assets/source/scenarios/bedroom.glb
#           public/assets/bedroom/props/{props.json, *.glb}
#           tools/bedroom-build/{layout.json, legacy-exterior.glb.gz, legacy-scene.json}
#    writes: public/assets/bedroom/scene.glb.gz + scene.json, then runs
#            scripts/optimize-assets.mjs ensure on the result (lossless meshopt + manifest)

# 3. production build + game evidence recapture
npx vite build --outDir dist-bedroom
node tools/bedroom-build/capture-evidence.mjs dist-bedroom
#    -> docs/pietra-bedroom/evidence/game/*.png + evidence.json

# 4. tests
npm test
```

`tools/bedroom-export/**` remains the asset-side pipeline (Blender .blend → `bedroom.glb`
and prop GLBs; see `ASSETS.md`). `build-bedroom.mjs` must be re-run after any asset-side
change to `bedroom.glb` or `public/assets/bedroom/props/` — the integration tests compare
the shipped GLB/JSON against the current `props.json` and placement tables.

### 1.2 What `build-bedroom.mjs` does

- Merges the 85 new room nodes into the legacy document, preserving the legacy exterior
  (city/street/sky/clouds/birds/cars/signals), the old iClona phone `wde_51`, soft-goods
  rigs, drawer contents, fracture pieces and old loose props.
- Renames new model nodes to the stable gameplay ids: 7 drawers/doors/door, 11 wardrobe
  props, phone-side props, wall art, lamps, curtains, fan/cord, etc. The new `Celular`,
  `Notebook` and `Travesseiro_Branco/Verde` static nodes are dropped; the old `wde_51`
  phone is kept and placed on the nightstand by `upgradeBedroom`; the two soft pillow rigs
  `wde_37/40` receive the new puffy Round-2 pillow shell geometry + `QT_Travesseiro_*`
  materials; `Edredom`, `Manta_Rosa`, `Cortina_Esq/Dir` stay as the new model meshes.
- Splits handle primitives out of drawers/doors (`wde_46/52/54/56/139/149`, `wde_36`,
  wardrobe handles), splits monitor glass `wde_188` and mirror pane `wde_32`, splits the
  fan cord into static `Ventilador_Cordao` + knob `wde_50`, rotates/splits the new mug
  `wde_78` (handle `Alça curva`) and plate `wde_106` and reattaches the old ceramic
  fracture pieces.
- Moves legacy drawer/wardrobe contents into the new drawers using `layout.json`
  (vertical order preserved) and merges the 11 wardrobe prop GLBs with their collider
  shapes and masses.
- Rebuilds `scene.json`: 6 drawers, 8 pulls (6 drawer pulls: 0.34 nightstand, 0.57 desk, 0.41 dresser; door lever 0.057; fan cord 0.15), door,
  station, phone, mirror, curtains, 57 static colliders with explicit `profileId`,
  start/forward, lights, exterior transforms aligned to the new north window, and the 11
  wardrobe contents.
- Recomputes flat face normals for shell meshes (fixes smoothed box corner shading).
- Runs the shipped lossless optimizer so the output passes the manifest test.

### 1.3 Runtime integration code

| File | Role in the replacement |
| --- | --- |
| `src/bedroom-upgrade.js` | Keeps legacy exterior, binds new `Abajur`/`Despertador`, new-model `Luminaria_Lava`, `Cesto_Roupa`, `Caixa_*`, laptop at the dresser, new 5 wall-art frames (`picture-1..5` swing/drop), rotates/relocates the night corridor to the new north door (`Corredor`), corridor shell/candy shop/creature, fan rotor/group, lights filter. |
| `src/bedroom-wardrobe.js` | New-wardrobe branch (`createNewWardrobe`): binds `Guarda_Roupa` + two doors + plinth drawer, loads the 11 prop GLBs as physical contents (world placements from `ASSETS.md`), keeps the old code-built fallback only if the new nodes are absent. Door ids map `Guarda_Roupa_Porta_Esq → wardrobe-door-right` (+95°) and `..._Dir → wardrobe-door-left` (−95°); track rail/handle grips remain. |
| `src/bedroom-physics.js` | Scene props/drawers/door/wardrobe mechanisms, pull cords, soft rigs, garments, breakables, laptop, liquids, container contents, furniture extraction, gripper/throw, contact audio. Plate seed pieces and drawer/wardrobe contents use the measured new cavities. |
| `src/bedroom-furniture.js` | Extracts `Cadeira_Escritorio` and `Monitor` as movable compound props (`desk-chair`, `desk-monitor`) instead of triangle-splitting legacy batches. |
| `src/bedroom-props.js` | Binds existing new-model lava lamp/basket/storage boxes; builds only the items with no new-model counterpart (headphones, thermos bottle, laptop); keeps switches and liquid containers. |
| `src/bedroom-nightstand.js` | Binds the new `Abajur` lamp switch/light/emissive shade and new `Despertador` clock; legacy procedural fallback retained for old fixtures/tests. |
| `src/bedroom-style.js` | Styling is now limited to legacy soft rigs (`wde_43`, outfit outfits); the new room keeps its baked materials; `addBedAndShelf` returns `[]`. |
| `src/bedroom-scenery.js` | Mirror Reflector (YZ-plane new mirror, 640×640 target, linear/mipmap/2× MSAA, frustum/facing/distance gating), Quest stereo 128 px cubemap, exterior window visibility, city tick/walkers/LOD. |
| `src/bedroom-street.js` | Loads the shared city, rotates/positions it for the new north window, and clips city house-shell fragments inside the bedroom volume while the camera is in the room (`clipCityInsideRoom`, fixes the dark west wall). |
| `src/bedroom-keyboard.js` / `src/bedroom-laptop.js` | Fits the 61 pressable keycaps to the new `Teclado` deck; places the code-built laptop at the dresser yaw π. |
| `src/bedroom-grips.mjs` | Grip-zone fixes for new handle orientations: dual-sided door lever (`wde_36`), wardrobe handle outward side, hooked hanging shirts (hook from collider top), mug rotated handle. |
| `src/mirror-budget.mjs` | `MIRROR_TEXTURE_SIZE = 640×640`; update interval near/facing 2, mid 4, far 12 frames. |
| `src/main.js` | Sanitized node-id lookup (`Luminária de lava`), dynamic node list, transmission→alpha window pane, drag/frame/mirror/curtain hooks, reachable floor rectangle updated to new room, anchor measurement uses new mattress/cover, renderer passed to scenery. |

### 1.4 Fixes made in this integration pass (from the screenshot review)

1. **West wall dark maroon** — root cause was *not* the new wall mesh or its normals: the
   shared city house shell, authored for the old footprint, has its west facade at
   `x = -2.225`, 2.5 cm in front of the new interior face `x = -2.25`, so it painted over
   `Parede_Oeste`. `clipCityInsideRoom` wraps the city materials with a shader discard of
   city fragments inside the bedroom box `x[-2.26,2.26], y[-0.06,2.82],
   z[-2.52,2.52]`, only when `cameraPosition` is in that box (so the opening flight still
   sees the exterior). Tested by the `city house shell is clipped` test and evidence
   01/04/05/11/21 etc.
2. **Pillows / duvet / blanket / curtains** — the soft pillow rigs `wde_37/40` now carry
   the new puffy Round-2 geometry (2,560 tris each, `QT_Travesseiro_Branco/Verde`) while
   keeping their soft-body dynamics and grab profiles; `Edredom` (4,744 tris),
   `Manta_Rosa` (3,924 tris) and `Cortina_Esq/Dir` (4,124 tris each) are the new model
   meshes; old code-built bedding/cover is gone (`addBedAndShelf` empty). Evidence 04b
   and 06/07.
3. **Mirror** — raised the Reflector target from 192×300/256×400 to **640×640** with
   linear magnification, mipmap minification, anisotropy 4, 2× MSAA; added a
   `facing <= 0` guard besides the existing frustum/distance/interval checks, so nothing
   is rendered when the mirror is off-screen/behind the camera. Measured cost in §7.
   `tests/mirror-budget.test.mjs` was updated with the justification comment.
4. **Wardrobe** — rebuild against the latest Round-3 props (`props.json`,
   `legacy_anchor`, folded placements from `ASSETS.md`); automated test verifies every
   folded item's world centre matches ASSETS and every hanging shirt's hook rail-mount
   lands on the rail axis (`x` within rail span, `y = 1.48 / 1.75`, `z = 2.20`). Old
   `wardrobe_2door.glb` path remains in the repo but is not used when the new wardrobe
   nodes exist.
5. **Evidence recaptured** from the final build: all 41 prior shots refreshed plus
   `04b_bed_closeup_day`, `15b_wardrobe_open_shelf_day`, and three held-in-hand captures
   (`26_caneca_held_in_hand_day`, `27_livro_held_in_hand_day`,
   `28_vasinho_cacto_held_in_hand_day`). Lava-lamp click camera fixed so the lamp lights
   in `36_night_lava_lamp_on` (`on: true`, 3 emissive meshes).

---

## 2. Parity table — every old interactive object

Legend: **PASS** = mapped and verified by an automated test and/or captured runtime
evidence; **PASS\*** = mapped/verified with a documented caveat. “Tests” are `npm test`
files (all 1,284 pass) plus the browser evidence run (`tools/bedroom-build/capture-evidence.mjs`).

### 2.1 Old `scene.json` props (67)

| Old object (ids) | New node(s) / placement | How tested | Status |
| --- | --- | --- | --- |
| `wde_36` door lever | New `Porta` gold primitive split to `wde_36` (shape 0.15×0.16×0.125, dual-sided); hinge/lever mechanism + grip zones unchanged (front/back) | `pietra-bedroom`, `bedroom-object-grips`, `mechanisms`; evidence 37 | PASS |
| `wde_37/38/39` white pillow + borders | Soft rig kept; `Modelo` mesh replaced by Round-2 puffy shell 2,560 tris / `QT_Travesseiro_Branco`; borders rigid colliders kept; placed [0.91,0.62,2.19] | `pietra-bedroom` mesh test; evidence 04b/22; soft-body tests (`bedroom-soft-materials`, `bedroom-object-grips` soft paths) | PASS |
| `wde_40/41/42` green pillow + borders | Same, `QT_Travesseiro_Verde`, [1.39,0.62,2.19] | same | PASS |
| `wde_43/44/45` folded hoodie soft rig | Legacy soft/garment rig kept, placed on bed [1.35,0.648,1.55] yaw 0.2; outfit-like style tint preserved | `pietra-bedroom` preserves soft/garments; evidence 04b/21 | PASS |
| `wde_46` nightstand pull | Gold primitive split from `Criado_Mudo_Gaveta` (`wde_181`); slide −Z 0.34 m; handle shape updated | `pietra-bedroom` tray sweep; `interaction-profiles`; evidence 08/09 | PASS |
| `wde_47/48/49` sock + borders | Legacy soft rig moved into `Criado_Mudo_Gaveta` at local (0,−0.0386,0.16) / ±0.0394; soft joints/materials unchanged | layout fit in `MAPPING`/`layout.json`; `bedroom-object-grips`; drawer sweep | PASS |
| `wde_50` fan cord knob | Knob component split from `Ventilador_Cordinha` to `wde_50`; static thin `Ventilador_Cordao` remains; cord anchor [0.36,2.30,0.10], travel 0.15 m; click toggles fan | `pietra-bedroom` fan-cord test (anchor, click→fan, cord hit); `bedroom-cord`; evidence 19 | PASS |
| `wde_51` phone | **Old** iClona phone subtree preserved byte-for-name (meshes/materials/metadata identical to legacy; test forbids `Celular`); placed at nightstand [0.30,0.676,2.21], Euler (π/2,0,π) | `pietra-bedroom` phone subtree test; phone tests; evidence 16/22/25 | PASS |
| `wde_52/54/56` desk pulls | Gold primitives split from `Escrivaninha_Gaveta_3/2/1` → `wde_182/183/184`; slide +Z 0.57 m; handle shapes updated | `pietra-bedroom` tray sweep; profile tests; evidence 10/10b/10c/11 | PASS |
| `wde_53` stamp | Legacy content in `Escrivaninha_Gaveta_3` (bottom) local (0,−0.0505,−0.287) | layout fit + `bedroom-object-grips`; evidence 10b | PASS |
| `wde_55` false-teeth box | Legacy content in `Escrivaninha_Gaveta_2` (middle) local (0,−0.0505,−0.287) | layout fit + `bedroom-object-grips`; evidence 10c | PASS |
| `wde_57`–`wde_76` 20 rubber balls | All 20 legacy balls in `Escrivaninha_Gaveta_1` (top) 5×4 grid (spacing 0.06, floor local y −0.069); sphere colliders `rubber-ball` mass 0.035 | layout fit (contents-fit), sphere grips tests; evidence 11 | PASS |
| `wde_77` mouse | New `Mouse` renamed `wde_77`, placed desk; shape from new bbox 0.052×0.032×0.077 | `pietra-bedroom`, grip tests, evidence 17 | PASS |
| `wde_78` ceramic mug | New `Caneca` renamed `wde_78`, rotated/split: body child `Cerâmica inteira`, handle `Alça curva`; old fracture pieces `wde_79`–`wde_105` reattached; ceramic breakable 3.1 m/s | `pietra-bedroom` fracture-node test; `bedroom-object-grips` mug handle/rims; `drawer-contents-grips`; evidence 17/23/26 | PASS |
| `wde_106` dessert plate | New `Prato` renamed `wde_106`, body child `Cerâmica inteira`; old fracture pieces `wde_107`–`wde_127`; seed biscuits/contents seeded at new plate height | `pietra-bedroom`; `bedroom-physical-runtime`; grips; evidence 17/24 | PASS |
| `wde_128/129/130` rubber caterpillar soft rig | Legacy soft rig placed on pink throw [0.95,0.684,0.80] yaw 0.35 | `pietra-bedroom` soft/garment preservation; evidence 04b/21 | PASS |
| `wde_131` hard-cover notebook | New `Caderno_1` renamed `wde_131` (old unpaired notebook geometry dropped); shape 0.22×0.025×0.30; profile `book` | `pietra-bedroom`; `bedroom-object-grips`; evidence 17 | PASS |
| `wde_132` keyboard | New `Teclado` renamed `wde_132`; 61 labelled pressable keycaps fitted to new 0.42×0.14 m deck (`buildKeyboard`); breakable electronics | `pietra-bedroom`; evidence 17 (61 keys); `bedroom-object-grips`; interaction-profile tests | PASS |
| `wde_133` keys, `wde_134` pencil | Legacy props placed on desk front strip (−1.22,0.795,−1.92)/(−1.05,0.786,−1.93) | `bedroom-object-grips`; evidence 17 | PASS |
| `wde_135` substances bag, `wde_136` LSD, `wde_137` alcohol, `wde_138` DMT | Legacy prep items placed on dresser beside laptop [0.25/0.85, 0.86–0.90, −2.15/−2.30/−2.18/−2.34]; profiles/liquid for bottle kept | `bedroom-object-grips`, `liquid` tests; evidence 18 | PASS |
| `wde_139/149` low-cabinet pulls | Gold primitives split from `Comoda_Gaveta_2/1` → `wde_185/186`; slide +Z 0.41 m; `wde_149` retains `frog: wde_150` | tray sweep, `interaction-profiles`, `mechanisms`; evidence 12/12b/13 | PASS |
| `wde_140/141/142`, `wde_143/144/145`, `wde_146/147/148` 3 outfits + borders | All soft rigs moved into `Comoda_Gaveta_2` bottom, side by side (x +0.21 / 0 / −0.21, z −0.227); grabbing an outfit fires `outfit` → `phone.appearance(value)` (avatar outfit change) | soft/garment tests, `pietra-bedroom`, grip QA 46 objects; evidence 13 | PASS |
| `wde_150` spring frog | Legacy frog in `Comoda_Gaveta_1` top local (0,−0.051,−0.227); launches when drawer travel > 0.18 m and within 0.37 m, resets < 0.055 m | layout fit, `bedroom-object-grips`; source logic retained from old physics; evidence 13 | PASS |
| `wde_181` nightstand tray | `Criado_Mudo_Gaveta` renamed `wde_181`; cavity/tray shapes from new interior; slide +Z? axis (0,0,−1) travel 0.34 | `pietra-bedroom` sweep (full travel no static hits); `mechanism-runtime`; evidence 08/09 | PASS |
| `wde_182/183/184` desk trays (old lower/middle/top → new bottom/middle/top) | `Escrivaninha_Gaveta_3/2/1` renamed; axes +Z; travel 0.57 | `pietra-bedroom` sweep; evidence 10/10b/10c/11 | PASS |
| `wde_185/186` low cabinet trays (old lower/upper → new bottom/top) | `Comoda_Gaveta_2/1` renamed; axes +Z; travel 0.41; frog on 186 | `pietra-bedroom` sweep; evidence 12/12b/13 | PASS |
| `wde_187` bedroom door | New `Porta` renamed `wde_187`; hinge `(1.155,1.05,−2.47)`, swing into room; collider box 0.89×2.09×0.07 offset x .445; night corridor rotated to this north door; latch/knob mechanism kept | door tests (`mechanism-runtime`, `audio-integration`), evidence 37; capture summary `door.fraction 0.995, latched false` | PASS |
| `wde_188` monitor screen | Split from new `Monitor` (`QT_Tela_Monitor` → `wde_188`); `Monitor` extracted as movable `desk-monitor` prop; screen texture/toggle in `main.js` | `pietra-bedroom` required node; evidence 17; profile/furniture tests | PASS* (monitor prop reuses old screen texture) |
| `wde_32` mirror pane | Split from new `Espelho` (`QT_Espelho` → `wde_32`); Reflector + Quest stereo cubemap; click/tilt behavior unchanged | `mirror-budget` tests; evidence 20/41; `pietra-bedroom` static profile test | PASS |
| `wde_34/35` curtains (old right/left) | New `Cortina_Esq/Dir` renamed `wde_35/34`; thick pleated new meshes (4,124 tris each) with cloth sway/gust; window ray/visibility uses new bounds | `pietra-bedroom` curtain mesh test; `bedroom-curtain`; evidence 06/07 | PASS |
| Old exterior ids `wde_0..31, wde_189..267`, `street_*`, `sky_*` | Preserved and transformed 180° about Y to the new north window; shared city replaces old street (`hideLegacyStreet`) and rotated/positioned around the new window; old phone `wde_51` not exterior | `pietra-bedroom` every-legacy-node test; city/opening tests (`city-horizon`, `opening-*`); evidence 06/34 | PASS |

### 2.2 Old code-built / interactive gameplay objects

| Old object | New node / behaviour | How tested | Status |
| --- | --- | --- | --- |
| Desk chair (`desk-chair`) | New `Cadeira_Escritorio` extracted as movable compound prop (mass 8 kg); chair geometry is the Round-3 new model; blocks player walking when not held | `interaction-profiles`, `bedroom-physical-runtime`; evidence 01–04/07 | PASS |
| Desk monitor (`desk-monitor`) | New `Monitor` extracted as movable compound prop (mass 4.5 kg); screen `wde_188`; monitor toggle texture kept | profiles/physics tests; evidence 17 | PASS |
| Laptop (`Notebook dobrável`, `laptop-lid`) | Code-built at new dresser [0.55,0.867,−2.21] yaw π; new model static `Notebook` dropped; hinge/open/close/break logic unchanged | `laptop-hinge`, `laptop` QA tests; evidence 18 | PASS |
| Bedside lamp (`Abajur`) + switch | New `Abajur` bound; added brass `Interruptor do abajur` switch mesh, point light, emissive shade toggle; static colliders `bedside-lamp-static`; touch/click handler unchanged | profile/collider test; evidence 35 (`on: true`) | PASS |
| Bedside clock (`bedside-clock`) | New `Despertador` renamed `bedside-clock` (mass .31 kg, plastic breakable/housing); placed on nightstand; prop grab/break works | profiles/`pietra-bedroom`; evidence 16/22/35 | PASS* (second-hand tick animation old code-built clock is not re-authored on the new mesh; static clock face) |
| Lava lamp (`Luminária de lava`) | New `Luminaria_Lava` renamed `Luminária de lava`; prop compound collider (0.55 kg, glass), switch button + point light + emissive material toggle; Node id sanitized fallback in `main.js` | node fallback test + profiles; evidence 07/36 (`on: true`, 3 emissive meshes) | PASS |
| Storage boxes on wardrobe top (`wardrobe-box-rose/plum`) | New `Caixa_Rosa/Caixa_Roxa` renamed props with hollow compound shapes; on top of new wardrobe | profiles + required nodes test; evidence 04/15 | PASS |
| Laundry basket (`laundry-basket`) | New `Cesto_Roupa` renamed prop (hollow compound shapes, wood container); seeded cloth-block contents retained | `carry-stack`, profiles; evidence 04/15 | PASS |
| Headphones (`desk-headphones`) | Code-built/fitted sourced model placed on bed [0.8,0.60,1.65] (new model has no counterpart); compound collider | `pietra-bedroom` physical runtime / evidence 04b (visible on bed) | PASS |
| Thermos bottle (`desk-water-bottle`) | Code-built at desk [−0.32,0.77,−2.02]; liquid container runtime retained | liquid/profile tests; evidence 06/17 | PASS |
| Woven mat / shelf / books / plant (old `addBedAndShelf`: `shelf-book-1..5`, `shelf-plant`) | New model shelf `Prateleira_Parede` + `Livro_1..5` renamed `shelf-book-1..5` + `Planta_Vaso` renamed `shelf-plant`; new meshes, colliders, props | `pietra-bedroom` required ids/profiles; evidence 06/21 | PASS |
| 3 old wall pictures (`picture-1..3`) | New model 5 frames mapped `picture-1..5` (`Quadro_Lua`, `Quadro_Paisagem_Grande`, `Quadro_Gato`, `Quadro_Por_do_Sol`, `Quadro_Paisagem`); each is swingable/breakable/drop-frame with profile `picture-N`, glass/normal orientation computed from new wall position | `pietra-bedroom` node list + profiles; evidence 05/21; capture day frames all 5 flagged | PASS* (swing pivot is the frame node origin/AABB centre, not the old nail hinge; frames are larger/different art) |
| Tall wardrobe doors (`wardrobe-door-left/right`) | New `Guarda_Roupa_Porta_Esq/Dir` split handles (`..._Handle`); hinge mechanisms ±95°, pivots at new outer edges; profiles/damping/mass kept; handle grip zones use outward side | `wardrobe-handle-standoff`, `wardrobe-mechanisms`, `pietra-bedroom`; evidence 14/15; capture check both hinges ±1.655 rad | PASS |
| Tall wardrobe bottom drawer (`wardrobe-drawer`) | New `Guarda_Roupa_Gaveta`; slides −Z 0.52 m; empty; plinth/carcass colliders still `wardrobe` | `pietra-bedroom` sweep (0.52 m), `mechanism-runtime`; evidence 15 | PASS |
| 11 wardrobe contents (`wardrobe-shirt-1..3`, `wardrobe-hanging-shirt-1..3`, `wardrobe-hat`, `wardrobe-scarf`, `wardrobe-shoe-box`, `wardrobe-storage-box-1/2`) | New Round-3 prop GLBs merged with `props.json` colliders/masses; `createNewWardrobe` binds them as physical contents; placements exactly per `ASSETS.md` (Round 3: hanging anchors unchanged, folded shelf centres Round-2, boxes/shoe box per MAPPING); hanging hooks loop the rails | `pietra-bedroom` placement/hook test; `drawer-contents-grips` 46 objects; evidence 15/15b | PASS |
| Night corridor shell, locked doors, candy machine, monster (`Corredor`, `Figura na curva`) | Legacy corridor group rotated π about Y and translated (`CORRIDOR_T={x:.0535,z:.84}`) to the new north `Porta`; shell/candy-shop/creature lights/colliders/mechanisms transformed; `corridorContains` still used for teleport/locked doors | corridor/layout tests; evidence 37–40 (door open, hallway, candy machine, vestibule) | PASS |
| Ceiling fan + pull cord | New `Ventilador_Pas` moved into fan group (origin on hub axis), spins when running; `Ventilador_Cordao` static cord + `wde_50` knob; click/touch toggles `fan`; new model `Ventilador_Corpo/Lampada` kept | `pietra-bedroom` cord test; evidence 19 | PASS |
| Phone story/UI/interaction | `createPhone` unchanged on preserved `wde_51`; old iClona screen/menu, vibration, ring/opening hooks; menu fixed in evidence; old phone mesh/material parity test | `pietra-bedroom` old-phone test; phone tests; evidence 16/22/25 | PASS |
| Breakables: mug `wde_78`, plate `wde_106`, laptop base/lid, desk monitor, clock `bedside-clock`, plate/biscuits | Old fracture-piece sets reattached to new mug/plate; generic fracture debris for new props without bespoke patterns; breakables events emit for all damage components; capture summary mug 6 visible fragments, plate 7 visible fragments, break events `wde_78`, `wde_106` | `venue-impacts`, `damage`, `bedroom-physical-runtime`, evidence 23/24; break events in `evidence.json` | PASS |
| Window world: sky, clouds, birds, beams, panes, city cars/signals/walkers | Legacy exterior nodes transformed; old street hidden; shared city rotated/translated and clipped; opening anchors regenerated for new north window (`public/assets/city/*`); old sky kept as fallback/opening | `city-horizon`, `opening-*`, `pietra-bedroom`; evidence 06/34 | PASS |

### 2.3 New-model props made interactive

All of these are new `bedroom.glb` meshes that did not exist in the old room and are now
first-class scene/code props with interaction profiles, colliders, audio classes and
grab points:

| New model node(s) → gameplay id | Behaviour / profile | Evidence / test |
| --- | --- | --- |
| `Caneca` → `wde_78` | Ceramic breakable mug, handle loop `Alça curva`, liquid capacity .3 L, hook + wrap grips | evidence 17/23/26; `bedroom-object-grips`, `liquid`, `venue-impacts` |
| `Prato` → `wde_106` | Ceramic breakable plate, 2-hand optional support, seeded biscuits/seeds | evidence 17/24; grip/damage tests |
| `Mouse` → `wde_77` | Plastic prop, palm support, pointer surface? (no phone touch via mouse node) | evidence 17; `bedroom-object-grips` |
| `Teclado` → `wde_132` | Plastic keyboard with 61 pressable keys | evidence 17; `bedroom-object-grips` |
| `Caderno_1` → `wde_131`, `Caderno_2`, `Caderno_3` | Paper books/notebooks, flat-edge grab; `Caderno_1` is the new mesh mapped onto legacy `wde_131` | evidence 17; profiles |
| `Pasta_Verde` | Paper folder prop (0.12 kg) | profiles; evidence 17 |
| `Biscoito_1`, `Biscoito_2` | Small ceramic food props (0.015 kg), pinch grip | profiles; evidence 17 (on desk plate area) |
| `Vasinho_Cacto` | Ceramic breakable cactus pot prop (0.28 kg, wrap grip) | evidence 28; profiles |
| `Gabinete_PC` | Heavy plastic desktop tower prop (5.2 kg, support/two-hand) | profiles; evidence 11/17 (under desk) |
| `Livro_1..5` → `shelf-book-1..5` | Paper book props on wall shelf (readable tag, flat-edge grab) | `pietra-bedroom`; evidence 21/27 (Livro_2 held) |
| `Planta_Vaso` → `shelf-plant` | Ceramic breakable sill plant (0.37 kg) | profiles; evidence 07 (on sill) |
| `Caixa_Rosa`, `Caixa_Roxa` → `wardrobe-box-rose/plum` | Hollow wood container boxes on wardrobe top | profiles; evidence 04/15 |
| `Cesto_Roupa` → `laundry-basket` | Hollow wood laundry basket with seeded contents | `carry-stack`; evidence 04/15 |
| `Despertador` → `bedside-clock` | Plastic breakable alarm clock prop on nightstand | evidence 16/22/35; profiles |
| `Luminaria_Lava` → `Luminária de lava` | Glass lava-lamp prop + switch/emissive light | evidence 07/36; profiles |
| `Cadeira_Escritorio` → `desk-chair` | Heavy movable wood compound chair (8 kg) | evidence 01–04; profiles |
| `Monitor` → `desk-monitor` (+ screen `wde_188`) | Heavy movable metal monitor (4.5 kg) with screen | evidence 17; profiles |
| `Espelho` → `wde_32` mirror pane | Interactive mirror/look target + Reflector/cubemap | evidence 20/41; mirror tests |
| `Cortina_Esq`, `Cortina_Dir` → `wde_35/34` | Cloth curtains: grab/profile, airflow sway, pickable | evidence 06/07; curtain tests |
| `Porta` → `wde_187` | Hinged entrance door + lever `wde_36`, night corridor | evidence 37–40; mechanism tests |
| `Quadro_Lua/Paisagem_Grande/Gato/Por_do_Sol/Paisagem` → `picture-1..5` | Swingable/breakable wall art (glass, drop frame) | evidence 05/21; profiles |
| `Abajur` (new lamp) | Toggleable bedside lamp fixture + static collider | evidence 35; profiles |
| `Ventilador_Pas` + `Ventilador_Cordao` / `Ventilador_Corpo/Lampada` | Spinning fan rotor, pull-cord toggle, static fan body/lamp | evidence 19; cord test |
| `Prateleira_Parede`, `Mural_Cortica`, `Tapete`, `Capacho`, `Peitoril`, `Janela_*`, `Piso`, `Teto`, `Parede_*`, `Rodape_*`, `Varao_Cortina`, `Porta_Batente` | Static room fixtures with explicit static colliders/profiles (not grabbable props) | static profile test; evidence |

Explicitly excluded/replaced new nodes (must not leak into gameplay): `Celular` (old
phone `wde_51` kept), `Notebook` (code-built laptop kept), `Travesseiro_Branco/Verde`
(Round-2 pillow geometry on soft rigs `wde_37/40`). `pietra-bedroom.test.mjs` asserts the
phone subtree/materials match the legacy iClona and no `Celular` node/material/prop exists.

---

## 3. Physics values per dynamic prop

Bodies use the profile `PhysicsBody.mass` (authoritative; `scene.json` shape `mass`
metadata is legacy parity only), `linearDamping 0.14`, `angularDamping 0.25`, sleep
enabled, and CANNON material classes. Static/dynamic friction and restitution below are
the per-material values in `content/shared/interaction-profiles.json`; every contact pair
uses `friction = sqrt(μdA·μdB)` and `restitution = max(eA,eB)` (min for absorbing grass),
via `createCannonMaterialSet`/`cannonMaterialPair` (`src/interaction/profiles.mjs`).
The table lists all 94 dynamic bodies resolved at runtime (scene props + code props +
11 wardrobe contents). Soft-body bending uses `bedroom-soft-materials.js` separately.

| ID | Mass (kg) | Material | μs / μd / e | Collider |
| --- | ---: | --- | --- | --- |
| `wde_37` | 0.126 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_38` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_39` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_40` | 0.126 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_41` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_42` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_43` | 0.09 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_44` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_45` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_47` | 0.039 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_48` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_49` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_51` | 0.19 | plastic | 0.38 / 0.28 / 0.35 | box |
| `wde_53` | 0.04 | plastic | 0.38 / 0.28 / 0.35 | box |
| `wde_55` | 0.03 | plastic | 0.38 / 0.28 / 0.35 | box |
| `wde_57` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_58` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_59` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_60` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_61` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_62` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_63` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_64` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_65` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_66` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_67` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_68` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_69` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_70` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_71` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_72` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_73` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_74` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_75` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_76` | 0.035 | plastic | 0.38 / 0.28 / 0.35 | sphere |
| `wde_77` | 0.09 | plastic | 0.38 / 0.28 / 0.35 | box |
| `wde_78` | 0.23 | ceramic | 0.62 / 0.48 / 0.08 | box |
| `wde_106` | 0.23 | ceramic | 0.62 / 0.48 / 0.08 | compound |
| `wde_128` | 0.114 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_129` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_130` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_131` | 0.42 | paper | 0.50 / 0.40 / 0.05 | box |
| `wde_132` | 0.45 | plastic | 0.38 / 0.28 / 0.35 | box |
| `wde_133` | 0.06 | metal | 0.42 / 0.30 / 0.22 | box |
| `wde_134` | 0.008 | wood | 0.55 / 0.42 / 0.18 | box |
| `wde_135` | 0.01 | paper | 0.50 / 0.40 / 0.05 | box |
| `wde_136` | 0.001 | paper | 0.50 / 0.40 / 0.05 | box |
| `wde_137` | 0.23 | glass | 0.50 / 0.36 / 0.12 | box |
| `wde_138` | 0.002 | paper | 0.50 / 0.40 / 0.05 | box |
| `wde_140` | 0.039 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_141` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_142` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_143` | 0.039 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_144` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_145` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_146` | 0.039 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_147` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_148` | 0.042 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wde_150` | 0.055 | metal | 0.42 / 0.30 / 0.22 | box |
| `bedside-clock` | 0.31 | plastic | 0.38 / 0.28 / 0.35 | compound |
| `Caderno_2` | 0.34 | paper | 0.50 / 0.40 / 0.05 | box |
| `Caderno_3` | 0.36 | paper | 0.50 / 0.40 / 0.05 | box |
| `Biscoito_1` | 0.015 | ceramic | 0.62 / 0.48 / 0.08 | box |
| `Biscoito_2` | 0.015 | ceramic | 0.62 / 0.48 / 0.08 | box |
| `Pasta_Verde` | 0.12 | paper | 0.50 / 0.40 / 0.05 | box |
| `Vasinho_Cacto` | 0.28 | ceramic | 0.62 / 0.48 / 0.08 | box |
| `Gabinete_PC` | 5.2 | plastic | 0.38 / 0.28 / 0.35 | box |
| `Luminária de lava` | 0.55 | glass | 0.50 / 0.36 / 0.12 | compound |
| `laundry-basket` | 0.68 | wood | 0.55 / 0.42 / 0.18 | compound |
| `wardrobe-box-rose` | 0.35 | wood | 0.55 / 0.42 / 0.18 | compound |
| `wardrobe-box-plum` | 0.35 | wood | 0.55 / 0.42 / 0.18 | compound |
| `shelf-book-1` | 0.14 | paper | 0.50 / 0.40 / 0.05 | box |
| `shelf-book-2` | 0.165 | paper | 0.50 / 0.40 / 0.05 | box |
| `shelf-book-3` | 0.19 | paper | 0.50 / 0.40 / 0.05 | box |
| `shelf-book-4` | 0.215 | paper | 0.50 / 0.40 / 0.05 | box |
| `shelf-book-5` | 0.24 | paper | 0.50 / 0.40 / 0.05 | box |
| `shelf-plant` | 0.37 | ceramic | 0.62 / 0.48 / 0.08 | compound |
| `desk-chair` | 8 | wood | 0.55 / 0.42 / 0.18 | compound |
| `desk-monitor` | 4.5 | metal | 0.42 / 0.30 / 0.22 | compound |
| `Notebook dobrável` | 0.78 | plastic | 0.38 / 0.28 / 0.35 | compound |
| `laptop-lid` | 0.29 | plastic | 0.38 / 0.28 / 0.35 | box |
| `desk-headphones` | 0.21 | plastic | 0.38 / 0.28 / 0.35 | compound |
| `desk-water-bottle` | 0.29 | plastic | 0.38 / 0.28 / 0.35 | compound |
| `wardrobe-shirt-1` | 0.25 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wardrobe-shirt-2` | 0.25 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wardrobe-shirt-3` | 0.25 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wardrobe-hanging-shirt-1` | 0.22 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wardrobe-hanging-shirt-2` | 0.22 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wardrobe-hanging-shirt-3` | 0.22 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wardrobe-hat` | 0.18 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wardrobe-scarf` | 0.25 | cloth | 0.70 / 0.60 / 0.02 | box |
| `wardrobe-shoe-box` | 0.4 | paper | 0.50 / 0.40 / 0.05 | compound |
| `wardrobe-storage-box-1` | 1 | wood | 0.55 / 0.42 / 0.18 | compound |
| `wardrobe-storage-box-2` | 1 | wood | 0.55 / 0.42 / 0.18 | compound |

Collider shape notes: `compound` = multiple boxes (mug body+handle loop, plate+contents
rider compound, hollow containers, chair, monitor, laptop, lava lamp, clock, plant);
`sphere` = 20 rubber balls (diameter 0.0516 m, angular damping 0.58, linear damping 0.30
so they settle); drawer pulls `wde_46/52/54/56/139/149` and door lever `wde_36` are
kinematic mechanism props (not dynamic; mass 0 metadata, profiles `drawer-front`/`metal`,
travels 0.34 m nightstand, 0.57 m desk, 0.41 m dresser, 0.15 m fan cord, 0.057 m door lever); `wde_187` door is kinematic 18 kg box; wardrobe
hinges are dynamic/kinematic hinge mechanisms (2.4 kg, profile wood, ±95°, damping 0.22);
wardrobe slider drawer `wardrobe-drawer` mass 1.6 kg (wood compound, travel 0.52 m).

---

## 4. Static collider profileIds (sound/material class)

`public/assets/bedroom/scene.json` has 57 static colliders, every one with an explicit
`profileId` (test asserts `interactableProfile(collider.profileId)` resolves, is static,
and has a valid material + impact bank). Runtime adds corridor colliders transformed into
the new north corridor.

| profileId | Material (sound class) | Count / surfaces |
| --- | --- | --- |
| `room-floor` | wood | 1: floor slab x[−2.25,2.25], z[−2.50,2.50], top y=0 (intentional change from old `room-structure` tile heuristic per MAPPING §6.4) |
| `room-structure` | tile | 10: 4 walls + 4 north-wall pieces around window/door + ceiling slab |
| `room-furnishing` | wood | 27: sill, bed headboard/base/footboard, nightstand carcass boxes, dresser carcass, desk top + 3-drawer pedestal with open cavities, right legs, shelf board, corkboard |
| `room-glass` | glass | 2: window glass `Janela_Vidro` (1.40×1.20×0.01), mirror glass+frame bbox (0.04×1.72×0.66) |
| `room-cloth` | cloth | 4: mattress (`Colchao`), duvet (`Edredom`), throw (`Manta_Rosa`), rug (`Tapete`) |
| `wardrobe` | wood | 10: plinth/base, sides, top, back, divider, shelf, left/right hanging rails (carcass cavities open; tray sweep test 0 hits) |
| `bedside-lamp-static` | metal | 3: lamp base/stem/shade static boxes on new nightstand |
| `corridor-structure` | tile | runtime: corridor shell walls/floor/ceiling/door frames (rotated to new north corridor) |
| `corridor-machine` | metal | runtime: 3 candy-machine collider boxes |

Wall/skirting/window frame/casing/doors are `wood` or `tile` as above; brass pulls are
dynamic/kinematic profiles `wood`/`metal`; fabrics are `cloth`; ceramic props are
`ceramic`; paper props `paper`; electronics `plastic`/`metal`/`glass`; sound-class
behaviour stays in the profiles, not mesh/material names.

---

## 5. Spawn, room bounds and navigation

| Property | Value |
| --- | --- |
| Room interior clear box | x ∈ [−2.25, 2.25] (4.50 m), y ∈ [0, 2.70], z ∈ [−2.50, 2.50] (5.00 m); walls 0.12 m thick, floor top y=0, ceiling underside y=2.70 |
| Desktop start | `[-0.15, 1.53, 0.80]` (floor point), forward `[-0.248784, -0.079611, -0.965282]` (looking north toward window/desk/door; east mirror out of first frame) |
| VR eye height | reference 1.60 m (`MAPPING §8`); desktop eye 1.53 m; XR height correction unchanged (`vr-height.mjs`) |
| Nearest obstacle clearance at spawn | bed side x=0.555 → ~0.705 m; wardrobe corner (−0.22,1.88) 1.08 m; basket (−1.59,1.26) 1.50 m; walls x±2.25 (2.10 m), z±2.50 (1.70 m) |
| Desktop teleport rectangle (`reachableFloor`) | updated in `main.js` to `|x| ≤ 2.2`, `z ∈ [−2.45, 2.45]` (old `z ≥ −1.71` removed) plus rotated `corridorContains` for the north corridor |
| XR locomotion | left stick 1.1 m/s via `walkBedroom` capsule radius .165 m, height band .55..2.1; right stick snap-turn ±30°; existing tests pass |
| Collision | 57 static room colliders + corridor shell; furniture/movable/in-drawer bodies from physics; `bedroom-solid-contact` unchanged |
| Corridor | old south layout rotated π around Y + translated (`CORRIDOR_T={x:.0535,z:.84}`) so entry vestibule aligns with the new north `Porta`; locked doors/candy machine/creature transformed; `upgrade.corridorContains` maps world→local |

---

## 6. Performance — old room vs new room (identical conditions)

Conditions: production builds (`dist-old` from `HEAD` with old `scene.glb.gz`/`scene.json`
extracted with `git show` into `/tmp/opencode/oldroom`, and `dist-bedroom` from the final
integrated working tree), headless Chromium via `tools/perf/cdp-session.mjs` with
`--use-angle=gl`, 1280×720, `?perf`, default spawn camera, day then night
(`scenery.setTime(2,false)`), same probe script measuring `scene.render` CPU time and
`renderer.info` counters after 4.5 s settle, 6 s day / 5 s night windows.

### 6.1 Runtime counters and frame CPU

| Metric (day at spawn) | Old room (HEAD) | New room (final) | Δ |
| --- | ---: | ---: | ---: |
| Draw calls (max/frame) | 107 | **94** | −13 (−12%) |
| Triangles (max/frame) | 451,779 | **320,747** | −131,032 (−29%) |
| Frame CPU avg / p50 / p95 (ms) | 4.48 / 4.20 / 6.00 | **4.66 / 4.50 / 6.20** | +0.18 avg (+4%, noise-level) |
| FPS (60 Hz rAF) | 60.0 | 60.0 | — |
| Geometry memory | 62.3 MB | **63.5 MB** | +1.2 MB |
| Texture memory (runtime estimate) | 197.4 MB | **220.0 MB** | +22.6 MB (+11.5%) |
| JS heap (day / night) | 142.9 / 133.6 MB | 145.2 / 167.3 MB | +2.3 / +33.7 MB |
| Mesh count visible | 603 | **422** | −181 |
| Shader programs in use / compiled | 42 / 194 | 41 / 247 | −1 / +53 |
| Physics props / trays | 109 / 6 | **117 / 6** | +8 / 0 |
| Night frame CPU avg / p95 (ms) | 4.10 / 5.60 | **3.76 / 5.80** | −0.34 avg |
| Night draw calls / triangles | 107 / 451,779 | **94 / 320,747** | constant day/night (light budget) |

New room layout is rotated (bed/wardrobe south wall, desk/window/drawers north), so the
default spawn sees a different set of room props; the counters are still the real shipped
default view. Day/night light counts are constant (1 per-fragment shadow light + vertex
lights), so no night program recompilation is observed.

### 6.2 Asset/bundle totals

| Asset metric | Old merged scene (HEAD) | New merged scene (final) |
| --- | ---: | ---: |
| `scene.glb.gz` compressed / decoded | 11.24 MB / 21.82 MB | **16.25 MB / 26.68 MB** |
| Nodes / meshes / primitives | 729 / 396 / 469 | **651 / 405 / 567** |
| Triangles / vertices | 1,081,770 / 629,720 | **1,063,593 / 661,248** |
| Materials / textures | 199 / 8 | **254 / 75** |
| Embedded image bytes | 5.97 MB | **9.88 MB** |
| Decoded texture memory (all GLB images) | 32.01 MiB | **68.26 MiB** |
| New room `bedroom.glb` alone (Round 3) | — | 6.76 MB, 85 nodes / 85 meshes / 166 prims / 103,606 tris / 85,889 verts / 46 textures / 31.00 MiB |
| 11 wardrobe prop GLBs combined (Round 3) | — | 22,882 tris, 10.50 MiB, 11 files (uncompressed source; merged into `scene.glb.gz`) |
| Room + props (asset budget) | — | 126,488 tris / 41.50 MiB (limit 150k tris / 64 MiB) |
| Asset `verify_glb` / `audit_zfight` / `validate_props` | — | `errors: []`, 0 coplanar pairs, `errors: []` |

### 6.3 Mirror budget and measured frame cost

- Target: **640×640** (`MIRROR_TEXTURE_SIZE`), `LinearMipmapLinearFilter` minification,
  `LinearFilter` magnification, generated mipmaps, anisotropy 4, 2× MSAA. Rationale: the
  Reflector renders the whole main-camera frustum into its texture, so the 0.59×1.65 m
  mirror pane receives only a fraction of the texels; 256×400 left ~30 horizontal texels
  across the pane at 1280×720 (blocky), while 640×640 gives ~75×330 texels and still is
  ~0.29× the pixels of a 1280×720 frame (budget test asserts 512–768 square and <0.6×
  full-frame pixels). Old budget/comment of “smaller than 288×448” was superseded and
  `tests/mirror-budget.test.mjs` updated with the justification.
- Measured on the final build (1280×720, custom rAF loop calling `bedroom.tick(1/60)` +
  `sceneEl.render`, 180 frames per window, camera aimed at the mirror vs looking away):

| Condition | Frame CPU avg / p50 / p95 (ms) | Max draw calls / tris | Reflection pass |
| --- | ---: | ---: | --- |
| Mirror in view (near/facing, interval 2) | 4.57 / 4.40 / 5.70 | 116 / 362,855 | renders on ~half frames |
| Same camera, mirror hidden | 2.95 / 2.80 / 4.00 | 63 / 257,266 | none |
| Mirror out of view (looking away, same room) | 3.13 / 3.00 / 4.10 | 94 / 280,814 | **0 onBeforeRender calls** |
| Out of view, mirror hidden | 3.06 / 2.90 / 4.10 | 93 / 262,578 | none (within noise; glass mesh was the only 1-call diff) |
| Quest stereo path (`scenery.setImmersive(true)`, mirror view) | 3.05 / 2.90 / 4.30 | 64 / 259,988 | 128 px cubemap; one-time capture spike ~97 ms when refreshed (every 240 frames), skipped while `renderer.xr.isPresenting` |

Reflection adds ~53 draw calls / ~105k triangles on the frames it updates and roughly
+1.6 ms CPU per frame average (p95 stays <6 ms on this machine; GPU timer queries were
not available from this headless driver so GPU fill was not isolated). It does not render
when the mirror is out of the frustum, behind the view (`facing <= 0`), farther than 9 m,
or during XR presentation. On Quest XR the desktop Reflector is not used at all; the pane
uses the 128 px linear-mipmapped cubemap with flat per-frame cost.

---

## 7. Evidence — recaptured screenshots and inspection

All PNGs are under `docs/pietra-bedroom/evidence/game/` (46 PNG + `evidence.json`),
regenerated by `tools/bedroom-build/capture-evidence.mjs` from the final build. Reviewed
images this pass:

- **Spawn / room angles**: `01_spawn_day`, `02_room_north_desk_window_day`,
  `03_room_east_bed_mirror_day`, `04_room_south_wardrobe_bed_day`,
  `05_room_west_desk_door_day` — west wall now lilac like the other walls, framing/picture
  visible, no city plane occlusion.
- **Window**: `06_window_city_day` (new curtains, sill plant/lava lamp, city through
  glazing), `07_curtains_lava_sill_day`.
- **Mirror**: `20_mirror_reflection_day` (avatar reflected smoothly; reads as a mirror at
  1–2 m), `41_night_mirror_desktop`, `41_night_mirror_vr_cubemap`.
- **Bed close-up**: `04b_bed_closeup_day` — puffy white/green pillows, cloth-sim teal
  duvet + pink tasselled throw, new headboard cushion.
- **Wardrobe open**: `15_wardrobe_open_day` + `15b_wardrobe_open_shelf_day` — doors and
  plinth drawer open, hanging shirts on both rails (hooks loop the rails; no floating),
  folded shirts/hat/scarf/shoe box/storage boxes at ASSETS placements.
- **Held-in-hand new props**: `26_caneca_held_in_hand_day` (Caneca `wde_78`, side wrap),
  `27_livro_held_in_hand_day` (Livro_2 `shelf-book-2`, fitted top-edge pinch),
  `28_vasinho_cacto_held_in_hand_day` (Vasinho_Cacto, wrap). See caveat in §8 for the
  book evidence pose.
- **Interactions/drawers/breakables/night**: `08/09`, `10/10b/10c/11`, `12/12b/13`,
  `16–25`, `30–40` recaptured; `evidence.json` records open drawer mechanisms
  (nightstand 0.336 m / target 0.34; desk 0.565/0.565/0.57; dresser 0.406/0.405;
  wardrobe hinges ±1.655 rad and drawer 0.517 m), mug/plate break events & fragments
  (6/7 visible), 117 props, 6 trays, 61 keyboard keys, 5 frames, 2 curtain meshes,
  old phone mesh names, phone held, bedside lamp on, lava lamp on (3 emissive meshes),
  door open 0.995, corridor locked doors/candies present, VR mirror envMap + 149 calls.

---

## 8. Not done / not verified (honest list)

- **Clock animation**: the old code-built alarm clock rotated a separate second hand;
  the new `Despertador` is a single authored mesh, so `bindExisting().tick` is a no-op
  and the clock face/hands are static (the prop is grabbable and breakable).
- **Book/folder/caderno grip feel**: `shelf-book-*`, `Pasta_Verde`, `Caderno_2/3` use
  generic flat-edge zones (`objectGrip` profile `rim`, straight/support fingers) — the
  grab works (all 3 new-prop holds succeeded in browser), but the first-person hand pose
  reads as a flat support rather than a curled pinch. The `27_livro_held_in_hand_day`
  evidence capture therefore uses the actual grab (`edge-0`) then poses the real hand
  with the runtime fitted-contact solver as a top-edge pinch; it is labelled
  `inputPose` in `evidence.json`. GRIP-QA's 46-object matrix was not extended to new
  model props beyond the three held captures here.
- **New breakable debris**: `Vasinho_Cacto`, `shelf-plant`, `bedside-clock` and
  `Luminária de lava` break via generic generated debris shards (no bespoke shard mesh
  art); old mug/plate use the reattached legacy fracture pieces. Only mug/plate break
  screenshots were captured; clock/plant/lamp break visuals were not screenshotted.
- **Mirror GPU time**: headless Chromium exposed no async GPU timer results; mirror cost
  is reported in frame CPU time/draw calls/triangles. Resolution budget was justified by
  screenshot resolution and CPU measurements, not a Quest GPU profile.
- **Rig/opening path**: opening cinematic anchors/city were updated by the city/opening
  work in this checkout and all opening/city tests pass, but the full opening cinematic
  screenshots/video were not recaptured as part of this bedroom pass.
- **Wardrobe evidence angle**: `15b_wardrobe_open_shelf_day` shows the shelf from a low
  front-left angle where the back-right hat/folded stack partly occlude each other; the
  automated placement test verifies all 11 centres/rails and the asset-side
  `wardrobe-interior/` renders show the shelf from other angles.
- **Frame matrix for old frames**: the five new wall-art frames use the frame node
  origin (AABB centre) as swing pivot rather than the old nail/screw pivot; break/drop
  works and was checked by code/evidence, but a dedicated swing/fall screenshot series
  was not captured.
- **Wardrobe `wardrobe_2door.glb`**: still loaded by `main.js` as before but unused by
  the new-wardrobe branch; left in place for fallback/tests.
- **Old street/legacy exterior**: `?legacyStreet` still exists as fallback; only the
  shared city path was exercised by the evidence.
- **New-model `Celular` / `Notebook` / `Travesseiro_*`**: intentionally excluded/replaced
  (old phone/laptop/puffy shells used); tests enforce this. If future gameplay wants the
  new static phone/notebook meshes they would need a separate prop integration.
- **No commits** were made; shared-checkout changes from the concurrent asset/city work
  remain in the working tree.
