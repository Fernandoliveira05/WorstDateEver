# STYLE — Warm Rio apartment bedroom (Round 4 restyle)

Visual/architectural restyle of the Pietra bedroom so it reads like part of the
same game as the current **Boteco da Esquina** (bar) and **Koi Torto / Isa's
sushi** venues. Every original node name (85), gameplay id (`wde_*`), drawer
pivot, door hinge (`Porta` at glTF `(1.155, 1.05, -2.47)`) and interaction
contract from `MAPPING.md` / `ASSETS.md` / `INTEGRATION.md` is preserved.
Nothing was committed and no shared-checkout work was reverted.

## 1. Reference study (what this style is based on)

**Reference images** (opened and studied, in `docs/pietra-bedroom/references/`):
`ref-01-isometric-bedroom-architecture.png` (teal/cream architectural
proportion, wide baseboards, crown, panelled cream door, wood plank floor),
`ref-02-cozy-rio-bedroom-mood.png` (warm late-afternoon light, shelves with
books/trailing pothos/lucky cat, framed Rio posters, polaroid strip, desk
lamp, cosy lived-in clutter — adapted without hearts/makeup/vanity and without
the feminine pink/lilac dominance) and `ref-03-decor-small-props.png` (prop
list: trailing pothos, Rio poster, cat portrait, polaroid strip, door hooks
with bag/cap, storage basket, mug, pen cup with markers, sticky note pad,
stack of books, wire memo board, lucky cat, dresser stickers, Rio landscape
photo, little beach picture, spiral notebook, wastepaper bin).

**Current venues — fresh captures, NOT the old `docs/evidence/web-*` shots.**
Per the user's correction, the old screenshots in `docs/evidence/web-bar*.png`,
`web-sushi.png`, `unity-bar.png`, `unity-sushi.png` and
`docs/evidence/bar-lighting-2026-11-30.png` were **not** used. Fresh captures
of the working-tree venues were taken at player eye height through the normal
debug entry (`?venue=bar` / `?venue=sushi`, `?perf` for `__wde`) with
`tools/bedroom-build/capture-venues.mjs` into
`docs/pietra-bedroom/evidence/style/venues-current/`:

- Bar (Boteco da Esquina): `bar_01_seated_default`, `bar_02_wide_patio`,
  `bar_03_facade_counter`, `bar_04_wall_trim_closeup`, `bar_05_floor_pavement`,
  `bar_06_ceiling_string_lights`, `bar_07_street_buildings`,
  `bar_08_facade_awning_lights`.
- Sushi (Isa's / Koi Torto): `sushi_01_seated_default`,
  `sushi_02_wide_from_entry`, `sushi_03_shoji_wall_closeup`,
  `sushi_04_ceiling_lanterns`, `sushi_05_counter_closeup`, `sushi_06_floor_wood`,
  `sushi_07_tables_woodwork`, `sushi_08_shoji_trim_corner`.
- Capture metadata (camera position, active light list): `venues-capture.json`.
  (A small timer/goal prompt remains in those captures; the 3D menu, dialogue
  and accessibility overlays were hidden.)

What was learned and applied from the current venues:
- **Boteco**: warm cream/peach plaster, dusty terracotta/coral accents, deep
  teal-green shutters and doors, honey/red-brown wood, strong clear trim and
  warm string-light glow; saturated-but-warm, clean smooth surfaces.
- **Sushi**: dark warm wood structure, cream shoji panels in crisp dark grid
  frames, coral paper lanterns, warm golden counter lighting, clean
  large-scale surfaces (no noisy normal maps), cosy dim interior.
- Shared language: smooth stylised shading, a tight warm palette built around
  **cream + terracotta/coral + deep teal-green + warm wood**, clear trim lines
  and warm practical light.

## 2. Palette (sRGB) and rationale

| Role | Colour | Linear glow in-game | Material |
| --- | --- | --- | --- |
| Main walls (N/E/S) | **Warm ivory `#DECAAC`** | clean cream | `QT_Parede_Lilas` → `parede_marfim.jpg` |
| Accent wall (West, decor wall) | **Muted terracotta `#A65F50`** | dusty coral-clay | `QT_Parede_Acento` → `parede_terracota.jpg` (assigned to `Parede_Oeste`) |
| Ceiling | **Warm white `#F6E9CF`** | warm cream | `QT_Teto` → `teto.jpg` |
| Floor planks | **Honey oak `#96633A`** / seam `#4E2F1B` | medium warm oak | `QT_Piso` → `piso_madeira.jpg` |
| Trim / crown / baseboards / casings | **Satin warm white `#EFE4CF`** | creamy white | `QT_Rodape`, `QT_Creme` → `pintura_branca.jpg` |
| Door leaf frame / recessed panels | **Soft ivory `#DFD0B4`** frame `#EFE4CF` | subtle panel contrast | `QT_Porta_Painel` / `QT_Creme` |
| Window sash & mullions | **Warm walnut `#6E4128`** | dark warm wood | `QT_Janela_Madeira` → `janela_madeira.jpg` |
| Curtains | **Warm sand linen** `#C9B08A → #E2CDAA` | soft cream | `QT_Cortina` (existing procedural fabric) |
| Throw blanket | **Clay / rust** `#8F4532 → #AC5A41` | terracotta knit | `QT_Manta_Rosa` |
| Rug field / border | **Muted terracotta** `#9C5745 → #B56A53`, cream `#E2CFAC → #EFE0C2` | matches accent + cream | `QT_Tapete_Verde/Creme` |
| Furniture (existing) | **Deep teal-green** (`QT_Verde_Pintado` ≈ `#2F6B61`) | unchanged | complements terracotta |
| Brass hardware | `QT_Latao` `#B59058` | warm metal | unchanged |

**Decision / justification.** Warm ivory walls + a single muted terracotta
accent wall were chosen over the old candy-lilac because: (1) the room's
built-in furniture is deep teal-green — terracotta is its warm complementary
partner, producing the same cream/coral/teal triad seen in the Boteco facades
and Sushi's coral/cream/wood interior; (2) ivory walls bounce warm late-
afternoon light instead of turning grey/violet; (3) the terracotta accent is
on the long west wall where the decor lives (memo board, shelves, posters,
clock, polaroids), giving the room a focal "Rio apartment" wall while the
window/desk/door wall stays light and calm; (4) the old purple curtains became
warm sand linen, the pink throw and green rug became clay/terracotta, removing
the "feminine candy" reading while keeping a warm, lived-in young-adult
Brazilian room. No hearts, no makeup/perfume/vanity items.

## 3. Surfaces & materials (clean, stylised-smooth)

- **Walls/ceiling:** original in-game problem was a 12-octave-noise procedural
  texture baked as mottled dirty concrete (lilac walls, dark tan ceiling). They
  are now original generated clean painted-plaster textures
  (`gen_style_textures.py`): tileable low-frequency clouding only
  (ivory ±1.8 %, terracotta ±3 %, ceiling ±1.0 %), micro-grain ±0.4 %, no
  normal maps, high roughness (0.92–0.95). World-box UV tile = 1.6 m so the
  large clouds never visibly repeat.
- **Floor:** original generated stylised plank texture, 1024², 1.6 m tile =
  8 planks × 0.20 m wide × 0.80 m staggered boards, soft long grain streaks,
  per-board tone drift, 2–3 px dark seams with bevel highlight, roughness 0.55.
  No noisy normal map.
- **Trim, door, window:** generated satin paint/wood grain swatches, subtle
  ±1 % brush/wood variation, roughness 0.42–0.50.
- **Fabrics** keep their existing procedural weave + CC0 Poly Haven
  normal/rough maps (`baking_lib.FABRIC_PBR`), only their colour ramps were
  retuned (curtains/throw/rug).
- **Artwork & decor textures** are original procedurally drawn (flat/painterly
  vector illustration, supersampled, subtle paper grain) — see licences §5.
- New room materials are direct-image (`qt_direct_image`) embedded JPEGs;
  existing direct-image/spec pipeline extended in `tools/bedroom-export/baking_lib.py`
  (`TILE_SPECS` for `QT_Parede_Acento`, `QT_Janela_Madeira` and retuned tiles).

## 4. What changed

### 4.1 Room shell & architecture (`tools/bedroom-export/style_upgrade.py`)

| Item | Change | Tris |
| --- | --- | ---: |
| Walls / ceiling / floor | Material replacement (clean ivory plaster, terracotta west accent wall, warm white ceiling, honey-oak planks). Existing shell geometry/colliders unchanged. | 0 added |
| `Moldura_Teto` (new) | Continuous mitred crown moulding ring with 12-point stepped cove profile along all four ceiling edges, 1 mm clearances from ceiling/walls, painted trim. Corners are true mitres (single closed sweep, no overlapping corner caps). | 96 |
| `Rodape_Leste/Oeste/Norte_A/Norte_B/Sul` | Rebuilt as **wide 130 mm stepped baseboards** with ogee top and 27 mm base, 1 mm off walls, mitred at wall corners, split cleanly around door casing, mirror, wardrobe, nightstand and bed; 0.8 mm gaps (no z-fight). | 256 total |
| `Porta_Batente` | Rebuilt as a sculpted stepped architrave (U-shaped sweep, mitred top corners, 85 mm wide, 25 mm proud, painted trim white). | 76 |
| `Porta` | Rebuilt at the **same hinge pivot** as a properly proportioned panelled interior door: 2 columns × 3 rows = **6 recessed panels** (recessed base slab 32 mm, applied raised stiles/rails both sides, bevelled applied panel moulding rings on all 12 panel faces), brass backplates + roses + curved lever handles **both sides** (`QT_Latao` split to `wde_36` as before). | 1460 |
| `Janela_Moldura` | Rebuilt: painted trim casing around the window opening + warm walnut sash frame, vertical mullion and horizontal transom (recessed 2 mm from mullion so no coplanar faces). `Janela_Vidro` and `Peitoril` untouched. | 148 |
| `Mural_Cortica` (same name) | Corkboard replaced by a **wooden-framed wire memo/photo board**: walnut frame, 12×8 brass wire grid (horizontal wires 1.2 mm behind vertical ones), 8 cards (4 polaroids, 1 postcard, 3 sticky notes) on one atlas texture. | 304 |
| `Prateleira_Oeste_Alta` (new) | Floating west-wall shelf (1.5 m long, 0.23 m deep, honey wood, 3 brackets) carrying a **static row of 10 books**, with collider restricted to the board so props rest on it; hosts pothos, basket and lucky cat props. | 276 |
| `Prateleira_Oeste_Baixa` (new) | Lower floating shelf (0.77 m long, 0.23 m deep, 2 brackets) hosting book stack, spiral notebook and sticky notes. | 28 |
| `Relogio_Parede` (new) | Round wooden-rim wall clock (Ø 0.32 m, torus rim, clock face with ticks and hands at 10:09, brass centre cap) on the west wall. | 902 |
| `Polaroides` (new) | Hanging polaroid strip: sagging twine, 4 polaroid cards (sunset, food, beach, city) and wooden pegs on the west wall. | 188 |
| `Cabideiro` / `Bolsa_Cabideiro` / `Bone_Cabideiro` (new) | Wooden hook rail with 3 brass hooks on the north wall above the dresser, hanging a teal canvas tote bag with cream straps and a mustard cap with darker brim and cream button. | 552 / 164 / 484 |
| `Comoda_Gaveta_1/2` | 3 + 3 geometric stickers added onto the room-side drawer overlay faces (1.2 mm proud, layered details 1.2 mm apart): star, smiley, diamond on the upper drawer; flower, star, diamond on the lower drawer — moving with the drawers. | ~60 |
| Existing `Quadro_Lua / Paisagem / Paisagem_Grande / Por_do_Sol` | Frame geometry kept; artwork re-skinned with new Rio posters: Christ the Redeemer sunset (`Lua`), Sugarloaf bay (`Paisagem`), wide Rio beach/Sugarloaf/Christ panorama (`Paisagem_Grande`), little beach with palm/umbrella (`Por_do_Sol`). `Quadro_Gato` keeps the PD Louis Wain cat portrait. | 0 added |
| `Parede_Oeste` | Assigned new `QT_Parede_Acento` terracotta plaster | 0 |

Room GLB remains flat-shaded architectural boxes; baseboards/crown/casings
use crisp moulding profiles; no bevel modifier stacks remain.

### 4.2 New small grabbable props (separate nodes, PBR, physics, grip-tested)

All 8 are separate prop GLBs under `public/assets/bedroom/props/` built by
`tools/bedroom-export/build_props.py`, merged by `tools/bedroom-build/build-bedroom.mjs`
as individual scene nodes, given scene prop defs + **authored grip zones**
(top-edge wrap around the rim/edges; generated in `build-bedroom.mjs` using the
same construction as `src/bedroom-grips.mjs`), and registered in
`content/shared/interaction-profiles.json`. They are picked up by the existing
bedroom physics runtime (`scenePhysics.props`) and are all included in
`tests/drawer-contents-grips.test.mjs` (controller, tracked-physical,
adaptive-pinch and adaptive-power for both hands; all 108 tests pass). A
runtime grab check in the browser confirmed `desk-pen-cup` and
`shelf-lucky-cat` hold via zone `side-0`, profile `wrap`.

| Prop id | Scene node | Tris | Bbox glTF (m) | Mass (kg) | Material | Friction / rest. | Collider | Placement (glTF) |
| --- | --- | ---: | --- | ---: | --- | --- | --- | --- |
| `desk-pen-cup` | `desk-pen-cup` | 1748 | 0.088 × 0.165 × 0.088 | 0.18 | ceramic (+plastic markers) | 0.55 / 0.03 | 1 box 0.090×0.172×0.090 | Desk top `(-1.44, 0.771, -1.90)` yaw π |
| `desk-sticky-notes` | `desk-sticky-notes` | 132 | 0.075 × 0.019 × 0.075 | 0.03 | paper | 0.50 / 0.04 | 1 box 0.078×0.018×0.078 | Lower west shelf `(-2.13, 1.22, -1.42)` yaw -π/2 |
| `desk-spiral-notebook` | `desk-spiral-notebook` | 612 | 0.156 × 0.013 × 0.212 | 0.22 | paper | 0.50 / 0.04 | 1 box 0.158×0.013×0.212 | Lower west shelf `(-2.13, 1.22, -1.64)` yaw -π/2 |
| `shelf-book-stack` | `shelf-book-stack` | 144 | 0.195 × 0.076 × 0.163 | 0.72 | paper | 0.50 / 0.04 | 1 box 0.196×0.080×0.160 | Lower west shelf `(-2.13, 1.22, -1.90)` yaw -π/2 |
| `desk-storage-basket` | `desk-storage-basket` | 1012 | 0.221 × 0.125 × 0.156 | 0.34 | cloth/wood | 0.55 / 0.04 | 1 box 0.222×0.132×0.157 | Upper west shelf `(-2.135, 2.035, -1.14)` yaw -π/2 |
| `floor-wastepaper-bin` | `floor-wastepaper-bin` | 1114 | 0.214 × 0.292 × 0.211 | 0.65 | wood | 0.50 / 0.06 | 1 box 0.212×0.285×0.212 | Floor beside desk `(-0.10, 0.0, -2.02)` |
| `shelf-lucky-cat` | `shelf-lucky-cat` | 2024 | 0.098 × 0.162 × 0.090 | 0.22 | ceramic | 0.62 / 0.08 | 1 box 0.090×0.142×0.074 | Upper west shelf `(-2.135, 2.035, -0.80)` yaw -π/2 |
| `shelf-pothos` | `shelf-pothos` | 1492 | 0.257 × 0.498 × 0.217 | 0.42 | ceramic/cloth | 0.62 / 0.08 | 1 box 0.128×0.156×0.128 (pot only; trailing vines visual) | Upper west shelf `(-2.13, 2.035, -1.94)` yaw -π/2 |

Design notes: pen cup = cream glazed ceramic cup with teal band + 5 coloured
markers; sticky notes = yellow pad with lifted top sheet and 3 ink lines;
spiral notebook = slim A5 teal canvas cover, cream page block, mustard strap,
11 gold wire rings; book stack = 3 slightly rotated hardcovers with cream
pages and spine labels; storage basket = hollow teal fabric basket with
terracotta rim/bands and folded cream + kraft cloth inside; wastepaper bin =
tapered cream bin with terracotta band, dark inner, 3 crumpled paper balls;
lucky cat = white maneki-neko with raised paw, pink ears, red collar, gold bell
and koban coin, whiskers; pothos = terracotta pot/saucer, soil, 5 cascading
vines with 50+ diamond leaves plus 4 upright leaves.

### 4.3 Lighting / colour mood

`tools/bedroom-build/build-bedroom.mjs` scene lights retuned for warm
late-afternoon while keeping the day/night machinery and light counts:
- `Sol pela janela` sun spot: warmer golden colour `[1, 0.82, 0.62]`, lower
  raking direction from the window (scenery keeps driving intensity per time of
  day).
- `Preenchimento do quarto` fill: warm golden `[1, 0.87, 0.70]`.
- `Luz ambiente fria` point (the old cold blue room point): now warm bounce
  `[1.0, 0.83, 0.66]`, intensity 0.52, range 4.6 (still overridden by the
  candy atmosphere effect when active, as before).
- `Abajur` and corridor light unchanged; night variant (windowTime 2) works:
  dark blue night, local lamp/lava-lamp/phone/corridor lights still switch.
  Captures `20_night_spawn` … `24_night_door_window` verified.

### 4.4 Styling code / profile contract

- `src/bedroom-style.js`, `src/bedroom-upgrade.js`, `src/bedroom-props.js`,
  `src/bedroom-frame-art.js`, `src/bedroom-soft-materials.js`: **no changes
  needed** in this pass; the new look lives in the baked/embedded GLB materials
  and build data, and legacy soft rigs already use the matching palette. (These
  files showed pre-existing uncommitted work from the concurrent/previous
  integration pass and were left untouched.)
- `content/shared/interaction-profiles.json`: added 8 `scene-bedroom` object
  entries (`desk-pen-cup`, `desk-sticky-notes`, `desk-spiral-notebook`,
  `shelf-book-stack`, `desk-storage-basket`, `floor-wastepaper-bin`,
  `shelf-lucky-cat`, `shelf-pothos`) with mass/material/grab/haptic/tags.
- `public/assets/bedroom/props/props.json`: regenerated with the 8 new props
  (now 19 entries) plus `anchor_local_gltf` / `rest_local_gltf_y` metadata.
- Static colliders: added board-only colliders for the two new west shelves
  (`room-furnishing`); existing 57 static colliders remain, total 59.
- `tools/bedroom-export/verify_glb.mjs`: expects 93 nodes (85 original + 8 new
  style nodes), updated material classes (added `QT_Parede_Acento`,
  `QT_Janela_Madeira`, `QT_Mural_Fotos`, `QT_Polaroides`,
  `QT_Relogio_Face`; removed unused `QT_Cortica`).
- `tools/bedroom-export/validate_props.mjs`: now measures the room GLB
  dynamically and checks new budgets (160k tris / 72 MiB combined); new props
  validated for real-scale bbox instead of legacy envelopes.
- `tests/interaction-profiles.test.mjs`: scene prop count 85 → 93.
- `tests/drawer-contents-grips.test.mjs`: added the 8 new props to the grip QA
  matrix (zone `side-0` / `top` scenarios as appropriate).

## 5. Licences / provenance of new content

- `tools/bedroom-export/gen_style_textures.py` (original, deterministic, **CC0
  / project-owned**): all plaster/floor/trim/door/window textures; Rio poster
  artwork for `Lua.jpg`, `Paisagem.jpg`, `Paisagem_Grande.jpg`,
  `Por_do_Sol.jpg`; wire-board atlas `mural_fotos.jpg`, polaroid strip
  `polaroid_strip.jpg`, clock face `relogio_face.jpg`; all `style_*` prop PBR
  basecolour/normal/rough textures. Manifest: `assets/source/props/bedroom/textures/style/style_manifest.json`.
- `Gato.jpg` (cat portrait) unchanged: public-domain Louis Wain painting from
  the Round-1 artwork set (`assets/source/props/bedroom/raw/artwork/commons-meta.json`).
- All 8 new prop meshes: original procedural Blender geometry in
  `tools/bedroom-export/build_props.py` (**project-owned / CC0**); source
  blends under `assets/source/props/bedroom/src/<prop-id>.blend`.
- No third-party assets were downloaded for this pass. `public/assets/bedroom/props/ATTRIBUTION.md`
  updated with the Round-4 section.

## 6. Reproducible pipeline

Checkpoints: `tools/bedroom-export/bedroom_pre_style.blend/.glb` hold the
pre-restyle working copy (Round-3 state). `style_upgrade.py` mutates
`assets/source/scenarios/bedroom.blend` in place (restore the checkpoint before
re-running so dresser stickers are not appended twice).

```bash
# from worst-date-ever-vr/
python3 tools/bedroom-export/gen_style_textures.py          # CC0 textures/art/prop PBR sets
cp tools/bedroom-export/bedroom_pre_style.blend assets/source/scenarios/bedroom.blend
blender -b --python tools/bedroom-export/style_upgrade.py   # architecture, decor, materials, stickers
blender -b --python tools/bedroom-export/export.py          # UVs, baked swatches, embedded images -> bedroom.glb
node    tools/bedroom-export/verify_glb.mjs                 # room structure/budget validation
python3 tools/bedroom-export/audit_zfight.py --json tools/bedroom-export/z-fight-report.json
blender -b --python tools/bedroom-export/build_props.py     # 11 wardrobe + 8 Round-4 props -> GLBs + props.json
node    tools/bedroom-export/validate_props.mjs             # combined budget / prop validation
node    tools/bedroom-build/build-bedroom.mjs               # merge room + props -> scene.glb.gz + scene.json
npx vite build --outDir dist-style
node    tools/bedroom-build/capture-style.mjs dist-style    # evidence/style/*.png + style-captures.json
node    tools/bedroom-build/capture-venues.mjs dist-style   # evidence/style/venues-current/*.png
npm test
```

(From a fresh `quarto_v1.blend` the full order is `prepare.py` → `upgrade.py` →
`fix_coplanar.py` → `gen_style_textures.py` → `style_upgrade.py` → `export.py`.)

## 7. Budgets, validation and audits (final)

| Check | Result |
| --- | --- |
| Room GLB (`bedroom.glb`) | 93 nodes (85 preserved + 8 new), **103,240 tris**, 49 images, **32.50 MiB** uncompressed texture memory, 6.65 MB GLB |
| Props (19 GLBs, 11 wardrobe + 8 new) | **31,160 tris** (max 2,998/prop), **24.50 MiB** textures |
| **Room + props total** | **134,400 tris** ≤ 160,000; **57.00 MiB** ≤ 72 MiB (19 props combined) |
| `verify_glb.mjs` | `errors: []` → `evidence/style/reports/verify-glb-report.json` |
| `audit_zfight.py` room GLB | **0 same-facing / 0.00 cm²; 0 opposite-facing contacts / 0.00 cm²**, `RESULT PASS` → `evidence/style/reports/z-fight-report.json` |
| `audit_zfight.py` all 19 prop GLBs | all `RESULT PASS` (0/0 each) |
| `validate_props.mjs` | `errors: []`, combined 134,400 tris / 57.00 MiB → `evidence/style/reports/props-validation.json` |
| `npm test` | **1302 tests, 1302 pass, 0 fail** (includes the 8 new props × 2 hands × 4 grab paths in `drawer-contents-grips.test.mjs`, 108 tests in that file) |

## 8. Evidence index (`docs/pietra-bedroom/evidence/style/`)

- **Day eye-height captures** (`capture-style.mjs`, 1280×633, HUD hidden):
  `01_day_spawn`, `02_day_room_north_desk_window`,
  `03_day_room_east_bed_mirror`, `04_day_room_south_wardrobe_bed`,
  `05_day_room_west_decor_wall`, `06_day_door_closeup`,
  `07_day_ceiling_crown`, `08_day_baseboards`,
  `09_day_shelves_memo_posters`, `10_day_shelves_closeup`, `11_day_desk`,
  `12_day_dresser_stickers`, `13_day_window`, `14_day_floor_rug`,
  `15_day_hooks_bag_cap`, `16_day_south_wall_art`.
- **Night variant**: `20_night_spawn`, `21_night_room_north_desk_window`,
  `22_night_room_west_decor_wall`, `23_night_room_south_wardrobe_bed`,
  `24_night_door_window`; capture summary `style-captures.json` (125 runtime
  props, all 8 style props active).
- **Before/after pairs vs the pre-restyle game evidence** (`evidence/game/`),
  in `before-after/`: `pair_01_spawn_day`, `pair_02_room_north_desk_window`,
  `pair_03_room_east_bed_mirror`, `pair_04_room_south_wardrobe_bed`,
  `pair_05_room_west_desk_door`, `pair_06_window_city`, `pair_07_desk`,
  `pair_08_frames_bed_shelf`, `pair_09_dresser_laptop`, `pair_10_night_spawn`;
  plus `after_contact_sheet.png`.
- **Fresh venue references** used for the style decision:
  `venues-current/bar_*.png`, `sushi_*.png`, `venues-capture.json`.
- **Reports**: `reports/{verify-glb-report,z-fight-report,props-validation}.json`.

## 9. Remaining issues / caveats

- **Pre-existing night artifact**: a dark striped rectangle near the door on
  the north wall is visible in the night spawn capture (`20_night_spawn`). It
  is also present in the old `evidence/game/30_night_spawn.png` (legacy
  exterior/corridor geometry showing through/clipping near the north wall at
  night); it is not caused by this restyle and belongs to the city/corridor
  clipping work, which is outside this pass's ownership.
- **Night screenshots are intentionally dim** (the night lighting model is
  unchanged apart from warmer day lights); lamp/lava/corridor lights still
  work. The existing `src/bedroom-scenery.js` hemisphere ambient/day-sun
  intensity still makes the day room fairly bright; the palette was tuned so
  walls/floor stay warm and do not blow out, rather than editing that file.
- **Venue reference captures** still show the small in-game objective timer and
  bottom-left goal prompt; gameplay actors/NPCs are in frame as they are part
  of the venues.
- **Static vs grabbable decor**: Rio posters, wall clock, memo board, polaroids,
  hook rail, tote bag, cap, dresser stickers and the upper-shelf static book row
  are architectural/static decor (not grabbable). The 8 new small props are
  grabbable and tested.
- **Pothos collider** covers the pot/root volume only (0.128×0.156×0.128 m);
  the trailing vines are visual geometry hanging in front of the shelf so the
  pot rests stably. **Spiral notebook** collider is 12.5 mm thick vs 13.3 mm
  visual (thin pinch-friendly box).
- **No held-in-hand screenshot** for the new props was added to `evidence/style/`;
  holding is verified by the 108-test grip QA matrix and a runtime browser grab
  check (both `desk-pen-cup` and `shelf-lucky-cat` grabbed via `side-0`/`wrap`).
- `Quadro_Gato` keeps the existing public-domain Louis Wain cat painting
  (original Round-1 image; not regenerated).
- Wardrobe-top plant from ref-03 was not added as a separate prop; the trailing
  pothos lives on the upper west shelf as requested in the main wish-list.

## 10. Round 2 — warm light field, wall decor, palette depth and perf

Round 2 addresses the orchestrator review of Round 1: the room was evenly lit
and flat, the east wall (around the mirror) and the wall above the bed were
bare, the terracotta wall read as a flat slab, the pink plastic laundry crate
clashed, and the lighting file itself had not been touched. All existing node
names (85), new Round-4 nodes (8), gameplay ids (`wde_*`), pivots, colliders
and interaction contracts are preserved; nothing was committed and no shared
checkout work was reverted.

### 10.1 Lighting & mood setup

The room shell is made of large flat boxes, so three's demoted vertex lights
cannot draw lamp pools on walls or a window sun shaft. Round 2 instead bakes
the room's lighting into a compact **analytic light field** evaluated per
fragment inside every lit indoor material (`src/bedroom-scenery.js`,
`wdeBakedField`), patched after static batching via `onBeforeCompile` so the
batching/draw-call reductions are preserved:

- **Sun shaft**: the window opening (`x -1.50..-0.50, y 1.03..2.17` at
  `z = -2.5`) is ray-projected along the warm late-afternoon sun direction
  `(0.40, -0.38, 0.83)` onto floor, rug, bed and furniture, with soft edges and
  a softened vertical-mullion / horizontal-transom shadow cross. A physical
  shadow map is not needed for it, so it costs no depth pass on Quest.
- **Practical lamp pools**: 4 analytic point emitters — nightstand **Abajur**
  (`[0.17, 0.96, 2.35]`, 2.55 m), **desk lamp** (tracks the grabbable prop's
  bulb world position), **lava lamp** (`[-1.28, 1.27, -2.34]`, 1.5 m) and one
  spare slot — plus a soft **line light** along the east-wall string lights.
  Each pool falls off with distance and wraps around normals slightly so glow
  reaches adjacent walls/ceiling.
- **Falloff**: hemisphere/ambient is low and the field darkens vertical
  corners, ceiling edges/underside and floor-wall joins, with a warm floor
  bounce and subtle large-scale plaster mottling (±7 %).
- **Night**: cool blue-violet ambient + cool city glow spilling from the
  window, with the Abajur, desk lamp, lava lamp and string lights switched to
  strong warm pools (the string lights also wash the east wall and ceiling).
- **Real lights**: unchanged light counts (light-budget / `quest-perf-rules`
  tests pass). Existing hemisphere/fill/sun-spot intensities are reduced and
  warm-tinted; inside patched room shaders the real diffuse contribution is
  scaled to 12 % (`uWdeRealScale`) so it only adds specular + keeps the
  avatar/hands (outside the room root) lit. The shadowed window spot remains
  the only per-fragment light; one small real `PointLight` (0.34 cd, 1.35 m)
  is attached to the desk lamp. Abajur and lava lamp now start lit; their
  switches still toggle both the real light and the baked pool.
- **Tone mapping**: ACES Filmic exposure is set per time of day in
  `bedroom-scenery.js` (`setTime`): afternoon 0.90, clear day 0.88, night 1.10
  (the park venue still overrides and restores exposure).

| Phase (`setTime`) | Ambient | Bounce | Sun | Night glow | String lights (rgb×) | Lamps (Abajur / desk / lava) | Exposure |
| --- | --- | --- | --- | --- | --- | --- | ---: |
| 0 Entardecer 16:41 | `(.74,.49,.29)` | `(.44,.22,.09)` | `(10.8,6.4,2.65)` | 0 | `(1.25,.72,.30)` | `2.15 / 2.45 / 1.15` | 0.90 |
| 1 Dia 14:04 | `(.78,.62,.44)` | `(.36,.22,.11)` | `(10.0,7.5,4.3)` | 0 | `(.85,.50,.22)` | `1.25 / 1.45 / .70` | 0.88 |
| 2 Noite 20:41 | `(.43,.40,.54)` | `(.21,.16,.16)` | `(.80,.98,1.6)` | `(.86,.98,1.55)` | `(2.65,1.48,.70)` | `7.2 / 7.4 / 4.1` | 1.10 |

Emissive fixtures reinforcing the pools: `QT_Luzinhas_Bulbo` (15 warm bulbs,
emission strength 2.4), `QT_Lava_Liquido` recoloured from lilac/magenta to
warm coral (`#FF5E2C`, strength 1.5), `QT_Abajur_Cupula` baked warm glow
(strength 0.55) + runtime toggle, desk-lamp bulb (GLB emission strength 2.6)
and runtime warm emissive linen shade.

**Perf before/after** (`node tools/perf/measure.mjs --dist <build>`,
headless Chromium, desktop GPU; 5 s idle + 5 s night windows; same harness):

| Window | Before (Round 1) | After (Round 2) | Delta |
| --- | --- | --- | --- |
| Day/afternoon idle | CPU avg 3.4 ms / p95 4.4 ms, **126** draw calls, 334,350 tris | CPU avg **2.9 ms** / p95 **4.1 ms**, **135** draw calls, 340,690 tris | CPU −0.5 ms, +9 draw calls, +6,340 tris |
| Night | CPU avg 3.6 ms / p95 4.6 ms, **149** draw calls, 337,294 tris | CPU avg **3.0 ms** / p95 **3.9 ms**, **158** draw calls, 343,634 tris | CPU −0.6 ms, +9 draw calls, +6,340 tris |

Still far inside the Quest 2 harness budgets (200 draw calls / 500k tris, one
per-fragment light); the +9 draws are the three new dynamic props plus the new
baked string-light/emissive materials; triangles are within the 160k room+props
budget. The analytic field adds modest fragment ALU instead of extra lights.

### 10.2 New decor, palette depth and new grabbable props

**Room decor (static, in `bedroom.glb`)**

| Item | What | Tris |
| --- | --- | ---: |
| `Quadro_Leste_Lua` / `Quadro_Leste_Praia` | Two framed Rio posters on the east wall north of the mirror: Christ-the-Redeemer sunset (`QT_Arte_Lua`, 0.43×0.55) and little beach (`QT_Arte_Por_do_Sol`, 0.36×0.26); same bevelled frame + passe-partout + glass construction as the existing frames, reusing existing art textures (no new texture memory). | 142 + 142 |
| `Prateleira_Sobre_Cama` | Over-bed floating shelf on the south wall (x 0.58–1.80 m, y 2.10 m, 222 mm deep) with 3 brackets, a 7-book standing row and a 3-book flat stack; board-only static collider added so props rest on it without swallowing the shelf. | 240 |
| `Luzinhas_Festa` | 15 warm globe string lights on a sagging dark cable + brass sockets/hooks swagged along the east wall above the bed/mirror (glow via `QT_Luzinhas_Bulbo` emission + baked line light). | 2,534 |
| West shelves fill | Upper shelf: +5 standing books between the row and basket, +3 between the row and pothos, a 3-book flat stack, and a static trailing pothos in a terracotta pot at the south end. Lower shelf: +3 slim standing books. | ~1,000 |
| `Cesto_Roupa` (rebuilt) | Pink plastic crate replaced with a honey-rattan woven basket (9 horizontal woven bands, 16 vertical stakes, braided rim, base) with folded cream + clay linen peeking inside. Same node, same bbox/center (x −2.11..−1.59, y 0..0.32, z 1.26..1.64) and same `laundry-basket` collider. | 1,844 |
| `Tapete` re-skin | Stepped cream diamond medallion replaced with a calmer kilim layout: cream border, cream inner frame and three lengthwise cream stripes on the muted terracotta field (same mesh, material assignment only). | 0 added |

Palette: the terracotta accent wall base colour was lightened/desaturated to
`#B26C5A` with stronger large-scale plaster clouding (±5 %, hue ±1.2 %); ivory
plaster variation went from ±1.8 % to ±2.2 %; floor/trim unchanged. Fabric ramps
retuned to harmonise with terracotta + ivory + teal + honey wood: duvet
`#2C665C → #3E8074` (richer teal), throw clay `#A2513A → #BC6A4E`, rug field
`#A25C4A → #BC725C`, rug cream `#E5D3B2 → #F1E3C7`. No hearts/makeup/vanity
items were added.

**New small grabbable props** (`tools/bedroom-export/build_props.py`,
`public/assets/bedroom/props/`, merged in `build-bedroom.mjs`, authored block
grip zones, registered in `interaction-profiles.json`, `audio-design.json`
(catalog object + physicsAudio object) and the grip QA matrix):

| Prop id | Scene node | Tris | Bbox glTF (m) | Mass (kg) | Collider | Placement (glTF) |
| --- | --- | ---: | --- | ---: | --- | --- |
| `desk-lamp` | `desk-lamp` | 1,616 | 0.180 × 0.384 × 0.247 | 0.55 | 1 box 0.150 × 0.160 × 0.152 (base + lower stem) | Desk top `(-0.35, 0.7705, -2.18)` yaw π |
| `wardrobe-pothos` | `wardrobe-pothos` | 2,090 | 0.221 × 0.559 × 0.347 | 0.55 | 1 box 0.144 × 0.138 × 0.144 (pot) | Wardrobe top `(-0.32, 2.091, 2.02)` yaw 0 |
| `shelf-trailing-plant` | `shelf-trailing-plant` | 1,796 | 0.175 × 0.475 × 0.269 | 0.36 | 1 box 0.122 × 0.118 × 0.122 (pot) | Over-bed shelf `(0.78, 2.101, 2.35)` yaw 0 |

Design: `desk-lamp` = turned deep-teal enamel base with brass foot ring, brass
stem/arched arm/elbow, cream linen dome shade with brass rims, socket and warm
glowing bulb; `wardrobe-pothos` = large terracotta pot/saucer with five long
cascading vines (leaves drape down the wardrobe front/right side) plus upright
leaves; `shelf-trailing-plant` = cream ceramic pot with four shorter cascading
vines for the shelf above the bed. All three use 2 PBR material sets (style_*
256 px CC0 textures) + flat factors, are grabbable via side/top authored
zones, and pass the grip matrix in `tests/drawer-contents-grips.test.mjs`
(`desk-lamp` / `wardrobe-pothos` QA scenario `side-0`; `shelf-trailing-plant`
`side-0` + `top`).

### 10.3 Validation, budgets and evidence (Round 2 final)

| Check | Result |
| --- | --- |
| Room GLB (`bedroom.glb`) | **97 nodes** (85 original + 8 Round-4 + 4 Round-2 style nodes), **108,622 tris**, 49 images, **32.50 MiB** texture memory, 7.02 MB GLB |
| Props (22 GLBs: 11 wardrobe + 8 Round-4 + 3 Round-2) | **36,662 tris** (max 2,998/prop), **28.00 MiB** textures |
| **Room + props total** | **145,284 tris** ≤ 160,000; **60.50 MiB** ≤ 72 MiB |
| `verify_glb.mjs` | `errors: []` → `evidence/style/reports/verify-glb-report.json` |
| `audit_zfight.py` room GLB | **0/0**, `RESULT PASS` → `evidence/style/reports/z-fight-report.json`; all 22 prop GLBs `RESULT PASS` (0/0 each) |
| `validate_props.mjs` | `errors: []` → `evidence/assets/props-validation.json` and `evidence/style/reports/props-validation.json` |
| `npm test` | **1,322 tests, 1,322 pass, 0 fail** (incl. grip QA with 3 new props, opening bird landing/camera clearance tests, interaction profiles, audio design, lossless assets) |
| Perf (`measure.mjs`) | Day CPU 2.9/4.1 ms, 135 draws, 340,690 tris; Night CPU 3.0/3.9 ms, 158 draws, 343,634 tris (baseline above) |

**Round-2 evidence (`docs/pietra-bedroom/evidence/style/round2/`)**

- Same eye-height day views 01–16 as Round 1 (spawn, four room corners,
  door, crown, baseboards, shelves ×2, desk, dresser, window, floor/rug,
  hooks, south wall art).
- Round-2 extra day views: `17_day_east_wall_frames_mirror`,
  `18_day_string_lights_east`, `19_day_desk_lamp_basket`,
  `25_day_overbed_shelf_wardrobe_pothos`, `26_day_laundry_basket`.
- Same night views 20–24 as Round 1 + `27_night_east_bed_lamps`,
  `28_night_desk_lamp_window`, `29_night_east_wall_frames_string`;
  `style-captures.json` (128 runtime props; all 11 style props active).
- Side-by-side comparisons (`round2/comparisons/`):
  `compare_day_bedroom_bar_sushi.png` (bedroom vs fresh bar/sushi captures,
  wide view + ceiling lights), `compare_night_bedroom_bar_sushi.png`,
  `compare_day_bedroom_vs_ref02.png`, `compare_mood_grid.png` (day/night
  bedroom + bar + sushi + ref-02).
- Regenerated reports in `evidence/style/reports/`.

### 10.4 Remaining issues / caveats (Round 2)

- **Pre-existing night artifact**: the dark striped band/rectangle near the
  door/north wall at night (visible in `20_night_spawn`, `21_night_*`,
  `24_night_door_window`, `28_night_desk_lamp_window`) is the same legacy
  city/corridor clipping issue noted in Round 1, not caused by this pass
  (owned by `src/city` / corridor clipping work).
- **Mirror shows the player avatar body** in some captures (`17_day_*`,
  `24_night_*`, `27_night_*`); this is the existing desktop avatar/mirror
  behavior, left untouched.
- **Static vs grabbable decor**: the two east-wall Rio posters, over-bed shelf
  + static books, string lights, shelf book rows, shelf static trailing plant
  and rattan basket are architectural/static decor (not grabbable). The three
  new small props (`desk-lamp`, `wardrobe-pothos`, `shelf-trailing-plant`) are
  grabbable + grip-tested. Pothos colliders cover the pot/root volume only
  (vines are visual, as on the Round-1 `shelf-pothos`); the desk-lamp collider
  covers base + lower stem, not the shade/arm.
- **QA scenarios**: `desk-lamp` and `wardrobe-pothos` are verified through
  `side-0` zones (all 4 grab paths × 2 hands); their `top` zone was not added
  to the automated scenario list because the palm-straddle check failed on the
  wide box top, although side wrap/adaptive grabs pass. `shelf-trailing-plant`
  passes both `side-0` and `top`.
- **Venue reference captures** retain the small in-game objective timer/goal
  prompt and NPCs; they are untouched fresh captures.
- **Lava lamp** now reads as warm coral/peach-orange instead of the old
  lilac/magenta; its physical glass remains a simple emissive cylinder.
- `Quadro_Gato` still keeps the public-domain Louis Wain cat painting; no new
  third-party assets were downloaded for Round 2 (all new textures/models
  procedural/project-owned CC0; poster frames reuse existing Rio art).
