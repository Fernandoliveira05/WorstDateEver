# ASSETS — Upgraded bedroom assets, props, colliders and evidence

This document covers the visual/physical upgrade performed on top of
`docs/pietra-bedroom/MAPPING.md` (prepared working blend → upgraded
`assets/source/scenarios/bedroom.blend` / `bedroom.glb` + 11 wardrobe props).
No node was renamed or removed; all 85 original room nodes remain, the 11
wardrobe contents are separate prop GLBs under `public/assets/bedroom/props/`.
`quarto_v1.blend` was never opened or modified. Nothing was committed.

## 1. Files and reproducible pipeline

Run from `worst-date-ever-vr/`:

```bash
# 0. one-time: prepare.py built bedroom.blend; its pristine output is checkpointed at
#    tools/bedroom-export/bedroom_pre_upgrade.blend (and pre-upgrade GLB at
#    tools/bedroom-export/bedroom_pre_upgrade.glb, 3,453,436 bytes, matching MAPPING.md)
python3 tools/bedroom-export/gen_artwork.py          # source artwork -> 512/1024 square JPEGs + manifest
python3 tools/bedroom-export/gen_textures.py         # CC0 scan -> fabric/prop PBR maps + manifest
blender -b --python tools/bedroom-export/upgrade.py  # art frames, mirror, fabrics, fan pivots -> bedroom.blend
blender -b --python tools/bedroom-export/fix_coplanar.py  # shell/trim rebuild, gaps, cavity extension, island solver
blender -b --python tools/bedroom-export/export.py   # UVs, Cycles swatch bake, PBR/flatten, -> bedroom.glb
node    tools/bedroom-export/verify_glb.mjs          # room GLB structural/budget validation -> verify-glb-report.json
python3 tools/bedroom-export/audit_zfight.py --json tools/bedroom-export/z-fight-report.json  # 0 overlaps expected
blender -b --python tools/bedroom-export/verify_cavities.py   # cavity verification -> tools/bedroom-export/bedroom-colliders.json
blender -b --python tools/bedroom-export/build_props.py       # 11 prop GLBs + props.json + source blends
node    tools/bedroom-export/validate_props.mjs      # prop budgets/size checks -> evidence/assets/props-validation.json
# evidence (all rendered from the exported GLBs / blend)
blender -b --python tools/bedroom-export/render_props_evidence.py
blender -b --python tools/bedroom-export/render_props_inroom.py
blender -b --python tools/bedroom-export/render_assets_evidence.py
blender -b --python tools/bedroom-export/render_before_after.py
blender -b --python tools/bedroom-export/render_cavities.py
python3 tools/bedroom-export/compose_before_after.py
python3 tools/bedroom-export/compose_sheets.py
```

`export.py` also accepts optional developer env vars `BEDROOM_SRC_BLEND`,
`BEDROOM_DST_GLB`, `BEDROOM_NO_FABRIC_PBR` (used only to regenerate
`bedroom_pre_upgrade.glb` for the before/after comparison; the real export
uses no env overrides). `fix_coplanar.py` reads/writes
`assets/source/scenarios/bedroom.blend` in place and must run after `upgrade.py`.

### Ownership deltas

| Path | What |
| --- | --- |
| `assets/source/scenarios/bedroom.blend`, `bedroom.glb` | Upgraded working blend + exported GLB (replaced in place) |
| `assets/source/props/bedroom/raw/` | Raw downloads: 5 artwork files (Wikimedia Commons PD) + Poly Haven CC0 1K maps |
| `assets/source/props/bedroom/artwork/` | Processed square artwork textures + `artwork_manifest.json` |
| `assets/source/props/bedroom/textures/` | Generated room fabric sets, prop PBR sets, `texture_manifest.json` |
| `assets/source/props/bedroom/src/*.blend` | 11 prop source blends |
| `tools/bedroom-export/` | New scripts (`gen_artwork.py`, `gen_textures.py`, `upgrade.py`, `fix_coplanar.py`, `verify_cavities.py`, `audit_zfight.py`, `build_props.py`, `validate_props.mjs`, `render_*.py`, `compose_*.py`), updated `baking_lib.py` / `export.py` / `verify_glb.mjs`, checkpoint `bedroom_pre_upgrade.blend/.glb`, outputs `z-fight-report.json`, `bedroom-colliders.json`, `verify-glb-report.json` |
| `public/assets/bedroom/props/` | 11 prop GLBs, `props.json`, `ATTRIBUTION.md` |
| `docs/pietra-bedroom/ASSETS.md` | This file |
| `docs/pietra-bedroom/evidence/assets/` | Studio + in-room evidence per asset, before/after pairs, cavity cutaways, contact sheets, reports |

## 2. Node contract (room GLB)

- **85 nodes**, direct scene children, exact same names as MAPPING.md §4
  (`verify_glb.mjs` checks every name; none added/removed/renamed).
- **Origins**: 63 nodes moved ≤0.0036 m (plus the drape/trim pivots listed
  below) because of the 0.8 mm coplanarity gaps, island micro-shifts and
  rebuilt parts; all non-pivot origins remain world AABB centres. Most moved
  0.0008–0.0018 m (resting/wall-mounted props: `Abajur`, `Biscoito_1/2`, `Caderno_1..3`, `Caixa_Rosa/Roxa`,
  `Caneca`, `Celular`, `Despertador`, `Livro_1..5`, `Luminaria_Lava`,
  `Monitor`, `Mouse`, `Notebook`, `Pasta_Verde`, `Peitoril`, `Planta_Vaso`,
  `Prateleira_Parede`, `Prato`, `Teclado`, `Vasinho_Cacto`, `Mural_Cortica`,
  `Parede_*`/`Piso`/`Teto`/`Rodape_*`/casings ≤1.5 mm, wardrobe group
  `Guarda_Roupa*`/`Criado_Mudo*` y −0.8 mm, `Varao_Cortina` bracket depth).
  Larger moves / functional pivots:
  - `Ventilador_Pas`: origin **(0.250, 2.3686, 0.100)** — on the fan rotation
    axis (= `Ventilador_Corpo` x/z), hub mid-plane; was (0.386, 2.369, 0.100).
  - `Ventilador_Cordinha`: origin **(0.360, 2.300, 0.100)** — top attachment
    point under the housing rim; was (0.360, 1.981, 0.100).
  - `Edredom`: origin y 0.575 → 0.508, `Manta_Rosa`: 0.630 → 0.545 — AABB
    recentred because drape skirts/fringe extend downward; world footprints
    unchanged (top surfaces still 0.598 / 0.658–0.66).
  - `Parede_Norte_A` origin x −2.035 → −1.975, `Parede_Norte_C` 2.210 → 2.150
    (trimmed to inner corners); `Piso`/`Teto` origin z ±0.8 mm (0.8 mm
    floor/ceiling clearances). `Colchao`, `Travesseiro_*`, `Cortina_*`,
    `Tapete`, `Cama`, `Quadro_*`, `Espelho` origins effectively unchanged
    (≤0.8 mm; art/mirror shifted 0.8 mm off the wall into the room).
  - Openable pivots are unchanged (`Criado_Mudo_Gaveta`, `Comoda_Gaveta_1/2`,
    `Escrivaninha_Gaveta_1/2/3`, `Guarda_Roupa_Gaveta`,
    `Guarda_Roupa_Porta_Esq/Dir`, `Porta`).
- **Materials**: 65 materials (same count). Removed the 7 old picture-only
  materials (`QT_Gato`, `QT_Sol`, `QT_Montanha`, `QT_Mar`, `QT_Tela_Ceu`,
  `QT_Tela_Rosada`, `QT_Tela_VerdeMusgo`); added `QT_Passepartout` (flat),
  `QT_Quadro_Vidro` (alpha-blended glossy glass, alpha 0.055, roughness 0.03),
  `QT_Arte_Gato/Lua/Paisagem/Paisagem_Grande/Por_do_Sol` (direct square
  power-of-two artwork JPEGs, 512² ×4 + 1024² big one). `QT_Espelho` stays
  metallic 1.0 / roughness 0.02. All other material names/properties preserved.
- **UVs**: all 164 primitives have `TEXCOORD_0`. World box projection for all
  room materials except `QT_Arte_*` planes (authored 0..1 UV rects, flagged
  `qt_keep_uv`), sampler clamp-to-edge for artwork.
- **Extensions used**: `KHR_materials_sheen`, `KHR_materials_transmission`,
  `KHR_materials_emissive_strength` (same set as before). No Draco/meshopt/
  quantization/KTX2/WebP/AVIF.

### 2.1 Upgraded wall art & mirror

Five frames (`Quadro_Gato`, `Quadro_Lua`, `Quadro_Paisagem`,
`Quadro_Paisagem_Grande`, `Quadro_Por_do_Sol`, 142 tris each) rebuilt with:
bevelled ogee moulding ring (12-point cross-section, reusing
`QT_Moldura_Escura` / `QT_Moldura_Clara` baked wood), passe-partout mat with
45° bevel (`QT_Passepartout`), artwork plane behind mat, subtle glossy glass
quad 4 mm in front of mat (`QT_Quadro_Vidro`, alpha blend), and a paper backing
board closing the rear (`QT_Papel`). Outer sizes/positions follow MAPPING
(0.8 mm off the wall). Subjects/textures: cat (Louis Wain), moon
(Aivazovsky), landscape (Friedrich *Wanderer*), large landscape (Bierstadt
*Among the Sierra Nevada*, 1024²), sunset (Monet *Impression, Sunrise*).
See `public/assets/bedroom/props/ATTRIBUTION.md` for URLs + PD licence.

`Espelho` (140 tris): bevelled wood frame (`QT_Moldura_Clara`) + brass inner
fillet (`QT_Latao`) + reflective pane (`QT_Espelho`, unchanged metallic
material) + back board; 0.8 mm off the east wall.

### 2.2 Fabrics (geometry + CC0 PBR)

All keep the authored base colours (Cycles-baked swatches unchanged) and gain
real CC0 weave normal + roughness maps (shared image datablocks, 512² normal /
256² roughness per fabric set) and `KHR_materials_sheen`:

| Node(s) | Geometry upgrade | Tris | Fabric PBR set / sheen |
| --- | --- | ---: | --- |
| `Colchao` | Piped rounded mattress, puffed quilted top, subtle side bulge | 1,536 | linen / 0.50 |
| `Edredom` | Folded/draped duvet: 24×38 closed cloth grid, soft top folds, 0.17 m side drape skirts to z≈0.42, hem waves | 3,644 (≤4k ✓) | linen / 0.55 |
| `Manta_Rosa` | Draped fringed throw over duvet, 14 tassels per side (closed tapered prisms), hem waves | 2,828 | knit / 0.70 |
| `Travesseiro_Branco`, `Travesseiro_Verde` | Puffy rounded pillows with corner/centre dimple + piping seam | 776 each | linen / 0.55, jersey / 0.50 |
| `Cortina_Esq`, `Cortina_Dir` | 60×24 pleated drape grid (0.12 m pleat period, hem wave, slight bottom flare) | 2,714 each (≤3k ✓) | linen / 0.50 (double-sided) |
| `Tapete` | Woven rounded rug (22×32 grid) with cream border, green field, stepped diamond medallion, 26 tassels per end | 3,136 | hessian / 0.45 |
| `Cadeira_Escritorio` | New puffy seat + back cushions with piping and lumbar/channel shaping (old box fabric islands replaced) | 8,900 total | jersey / 0.50 |
| `Cama` | New puffy tufted headboard cushion (8 buttons, piping) replacing the old box island | 5,604 total | velvet / 0.65 |
| other fabric props (`Capacho`, `Abajur_Cupula`) | unchanged geometry | — | hessian / 0.40, linen / 0.45 |

### 2.3 Z-fighting / coplanar-overlap audit

Script: `tools/bedroom-export/audit_zfight.py` (GLB world-space triangles,
planes parallel within 0.4 % and offset < **0.5 mm**, overlapping area
> 1 mm², polygon clipping). It reports two classes:

- **same-facing coplanar overlaps** (visible z-fighting),
- **opposite-facing coplanar contacts** (face-to-face mating/resting contact).

| Stage | Same-facing | Opposite-facing contacts |
| --- | --- | --- |
| Pre-upgrade GLB (baseline) | 774 pairs, 3,085.94 cm², 18 node/material groups | 2,209 pairs, 164,702.95 cm², 105 groups |
| **Upgraded `bedroom.glb`** | **0 pairs, 0 cm², 0 groups** | **0 pairs, 0 cm², 0 groups** |

Report: `tools/bedroom-export/z-fight-report.json` (copy in
`docs/pietra-bedroom/evidence/assets/reports/`), `RESULT PASS`. 164 primitives,
80,316 candidate coplanar pairs tested.

What `fix_coplanar.py` + `upgrade.py` changed to reach zero:
- Room shell rebuilt as non-overlapping boxes: walls tiled at inner corners
  (north pieces with 0.8 mm seam gaps), floor/ceiling inset to interior
  envelope, floor top lowered 0.8 mm and ceiling bottom raised 0.8 mm.
- Window frame (11 boxes), entrance casing (3 boxes) rebuilt with 0.8 mm
  clearances (bevelled 3 mm); window glass inset 1.5 mm from reveals and
  0.8 mm behind muntins; skirting rebuilt as chamfered octagonal bars with
  0.8 mm gaps, split around the wardrobe plinth and around the mirror on the
  east wall; sill pulled 0.8 mm off the wall; curtain-rod brackets 0.8 mm off
  the wall.
- Wall art frames + mirror + corkboard + shelf 0.8 mm off walls; resting props
  lifted 0.9 mm per stack level (up to 2.7 mm for the 3-notebook stack; 1.8 mm
  above furniture whose top island was micro-shifted).
- Island-level solver on source multi-island meshes: 25 meshes (bed, chair star
  arms pre-offset, basket, wardrobe, drawers, nightstand/dresser/desk, lamps,
  monitor, notebook, corkboard, plant, curtain rod, fan body) separated
  coplanar islands by 0.9 mm (≤18 passes each) —
  including drawer tray liners, wardrobe shelf/back/base joints and basket
  slats; the 5 chair metal star-base arms were pre-offset by distinct 0.9 mm
  vertical steps. Totals: 22 meshes, 156 island conflict resolutions.
- New `Manta_Rosa` tassels are closed prisms (no doubled quads).
- `audit_zfight.py` also run on all 11 prop GLBs: 0 same-facing / 0 contact
  pairs in every prop.

### 2.4 Cavities & compound colliders

`tools/bedroom-export/verify_cavities.py` verifies every cavity
(3×3×3 interior sample points all empty, 6-direction BVH raycasts hit the 5
solid walls and confirm the open front), measures tray clearance, and exports
**`tools/bedroom-export/bedroom-colliders.json`** (copy in
`evidence/assets/reports/`). World glTF coordinates.

One fix was required: `Comoda` cavities in `prepare.py` ended at Blender
y=2.420, 16 mm inside the drawer tray back board (y 2.424–2.436); `fix_coplanar.py`
extends both cavities to y=2.445 (back wall 2.445–2.48), giving 9 mm real
back clearance. All 7 drawers now clear their cavities on all closed sides.

| Carcass node | Compound solid boxes | Drawer node | Cavity box glTF (min → max) | Open face | Measured clearances (mm) x_min / x_max / bottom / top / back | Min |
| --- | ---: | --- | --- | --- | --- | ---: |
| `Criado_Mudo` | 5 | `Criado_Mudo_Gaveta` | (0.110, 0.446, 2.099) → (0.490, 0.574, 2.425) | −Z | 4.0 / 4.0 / 3.1 / 3.1 / 9.8 | 3.1 |
| `Comoda` | 6 | `Comoda_Gaveta_1` | (0.190, 0.486, −2.445) → (0.910, 0.734, −2.030) | +Z | 4.0 / 4.0 / 3.1 / 3.1 / 9.0 | 3.1 |
| `Comoda` | (same) | `Comoda_Gaveta_2` | (0.190, 0.166, −2.445) → (0.910, 0.414, −2.030) | +Z | 4.0 / 4.0 / 3.1 / 3.1 / 9.0 | 3.1 |
| `Escrivaninha` | 7 | `Escrivaninha_Gaveta_1` | (−1.710, 0.511, −2.402) → (−1.310, 0.669, −1.850) | +Z | 4.0 / 4.0 / 3.1 / 4.0 / 6.0 | 3.1 |
| `Escrivaninha` | (same) | `Escrivaninha_Gaveta_2` | (−1.710, 0.291, −2.402) → (−1.310, 0.449, −1.850) | +Z | 4.0 / 4.0 / 3.1 / 4.0 / 6.0 | 3.1 |
| `Escrivaninha` | (same) | `Escrivaninha_Gaveta_3` | (−1.710, 0.061, −2.402) → (−1.310, 0.219, −1.850) | +Z | 4.0 / 4.0 / 3.1 / 4.0 / 6.0 | 3.1 |
| `Guarda_Roupa` (plinth) | 5 | `Guarda_Roupa_Gaveta` | (−1.410, 0.031, 1.909) → (−0.290, 0.129, 2.415) | −Z | 4.0 / 4.0 / 3.1 / 3.1 / 9.8 | 3.1 |

Each entry in `bedroom-colliders.json` also includes `body_outer_box`,
`cavity_box_gltf`, `tray_outer_box_gltf`, `raycast_boundaries`, hollow sample
counts and per-cavity `ok`. The compound solid boxes are the carcass body box
minus the open cavities (left/right/top/bottom/back/middle shelf as needed), so
using them as static colliders leaves every cavity open. Hollow + open-drawer
cutaway renders: `docs/pietra-bedroom/evidence/assets/cavities/`
(8 PNG + contact sheet).

## 3. Wardrobe content props (`public/assets/bedroom/props/`)

11 separate GLBs, one mesh node each, **origin at the centre of mass**
(surface-area weighted with material density proxies; see `build_props.py`),
authored front = Blender +Y = glTF local **−Z** (toward the room with identity
rotation), 256² PBR maps embedded (baseColor JPEG + normal PNG + roughness
PNG; shared per fabric/wood within a GLB), `KHR_materials_sheen` on every cloth
prop (weight folded into `sheenColorFactor`), single-sided materials, every
prop passes the coplanar audit (0 overlaps).

| Prop GLB | Tris | Bbox glTF x×y×z (m) | Old collider envelope | Δ size vs old | Mass (kg) | Friction / restitution | Collider shapes | Textures (256²) |
| --- | ---: | --- | --- | --- | ---: | --- | --- | --- |
| `wardrobe-shirt-1.glb` (plum) | 1,636 | 0.238 × 0.070 × 0.176 | 0.24 × 0.07 × 0.18 | −0.8 / −0.1 / −2.2 % | 0.25 | 0.65 / 0.02 | 1 box | 3 |
| `wardrobe-shirt-2.glb` (cream) | 1,636 | same | same | same | 0.25 | 0.65 / 0.02 | 1 box | 3 |
| `wardrobe-shirt-3.glb` (rose) | 1,636 | same | same | same | 0.25 | 0.65 / 0.02 | 1 box | 3 |
| `wardrobe-hanging-shirt-1.glb` (rose) | 2,220 | 0.288 × 0.738 × 0.053 | 0.28 × 0.7415 × 0.054 | +2.9 / −0.5 / −1.9 % | 0.32 | 0.65 / 0.02 | 4 boxes (cloth + hook) | 6 |
| `wardrobe-hanging-shirt-2.glb` (teal) | 2,220 | same | same | same | 0.32 | 0.65 / 0.02 | 4 boxes | 6 |
| `wardrobe-hanging-shirt-3.glb` (honey) | 2,220 | same | same | same | 0.32 | 0.65 / 0.02 | 4 boxes | 6 |
| `wardrobe-hat.glb` | 1,104 | 0.280 × 0.104 × 0.280 | 0.28 × 0.11 × 0.28 | 0 / −5.6 / 0 % | 0.18 | 0.70 / 0.02 | 1 box | 3 |
| `wardrobe-scarf.glb` | 1,392 | 0.279 × 0.063 × 0.093 | 0.28 × 0.06 × 0.10 | −0.4 / +4.5 / −7.0 % | 0.25 | 0.70 / 0.02 | 1 box | 3 |
| `wardrobe-shoe-box.glb` | 436 | 0.342 × 0.140 × 0.244 | 0.34 × 0.14 × 0.24 | +0.6 / 0 / +1.8 % | 0.40 | 0.50 / 0.04 | 1 box | 3 |
| `wardrobe-storage-box-1.glb` (plum) | 1,992 | 0.300 × 0.200 × 0.306 | 0.30 × 0.20 × 0.30 | 0 / 0 / +2.0 % | 1.00 | 0.50 / 0.06 | 1 box | 3 |
| `wardrobe-storage-box-2.glb` (pink) | 1,992 | same | same | same | 1.00 | 0.50 / 0.06 | 1 box | 3 |

Design notes: folded shirts = 3 stacked rounded fold layers + collar band/leaves
+ placket + 3 buttons + patch pocket; hanging shirts = folded/draped torso,
rounded sleeves with cuffs, collar band + collar leaves, 4-segment placket + 5
buttons, chest pocket, curved wooden hanger bar, brass hook (loop R=0.020 m)
wrapping a 24 mm rail at the natural anchor; hat = wavy wide brim, tapered
dented crown, ribbon band + side bow; scarf = 3 accordion-folded knit layers,
2 fold connectors, ribbed deformation, fringe tassels; shoe box = cardboard
base + overhanging lid, tape strip, finger notch, printed label, side sticker;
storage boxes = painted wood body with slight taper, stepped lid, two leather
straps + brass buckles, brass label holder + cream label, brass feet.

`props.json` schema (`wde-bedroom-props/1`): per prop `file`, `origin`,
`bbox_local_gltf`, `size`, `bbox_center_local`, `mass_kg`, `friction`,
`restitution`, compound `collider.shapes` (box size/position/rotation relative
to prop origin), `material_classes`, `textures`; hanging shirts additionally
have `legacy_anchor` (`hook_rail_mount`, `local_offset` in prop-local glTF,
`offset_from_old_anchor_to_origin`). **Placement for integration**:
- non-hanging props: `node.position = MAPPING_centre − bbox_center_local`
  (identity rotation);
- hanging shirts: `node.position = MAPPING_group_anchor −
  legacy_anchor.local_offset` (equivalent to `anchor + offset_from_old_anchor_to_origin`);
- the hanging rail axis sits at Blender (0,0,+0.05) = local glTF +0.05 Y from
  the natural anchor (old convention: anchor = rail − 0.05 m).

`props.json` also contains material-class friction/restitution defaults
(cloth 0.65/0.02, paper 0.50/0.04, wood 0.50/0.06, leather 0.60/0.04, metal
0.35/0.10, plastic 0.45/0.08). Attribution: `public/assets/bedroom/props/ATTRIBUTION.md`.

## 4. Budgets

| Metric | Limit | Upgraded room GLB | 11 props (combined) | Total |
| --- | --- | ---: | ---: | ---: |
| Triangles | 150,000 | 88,846 | 18,484 (max 2,220/prop, ≤3k ✓) | **107,330** |
| Texture memory (uncompressed RGBA) | 64 MiB | 31.00 MiB (46 images: 2×1024², 16×512², 28×256²) | 10.50 MiB (42×256² images) | **41.50 MiB** |
| GLB bytes (uncompressed, embedded images) | — | 6,388,564 (3,263,238 image bytes) | 2,848,224 (sum, see props-validation) | — |
| Materials | merged where identical | 65 (same count; shared `QT_Passepartout`, `QT_Quadro_Vidro`, `QT_Papel` backing, shared fabric texture images) | 33 material definitions across 11 files (per-file prefixed names) | — |
| Max prop texture / room texture | props ≤512², art 512/1024² | 1024² (Piso + large artwork) | 256² | ✓ |

Room detail: 85 nodes, 85 meshes, 164 primitives, 76,703 vertices, 46 textures
(31 baked procedural base-colour swatches incl. 11 fabric swatches, 5 artwork
JPEGs, 5 shared fabric normal PNGs 512², 5 shared fabric roughness PNGs 256²).
`verify-glb-report.json`: `errors: []`. `props-validation.json`: `errors: []`.
The script `validate_props.mjs` recomputes the totals from the actual GLB files.

## 5. Evidence index (`docs/pietra-bedroom/evidence/assets/`)

- **Per prop** (`wardrobe-*` folders, 11): `front/back/left/right/top/
  three_quarter_studio.png` (neutral grey studio, exported prop GLB, 640²) +
  `in_room.png` (exported prop GLB placed in the exported room GLB at its
  MAPPING position with wardrobe doors open 95°, 800×600) + `contact_sheet.png`.
- **Per upgraded room asset** (18 folders: `quadro_gato`, `quadro_lua`,
  `quadro_paisagem`, `quadro_paisagem_grande`, `quadro_por_do_sol`, `espelho`,
  `colchao`, `edredom`, `manta_rosa`, `travesseiro_branco`,
  `travesseiro_verde`, `cortina_esq`, `cortina_dir`, `tapete`,
  `cadeira_escritorio`, `cama`, `ventilador_pas`, `ventilador_cordinha`):
  6 studio angles from the exported room GLB (isolated node, 640²) +
  `in_room.png` from the full exported room GLB + `contact_sheet.png`.
- **`wardrobe-interior/`**: `wardrobe_open_front/left/right/shelf.png`
  (all 11 props in the exported room, doors open; contact sheet).
- **`cavities/`**: 8 cutaway/open-drawer renders from the exported room GLB +
  contact sheet.
- **`before_after/`**: `before_*` (pre-upgrade GLB 3,453,436 bytes) vs
  `after_*` (upgraded GLB) from identical lights/cameras/Eevee settings;
  `pair_room_corner_{SE,SW,NW,NE}.png`, `pair_room_top_down.png`, contact
  sheet, `before-after-metrics.json` (mean abs diff 0–255: SE 5.01, SW 1.88,
  NW 2.80, NE 4.06, top-down 2.42).
- **`reports/`**: copies of `z-fight-report.json`, `bedroom-colliders.json`,
  `verify-glb-report.json`, `props-validation.json`,
  `before-after-metrics.json`.
- All contact sheets were inspected; see §6 for fixes caught in review.

## 6. Review notes and anything not done / caveats

- Review fixes made during the pass: art glass was too hazy (alpha reduced to
  0.055, darker tint); art back boards were open (paper backing added);
  frame wall-plane offset bug (frames initially floated 15 mm off south wall
  because AABB centre was used as wall plane — corrected + 0.8 mm gap);
  shell smooth shading restored after flat-shaded boxes changed the authored
  soft wall/ceiling gradient; `Comoda` cavity extended past the tray back.
- `public/assets/bedroom/props/*.glb` are exported **uncompressed** (same
  policy as the room staging GLB); the integration/asset-optimize pass can run
  its lossless `EXT_meshopt_compression` step over them at packaging time. (A
  concurrent optimize pass had briefly compressed them mid-work; `build_props.py`
  regenerated the canonical uncompressed files and the evidence was rendered
  from those.)
- `Quadro_*` glass uses `alphaMode BLEND` (+ roughness 0.03) rather than
  `KHR_materials_transmission` to stay cheap on Quest; `QT_Vidro` (window)
  keeps transmission.
- The five old `QT_Tela_*`/`QT_Gato`/`QT_Sol`/`QT_Montanha`/`QT_Mar` picture
  materials are no longer present in `bedroom.glb`; any integration sound/name
  rules referencing them should use node names (`Quadro_*`) and the new
  material names listed in §2.
- `Chão`/floor texture orientation, procedural-to-baked swatch look for
  wall/ceiling/floor, lighting, palette and furniture shapes are preserved.
- No Blender modifier stacks remain on exported meshes; source prop blends are
  saved under `assets/source/props/bedroom/src/`.

## Round 2 — Review fixes (P1 + P2) and re-verification

Second visual/technical pass addressing every P1 finding and the requested P2
findings from `docs/pietra-bedroom/REVIEW-ASSETS-GEMINI.md`. No node name,
prop file name or prop id was changed; `quarto_v1.blend` was never opened;
nothing was committed. Shared-checkout files owned by the concurrent
integration agent (`src/**`, `content/**`, `public/assets/bedroom/scene.*`,
`tools/bedroom-build/**`) were not edited.

### What changed, per review item

**P1**
1. **`wardrobe-scarf` (rebuilt)** — Replaced the layered rounded boxes with one
   continuous accordion-folded knit ribbon: a closed rounded-rectangle
   cross-section (12-point superellipse, 3 soft folds joined by smooth U-bends,
   no coincident faces or missing patches) swept along a serpentine path, plus
   six soft tapered cylindrical yarn fringe cords per free end (rounded tips,
   slight droop/curl). Size 0.288 × 0.060 × 0.089 m, 1,656 tris, 0 audit
   overlaps. **Shelf layout** (also see placement below): scarf lies flat by
   itself in the front shelf strip (not on the hat, clear of the centre
   divider), hat moves to the back-right corner, folded shirts are staggered
   in two rows so **shirt-2 (cream)** is prominently visible along with
   shirt-1 and shirt-3.
2. **`wardrobe-hanging-shirt-1/2/3` (rebuilt)** — New shirt on hanger:
   torso 0.528 m from folded collar top to hem (0.637 m overall incl. hook;
   proper shirt proportions, no robe length), hollow outer+inner torso shell
   with 3.2 mm fabric thickness, open hollow curved hem and open neck (not a
   closed box), superellipse-shouldered drape with soft folds, sleeves hanging
   naturally from the shoulder caps down to hollow cuffs (outer+inner cuff
   wall and rim), one-piece welded folded collar around the neck opening, hook
   stem routed through the open neck hole (clear of collar), curved wooden
   hanger bar fully enclosed inside the shoulders, curved placket strip with
   all 5 round domed buttons seated on it, and a 3-column patch pocket. Web
   welded smooth-shaded surfaces, no shard/spike geometry in any view (incl.
   top). Size 0.296 × 0.637 × 0.056 m, 2,214 tris. `props.json` colliders
   updated (shirt body box 0.302 × 0.532 × 0.057 m at local glTF
   (0.0004, −0.0196, 0.0011), plus the 3 hook boxes); mass 0.32 → **0.22 kg**;
   `legacy_anchor` logic unchanged (rail axis still at anchor + 0.05 m).
3. **`Edredom` (cloth-sim remodelled)** — Blender cloth simulation (42 frames,
   rounded-corner sheet over bed proxy colliders incl. mattress, rails,
   footboard and low hidden fold formers), decimated then solidified to
   0.042 m real loft with bevelled rounded hems; soft organic diagonal folds
   on top, drape over both long sides **and** the foot of the bed with rounded
   corners, plus a separate soft turned-back top cuff modelled as a wavy,
   rounded-end folded band near the pillows. 4,744 tris (☑ ≤ 5k), origin
   recentred, 0 audit overlaps.
4. **`Cadeira_Escritorio`** — Rebuilt seat/back cushions with welded smooth
   grids and shared-vertex piping (removed the old clamped-corner deformation
   and 234 unwelded 4-vertex islands that caused corner pinching/faceting).
   Both armrest pads are identical/level at z 0.6825–0.7175 m; each post now
   continues into a horizontal under-seat L-bracket (z 0.435–0.453 m) that
   runs ~10 cm under the seat cushion, closing the lateral air gaps. Old
   floating armrest islands deleted; 9,732 tris.
5. **`wardrobe-storage-box-1/2`** — Wood body/lid rebuilt with crisp
   flat-shaded bevels (no pillowy smooth shading) and 3 mm physical wall
   taper; leather straps are now continuous swept rounded ribbons wrapping
   from the tapered base wall, across the lid overhang step, across the rim
   and top panel and down the back with no gaps or disconnected pieces.
   Brass buckles refit around the straps with 0.8 mm clearance; printed label
   lines added. 2,508 tris each, 0 audit overlaps.

**P2**
6. **`Manta_Rosa`** — Blender cloth simulation (34 frames) dropped over the
   new Edredom mesh (collision) with subtle hidden fold formers; solidified
   13 mm knit throw with bevelled hem, no floating corners, and 14 soft
   rounded tapered yarn fringe cords per side hem (5-sided tubes with rounded
   tips, varied lengths/curl). 3,924 tris.
7. **Pillows (`Travesseiro_Branco`, `Travesseiro_Verde`)** — New parametric
   puffy pillow shells (40 × 14 superellipse radial grid, rounded-rectangle
   planform with corner stretch/pinch, flatter puffed top with slight centre
   loft, closed smooth shading) and shared-vertex perimeter piping tube.
   Custom seamless planar UVs (no per-face axis switching) eliminate side
   texture banding; 2,560 tris each (was 776).
8. **Curtains (`Cortina_Esq`, `Cortina_Dir`)** — Rebuilt as closed thick
   shells (5.2 mm body, 7 mm folded heading) with gathered top pleats pinched
   at the existing rod rings, non-sinusoidal multi-harmonic fold profiles
   (varied wavelength/phase/amplitude, soft hem wave), different seed + mirror
   for the right panel (not clones), and brass clips (ring loops + stems)
   linking the heading to `Varao_Cortina`; curtain fabric normal-map strength
   reduced to 0.5 to quiet specular grain. 4,124 tris each (≤ 5k; old 2.7k).
9. **`wardrobe-hat`** — Rebuilt with 48 radial segments and welded smooth
   shading on brim (top/bottom/rounded rim), tapered crown walls, softly
   rounded/dented fedora top, and smooth wrapped ribbon band + bow.
   2,144 tris.
10. **`wardrobe-shoe-box`** — New procedural smooth kraft cardboard texture
    (replaces diagonal-stripe rattan look; tileable random fibre/grain, no
    stripes, low-strength normal); stretch-free per-face isometric UV
    projection in `build_props.py` (no lid-bevel stretching); hollow lid skirt
    with a real semicircular thumb-notch cutout and dark recess; continuous
    thin packing tape swept flush over the lid and down both ends (offset from
    the notch); flush thin label/ink/side sticker. 868 tris.
11. **`wardrobe-shirt-1/2/3`** — Rear clipping tabs eliminated (collar band
    clean from the back, folded leaves welded/seated into the band); buttons
    replaced with 16-sided domed round buttons; leaf geometry trimmed.
    1,780 tris each.
12. **`Espelho`** — Pane kept as a separate primitive/material `QT_Espelho`
    (verified in exported `bedroom.glb`: 4 primitives on node `Espelho`;
    `QT_Espelho` PBR metallicFactor default 1.0, roughness 0.02, neutral white
    baseColor, 2-triangle pane with mean normal (−1, 0, 0) facing into the
    room). Runtime planar reflection/cubemap binding is left to the
    integration agent as requested (straight-on Eevee evidence remains the
    SSR sky fallback).

### Reproducible pipeline additions/changes (all inside owned tool paths)

- **New** `tools/bedroom-export/cloth_lib.py`: deterministic cloth simulation,
  rounded-rect sheet mapping, decimate/solidify/bevel loft finalizer, boundary
  tracing and yarn-cord generator.
- `tools/bedroom-export/upgrade.py`: imports `cloth_lib`; new pillow builder,
  cloth-sim duvet + cuff, cloth-sim throw + yarn fringe, thick curtain shells
  + clips, rebuilt chair cushions/armrests/brackets. `build_mirror()` unchanged.
- `tools/bedroom-export/build_props.py`: mesh weld before export,
  isometric per-face UV projection, smooth dome buttons, rebuilt scarf/hanging
  shirts/hat/shoe box/storage boxes.
- `tools/bedroom-export/gen_textures.py`: smoother procedural kraft cardboard
  texture (generated deterministically; runtime `gen_textures.py` run is
  required before `build_props.py`).
- `tools/bedroom-export/baking_lib.py`: reduced normal-map strength for
  `QT_Cortina` (0.5).
- `tools/bedroom-export/validate_props.mjs`: room triangle count updated to
  98,262 for accurate combined budget reporting.
- `tools/bedroom-export/render_props_inroom.py`: new shelf layout placements
  and adjusted shelf camera framing (evidence renders match the Round-2
  layout).

### Recommended shelf placement for integration (glTF world bbox centres)

`render_props_inroom.py` places each GLB with
`node.position = target − props.json bbox_center_local` (identity rotation).
For non-hanging props in the shelf compartment these world glTF bbox centres
reproduce the verified Round-2 layout:

| Prop | World glTF bbox centre (x, y-up, z) |
| --- | --- |
| `wardrobe-scarf` | (−1.273, 1.590, 1.9685) — flat in front strip, alone |
| `wardrobe-shirt-1` (plum) | (−1.298, 1.5945, 2.102) — front-left |
| `wardrobe-shirt-2` (cream) | (−0.996, 1.5945, 2.102) — front-right |
| `wardrobe-shirt-3` (rose) | (−1.298, 1.5945, 2.376) — back-left |
| `wardrobe-hat` | (−1.004, 1.6145, 2.3325) — back-right corner |

All other prop placements (storage boxes, shoe box, hanging-shirt anchors) are
unchanged. The integration agent owns `src/**` / `public/assets/bedroom/scene.*`
and can copy these five centres into its wardrobe placement table; the
evidence folders `wardrobe-*` and `wardrobe-interior` already use them.

### Round-2 prop table (all 11 props rebuilt; 1 mesh node each, origin at COM)

| Prop GLB | Tris | Bbox glTF x×y×z (m) | Mass (kg) | Collider shapes |
| --- | ---: | --- | ---: | --- |
| `wardrobe-shirt-1.glb` (plum) | 1,780 | 0.238 × 0.0685 × 0.176 | 0.25 | 1 box |
| `wardrobe-shirt-2.glb` (cream) | 1,780 | same | 0.25 | 1 box |
| `wardrobe-shirt-3.glb` (rose) | 1,780 | same | 0.25 | 1 box |
| `wardrobe-hanging-shirt-1.glb` (rose) | 2,214 | 0.296 × 0.6372 × 0.0561 | 0.22 | 4 boxes (shirt + hook) |
| `wardrobe-hanging-shirt-2.glb` (teal) | 2,214 | same | 0.22 | 4 boxes |
| `wardrobe-hanging-shirt-3.glb` (honey) | 2,214 | same | 0.22 | 4 boxes |
| `wardrobe-hat.glb` | 2,144 | 0.2816 × 0.1094 × 0.2816 | 0.18 | 1 box |
| `wardrobe-scarf.glb` | 1,656 | 0.2875 × 0.0602 × 0.089 | 0.25 | 1 box |
| `wardrobe-shoe-box.glb` | 868 | 0.342 × 0.139 × 0.2459 | 0.40 | 1 box |
| `wardrobe-storage-box-1.glb` (plum) | 2,508 | 0.300 × 0.2016 × 0.3072 | 1.00 | 1 box |
| `wardrobe-storage-box-2.glb` (pink) | 2,508 | same | 1.00 | 1 box |

All 11 prop GLBs remain single-material-class PBR with 256² baseColor JPEG +
normal PNG + roughness PNG, `KHR_materials_sheen` on all cloth props, and
**0 same-facing / 0 opposite-facing coplanar pairs** each.

### Round-2 budgets & validation

| Metric | Limit | Room `bedroom.glb` | 11 props combined | Total |
| --- | --- | ---: | ---: | ---: |
| Triangles | 150,000 | **98,262** (was 88,846) | **21,666** (max 2,508/prop, ≤3k) | **119,928** (was 107,330) |
| Texture memory (uncompressed RGBA) | 64 MiB | **31.00 MiB** (46 images: 2×1024², 16×512², 28×256²) | **10.50 MiB** (42 × 256²) | **41.50 MiB** |
| GLB bytes | — | 6,623,400 (3,263,238 image bytes) | sum in `props-validation.json` | — |
| Materials | same names | 65 | 33 definitions | — |
| Nodes / meshes / primitives | 85 nodes preserved | 85 / 85 / **166** (was 164) | 11 / 11 | — |
| Vertices (room) | — | **82,711** (was 76,703) | — | — |

- `verify_glb.mjs` → `verify-glb-report.json`: `errors: []`, 85 nodes, 65
  materials, 46 textures, 31.00 MiB.
- `audit_zfight.py` on room GLB → `z-fight-report.json`: **0 same-facing
  pairs / 0.00 cm²; 0 opposite-facing contacts / 0.00 cm²** (166 primitives,
  62,095 candidate pairs, RESULT PASS).
- `verify_cavities.py`: `all_ok=True` (colliders unchanged, written to
  `bedroom-colliders.json`).
- `validate_props.mjs` → `props-validation.json`: `errors: []`, 21,666 prop
  tris, 10.50 MiB prop textures, combined 119,928 tris / 41.50 MiB.
- Evidence re-rendered from the exported GLBs/blend and inspected: all 11 props
  × 6 studio angles + `in_room.png` + contact sheets; all 18 room assets × 6
  studio angles + `in_room.png` (changed: edredom, manta_rosa, travesseiro_*,
  cortina_*, cadeira_escritorio, espelho; full set refreshed); wardrobe
  interior (4 views); before/after room corners + top-down with updated
  `before-after-metrics.json` (SE 6.258, SW 2.209, NW 2.942, NE 4.467,
  top-down 3.021 mean abs diff; pair sheet regenerated).
- Reports copied to `docs/pietra-bedroom/evidence/assets/reports/`:
  `z-fight-report.json`, `bedroom-colliders.json`, `verify-glb-report.json`,
  `props-validation.json`, `before-after-metrics.json`.

### Caveats / notes

- Straight-on `espelho/in_room.png` still shows the Eevee SSR flat sky fallback
  by design; the pane material/primitive contract is verified in the GLB
  (see item 12) and the runtime reflection belongs to integration.
- The shared integration optimize job can losslessly re-compress
  `public/assets/bedroom/props/*.glb` (`EXT_meshopt_compression`) as a
  packaging step; the canonical files regenerated by `build_props.py` are
  uncompressed, and `validate_props.mjs` / the prop evidence / audit were run
  against those canonical uncompressed files.
- `src/**`, `content/**`, `public/assets/bedroom/scene.*`,
  `tools/bedroom-build/**` and `quarto_v1.blend` were not modified by this
  round.

## Round 3 — Numeric rebuild of hanging shirts, chair armrest verification, storage-box straps

Third pass addressing the two remaining Round-2 P1 failures and the P2
storage-box straps from `docs/pietra-bedroom/REVIEW-ASSETS-GEMINI-R2.md`.
All measurements below were scripted from the **exported** GLBs
(`tools/bedroom-export/measure_round3_props.py`,
`tools/bedroom-export/measure_round3.py`) — no eyeballing. No node name, prop
file name or prop id changed; `quarto_v1.blend` was never opened; nothing was
committed. Shared-checkout files owned by the integration agent (`src/**`,
`content/**`, `public/assets/bedroom/scene.*`, `tools/bedroom-build/**`) were
not touched.

### P1 — `wardrobe-hanging-shirt-1/2/3` (rebuilt in `build_props.py`)

Rebuilt from the front-view flat trapezoid reference: narrower shoulders/hem,
flat 30 mm chest/back panels with gentle vertical drape folds, 32-station
superellipse shell with 3 mm double wall, separated tapered sleeves with cuff
bands + cuff buttons, welded folded collar, placket with all 5 domed buttons
inside it, chest pocket, and a shortened internal wooden hanger bar seated
deeper inside the hollow torso. Identical measurements for shirts 1, 2, 3
(rose / teal / honey), measured from `public/assets/bedroom/props/*.glb`:

| Metric | Target | Measured (all 3, exported GLB) |
| --- | --- | --- |
| Cloth bbox width (sleeve-to-sleeve) | 0.28–0.30 m / fit 0.28 m bay | **0.2779 m** |
| Cloth length incl. folded collar | 0.39–0.42 m | **0.392 m** (0.360 m collar-base→hem) |
| Torso height:width ratio | 1.30–1.42 : 1 | **1.410 : 1** |
| Total prop bbox incl. brass hook loop | — | 0.2779 × 0.4552 × 0.0503 m |
| Shoulder / chest shell span | wider at shoulders | **0.236 m** |
| Hem width | narrower hem | **0.1656 m** |
| Shirt-tail hem rise at side seams | 2–3 cm | **23.02 mm** |
| Torso panel depth below hanger | 2.5–3.5 cm | **29.36–31.21 mm** (mean 30.94) |
| Fabric shell thickness | ~3 mm | **3.00 mm** (27 ray samples) |
| Tailored shoulder slope | 18–22° | **19.8°** (fitted yoke seam) |
| Sleeve outward angle | 4–6° | **4.51°** |
| Sleeve depth max / at cuff band | 2.5–3.2 cm | **29.6 / 28.6 mm** |
| Cuff-to-body horizontal air gap | 1.5–2.5 cm | **15.64 / 16.89 mm** (L/R at cuff band) |
| Hanger bar | narrower, seated inside | **152 mm** bar (bbox x 0.155 incl. tilted section), 40.5 mm inside shoulder seams, seated 16 mm below shoulder line |
| Hanger vs cloth BVH penetration | **0** | **0 overlap pairs**; min wood→cloth clearance **5.55 mm** |
| Hook rail-axis anchor check | rail = anchor + 0.05 m | local offset `[0.0006, 0.171, 0.0007]`; fitted hook-loop centre error **0.06 mm** |
| Tris / mass / collider | ≤3,000 tris | **2,998 tris**, **0.22 kg**, 5 compound boxes (body 0.278×0.392×0.042, collar, stem, 2 hook loop boxes) |

`props.json` colliders, mass (0.21 → **0.22 kg**) and `legacy_anchor`
(`local_offset` recomputed for the new COM; rail axis still anchor + 0.05 m)
were regenerated by `build_props.py`. New width 0.278 m fits the existing
0.28 m right-bay rail spacing with a 2 mm gap between shirts 2 and 3, so the
MAPPING placements/anchors are unchanged (`shirt-1 (-1.140, 1.430, 2.200)`,
`shirt-2 (-0.700, 1.700, 2.200)`, `shirt-3 (-0.420, 1.700, 2.200)`); in-room
cloths span world glTF y = 1.050–1.442 (shirt 1) and 1.320–1.712 (shirts 2/3),
hook tops 1.505 / 1.775 m (shirt 1 clears the shelf bottom 1.54 m).

### P1 — `Cadeira_Escritorio`

**World-space measurement in the exported `bedroom.glb`** (node transforms
applied, connected components split; report
`docs/pietra-bedroom/evidence/assets/reports/round3-chair-report.json`):

| Component | Left (x = −1.03) | Right (x = −0.47) | Δ L−R |
| --- | --- | --- | ---: |
| Armrest pad top Y | **0.71750 m** | **0.71750 m** | **0.000 mm** |
| Armrest pad bottom Y | 0.68250 m | 0.68250 m | **0.000 mm** |
| Armrest post top Y | 0.70100 m | 0.70100 m | **0.000 mm** |
| Armrest post bottom Y | 0.43900 m | 0.43900 m | **0.000 mm** |

Root cause of the reviewer's ~3–4 cm "height difference": the armrests were
already identical in world Z; the Round-2 studio `left`/`right` views used an
orthographic view direction of `(±1, 0, +0.08)` (~4.6° elevation), so the two
pads 0.56 m apart along the view axis projected **0.56 × 0.08 ≈ 44.8 mm** apart
vertically. `render_assets_evidence.py` now uses pure zero-elevation
`left`/`right` directions (the pads overlap as one profile in both side views)
and renders an extra zero-elevation **`cadeira_escritorio/front_orthographic_studio.png`**
(plus `front_studio.png`); both show a single level armrest profile.

Chair geometry rebuild in `upgrade.py`:
- **Cushions**: seat and backrest now use a new edge-clustered rounded-box grid
  (`rounded_box_mesh_fine`, 7 arc stations per 90° rounded edge, 10×10×2 / 20×2×12
  flat spans) instead of the coarse 1-sample chamfer. Seat 2,048 tris, backrest
  3,280 tris; smooth corners, no faceting or bottom-corner pinch.
- **Piping**: both loops now follow the exact rounded-rectangle equator of the
  cushion, uniformly inset 2.5 mm so the 4.5 mm tube protrudes 2.0 mm all round
  including corners (seat/backrest piping 336 tris each; **no pinched corner
  intersections**).
- **Rear backrest-post bracket added** at the backrest bottom edge: rounded
  mounting plate 170×50×36 mm, clamp block 100×40×50 mm around the spine post,
  and two 14×6×14 mm bolt heads (components c9/c11/c10/c14; 5 metal
  components incl. the spine c13). Total chair **15,076 tris**; z-fight audit
  0 overlaps.

### P2 — `wardrobe-storage-box-1/2` (rebuilt in `build_props.py`)

- Wood: body/lid rim/raised top panel keep the crisp flat-shaded painted-wood
  look; the raised top panel is socketed 8 mm into the lid rim (bottom z 0.180)
  so its bevel never forms an under-cut ledge under the lid step.
- Straps: each continuous leather ribbon is now built from a dense ray-sampled
  silhouette of the actual wood BVH at the strap plane (`x = ±0.078`, front
  wall + lid overhang + lid top + raised top panel + back wall, horizontal
  step Z located by bisection), offset outward by a uniform **0.75 mm** gap
  with miter joins and a 2.4 mm thick × 26 mm wide chamfered cross-section
  (no analytic corner rounding cuts). Both straps: 1,940 tris (was 2,508),
  0 coplanar pairs; buckles/labels refit.
- **Measured strap-to-surface gap** (1,601 wood outer-surface samples per box,
  nearest distance to the exported strap mesh):

| Metric | Target | `storage-box-1` | `storage-box-2` |
| --- | --- | ---: | ---: |
| Max local strap gap (all) | **< 1 mm** | **0.921 mm** | **0.921 mm** |
| Max gap — lid/bend region | < 1 mm | **0.921 mm** | **0.921 mm** |
| Max gap — tapered body region | < 1 mm | **0.759 mm** | **0.759 mm** |
| Mean gap / p95 gap | — | 0.725 / 0.757 mm | 0.725 / 0.757 mm |
| Min local gap | > audit 0.5 mm | 0.505 mm | 0.505 mm |
| Strap penetration vertices / BVH overlap pairs | **0** | **0 / 0** | **0 / 0** |

### Round-3 budgets, validation and refreshed evidence

| Check | Result |
| --- | --- |
| `verify_glb.mjs` → `verify-glb-report.json` | 85 nodes, 85 meshes, 166 primitives, 65 materials, 46 textures (31.00 MiB), **103,606 tris**, 85,889 vertices, 6,757,168 GLB bytes, `errors: []` |
| `audit_zfight.py` room GLB → `z-fight-report.json` | **0 same-facing / 0.00 cm²; 0 opposite-facing contacts / 0.00 cm²** (166 primitives, 68,245 candidate pairs, `RESULT PASS`); also 0/0 on every one of the 11 prop GLBs |
| `verify_cavities.py` | `all_ok=True` → `bedroom-colliders.json` |
| `validate_props.mjs` → `props-validation.json` | 11 props, **22,882 prop tris** (max 2,998), 10.50 MiB prop textures; combined **126,488 tris** / **41.50 MiB**, `errors: []`. Hanging-shirt size check now validates against the Round-3 target envelope `[0.28, 0.4552, 0.054]` (old 0.7415 m robe delta is recorded separately as `oldSizeDeltaPct: −38.6%` y) |
| `measure_round3_props.py` → `round3-props-report.json` | hanging-shirt & storage-box numbers in the tables above |
| `measure_round3.py chair` → `round3-chair-report.json` | armrest pad/post world-space Y values above |

Evidence overwritten from the final exported GLBs/blend and inspected:
- All 11 prop folders: 6 studio angles + `in_room.png` + `contact_sheet.png`
  (hanging shirts, storage boxes, and all other props re-rendered).
- `cadeira_escritorio`: `front/back/left/right/top/three_quarter_studio.png`
  (pure orthographic left/right sides), **`front_orthographic_studio.png`**,
  `in_room.png`, `contact_sheet.png`.
- `wardrobe-interior/`: all 4 wardrobe views + contact sheet (new shirts on
  rails; 2 mm gap between shirts 2/3; folded shelf layout unchanged).
- `before_after/`: before/after room corners SE/SW/NW/NE + top-down, pairs,
  contact sheet and metrics updated: mean abs diff 0–255 **SE 6.258, SW 2.219,
  NW 2.947, NE 4.469, top-down 3.033**; chair armrests read level in the room
  corner views.
- All 18 room-asset folders were re-rendered by `render_assets_evidence.py`
  (evidence side views now zero-elevation).
- Reports copied to `docs/pietra-bedroom/evidence/assets/reports/`:
  `z-fight-report.json`, `bedroom-colliders.json`, `verify-glb-report.json`,
  `props-validation.json`, `before-after-metrics.json`,
  `round3-props-report.json`, `round3-chair-report.json`.

Round-3 per-item status: **P1 hanging shirts PASS** (all numeric targets met,
0 hanger-cloth BVH overlaps, 5.55 mm clearance); **P1 chair PASS** (0.000 mm
armrest pad/post deltas measured in exported GLB, front orthographic evidence,
rear bracket added, cushion corners/piping cleaned); **P2 storage boxes PASS**
(max strap gap 0.921 mm < 1 mm, 0 overlap/penetration).
