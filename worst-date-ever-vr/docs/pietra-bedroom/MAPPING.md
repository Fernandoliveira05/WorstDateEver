# MAPPING — Replacement bedroom model

Working model for replacing the current bedroom in `worst-date-ever-vr`. Prepared from the user's
`quarto_v1.blend` (left untouched) and exported as a staging GLB; nothing under
`public/assets/bedroom/` was modified.

## 1. Files and reproducible pipeline

| What | Path |
| --- | --- |
| User source (read-only, untouched) | `quarto_v1.blend` |
| Prepared working blend | `assets/source/scenarios/bedroom.blend` |
| Staging GLB export (Y-up, glTF 2.0) | `assets/source/scenarios/bedroom.glb` |
| Scripts | `tools/bedroom-export/` (`prepare.py`, `export.py`, `baking_lib.py`, `render_evidence.py`, `render_glb_evidence.py`, `compare_evidence.py`, `render_contents.py`, `verify_geometry.py`, `mapping_data.py`, `verify_glb.mjs`, `materials_lib.py`, `inspect*.py`) |
| Blend evidence renders (23 PNG, Eevee 960×720) | `docs/pietra-bedroom/evidence/blender/*.png` |
| GLB side-by-side comparisons (23 PNG + metrics) | `docs/pietra-bedroom/evidence/blender/compare/` + `compare-metrics.json` |
| Content-fit proxy renders (9 PNG + data) | `docs/pietra-bedroom/evidence/blender/contents/` + `contents-fit.json` |
| Evidence data dump | `docs/pietra-bedroom/evidence/blender/mapping-data.json` |

Reproduce in this order (run from `worst-date-ever-vr/`):

```bash
blender -b --python tools/bedroom-export/prepare.py
blender -b assets/source/scenarios/bedroom.blend --python tools/bedroom-export/verify_geometry.py
blender -b --python tools/bedroom-export/export.py            # UVs + Cycles swatch bake + GLB
node tools/bedroom-export/verify_glb.mjs
blender -b assets/source/scenarios/bedroom.blend --python tools/bedroom-export/render_evidence.py
blender -b --python tools/bedroom-export/render_glb_evidence.py  # GLB renders + compare/ side-by-sides
blender -b assets/source/scenarios/bedroom.blend --python tools/bedroom-export/render_contents.py
blender -b assets/source/scenarios/bedroom.blend --python tools/bedroom-export/mapping_data.py
```

`prepare.py` opens `quarto_v1.blend` read-only, cleans/fixes the model and writes
`assets/source/scenarios/bedroom.blend` (no `.blend1` backup). `export.py` generates world-space
UVs and bakes the 34 procedural materials to tileable JPEG swatches in a temp dir (via
`baking_lib.py`), flattens the materials in memory only, embeds the JPEGs in `bedroom.glb` and
never saves the blend. `render_glb_evidence.py` imports the exported GLB into an empty Blender
scene (same world/lights/cameras/Eevee settings) and calls `compare_evidence.py` to compose the
side-by-side images. `render_contents.py` places true-size proxy boxes/spheres for every drawer
and wardrobe content (sizes from `public/assets/bedroom/scene.json` and
`src/bedroom-wardrobe.js`), asserts the fit and renders them.

## 2. Coordinates and scene structure

- Blend is Z-up, 1 unit = 1 m. Export converts to glTF Y-up (meters):
  **(x, y, z)_gltf = (x, z, −y)_blender**. All coordinates below are glTF Y-up world space unless noted.
- Room origin `(0, 0, 0)` = floor centre. Interior clear box: **x ∈ [−2.25, 2.25]** (4.50 m),
  **z ∈ [−2.50, 2.50]** (5.00 m), **y ∈ [0, 2.70]** (2.70 m); walls 0.12 m thick, floor slab
  z `[−0.10, 0]`, ceiling slab y `[2.70, 2.80]`.
- North wall is **z = −2.50**: window opening x `[−1.70, −0.30]`, y `[1.00, 2.20]`; entrance door
  opening x `[1.15, 2.05]`, y `[0, 2.10]` (door `Porta`). South wall is **z = +2.50** (bed, wardrobe,
  nightstand). East = +X (mirror wall), West = −X (corkboard wall).
- **No export-root node and no parenting**: the GLB scene has 85 direct child mesh nodes, one per
  source object, names exactly preserved. `Exterior_Ceu` (source sky slab) is **not exported**;
  cameras are not exported; lights stay in the blend (not in the GLB, see §8).
- Node origin convention: openables use functional pivots (drawer front-centre, door hinge edge —
  §5); every other node's origin is its world AABB centre. Rotations/scales are baked (identity).

## 3. Materials and sound classes

- 65 materials, all named `QT_*`. 34 are **procedural Blender node networks** (Noise/Wave/
  Voronoi/Brick + Color Ramps feeding Principled BSDF) and 31 are flat colours. The blend keeps
  those procedural networks so Blender renders keep the authored look. For glTF, `export.py` +
  `baking_lib.py` bake every procedural material to a **tileable base-colour JPEG** (Cycles
  diffuse-colour pass, 1 sample, Texture Coordinate → Object space so the authored metre scale is
  preserved); flat materials stay glTF factors. Roughness/Metallic/Alpha/Emission come from the
  mean values recorded in `prepare.py` (`qt_linear`, `qt_srgb`, `qt_roughness`, `qt_metallic`,
  `qt_alpha`, `qt_emission`, `qt_em_strength`). Bump/normal maps from the procedural networks are
  intentionally not baked (bump strength 0.04–0.25 over 2–10 mm; visually negligible at room
  scale). `QT_Espelho` is metallic 1.0 / roughness 0.02; `QT_Vidro` keeps authored transmission
  1.0; fabric materials keep authored Sheen 0.4; `QT_Lava_Liquido`/screens keep authored emission.
- **UVs**: every mesh has one `UVMap` layer (TEXCOORD_0 on all 160 primitives, none in the source
  model). UVs are world-space box projection scaled per face material: horizontal faces use
  (x, y), front/back faces (x, z), side faces (y, z), divided by the material's tile size (plus
  0.5-tile offset so the swatch centre matches the source object-space origin). This reproduces
  the procedural grain orientation (wood grain along world X) and repeats at the authored real
  size instead of one giant unique texture per wall.
- **Baked swatch specs** (`baking_lib.TILE_SPECS`): floor `QT_Piso` 1024² / 1.6 m (the brick
  plank pattern is structurally periodic in a 1.6 m square, left sharp); walls `QT_Parede_Lilas`
  and ceiling `QT_Teto` 512² / 1.0 m; wood/painted furniture (`QT_Madeira*`, `QT_Verde_*`,
  `QT_Porta_Painel`, `QT_Creme`, `QT_Rodape`, `QT_Caixa_*`, `QT_Moldura_*`) 256–512² / 0.5 m;
  paper/cork/ceramic (`QT_Papel`, `QT_Cortica`, `QT_Ceramica_Branca`, `QT_Terracota`) 256–512² /
  0.25 m; 15 fabric/bedding/rug/curtain materials 256² / 0.5 m. Smooth low-frequency swatches are
  made seamless by a 4-copy cosine wrap blend; high-frequency speckle (cork, ceramic, terracotta)
  stays sharp. JPEG (q90) is embedded directly in the GLB — the same format the existing bedroom
  `scene.glb.gz` uses (8 embedded JPEGs, e.g. `Weave.jpg`, `Walnut.jpg`, `Floorboards.jpg`);
  `scripts/optimize-assets.mjs` forbids KTX2/WebP/AVIF/Draco extensions and keeps texture bytes,
  so no KTX2/basis/webp extension is used. Total **texture memory: 19,136,512 bytes RGBA**
  (18.25 MiB, well under the 48 MB Quest target); 34 embedded JPEGs total 532,833 bytes; GLB
  3,453,436 bytes.
- GLB extensions used (all core glTF 2.0 extensions supported by three.js GLTFLoader):
  `KHR_materials_transmission` (`QT_Vidro`), `KHR_materials_sheen` (fabric materials),
  `KHR_materials_emissive_strength` (emissive materials). No Draco, no meshopt (uncompressed
  staging GLB).
- Single-sided (`doubleSided: false`) for all opaque materials; `QT_Vidro`, `QT_Cortina` (single
  surface cloth sheets) and `QT_Ceu` are double-sided.
- Sound classes in the table follow `docs/pietra-bedroom/AUDIT-MATERIAL-SOUND.md`
  (`wood / metal / glass / fabric / plastic / ceramic / paper / tile`). When a node uses several
  materials all classes are listed (primary first). Object-role overrides: `Pasta_Verde` → paper
  (folder, reuses the lamp-stem colour material); `Planta_Vaso` → ceramic/fabric/wood;
  `Caixa_Rosa`/`Caixa_Roxa` and `Cesto_Roupa` keep `wood` to match the old profile materials
  (`wardrobe-box-*`, `laundry-basket`). For mapped old props, use the old profile's material class
  in `scene.json` (see §6.4) so audio stays identical.

## 4. Object list (exported nodes, glTF Y-up)

World position = node origin (translation). Size = world AABB (x × y × z, meters). All 85 nodes
are direct children of the scene. Group totals: 6 furniture/fixtures, 5 decor/fixtures, 21
structure, 7 openable drawers, 2 openable doors, 45 interactable props (`03_Interativos`).
`Exterior_Ceu` (12 tris, blend-only sky slab at y≈6.5 above the ceiling) is omitted from GLB.

| Export node | Role | Origin (glTF x, y, z) | Size x × y × z (m) | Material(s) | Sound class | Tris |
| --- | --- | --- | --- | --- | --- | ---: |
| `Abajur` | interactable prop | (0.170, 0.833, 2.370) | 0.225 × 0.345 × 0.230 | `QT_Latao`, `QT_Verde_Agua`, `QT_Abajur_Cupula` | metal, ceramic, fabric | 2196 |
| `Biscoito_1` | interactable prop | (-1.660, 0.791, -1.970) | 0.070 × 0.012 × 0.070 | `QT_Biscoito` | ceramic | 508 |
| `Biscoito_2` | interactable prop | (-1.590, 0.791, -2.005) | 0.070 × 0.012 × 0.070 | `QT_Biscoito` | ceramic | 508 |
| `Cadeira_Escritorio` | interactable prop | (-0.750, 0.534, -1.538) | 0.620 × 1.068 × 0.616 | `QT_Metal_Lilas`, `QT_Preto`, `QT_Cadeira_Tecido` | metal, fabric | 7564 |
| `Caderno_1` | interactable prop | (-1.415, 0.782, -2.200) | 0.220 × 0.025 × 0.300 | `QT_Capa_Livro_1`, `QT_Papel` | paper | 200 |
| `Caderno_2` | interactable prop | (-1.415, 0.805, -2.200) | 0.220 × 0.020 × 0.300 | `QT_Capa_Livro_3`, `QT_Papel` | paper | 200 |
| `Caderno_3` | interactable prop | (-1.415, 0.830, -2.200) | 0.220 × 0.030 × 0.300 | `QT_Capa_Livro_4`, `QT_Papel` | paper | 200 |
| `Caixa_Rosa` | interactable prop | (-0.630, 2.165, 2.180) | 0.360 × 0.150 × 0.300 | `QT_Caixa_Rosa` | wood | 188 |
| `Caixa_Roxa` | interactable prop | (-1.100, 2.180, 2.200) | 0.400 × 0.180 × 0.300 | `QT_Caixa_Roxa` | wood | 188 |
| `Cama` | furniture / fixture | (1.150, 0.570, 1.442) | 1.190 × 1.140 × 2.075 | `QT_Madeira`, `QT_Estofado_Creme` | wood, fabric | 5080 |
| `Caneca` | interactable prop | (-0.430, 0.815, -2.280) | 0.120 × 0.090 × 0.080 | `QT_Ceramica_Branca` | ceramic | 1276 |
| `Capacho` | interactable prop | (1.600, 0.007, -2.120) | 0.700 × 0.015 × 0.450 | `QT_Capacho` | fabric | 188 |
| `Celular` | interactable prop | (0.300, 0.666, 2.210) | 0.075 × 0.012 × 0.150 | `QT_Rosa_Plastico`, `QT_Tela_Celular` | plastic, glass | 200 |
| `Cesto_Roupa` | interactable prop | (-1.850, 0.161, 1.450) | 0.520 × 0.323 × 0.380 | `QT_Cesto_Rosa` | wood | 1244 |
| `Colchao` | interactable prop | (1.150, 0.450, 1.417) | 1.000 × 0.200 × 1.905 | `QT_Colchao` | fabric | 188 |
| `Comoda` | furniture / fixture | (0.550, 0.427, -2.250) | 0.830 × 0.855 × 0.460 | `QT_Verde_Pintado`, `QT_Verde_Escuro` | wood | 1160 |
| `Comoda_Gaveta_1` | openable drawer | (0.550, 0.620, -2.010) | 0.740 × 0.280 × 0.442 | `QT_Verde_Escuro`, `QT_Madeira_Clara`, `QT_Latao` | wood, metal | 1512 |
| `Comoda_Gaveta_2` | openable drawer | (0.550, 0.300, -2.010) | 0.740 × 0.280 × 0.442 | `QT_Verde_Escuro`, `QT_Madeira_Clara`, `QT_Latao` | wood, metal | 1512 |
| `Cortina_Dir` | interactable prop | (-0.250, 1.657, -2.374) | 0.400 × 1.305 × 0.082 | `QT_Cortina` | fabric | 3440 |
| `Cortina_Esq` | interactable prop | (-1.750, 1.657, -2.374) | 0.400 × 1.305 × 0.082 | `QT_Cortina` | fabric | 3440 |
| `Criado_Mudo` | furniture / fixture | (0.300, 0.330, 2.290) | 0.500 × 0.660 × 0.420 | `QT_Madeira`, `QT_Verde_Pintado` | wood | 1144 |
| `Criado_Mudo_Gaveta` | openable drawer | (0.300, 0.520, 2.080) | 0.400 × 0.160 × 0.372 | `QT_Verde_Pintado`, `QT_Madeira_Clara`, `QT_Latao` | wood, metal | 1512 |
| `Despertador` | interactable prop | (0.430, 0.748, 2.378) | 0.138 × 0.174 × 0.052 | `QT_Rosa_Plastico`, `QT_Mostrador`, `QT_Preto`, `QT_Latao` | plastic, glass, metal | 3356 |
| `Edredom` | interactable prop | (1.150, 0.575, 1.160) | 1.110 × 0.050 × 1.450 | `QT_Edredom_Verde` | fabric | 188 |
| `Escrivaninha` | furniture / fixture | (-1.000, 0.385, -2.155) | 1.500 × 0.770 × 0.650 | `QT_Madeira`, `QT_Verde_Pintado` | wood | 988 |
| `Escrivaninha_Gaveta_1` | openable drawer | (-1.510, 0.600, -1.830) | 0.420 × 0.190 × 0.602 | `QT_Verde_Escuro`, `QT_Madeira_Clara`, `QT_Latao` | wood, metal | 1512 |
| `Escrivaninha_Gaveta_2` | openable drawer | (-1.510, 0.380, -1.830) | 0.420 × 0.190 × 0.602 | `QT_Verde_Escuro`, `QT_Madeira_Clara`, `QT_Latao` | wood, metal | 1512 |
| `Escrivaninha_Gaveta_3` | openable drawer | (-1.510, 0.150, -1.830) | 0.420 × 0.190 × 0.602 | `QT_Verde_Escuro`, `QT_Madeira_Clara`, `QT_Latao` | wood, metal | 1512 |
| `Espelho` | interactable prop | (2.228, 0.900, -0.350) | 0.043 × 1.720 × 0.660 | `QT_Moldura_Clara`, `QT_Espelho` | wood, glass | 200 |
| `Gabinete_PC` | interactable prop | (-0.453, 0.210, -2.200) | 0.205 × 0.420 × 0.450 | `QT_Plastico_Escuro`, `QT_Preto`, `QT_Tela_Monitor` | plastic, metal, glass | 384 |
| `Guarda_Roupa` | furniture / fixture | (-0.850, 1.045, 2.190) | 1.260 × 2.090 × 0.620 | `QT_Verde_Pintado`, `QT_Madeira_Clara`, `QT_Verde_Escuro`, `QT_Latao` | wood, metal | 1748 |
| `Guarda_Roupa_Gaveta` | openable drawer | (-0.850, 0.090, 1.890) | 1.140 × 0.130 × 0.552 | `QT_Verde_Pintado`, `QT_Madeira_Clara`, `QT_Latao` | wood, metal | 1512 |
| `Guarda_Roupa_Porta_Dir` | openable door | (-0.255, 1.115, 1.888) | 0.590 × 1.810 × 0.055 | `QT_Verde_Pintado`, `QT_Verde_Escuro`, `QT_Latao` | wood, metal | 388 |
| `Guarda_Roupa_Porta_Esq` | openable door | (-1.445, 1.115, 1.888) | 0.590 × 1.810 × 0.055 | `QT_Verde_Pintado`, `QT_Verde_Escuro`, `QT_Latao` | wood, metal | 388 |
| `Janela_Moldura` | structure | (-1.000, 1.637, -2.520) | 1.560 × 1.275 × 0.160 | `QT_Madeira_Escura` | wood | 944 |
| `Janela_Vidro` | structure | (-1.000, 1.600, -2.550) | 1.400 × 1.200 × 0.010 | `QT_Vidro` | glass | 12 |
| `Livro_1` | interactable prop | (0.068, 1.895, 2.400) | 0.035 × 0.200 × 0.150 | `QT_Capa_Livro_2` | paper | 188 |
| `Livro_2` | interactable prop | (0.104, 1.910, 2.400) | 0.030 × 0.230 × 0.150 | `QT_Capa_Livro_1` | paper | 188 |
| `Livro_3` | interactable prop | (0.143, 1.900, 2.400) | 0.040 × 0.210 × 0.150 | `QT_Tela_Bege` | paper | 188 |
| `Livro_4` | interactable prop | (0.182, 1.885, 2.400) | 0.030 × 0.180 × 0.150 | `QT_Capa_Livro_4` | paper | 188 |
| `Livro_5` | interactable prop | (0.218, 1.905, 2.400) | 0.035 × 0.220 × 0.150 | `QT_Capa_Livro_3` | paper | 188 |
| `Luminaria_Lava` | interactable prop | (-1.280, 1.145, -2.385) | 0.098 × 0.290 × 0.098 | `QT_Lava_Base`, `QT_Lava_Liquido` | glass | 1494 |
| `Manta_Rosa` | interactable prop | (1.150, 0.630, 0.740) | 1.150 × 0.060 × 0.420 | `QT_Manta_Rosa` | fabric | 188 |
| `Monitor` | interactable prop | (-0.900, 1.020, -2.210) | 0.560 × 0.500 × 0.160 | `QT_Plastico_Escuro`, `QT_Tela_Monitor` | plastic, glass | 576 |
| `Mouse` | interactable prop | (-0.580, 0.786, -2.120) | 0.052 × 0.032 × 0.077 | `QT_Plastico_Claro` | plastic | 960 |
| `Mural_Cortica` | interactable prop | (-2.227, 1.500, -0.900) | 0.047 × 0.420 × 0.550 | `QT_Cortica`, `QT_Papel`, `QT_Nota_Verde`, `QT_Pino_Vermelho`, `QT_Latao` | wood, paper, plastic, metal | 2132 |
| `Notebook` | interactable prop | (0.550, 0.958, -2.211) | 0.320 × 0.207 × 0.282 | `QT_Lava_Base`, `QT_Plastico_Escuro`, `QT_Tela_Celular` | glass, plastic | 400 |
| `Parede_Leste` | structure | (2.310, 1.350, 0.000) | 0.120 × 2.700 × 5.000 | `QT_Parede_Lilas` | tile | 12 |
| `Parede_Norte_A` | structure | (-2.035, 1.350, -2.560) | 0.670 × 2.700 × 0.120 | `QT_Parede_Lilas` | tile | 12 |
| `Parede_Norte_B` | structure | (0.425, 1.350, -2.560) | 1.450 × 2.700 × 0.120 | `QT_Parede_Lilas` | tile | 12 |
| `Parede_Norte_C` | structure | (2.210, 1.350, -2.560) | 0.320 × 2.700 × 0.120 | `QT_Parede_Lilas` | tile | 12 |
| `Parede_Norte_SobJanela` | structure | (-1.000, 0.500, -2.560) | 1.400 × 1.000 × 0.120 | `QT_Parede_Lilas` | tile | 12 |
| `Parede_Norte_SobreJanela` | structure | (-1.000, 2.450, -2.560) | 1.400 × 0.500 × 0.120 | `QT_Parede_Lilas` | tile | 12 |
| `Parede_Norte_SobrePorta` | structure | (1.600, 2.400, -2.560) | 0.900 × 0.600 × 0.120 | `QT_Parede_Lilas` | tile | 12 |
| `Parede_Oeste` | structure | (-2.310, 1.350, 0.000) | 0.120 × 2.700 × 5.000 | `QT_Parede_Lilas` | tile | 12 |
| `Parede_Sul` | structure | (0.000, 1.350, 2.560) | 4.740 × 2.700 × 0.120 | `QT_Parede_Lilas` | tile | 12 |
| `Pasta_Verde` | interactable prop | (-0.520, 0.780, -1.950) | 0.320 × 0.020 × 0.240 | `QT_Verde_Agua` | paper | 188 |
| `Peitoril` | structure | (-1.000, 0.975, -2.375) | 1.900 × 0.050 × 0.250 | `QT_Madeira` | wood | 188 |
| `Piso` | structure | (0.000, -0.050, 0.000) | 4.740 × 0.100 × 5.240 | `QT_Piso` | wood | 12 |
| `Planta_Vaso` | interactable prop | (-1.450, 1.131, -2.350) | 0.156 × 0.262 × 0.156 | `QT_Terracota`, `QT_Madeira_Escura`, `QT_Verde_Folha` | ceramic, fabric, wood | 3930 |
| `Porta` | furniture / fixture | (1.155, 1.050, -2.470) | 0.890 × 2.090 × 0.125 | `QT_Creme`, `QT_Porta_Painel`, `QT_Latao` | wood, metal | 1564 |
| `Porta_Batente` | structure | (1.600, 1.090, -2.460) | 1.060 × 2.180 × 0.080 | `QT_Creme` | wood | 292 |
| `Prateleira_Parede` | decor / fixture | (0.300, 1.720, 2.400) | 0.620 × 0.150 × 0.200 | `QT_Madeira`, `QT_Madeira_Escura` | wood | 564 |
| `Prato` | interactable prop | (-1.650, 0.777, -1.980) | 0.216 × 0.015 × 0.216 | `QT_Ceramica_Branca` | ceramic | 508 |
| `Quadro_Gato` | interactable prop | (1.210, 1.500, 2.475) | 0.260 × 0.320 × 0.050 | `QT_Tela_Bege`, `QT_Moldura_Escura`, `QT_Sol`, `QT_Gato` | paper, wood | 4624 |
| `Quadro_Lua` | interactable prop | (0.845, 1.550, 2.485) | 0.430 × 0.550 × 0.030 | `QT_Tela_VerdeMusgo`, `QT_Moldura_Clara`, `QT_Mostrador`, `QT_Sol` | paper, wood, glass | 796 |
| `Quadro_Paisagem` | interactable prop | (-2.235, 1.550, 0.400) | 0.030 × 0.500 × 0.400 | `QT_Tela_Ceu`, `QT_Moldura_Escura`, `QT_Sol`, `QT_Montanha`, `QT_Mar` | paper, wood | 780 |
| `Quadro_Paisagem_Grande` | interactable prop | (2.235, 1.600, 1.350) | 0.030 × 0.500 × 0.680 | `QT_Tela_Ceu`, `QT_Moldura_Escura`, `QT_Sol`, `QT_Montanha`, `QT_Mar` | paper, wood | 780 |
| `Quadro_Por_do_Sol` | interactable prop | (1.600, 1.580, 2.485) | 0.360 × 0.260 × 0.030 | `QT_Tela_Rosada`, `QT_Moldura_Escura`, `QT_Sol`, `QT_Montanha`, `QT_Mar` | paper, wood | 784 |
| `Rodape_Leste` | structure | (2.240, 0.050, 0.000) | 0.020 × 0.100 × 5.000 | `QT_Rodape` | wood | 188 |
| `Rodape_Norte_A` | structure | (-0.580, 0.050, -2.490) | 3.300 × 0.100 × 0.020 | `QT_Rodape` | wood | 188 |
| `Rodape_Norte_B` | structure | (2.180, 0.050, -2.490) | 0.100 × 0.100 × 0.020 | `QT_Rodape` | wood | 188 |
| `Rodape_Oeste` | structure | (-2.240, 0.050, 0.000) | 0.020 × 0.100 × 5.000 | `QT_Rodape` | wood | 188 |
| `Rodape_Sul` | structure | (0.000, 0.050, 2.490) | 4.460 × 0.100 × 0.020 | `QT_Rodape` | wood | 216 |
| `Tapete` | interactable prop | (0.300, 0.009, -0.450) | 0.950 × 0.018 × 1.630 | `QT_Tapete_Creme`, `QT_Tapete_Verde` | fabric | 428 |
| `Teclado` | interactable prop | (-0.900, 0.784, -2.055) | 0.420 × 0.029 × 0.140 | `QT_Plastico_Escuro`, `QT_Plastico_Claro` | plastic | 3224 |
| `Teto` | structure | (0.000, 2.750, 0.000) | 4.740 × 0.100 × 5.240 | `QT_Teto` | tile | 12 |
| `Travesseiro_Branco` | interactable prop | (0.910, 0.615, 2.190) | 0.440 × 0.130 × 0.320 | `QT_Travesseiro_Branco` | fabric | 188 |
| `Travesseiro_Verde` | interactable prop | (1.390, 0.615, 2.190) | 0.440 × 0.130 × 0.320 | `QT_Travesseiro_Verde` | fabric | 188 |
| `Varao_Cortina` | decor / fixture | (-1.000, 2.330, -2.427) | 1.950 × 0.050 × 0.145 | `QT_Preto`, `QT_Latao` | metal | 3516 |
| `Vasinho_Cacto` | interactable prop | (0.500, 1.867, 2.400) | 0.069 × 0.143 × 0.069 | `QT_Ceramica_Branca`, `QT_Verde_Folha` | ceramic, fabric | 1468 |
| `Ventilador_Cordinha` | interactable prop | (0.360, 1.981, 0.100) | 0.036 × 0.639 × 0.036 | `QT_Latao` | metal | 1084 |
| `Ventilador_Corpo` | decor / fixture | (0.250, 2.500, 0.100) | 0.244 × 0.400 × 0.244 | `QT_Ventilador_Corpo` | metal | 1396 |
| `Ventilador_Lampada` | decor / fixture | (0.250, 2.228, 0.100) | 0.180 × 0.144 × 0.180 | `QT_Lampada` | glass | 960 |
| `Ventilador_Pas` | decor / fixture | (0.386, 2.369, 0.100) | 1.037 × 0.029 × 1.196 | `QT_Ventilador_Pa`, `QT_Ventilador_Corpo` | wood, metal | 1128 |

## 5. Openables (7 drawers + 2 wardrobe doors)

All pivots are node origins; axes/angles are in glTF world space (Y-up). Closed state = node at its
exported transform with identity rotation. Drawer-pose and door-swing checks were run with
`verify_geometry.py` (BVH triangle-overlap test against every other mesh): **0 hits** for every
drawer translated by its full travel and both doors rotated to ±95°. Tray boxes sit in carved
carcass cavities with **4 mm clearance** on sides/top/bottom/back; the overlay front panel sits
proud of the carcass face and closes onto it (1–2 mm face contact, no penetration).

| Node | Kind | Origin / pivot (glTF) | Open axis (glTF) | Travel / angle | Interior box — world glTF min → max | Interior box — local to origin | Interior size x×y×z (m) | Tray depth | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `Criado_Mudo_Gaveta` | drawer | `(0.30, 0.52, 2.08)` | `(0, 0, −1)` | 0.34 m | x `[0.126, 0.474]`, y `[0.466, 0.570]`, z `[2.100, 2.404]` | x `[−0.174, 0.174]`, y `[−0.054, 0.050]`, z `[0.020, 0.324]` | 0.348 × 0.104 × 0.304 | 0.336 | Nightstand drawer. Cavity carved in `Criado_Mudo`; handle = gold island in node, local bbox x `[−0.09,0.09]`, y `[−0.011,0.011]`, z `[−0.036,0.005]`. |
| `Comoda_Gaveta_1` | drawer | `(0.55, 0.62, −2.01)` | `(0, 0, +1)` | 0.41 m | x `[0.206, 0.894]`, y `[0.506, 0.730]`, z `[−2.424, −2.050]` | x `[−0.344, 0.344]`, y `[−0.114, 0.110]`, z `[−0.414, −0.040]` | 0.688 × 0.224 × 0.374 | 0.406 | Dresser upper drawer (z Blender 0.48–0.76). Handle local bbox x `[−0.11,0.11]`, y `[−0.011,0.011]`, z `[−0.025,0.016]`. |
| `Comoda_Gaveta_2` | drawer | `(0.55, 0.30, −2.01)` | `(0, 0, +1)` | 0.41 m | x `[0.206, 0.894]`, y `[0.186, 0.410]`, z `[−2.424, −2.050]` | x `[−0.344, 0.344]`, y `[−0.114, 0.110]`, z `[−0.414, −0.040]` | 0.688 × 0.224 × 0.374 | 0.406 | Dresser lower drawer. Same handle bbox as `Comoda_Gaveta_1`. |
| `Escrivaninha_Gaveta_1` | drawer | `(−1.51, 0.60, −1.83)` | `(0, 0, +1)` | 0.57 m | x `[−1.694, −1.326]`, y `[0.531, 0.665]`, z `[−2.384, −1.850]` | x `[−0.184, 0.184]`, y `[−0.069, 0.065]`, z `[−0.554, −0.020]` | 0.368 × 0.134 × 0.534 | 0.566 | Desk **top** drawer (name/index 1). Handle local bbox x `[−0.0945,0.0945]`, y `[−0.011,0.011]`, z `[−0.005,0.036]`. |
| `Escrivaninha_Gaveta_2` | drawer | `(−1.51, 0.38, −1.83)` | `(0, 0, +1)` | 0.57 m | x `[−1.694, −1.326]`, y `[0.311, 0.445]`, z `[−2.384, −1.850]` | x `[−0.184, 0.184]`, y `[−0.069, 0.065]`, z `[−0.554, −0.020]` | 0.368 × 0.134 × 0.534 | 0.566 | Desk middle drawer. Same handle bbox. |
| `Escrivaninha_Gaveta_3` | drawer | `(−1.51, 0.15, −1.83)` | `(0, 0, +1)` | 0.57 m | x `[−1.694, −1.326]`, y `[0.081, 0.215]`, z `[−2.384, −1.850]` | x `[−0.184, 0.184]`, y `[−0.069, 0.065]`, z `[−0.554, −0.020]` | 0.368 × 0.134 × 0.534 | 0.566 | Desk **bottom** drawer (name/index 3). Same handle bbox. |
| `Guarda_Roupa_Gaveta` | drawer | `(−0.85, 0.09, 1.89)` | `(0, 0, −1)` | 0.52 m | x `[−1.394, −0.306]`, y `[0.051, 0.125]`, z `[1.910, 2.394]` | x `[−0.544, 0.544]`, y `[−0.039, 0.035]`, z `[0.020, 0.504]` | 1.088 × 0.074 × 0.484 | 0.516 | Wardrobe plinth drawer (shallow, empty). Handle local bbox x `[−0.11,0.11]`, y `[−0.011,0.011]`, z `[−0.036,0.005]`. |
| `Guarda_Roupa_Porta_Esq` | door | `(−1.445, 1.115, 1.888)` | `(0, +1, 0)` | 0 → +95° (CCW about +Y; swings into room, toward −Z) | Leaf: x `[−1.445, −0.855]`, y `[0.210, 2.020]`, z `[1.8755, 1.9005]` | — | 0.59 × 1.81 × 0.025 | — | Left/west leaf, hinge on outer west edge. Handle now on inner (east) edge, flush on door face; decorative strip shortened to stop at handle. |
| `Guarda_Roupa_Porta_Dir` | door | `(−0.255, 1.115, 1.888)` | `(0, +1, 0)` | 0 → −95° (CW about +Y; swings into room, toward −Z) | Leaf: x `[−0.845, −0.255]`, y `[0.210, 2.020]`, z `[1.8755, 1.9005]` | — | 0.59 × 1.81 × 0.025 | — | Right/east leaf, hinge on outer east edge. Handle on inner (west) edge. |

Notes:
- Drawer handle geometry is **part of the drawer node** (no separate pull node). If the old
  pull-node contract is kept, a pull can be derived at the node origin with the local handle bbox
  above (touch point center roughly local `(0, 0, ∓0.016)` in front of the front face).
- Closed-pose `cavity` openings: `Criado_Mudo` x `[0.110,0.490]`, y `[0.446,0.574]`;
  `Comoda` x `[0.190,0.910]`, y `[0.486,0.734]` (upper) and `[0.166,0.414]` (lower);
  `Escrivaninha` x `[−1.710,−1.310]`, y `[0.511,0.669]`, `[0.291,0.449]`, `[0.061,0.219]`;
  `Guarda_Roupa` plinth x `[−1.410,−0.290]`, y `[0.031,0.129]`.
- Entrance door `Porta` (not in the openable render set, it is the room entry): hinge edge at
  **glTF `(1.155, 1.05, −2.47)`**, leaf x `[1.155, 2.045]`, y `[0.005, 2.095]`,
  z `[−2.4925, −2.4475]` (+ panels/handles to z `[−2.5325, −2.4075]`); swing axis +Y, opens into
  room toward +Z. It sits 5 mm inside the casing/opening reveals.

### 5.1 Wardrobe interior (part of `Guarda_Roupa` mesh, closed by the two doors)

Interior cavity (world glTF): x `[−1.42, −0.28]`, y `[0.21, 2.03]`, z `[1.90, 2.48]` (0.58 m deep,
front open at z = 1.90). Divided by a vertical panel x `[−0.86, −0.84]`, y `[0.205, 2.025]`,
z `[1.925, 2.475]` into two 0.56 m bays:
- **Left bay** x `[−1.42, −0.86]`: existing shelf (repaired) x `[−1.419, −0.861]`, y `[1.54, 1.56]`,
  z `[1.925, 2.475]` + **added short hanging rail** x `[−1.42, −0.86]`, y `1.48`, z `2.20` (r = 0.012).
  Front casing `Guarda_Roupa_Porta_Dir` hinge; floor top y = 0.21 (light wood base slab).
- **Right bay** x `[−0.84, −0.28]`: original hanging rail x `[−0.82, −0.28]`, y `1.75`, z `2.20`
  (r = 0.012); no shelf (hanging bay), floor top y = 0.21.
- Old wardrobe had 2 shelves + 1 rail and 11 contents; the new interior (one repaired high shelf
  in the left bay + added short left rail + original right rail) fits all 11 contents naturally
  — folded shirts/hat/scarf on the left shelf, storage boxes on the left floor, 1 hanging shirt
  on the left rail, 2 hanging shirts + shoe box in the right bay — so **no further shelving was
  needed**. Fit checked and rendered in `evidence/blender/contents/` (§6.2, `contents-fit.json`).
  When doors are closed the interior is enclosed by the doors (y 0.21..2.02) except a 8 cm band
  above the doors and below the top (y 2.02..2.03); the top cornice/cap closes the exterior
  silhouette; no peeking interior is visible in renders.

## 6. Old → new mapping and proposed placements

### 6.1 Drawers and drawer contents

Mapping key: old ids from `public/assets/bedroom/scene.json` / `AUDIT-DRAWERS.md` → new GLB node
names. **Vertical order is preserved (old top → new top, old bottom → new bottom)**:
desk balls → `Escrivaninha_Gaveta_1` (top), false teeth → `_2` (middle), stamp → `_3` (bottom);
low-cabinet spring frog → `Comoda_Gaveta_1` (top), 3 outfits → `Comoda_Gaveta_2` (bottom);
sock → `Criado_Mudo_Gaveta` (unchanged).

Content placements are **drawer-local glTF coordinates in the closed pose** (origin = drawer
front-centre pivot of §5; +X right, +Y up, +Z toward the room/front — interior box signs per §5).
Sizes/offsets are the current game colliders from `scene.json` (shape `position` offsets applied;
soft ends kept as in the old tray). `render_contents.py` asserts every proxy is inside the
measured interior box (no wall/bottom intersection), closed top clearance ≥ 5 mm, and no overlap
between separate content assemblies; results are in
`evidence/blender/contents/contents-fit.json` and shown in the `contents/` renders.

| Old drawer / pull / content ids | New drawer node | New vertical position | Content fit check (from contents-fit.json) | Proposed local placement of contents (drawer-local glTF, closed) |
| --- | --- | --- | --- | --- |
| Nightstand tray `wde_181`, pull `wde_46`; sock `wde_47`, borders `wde_48`, `wde_49` | `Criado_Mudo_Gaveta` | only drawer (unchanged) | Interior 0.348 × 0.104 × 0.304; top clearance **73.2 mm** (min); min wall clearance 109.1 mm; sock collider 0.0568 × 0.0307 × 0.0618, borders 0.0336 × 0.0248 × 0.0604 → fits with large margins. | Floor local y −0.054. `wde_47` core `(0, −0.0386, 0.16)`; `wde_48` L border `(+0.0394, −0.0386, 0.16)`; `wde_49` R border `(−0.0394, −0.0386, 0.16)` (old tray offsets/signs); identity rotation (long axis along z). Assembly spans x ±0.0562, z 0.1291..0.1909, y −0.054..−0.0233. |
| Desk drawer 3 (old top) tray `wde_184`, pull `wde_56`; 20 rubber balls `wde_57`–`wde_76` | **`Escrivaninha_Gaveta_1`** | **top** (z 0.60) | Interior 0.368 × 0.134 × 0.534; 20 spheres Ø 0.0516 in a single layer 5×4 grid spacing 0.06 (gap 8.4 mm between balls); top clearance **82.4 mm**; min wall clearance 38.2 mm; stable single layer resting on the drawer floor. | Floor local y −0.069; ball centre y = `−0.069 + 0.0258 = −0.0432` (top −0.0174, interior ceiling +0.065). For `i = 0..19` (`wde_57+i`): `x = 0.12 − 0.06·⌊i/4⌋` (0.12, 0.06, 0, −0.06, −0.12), `z = −0.377 + 0.06·(i mod 4)` (−0.377, −0.317, −0.257, −0.197). Extents x ±0.1458, z −0.4028..−0.1712. |
| Desk drawer 2 (old middle) tray `wde_183`, pull `wde_54`; false teeth box `wde_55` | `Escrivaninha_Gaveta_2` | middle (z 0.38) | Interior 0.368 × 0.134 × 0.534; teeth box collider 0.100 × 0.037 × 0.071; top clearance **97.0 mm**; min wall clearance 134 mm. | Floor local y −0.069; `wde_55` `(0, −0.0505, −0.287)`, identity (base sits on floor; box top −0.032, interior ceiling +0.065). |
| Desk drawer 1 (old lower) tray `wde_182`, pull `wde_52`; stamp `wde_53` | **`Escrivaninha_Gaveta_3`** | **bottom** (z 0.15) | Interior 0.368 × 0.134 × 0.534; stamp box 0.100 × 0.037 × 0.071 + sphere Ø 0.048 at local y +0.035 → total height 0.0775 (top local +0.0085); top clearance **56.5 mm**; min wall clearance 134 mm. | Floor local y −0.069; `wde_53` body origin `(0, −0.0505, −0.287)`, identity (base box sits on floor, knob sphere above). |
| Low cabinet drawer 2 (old upper) tray `wde_186`, pull `wde_149`; spring frog `wde_150` (launch trigger `frog: wde_150`) | **`Comoda_Gaveta_1`** | **top** (z 0.62) | Interior 0.688 × 0.224 × 0.374; frog box 0.105 × 0.106 × 0.105 with `scene.json` shape offset y −0.010 → body origin y −0.051 puts the collider on the floor (spans y −0.114..−0.008); top clearance **118.0 mm**; min wall clearance 134.5 mm. Keep old launch rule (wake/fire when travel > 0.18; reset < 0.055); travel is now 0.41. | Floor local y −0.114; `wde_150` body origin `(0, −0.051, −0.227)`, identity. Collider spans x ±0.0525, y −0.114..−0.008, z −0.2795..−0.1745. |
| Low cabinet drawer 1 (old lower) tray `wde_185`, pull `wde_139`; 3 outfits `wde_140/143/146` + borders `wde_141/142`, `wde_144/145`, `wde_147/148` | **`Comoda_Gaveta_2`** | **bottom** (z 0.30) | Interior 0.688 × 0.224 × 0.374; each outfit assembly (core 0.0946 × 0.0332 × 0.1905 + ends 0.0560 × 0.0268 × 0.1862 at ±0.0656) is 0.1872 m wide → 3 side by side with 22.8 mm gaps, overall span x ±0.3036 < ±0.344; top clearance **190.8 mm**; min wall clearance 40.4 mm. | Floor local y −0.114; core/border centre y = `−0.114 + 0.0332/2 = −0.0974`; `wde_140` core `(+0.21, …)`, ends `wde_141` `(+0.2756, …)`, `wde_142` `(+0.1444, …)`; `wde_143` core `(0, …)`, ends `wde_144` `(+0.0656, …)`, `wde_145` `(−0.0656, …)`; `wde_146` core `(−0.21, …)`, ends `wde_147` `(−0.1444, …)`, `wde_148` `(−0.2756, …)`; all `z = −0.227`, identity. (Soft core + border colliders overlap by design within one garment; separate outfits do not overlap.) |
| Tall wardrobe bottom drawer `wardrobe-drawer` (was empty) | `Guarda_Roupa_Gaveta` | plinth drawer (unchanged) | Interior 1.088 × 0.074 × 0.484 → enough for flat items; kept **empty** as in the old game. | No contents. |

### 6.2 Wardrobe: 11 old contents (code-created, not in GLB)

Old ids/profiles from `AUDIT-DRAWERS.md` §3.7 are kept. Proposed placement = **world glTF, closed
pose**; "interior-local" origin = cavity left-back-bottom corner `(−1.42, 0.21, 2.48)`, +X right,
+Y up, +Z toward the room (front). Sizes are the old code dimensions (W × H × D, m).

| Old/new content id | Size / profile (unchanged) | World glTF centre | Interior-local | Placement / support / fit |
| --- | --- | --- | --- | --- |
| `wardrobe-storage-box-1` | 0.30 × 0.20 × 0.30, wood container (`QT_Caixa_Roxa`/plum) | (−1.140, 0.310, 2.320) | (0.280, 0.100, 0.160) | Left bay floor y = 0.21; footprint z 2.17..2.47 (1 cm off back wall), x −1.29..−0.99 inside bay. |
| `wardrobe-storage-box-2` | 0.30 × 0.20 × 0.30, wood container (cream/pink `QT_Caixa_Rosa`) | (−1.140, 0.510, 2.320) | (0.280, 0.300, 0.160) | Stacked on box 1 (top 0.41); top 0.61 under hanging shirt (cloth bottom 0.76). |
| `wardrobe-hanging-shirt-1` | cloth .28×.62×.05 + hook; `folded-cloth` profile | (−1.140, **1.430**, 2.200) (group/hook anchor) | (0.280, 1.220, 0.280) | Left bay **added rail** (y = 1.48, z = 2.20); group origin = rail y − 0.05 (same convention as old: old rail 1.82 / group 1.77). Cloth spans y 0.76..1.38, x −1.28..−1.00; hook top ≈ 1.505 < shelf bottom 1.54. |
| `wardrobe-hanging-shirt-2` | same, hanging | (−0.700, **1.700**, 2.200) | (0.720, 1.490, 0.280) | Right bay original rail (y = 1.75, z = 2.20); cloth spans y 1.03..1.65, x −0.84..−0.56. |
| `wardrobe-hanging-shirt-3` | same, hanging | (−0.420, **1.700**, 2.200) | (1.000, 1.490, 0.280) | Right bay rail; cloth x −0.56..−0.28. Two 0.28 m-wide shirts exactly fill the 0.56 m bay (they touch at x = −0.56, no overlap). |
| `wardrobe-shoe-box` | 0.34 × 0.14 × 0.24, paper container | (−0.560, 0.280, 2.310) | (0.860, 0.070, 0.170) | Right bay floor y = 0.21 (z 2.19..2.43, x −0.73..−0.39), under the hanging shirts (bottom 1.03). |
| `wardrobe-shirt-1` | 0.24 × 0.07 × 0.18, folded cloth (plum) | (−1.290, 1.595, 2.375) | (0.130, 1.385, 0.105) | Left bay shelf top y = 1.56, back-left (z 2.285..2.465, x −1.41..−1.17). |
| `wardrobe-shirt-2` | 0.24 × 0.07 × 0.18, folded cloth (cream) | (−0.990, 1.595, 2.375) | (0.430, 1.385, 0.105) | Shelf top, back-right (x −1.11..−0.87). |
| `wardrobe-shirt-3` | 0.24 × 0.07 × 0.18, folded cloth (rose) | (−1.290, 1.595, 2.100) | (0.130, 1.385, 0.380) | Shelf top, front-left (z 2.01..2.19; 9.5 cm clear of back row). |
| `wardrobe-hat` | 0.28 × 0.11 × 0.28, soft cloth | (−1.005, 1.615, 2.100) | (0.415, 1.405, 0.380) | Shelf top, front-right; x −1.145..−0.865 (4–5 mm off divider/shelf edge), z 1.96..2.24; y 1.56..1.67. |
| `wardrobe-scarf` | 0.28 × 0.06 × 0.10, soft cloth | (−1.005, 1.700, 2.100) | (0.415, 1.490, 0.380) | Rests on top of the hat (hat top 1.67), z 2.05..2.15, y 1.67..1.73; 0.30 m headroom to wardrobe top. |

Old top-of-wardrobe boxes `wardrobe-box-plum`/`wardrobe-box-rose` correspond to the new model's
`Caixa_Roxa` (plum, 0.40 × 0.18 × 0.30) and `Caixa_Rosa` (pink, 0.36 × 0.15 × 0.30) already resting
on the wardrobe top at y = 2.09 (x centres −1.10 / −0.63, z centre 2.19). They are separate GLB
nodes, not code-built.

Fit check (`contents-fit.json`, `evidence/blender/contents/wardrobe_doors_open*.png`): all 11
proxies are inside the cavity and clear of the divider/shelf solids (contact only where items rest:
boxes on floor/shelf/stack, scarf on hat, hangers on rails). Left bay: storage boxes stacked on
floor, hanging shirt 1 on the added rail y = 1.48 (cloth top 1.38, 15 cm above box 2), folded
shirts 1–2 back row + shirt 3 front-left + hat front-right (5 mm clear of divider) + scarf on hat
on the y = 1.56 shelf. Right bay: hanging shirts 2–3 on the original rail y = 1.75 exactly fill
the 0.56 m bay width (they touch each other at x = −0.56 and the bay walls at x = −0.84/−0.28,
0 mm contact, no penetration), shoe box on floor y = 0.21. No additional shelving was required.

### 6.3 Other interactable/decor node correspondence (suggested old profile ids)

| New node(s) | Old scene id / profile to reuse | Notes |
| --- | --- | --- |
| `Celular`, `Abajur`, `Despertador` | `wde_51` (phone), bedside lamp switch/static, `bedside-clock` | Nightstand top; all moved −40 mm in Blender Y with the nightstand to stay flush with wall; `Despertador` on top. |
| `Cadeira_Escritorio` | `desk-chair` (wood) | Chair stays clear of desk/drawers (casters at max y Blender 1.8463 vs pedestal front 1.85; chair seat max 1.79). |
| `Monitor` | `desk-monitor` (metal) | Moved 0.16 m toward room to clear sill; base sits on desk, 5 mm behind keyboard. |
| `Teclado`, `Mouse` | `wde_132` (plastic, electronics bank by name Teclado), `wde_77` | Mouse restored onto desk top (z 0.77); keyboard moved 65 mm toward room. |
| `Caneca`, `Prato`, `Biscoito_1/2` | `wde_78` (ceramic mug), `wde_106` (ceramic plate) | Biscuits sit on the plate top y = 0.785 (no overlap). |
| `Caderno_1..3`, `Pasta_Verde` | `wde_131` (paper notebook) and folder | Notebook stack moved +65 mm X clear of plate; folder moved to desk front-right clear of keyboard/mouse. |
| `Luminaria_Lava`, `Planta_Vaso` | `Luminária de lava` (glass), `shelf-plant` (ceramic) | On the window sill (top y = 1.0), pulled forward clear of frame/casing; plant clear of left curtain. |
| `Livro_1..5`, `Vasinho_Cacto`, `Prateleira_Parede` | `shelf-book-1..5` (paper), `shelf-plant` (ceramic) + `room-furnishing` shelf | Books/cactus on shelf top y = 1.795; shelf flush on south wall. |
| `Quadro_Lua`, `Quadro_Gato`, `Quadro_Por_do_Sol`, `Quadro_Paisagem`, `Quadro_Paisagem_Grande`, `Mural_Cortica`, `Espelho` | `picture-1..3` style glass/wood frames, `wde_32` mirror (glass) | Wall art re-spaced on the bed wall (clear of shelf/books and each other) and flush to walls; mirror flush east wall. |
| `Cesto_Roupa`, `Caixa_Rosa`, `Caixa_Roxa` | `laundry-basket`, `wardrobe-box-rose`/`-plum` (wood containers) | On floor / on wardrobe top. |
| `Cortina_Esq`, `Cortina_Dir`, `Varao_Cortina` | `wde_34`, `wde_35` curtains + window fixture | Curtains shortened only at the bottom (hem y 1.005, above sill); rod got 2 wall brackets. |
| `Gabinete_PC` | new (desktop tower) | On floor under desk right side. |
| `Tapete`, `Capacho` | static/soft dressing | Flat on floor (0.018 / 0.015 high). |
| `Ventilador_Corpo`, `Ventilador_Pas`, `Ventilador_Lampada`, `Ventilador_Cordinha` | `ceiling-fan` (metal) + pull cord `wde_50` (plastic) | Lamp now under fan; cord moved +40 mm outward (still under housing rim). |
| `Porta`, `Porta_Batente` | entrance door (old `wde_187`/`wde_36` equivalent is on the north wall here, not south) | `Porta` hinge at `(1.155, 1.05, −2.47)`; `Porta_Batente` is now room-side casing only. |

### 6.4 Sound contract notes for step 2

- No name-based sound lookup can survive this swap: every old `wde_*` id is gone. Step 2 must build
  a new `scene.json`/exporter mapping where each static collider carries an **explicit profileId**
  with the target `PhysicsBody.material` class (table column "Sound class"; floor = `wood` — do not
  keep the old `room-structure` tile heuristic for the wooden floor — walls/ceiling = `tile`,
  furniture/skirting/door/window frame = `wood`, window/mirror/glass/lamp tube = `glass`, brass
  handles/hardware = `metal`, upholstery/curtains/bedding/cloth props = `cloth`, ceramic props =
  `ceramic`, paper props = `paper`, plastic electronics = `plastic`).
- Keep drawer joint ids containing drawer/wardrobe keywords or keep the `drawer:true` slider flag
  so `mechanism.drawer-open/close` + `continuous.slider` banks still fire; wardrobe door ids
  `Guarda_Roupa_Porta_Esq/Dir` do **not** match `/wardrobe|arm[aá]rio|closet/` (Portuguese
  "Guarda_Roupa" is not in the regex) — either use hinge ids with `wardrobe`/`armario` in step 2
  or update `sample-library.mjs` regex. Slider vs hinge kind still selects the right families.
- Old grip-zone tables (`bedroom-grips.mjs`) are keyed by old ids; new contents placed with the
  old ids in §6.1/§6.2 can reuse them if shapes match (stamp, teeth, balls, frog, pull handles
  need new pull definitions at the new drawer origins).

## 7. Window, sill and suggested bird landing (glTF Y-up)

- Window glass `Janela_Vidro`: x `[−1.70, −0.30]`, y `[1.00, 2.20]`, z `[−2.555, −2.545]`
  (plane z = −2.55, normal into room +Z). Centre `(−1.00, 1.60, −2.55)`.
- Frame `Janela_Moldura`: casing x `[−1.78, −0.22]`, y `[1.00, 2.275]`, z `[−2.50, −2.44]`;
  mullions at x = −1.0 (vertical) and y = 1.75 (horizontal); liner inside wall opening reaches
  z = −2.60. Wall opening x `[−1.70, −0.30]`, y `[1.00, 2.20]`.
- Curtains hang at z `[−2.415, −2.333]`, hem y = 1.005, top y = 2.31: left `Cortina_Esq`
  x `[−1.95, −1.55]`, right `Cortina_Dir` x `[−0.45, −0.05]`. Clear visible glazing between
  curtain edges: x `[−1.55, −0.45]`, y `[1.055, 2.20]`.
- Sill `Peitoril`: x `[−1.95, −0.05]`, y `[0.95, 1.00]` (top surface **y = 1.00**),
  z `[−2.50, −2.25]` (0.25 m deep). Frame bottom rail occupies z `[−2.50, −2.44]` on top from
  y = 1.0.
- Sill occupants: `Luminaria_Lava` footprint x `[−1.329, −1.231]`, z `[−2.434, −2.336]`;
  `Planta_Vaso` footprint x `[−1.528, −1.372]`, z `[−2.428, −2.272]`.
- **Clear landing strip on sill top**: x `[−1.22, −0.46]`, z `[−2.43, −2.26]`, y = 1.00
  (0.76 m × 0.17 m, clear of frame rail, lamp, plant and both curtains). Recommended bird perch
  point: **`(−0.84, 1.00, −2.33)`**; safe fly-in approach along window centre
  `(−1.00, 1.60, −2.55)` → perch from outside (−Z).

## 8. Suggested player spawn and room navigation

- **Spawn (floor)**: glTF `(−0.15, 0.0, 0.80)` (Blender `(−0.15, −0.80, 0)`). Eye height 1.53 m
  (matches old desktop `data.start[1]`) / 1.60 m in VR.
- **Facing**: toward the bed centre, forward vector ≈ `(0.894, −0.08, 0.447)` (south-east; bed
  upright in view, window/desk behind-left — if the cinematic expects a window-facing start, use
  forward `(−0.25, −0.08, −0.97)` at the same point). For three.js/A-Frame camera convention
  (local forward −Z): yaw = atan2(−fx, −fz) = **−116.6°** (243.4°), pitch ≈ **−4.6°** (slight
  downward look); or pass the forward vector to `locateDesktop`.
- **Clearance**: nearest obstacle is the bed side x = 0.555 → **0.705 m** clearance; wardrobe
  corner (−0.22, 1.88) 1.08 m; basket (−1.59, 1.26) 1.50 m; chair (−0.44, −1.23) 2.05 m; walls
  x = ±2.25 (2.10 m), z = ±2.50 (1.70 m). Rug (`Tapete`) is flat (0.018 m) under foot edge.
- Floor collider (for step 2): flat walkable rectangle x `[−2.25, 2.25]`, z `[−2.50, 2.50]`, y = 0.
  NOTE: the old corridor door / corridor at south x ≈ −1.55 does **not** exist in this model; the
  only door is `Porta` on the north wall (x 1.155..2.045). Old teleport rectangle/`corridorContains`
  logic must be replaced for this room.

## 9. Lighting (kept in blend, not exported in GLB)

| Light | Type | Location blend (x,y,z) / glTF | Rotation (blend) / direction (glTF) | Energy | Colour | Other |
| --- | --- | --- | --- | ---: | --- | --- |
| `Sol_Manha` | SUN | (−1.0, 4.0, 4.0) / `(−1.0, 4.0, −4.0)` | Euler `(−0.9599, 0, −0.2618)` rad; shines along glTF `(−0.212, −0.574, +0.791)` (into room through window, downward) | 5.5 | `(1.0, 0.88, 0.72)` warm morning | angle 2°, shadows on |
| `Luz_Ceu_Janela` | AREA (rectangle) | (−1.0, 2.45, 1.6) / `(−1.0, 1.6, −2.45)` | Euler `(−1.5708, 0, 0)`; shines along glTF `(0, 0, +1)` into room | 450 W | `(0.85, 0.92, 1.0)` cool sky fill | size 1.40 × 1.20 m, shadows on |

- World background: linear colour `(0.4793, 0.6038, 0.7454)`, strength **0.70** (soft morning
  ambient). Cameras `Camera_Acordar` (1.1, −1.95, 0.95; lens 18) and `Camera_Visao_Geral`
  (1.95, −2.25, 2.15; lens 16) remain in the blend; excluded from GLB.
- Morning mood preserved untouched from the source file; all evidence renders use these lights.

## 10. Fixes made to `quarto_v1.blend` (working copy only)

**Misplaced / floating / intersecting objects**
1. `Ventilador_Lampada` was at the origin (0, 0, 0.072) on the floor; moved under the fan body to
   (0.25, −0.10, 2.30) Blender (hangs y 2.156..2.30 glTF, top touches motor housing y = 2.30).
2. `Ventilador_Cordinha` pull cord ran through the new lamp bowl; shifted +0.04 m X (now at x 0.36
   Blender, 2 mm clear of bowl, top still under housing rim).
3. `Mouse` mesh data had an inverted pre-offset so it landed at world origin; restored to desk
   top centre (−0.58, 2.12, 0.78575) Blender → glTF (−0.58, 0.7857, −2.12), bottom y = 0.77.
4. `Notebook` floated 18.5 mm above the dresser top; lowered to rest at y = 0.8545.
5. `Biscoito_2` floated 8 mm above the plate and overlapped `Biscoito_1`; moved to (−1.59, 2.005)
   Blender, bottom y = 0.785 on the plate, 8 mm clear of the other biscuit.
6. `Planta_Vaso` intersected the left curtain and window frame rail; moved (+0.10, −0.05) Blender
   to (−1.45, 2.35); `Luminaria_Lava` moved −0.015 Y; both still on sill top y = 1.0, clear of
   frame (z ≥ −2.44) and curtains.
7. Window sill (0.25 m deep) cut through monitor/keyboard/plant/curtains/lamp: monitor moved −0.16
   Y, keyboard −0.065 Y (keyboard now y 1.985..2.125 Blender), monitor base y 2.13..2.29 onto desk
   top; curtain hems raised from z 0.86 to **1.005** (above sill top 1.0, top stays on rod rings).
8. `Pasta_Verde` overlapped keyboard/notebooks: moved to desk front-right (Blender centre
   (−0.52, 1.95, 0.78)); `Caderno_1..3` stack moved +0.065 X clear of `Prato`.
9. Bed assembly moved +0.01 m Y Blender in front of the south skirting; mattress `Colchao` resized
   from 1.01×1.96×0.20 to **1.00×1.905×0.20** (x 0.65..1.65, y −2.37..−0.465, z 0.35..0.55) to fit
   between the side rails/headboard cushion/footboard; `Edredom` z 0.55..0.60, `Manta_Rosa`
   0.60..0.66, both pillows bottom 0.55 on the mattress (all rests exact to 0 mm).
10. `Criado_Mudo` (plus drawer, lamp `Abajur`, `Celular`, `Despertador`) moved −0.04 m Y Blender so
    the top slab touches the south wall and legs meet the skirting instead of leaving a 4 cm gap.
11. `Comoda` (+ `Notebook`) moved −0.02 m Y Blender to stand in front of the north skirting; top
    slab trimmed back to y 2.48 Blender (original slab at 2.51 was 10 mm into the wall).
12. Wall-mounted pieces made flush/clear of walls: `Quadro_Lua` (+0.125 x, y flush), `Quadro_Gato`
    (+0.06 x, y +0.005), `Quadro_Por_do_Sol` (+0.05 x, y flush) — also re-spaced to clear the shelf
    and each other; `Quadro_Paisagem` −0.005 x; `Quadro_Paisagem_Grande` +0.005 x; `Mural_Cortica`
    +0.0035 x; `Espelho` +0.0035 x (all now touch walls, 0 mm gap).
13. `Guarda_Roupa` wall trims: top slab/cap trimmed to wall (were 10–20 mm into south wall); plinth
    extended to wall; **shelf bug fixed**: shelf was 1.14 m wide centred x = −1.15, sticking 27 cm
    out of the left side panel and cutting through the divider; now 0.558 m wide x `[−1.419,
    −0.861]` inside the left bay; added short left-bay hanging rail at y = 1.48 (part of same
    mesh, `QT_Latao`) so 3 hanging shirts fit; 11 content placements in §6.2.
14. Wardrobe door handles were swapped across leaves and floating 5.5 mm in front of the doors;
    moved each handle onto its own leaf's inner edge, seated on the door face, and shortened the
    decorative strip so it stops at the handle. **Door dark line at handle height**: the thin
    horizontal line across both leaves is the user's authored `QT_Verde_Escuro` decorative strip
    (present in `quarto_v1.blend` on both leaves: 12 mm tall, 8 mm deep, 490 mm wide, at Blender
    z 1.194–1.206, front face 7.5 mm proud of the leaf) — kept intentionally, not a gap,
    z-fighting or inverted face; it appears identically in the GLB comparison renders.
15. Window frame rebuilt as front casing (glTF z `[−2.50, −2.44]`, x `[−1.78, −0.22]`,
    y `[1.00, 2.275]`) + 15 mm rebate liner inside the wall opening (glTF z `[−2.60, −2.50]`,
    x `[−1.70, −0.30]`, y `[1.00, 2.20]`) + mullions (glTF z `[−2.59, −2.49]`): removes 75 mm
    embed into the wall around the opening and 15/50 mm dips into the sill. Sill butt to wall
    (was 5 cm inside).
16. Entrance casing `Porta_Batente` reduced to the visible room-side casing (no 80 mm embed into
    wall header/jambs). Skirting boards trimmed to butt against casings/adjacent skirting and
    south skirting split around the wardrobe plinth (was cutting through it); baseboards now meet
    floor/walls/furniture cleanly.
17. Curtain rod got two small wall brackets (part of `Varao_Cortina` mesh, `QT_Preto`) since the
    rod floated ~10 cm off the wall.
18. Carcass cavities carved with 4 mm clearance: `Criado_Mudo` 1 slot, `Comoda` 2 slots,
    `Escrivaninha` pedestal 3 slots, `Guarda_Roupa` plinth 1 slot. All 7 drawers are hollow
    open-top boxes (front, bottom, 2 sides, back — verified and measured in §5; none was a solid
    block) and now sit fully inside their carcass, closing onto its front face, and slide out by
    full tray depth without hitting anything (BVH check 0 hits).

**Mesh hygiene / performance**
19. Applied modifiers (bevels), baked all world transforms into mesh data; removed doubles (1e-5)
    and recalculated face normals outward on every mesh (curtains excluded — single-sided sheets,
    double-sided material).
20. Lossless-looking decimation only on hidden-detail heavy meshes: `Varao_Cortina` 11,644 →
    3,492 tris (12 tiny rings/finials; +24 tris for new brackets = 3,516), `Teclado` 9,212 →
    3,224 tris (48 keycaps), `Planta_Vaso` 7,860 → 3,930 tris (7 leaf blobs); visually checked in
    renders (no visible change at room/close-up distances).
21. Set single-sided backface culling on opaque materials (double-sided kept for glass, curtains,
    sky); recorded mean material colours; scene render defaults set to Eevee 960×720.

**Known intentional contacts / matings** (flagged by the raw triangle-contact report, not
penetration): drawer front panels touching carcass faces; resting objects on supports (floor, desk,
plate, shelf, dresser top, sill, bed, wardrobe top); wall art/mirror/shelf flush on walls; glass
pane embedded in frame lips/mullions; fan blades' hub inside motor housing and lamp/cord touching
housing; wardrobe doors overlay the side-panel front edge by 0.5 mm; board/box joinery of the
source model inside walls/floor (wall-to-wall, skirting-to-wall, door casing face contact).

## 11. Performance / triangle counts & texture budget

- **Exported GLB (`bedroom.glb`)**: 85 meshes, **84,660 triangles**, 71,230 vertices (UV seams
  split some vertices; 160 primitives because multi-material objects keep their material slots),
  65 materials, **34 embedded JPEG textures**, **3,453,436 bytes** (3.29 MiB) uncompressed.
  `Exterior_Ceu` (12 tris) excluded, so blend total = 84,672 tris.
- **Texture memory (uncompressed RGBA)**: **19,136,512 bytes = 18.25 MiB** — under the 48 MB Quest
  target. Breakdown: 1 × 1024² (`QT_Piso`, 4 MiB), 8 × 512² (`QT_Parede_Lilas`, `QT_Teto`,
  `QT_Madeira`, `QT_Madeira_Clara`, `QT_Madeira_Escura`, `QT_Verde_Pintado`, `QT_Porta_Painel`,
  `QT_Cortica`, 8 MiB), 25 × 256² (6.25 MiB). Embedded JPEG payload is 532,833 bytes.
- **Current bedroom GLB (`public/assets/bedroom/scene.glb.gz`)**: 729 nodes, 396 meshes, 199
  materials, 8 textures (embedded JPEG), **1,081,770 triangles** (includes bedroom + street +
  city/sky exterior). New bedroom is **7.8%** of that total (≈ 12.8× fewer triangles) and far
  below the old bedroom's budget; only 3 objects needed decimation (saved ≈ 18,070 tris vs source
  102,348 tris before edits; final 84,672 including added booleans/brackets).
- Per-object triangle counts are in the §4 table (also `mapping-data.json`). Heaviest exported
  nodes: `Cadeira_Escritorio` 7,564, `Cama` 5,080, `Quadro_Gato` 4,624, `Planta_Vaso` 3,930,
  `Varao_Cortina` 3,516, `Cortina_Dir`/`Cortina_Esq` 3,440 each, `Despertador` 3,356,
  `Teclado` 3,224.

## 12. Export notes / integration hazards for step 2

- **Staging only**: GLB is at `assets/source/scenarios/bedroom.glb`; `public/assets/bedroom/`
  (`scene.glb.gz`, `scene.json`, `wardrobe_2door.glb`) was **not** touched. Step 2 replaces those
  in place (plus its metadata/exporter changes).
- **Format**: glTF 2.0 binary, +Y up, meters, 85 direct scene children (one node per object,
  names exact, identity rotation/scale, translation = origin from §4), 34 embedded JPEG base-colour
  textures (sampler linear/repeat, TEXCOORD_0 on every primitive), no cameras, no lights, no
  animations, no Draco/meshopt/quantization. The project's lossless `EXT_meshopt_compression` pass
  (`scripts/optimize-assets.mjs`, `MeshoptDecoder` installed in `main.js:15,144`) can still run at
  integration to shrink geometry; note `optimize-assets.mjs audit` counts JPEG textures as
  "lossy upstream" (existing `scene.glb.gz` is in the same situation with its 8 JPEGs) — textures
  are baked base-colour JPEGs with no PNG/KTX2/WebP extension requirement.
- **Exterior sky**: `Exterior_Ceu` is a source sky slab at y ≈ 6.5 above the ceiling; it cannot
  serve as the view outside the window and the game already renders its own sky/street/city
  (`src/bedroom-scenery.js`, `window.sky`/clouds/mountains/birds). It is excluded from the GLB and
  kept only in the blend.
- **Old-code hazards** (must be updated in step 2, not done here): all old `wde_*` node ids are
  gone; `createWardrobe`'s hiding logic (names `room_carcass`, `room_clay_2`, `room_mustard_1`,
  `room_sage_1`, `Portas do armário`, old wardrobe volume x 0.90–2.25, z −2.25..−1.55 Blender, and
  `wardrobe_2door.glb`) must not run over this model — the new wardrobe is `Guarda_Roupa` +
  `Guarda_Roupa_Porta_Esq/Dir` + `Guarda_Roupa_Gaveta`; old `Interior do armário` group lookup
  needs a replacement (e.g. an empty/group at the interior or membership by bounds);
  `styleBedroom`'s `room_*` regexes and texture-source lookups do not match these baked-texture /
  flat-factor materials; `upgradeBedroom.trimExport` old lamp/stand regex/boxes and `extractFurniture` chair/
  monitor extraction must be replaced (chair/monitor are already separate nodes here:
  `Cadeira_Escritorio`, `Monitor`); old `scene.json` `drawers/pulls/props/soft/garments/door/
  window/colliders` need to be regenerated from this model; the old corridor and its south door
  do not exist in this room (new entrance door `Porta` is on the north wall next to the window);
  room interior is 4.50 × 2.70 × 5.00 m vs old 4.45 × 2.84 × 5.55 m.
- **Walls / shell colliders**: floor is wooden (`QT_Piso`, wood) — give colliders explicit wood
  profile (old heuristic would call it tile); walls/ceiling tile; furniture wood; window glass
  glass; brass handles metal. Full per-object class list in §4.

## 13. Evidence (docs/pietra-bedroom/evidence/blender/)

- **Blend evidence** — full room at eye height 1.6 m (`room_corner_SE/SW/NW/NE.png`), plan
  (`room_top_down.png`, orthographic; ceiling/fan/sky slab hidden for the plan only), and each
  openable closed/open (`openable_<Node>_closed.png` / `_open.png` for `Criado_Mudo_Gaveta`,
  `Comoda_Gaveta_1/2`, `Escrivaninha_Gaveta_1/2/3`, `Guarda_Roupa_Gaveta`,
  `Guarda_Roupa_Porta_Esq/Dir`, 18 images): 23 PNGs, Eevee 960×720.
- **GLB comparisons** (`compare/`, 23 PNG side-by-side, left = blend, right = GLB imported into an
  empty Blender scene with the same world, lights, camera and Eevee settings incl. screen-space
  raytracing for the mirror): same 23 views, plus `compare-metrics.json` (mean absolute RGB
  difference 0–255). Mean abs diff: corners 3.5–4.7, top-down 3.8, openables 3.1–7.4 (highest is
  `Criado_Mudo_Gaveta` 7.4 at its closer camera; all others ≤ 5.8). All 23 pairs were inspected:
  wood-grain floor/planks, lilac wall & ceiling noise, painted teal wood, rug centre/border/fringe,
  bedding, curtains, picture art (mountains/moon/cat/sunset), corkboard, mirror reflection and
  handles match the blend; only expected tiny differences (bump/normal maps not exported, JPEG
  compression, slight lighting/brightness nuance).
- **Content-fit proxy renders** (`contents/`, 9 PNG): `drawer_<Node>_open.png` for all 7 drawers
  with true-size proxy boxes/spheres at the proposed local placements (sock, 20 balls in
  `Escrivaninha_Gaveta_1`, teeth in `_2`, stamp in `_3`, frog in `Comoda_Gaveta_1`, 3 outfits in
  `Comoda_Gaveta_2`, empty plinth drawer) + `wardrobe_doors_open.png` and
  `wardrobe_doors_open_angle.png` with both doors ±95° and all 11 wardrobe proxies. Numeric
  assertions/clearances: `contents-fit.json` (all drawers: no wall/bottom intersection, min top
  clearance 56.5 mm; all 11 wardrobe items inside cavity, contact-only overlaps).
- `mapping-data.json`: machine-readable dump of the §4 table, lights, cameras, totals, PLUS
  `glb` (size/triangles/texture memory/JPEG sizes), `drawer_mapping` (old→new vertical-order
  mapping with placements & clearances) and `content_fit`.
- All blend evidence images were inspected: colours/procedural look preserved, fan lamp under
  fan, mouse on desk, hollow drawers with clean cavities, correct handles, no visible
  clipping/floating. The dark horizontal line at handle height on both wardrobe doors is the
  authored `QT_Verde_Escuro` strip (§10 item 14), visible identically in blend and GLB.
