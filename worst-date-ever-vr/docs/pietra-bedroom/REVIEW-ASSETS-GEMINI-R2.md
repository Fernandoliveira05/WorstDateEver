# Pietra Bedroom 3D Asset Review — Round 2 (Gemini)

**Scope:** Re-review of Round-2 re-rendered studio (6 angles) and `in_room.png` evidence under `docs/pietra-bedroom/evidence/assets/` for all 18 targeted assets, `wardrobe-interior/` (4 views + contact sheet), and `before_after/` (before/after/pair corners + top-down + contact sheet), compared against [REVIEW-ASSETS-GEMINI.md](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/pietra-bedroom/REVIEW-ASSETS-GEMINI.md) and [ASSETS.md](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/pietra-bedroom/ASSETS.md).
**Target:** Stylized-realistic VR game (Meta Quest / A-Frame / WebXR) viewed at **0.3–2.0 m**.
**Technical checks observed:**
- [z-fight-report.json](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/pietra-bedroom/evidence/assets/reports/z-fight-report.json): `0` same-facing coplanar overlaps / `0` opposite-facing contacts across `166` primitives (`62,095` candidate pairs).
- [verify-glb-report.json](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/pietra-bedroom/evidence/assets/reports/verify-glb-report.json): `98,262` room tris, `85` nodes, `65` materials, `31` MiB textures, `errors: []`.
- [props-validation.json](/home/archvarius/Desktop/projects/Faculdade/WorstDateEver/worst-date-ever-vr/docs/pietra-bedroom/evidence/assets/reports/props-validation.json): `21,666` prop tris across `11` props (`max 2,508`), `10.5` MiB textures (`41.5` MiB / `119,928` tris combined), `errors: []`.
- *Note:* `espelho` straight-on grey SSR fallback is out of scope (runtime planar reflection handled separately) and skipped per instructions.

---

## 1. Summary Table

| Asset | Previous Verdict | New Verdict | Remaining Defect |
| --- | --- | --- | --- |
| `wardrobe-scarf` | **FAIL** | **PASS** | None blocking (minor P3: fringe cords slightly short/clustered in `three_quarter_studio.png`) |
| `wardrobe-hanging-shirt-1` | **FAIL** | **FAIL** | Still reads as inflated long lab coat (`0.296 × 0.528 m` torso, fused tube sleeves, convex torso); wooden hanger bar still pokes out both shoulder notches (`front_studio.png`, `top_studio.png`, `in_room.png`) |
| `wardrobe-hanging-shirt-2` | **FAIL** | **FAIL** | Same as `wardrobe-hanging-shirt-1`: coat proportions, fused puffy sleeves, faceted shoulder arch (`in_room.png`), and wooden hanger tips clipping shoulders |
| `wardrobe-hanging-shirt-3` | **FAIL** | **FAIL** | Same as `wardrobe-hanging-shirt-1`: coat proportions, fused puffy sleeves, faceted shoulder arch, and wooden hanger tips clipping shoulders |
| `edredom` | **FAIL** | **PASS** | None blocking (minor P3: tiny pinched flaps at foot corners in `front_studio.png`/`three_quarter_studio.png`; top cuff slightly inset from duvet side edges in `top_studio.png`) |
| `cadeira_escritorio` | **NEEDS WORK** | **NEEDS WORK** | Armrests remain visibly uneven (~3–4 cm Z-height offset in `front_studio.png`, `back_studio.png`, `left_studio.png`, `right_studio.png`, and room corners); faint seat bottom-corner pinches & rear backrest-post bracket absent |
| `wardrobe-storage-box-1` | **NEEDS WORK** | **NEEDS WORK** | Vertical leather straps drop straight down past the inward-tapered upper wall, leaving a ~4–5 mm side air gap visible in `left_studio.png` / `right_studio.png` (+ ~2 mm corner gap at lid bend) |
| `wardrobe-storage-box-2` | **NEEDS WORK** | **NEEDS WORK** | Same as `wardrobe-storage-box-1`: side air gap between vertical straps and tapered upper wall (`left_studio.png`, `right_studio.png`) |
| `manta_rosa` | **NEEDS WORK** | **PASS** | None blocking (minor P3: yarn tassel cords are slightly thin/bristle-like in `left_studio.png` / `in_room.png`) |
| `travesseiro_branco` | **NEEDS WORK** | **PASS** | None blocking (minor P3: faint bevel step just above piping cord in `front_studio.png` / `left_studio.png`) |
| `travesseiro_verde` | **NEEDS WORK** | **PASS** | None blocking (minor P3: faint bevel step above piping & slight polygonal piping ring at corners in `top_studio.png`) |
| `cortina_esq` | **NEEDS WORK** | **PASS** | None blocking (minor P3: leftmost brass clip overhangs outer curtain corner in `front_studio.png`; mild weave shimmer under window light) |
| `cortina_dir` | **NEEDS WORK** | **PASS** | None blocking (minor P3: rightmost brass clip overhangs outer curtain corner in `front_studio.png`; mild weave shimmer under window light) |
| `wardrobe-hat` | **NEEDS WORK** | **PASS** | None |
| `wardrobe-shoe-box` | **NEEDS WORK** | **PASS** | None blocking (minor P3: cardboard normal map looks slightly lumpy under grazing light in `back_studio.png`/`left_studio.png`; tape strip still ~3 mm thick/glossy) |
| `wardrobe-shirt-1` | **NEEDS WORK** | **PASS** | None blocking (minor P3: rear collar band sits on middle layer with ~3–4 mm gap before collar leaves in `left_studio.png`/`top_studio.png`) |
| `wardrobe-shirt-2` | **NEEDS WORK** | **PASS** | None blocking (same minor P3 rear collar band gap; now cleanly visible front-left on shelf in `in_room.png`) |
| `wardrobe-shirt-3` | **NEEDS WORK** | **PASS** | None blocking (same minor P3 rear collar band gap) |
| `wardrobe-interior/` | **NEEDS WORK** | **NEEDS WORK** | Shelf layout is clean, but all 3 hanging shirts still read as long coats with shoulder hanger clipping (`wardrobe_open_front.png`, `wardrobe_open_shelf.png`) |
| `before_after/` | **NEEDS WORK** | **NEEDS WORK** | Room bed fabrics, curtains, art, and rug look great, but `cadeira_escritorio` uneven armrest heights are visible in `after_room_corner_NW.png` / `after_room_corner_NE.png` |

---

## 2. Orchestrator Specific Check: Hanging Shirts (`wardrobe-hanging-shirt-1/2/3`)

**Question:** *Do the hanging shirts now read as real button-up shirts on hangers, or still as puffy/inflated long coats (sleeves fused to the body, overly rounded silhouette, too long relative to width)?*

**Answer:** **No — they still read as inflated long lab coats / overcoats.** While Round 2 fixed the broken `top_studio.png` shard geometry, seated the collar around an open neck, hollowed the bottom hem, and placed all 5 buttons inside the placket, the core silhouette and hanger fit defects remain:

1. **Still far too long relative to width:** Current bounding box is `0.296 × 0.6372 × 0.0561 m` (`0.528 m` torso height vs `~0.21 m` torso-only width = **~2.5:1**, and `0.528 / 0.296` = **1.78:1** overall shirt height-to-width). A button-up shirt on a hanger should read closer to **1.25–1.42:1** height-to-overall-width.
2. **Sleeves are fused flat against the torso and look like puffy tubes:** In `front_studio.png`, `back_studio.png`, `three_quarter_studio.png`, and `top_studio.png`, the cylindrical sleeves (`~5 cm` deep) start below an abrupt stepped notch at the outer shoulder and press flush against the torso sides from armpit to wrist with zero air gap.
3. **Overly rounded/pillowy torso & steep faceted shoulder dome:** In `top_studio.png`, the chest/back form a plump `5.6 cm`-deep convex lens rather than draped shirt fabric; in `front_studio.png` and `in_room.png`, the shoulder slopes steeply at ~45° in visible 4-segment polygon steps (`in_room.png`), and outer sleeve tips show 5-sided faceting (`top_studio.png`).
4. **Wooden hanger still clips out of both shoulders:** Two tan wooden hanger tips clearly poke through the fabric at the left and right shoulder-to-sleeve notches in `front_studio.png`, `three_quarter_studio.png`, `top_studio.png`, `in_room.png`, and `wardrobe_open_shelf.png`.

**Concrete numbers & geometry directions:**
- **Shorten torso & tune proportions:** Shorten torso height from `0.528 m` down to **`0.39–0.42 m`** (collar base to hem), giving a **`1.30–1.42:1`** shirt height-to-width ratio against the `0.296 m` width (or widen overall span to `0.33–0.35 m` with `0.42–0.44 m` length, adjusting left-bay rod X spacing slightly so shirts 2 and 3 don't touch). Add a subtle curved shirt-tail hem rising `2–3 cm` at the side seams.
- **Separate sleeves from the body:** Angle each sleeve outward by **`4–6°`** from the shoulder cap so there is a clear **`1.5–2.5 cm` air gap** between the lower sleeve/cuff and the torso hem. Flatten sleeve Z-depth to **`2.5–3.2 cm`**, taper slightly toward a defined wrist cuff band, and blend the sleeve cap continuously into the shoulder seam without a step notch.
- **Flatten front/back panels & fix shoulder slope:** Flatten the front chest and back panels below the hanger line to **`2.5–3.5 cm` total Z-depth** (down from `5.6 cm`) with 2–3 gentle vertical gravity folds. Replace the steep ~45° domed shoulder curve with a straighter tailored hanger slope of **`18–22°`** from collar to shoulder point, and increase arc subdivision on the shoulder slope and outer sleeve caps to eliminate polygonal stepping.
- **Eliminate hanger shoulder clipping:** Shorten the wooden hanger bar width by **`2.5–3.0 cm` total** (`1.2–1.5 cm` per side) and seat it `0.8–1.0 cm` lower inside the shoulder seam so zero wood penetrates the outer cloth mesh.

---

## 3. Per-Asset Defect Comparison (Fixed / Not Fixed / New)

### `wardrobe-scarf` — **PASS** (was FAIL)
- **FIXED:** Top-fold gaping rectangular hole (`top_studio.png`, `three_quarter_studio.png`, `in_room.png`); spiky triangular fringe needles replaced with 6 soft tapered yarn cords per end; moved off `wardrobe-hat` onto front shelf strip clear of divider walls and `wardrobe-shirt-2`.
- **NOT FIXED / NEW:** Minor P3 — fringe cords in `three_quarter_studio.png` are slightly short/clustered.

### `wardrobe-hanging-shirt-1`, `wardrobe-hanging-shirt-2`, `wardrobe-hanging-shirt-3` — **FAIL** (was FAIL)
- **FIXED:** Broken shoulder/collar shards in `top_studio.png`; detached floating collar & hook-through-collar clipping; closed 5 cm slab bottom replaced with hollow curved hem; 5th button now seated inside placket.
- **NOT FIXED:** Coat-like proportions (`0.528 m` torso height), sleeves fused flush to body as puffy tubes, overly rounded chest/back cross-section, steep faceted shoulder dome, and wooden hanger bar still poking out of both shoulder notches (`front_studio.png`, `top_studio.png`, `in_room.png`).
- **NEW:** Visible polygon stepping along the sloped shoulder arch (`in_room.png`) and 5-sided outer sleeve tips (`top_studio.png`).

### `edredom` — **PASS** (was FAIL)
- **FIXED:** Real `0.042 m` volumetric loft with rounded bevelled hems, cloth-simulated organic diagonal folds, natural side and foot draping (`in_room.png`), and turned-back wavy cuff near pillows.
- **NEW (minor P3):** Small pinched corner flaps/ears at the two foot corners (`front_studio.png`, `three_quarter_studio.png`, `manta_rosa/in_room.png`); top cuff is narrower than duvet body by ~3–4 cm per side (`top_studio.png`, `back_studio.png`).

### `cadeira_escritorio` — **NEEDS WORK** (was NEEDS WORK)
- **FIXED:** Under-seat purple L-brackets now connect both vertical armrest posts beneath the seat cushion (`front_studio.png`, `three_quarter_studio.png`, `in_room.png`), removing the lateral floating air gaps.
- **NOT FIXED:** **Armrest heights are still asymmetric by ~3–4 cm** — clearly visible in `front_studio.png`, `back_studio.png`, `left_studio.png` / `right_studio.png` (both horizontal pads appear stacked with a vertical air gap between them), and in room views (`after_room_corner_NW.png`, `after_room_corner_NE.png`). Minor bottom-corner seat cushion pinch notches (`back_studio.png`, `left_studio.png`), slightly faceted backrest top corners (`front_studio.png`), and missing rear spine mounting bracket (`back_studio.png`) also persist.

### `wardrobe-storage-box-1` & `wardrobe-storage-box-2` — **NEEDS WORK** (was NEEDS WORK)
- **FIXED:** Continuous leather strap now bridges across the stepped lid (`three_quarter_studio.png`); crisp flat-shaded wood bevels replace pillowy wood shading (`back_studio.png`); printed lines added to cream label plates.
- **NOT FIXED:** Vertical lower strap segments still drop straight vertically past the inward-tapered upper walls, leaving a visible **~4–5 mm side air gap** where background daylight shows between strap and box wall (`left_studio.png`, `right_studio.png`), plus a small ~2 mm gap at the upper lid-rim strap bend.

### `manta_rosa` — **PASS** (was NEEDS WORK)
- **FIXED:** Cloth-sim drape conforms cleanly onto `edredom` with soft folds and zero floating corners (`in_room.png`); jagged triangular spikes replaced with 14 rounded tapered yarn cords per side (`left_studio.png`, `right_studio.png`).
- **NEW (minor P3):** Yarn fringe cords are quite thin, reading slightly bristle-like in `left_studio.png` / `in_room.png`.

### `travesseiro_branco` & `travesseiro_verde` — **PASS** (was NEEDS WORK)
- **FIXED:** Bar-of-soap octagonal facets replaced with smooth superellipse pillow shells, continuous perimeter piping, and subtle loft/center dimple; horizontal UV/normal banding on `travesseiro_verde` is completely resolved.
- **NEW (minor P3):** Faint horizontal bevel ridge just above piping (`front_studio.png`, `left_studio.png`) and slight polygonal chord stepping on corner piping (`top_studio.png`).

### `cortina_esq` & `cortina_dir` — **PASS** (was NEEDS WORK)
- **FIXED:** Closed `5.2 mm` thick draped shells with `7 mm` heading, varied non-cloned multi-harmonic folds, slight bottom flare, gathered top pleats, and brass clip loops engaging `Varao_Cortina` (`in_room.png`); specular weave grain reduced.
- **NEW (minor P3):** Outer corner brass clip overhangs the outer top corner of each panel slightly in `front_studio.png`; mild weave shimmer remains under direct window light (`in_room.png`).

### `wardrobe-hat` — **PASS** (was NEEDS WORK)
- **FIXED:** Smooth shading with 48 radial segments eliminates faceting on ribbon, crown, and brim; softly rounded/dented fedora crown; placed cleanly on shelf behind `wardrobe-shirt-2` with no scarf on top.

### `wardrobe-shoe-box` — **PASS** (was NEEDS WORK)
- **FIXED:** Smooth kraft cardboard texture and stretch-free UVs replace diagonal rattan stripes (`front_studio.png`, `top_studio.png`); real semicircular recessed finger notch replaces protruding disc; packing tape wraps down lid skirt; flush label with printed lines.
- **NEW (minor P3):** Cardboard normal map looks slightly lumpy/crumpled under grazing light (`back_studio.png`, `left_studio.png`, `right_studio.png`); tape strip remains ~3 mm thick and glossy (`in_room.png`).

### `wardrobe-shirt-1`, `wardrobe-shirt-2`, `wardrobe-shirt-3` — **PASS** (was NEEDS WORK)
- **FIXED:** Rear collar clipping tabs removed (`back_studio.png`); octagonal buttons replaced with smooth 16-sided domed buttons (`top_studio.png`); `wardrobe-shirt-2` (cream) is now clearly visible on the front-left shelf (`in_room.png`).
- **NOT FIXED (minor P3):** Rear collar band still sits on the middle fold layer behind the top fold layer, separated from the collar leaves by a ~3–4 mm gap (`left_studio.png`, `right_studio.png`, `top_studio.png`).

### `wardrobe-interior/` — **NEEDS WORK** (was NEEDS WORK)
- **FIXED:** Shelf arrangement (`wardrobe_open_shelf.png`) is clean, unoccluded, and free of divider clipping.
- **NOT FIXED:** Left and right hanging bays (`wardrobe_open_front.png`, `wardrobe_open_left.png`, `wardrobe_open_right.png`) still display coat-proportioned hanging shirts with shoulder hanger clipping.

### `before_after/` — **NEEDS WORK** (was NEEDS WORK)
- **FIXED:** Bed fabrics (`Edredom`/`Manta_Rosa`), pillows, curtains, wall art, rug, and zero z-fighting substantially elevate all 4 corner views (`pair_room_corner_{NE,NW,SE,SW}.png`, `pair_room_top_down.png`).
- **NOT FIXED:** `cadeira_escritorio` uneven armrest heights remain visible in `after_room_corner_NW.png` and `after_room_corner_NE.png`.

---

## 4. Remaining Fix List

### P1 — Must-Fix
1. **Rebuild `wardrobe-hanging-shirt-1/2/3` proportions, separated sleeves, flat chest/shoulder drape, and internal hanger fit** *(also resolves `wardrobe-interior/`)*:
   - Shorten torso height from `0.528 m` to **`0.39–0.42 m`** (against `0.296 m` width, or widen to `0.33–0.35 m` with `0.42–0.44 m` length for **1.30–1.42:1** height:width) and add a subtle curved shirt-tail hem (`2–3 cm` rise at side seams).
   - Angle sleeves outward **`4–6°`** to create a **`1.5–2.5 cm` air gap** from the lower torso, flatten sleeve depth to **`2.5–3.2 cm`** with a defined wrist cuff, and smoothly blend sleeve caps into the shoulder seam without the stepped notch.
   - Flatten torso front/back depth to **`2.5–3.5 cm`** below the hanger with gentle vertical drape folds, change the shoulder slope to **`18–22°`**, and increase arc segments on the shoulder curve and sleeve caps to remove polygon stepping.
   - Narrow the internal wooden hanger bar by **`2.5–3.0 cm` total** and seat it `0.8–1.0 cm` lower inside the shoulder seam so zero wood clips through the fabric.
2. **Level `cadeira_escritorio` armrests to identical Z height** *(also resolves `before_after/` room-view defect)*:
   - Align both armrest pads and vertical post lengths to the exact same Z height (`front_studio.png`, `left_studio.png`, `right_studio.png` must show a single unified armrest profile with zero ~3–4 cm vertical step).
   - While editing the chair, clean up the minor bottom-corner seat cushion pinch notches (`back_studio.png`) and add a small rear spine mounting bracket at the backrest bottom edge.

### P2 — Should-Fix
3. **Conform `wardrobe-storage-box-1/2` lower straps to the tapered side walls**:
   - Tilt/conform the lower vertical strap segments along the box wall taper angle and tighten the lid-rim strap bend so there is zero `4–5 mm` side air gap (`left_studio.png`, `right_studio.png`) when inspected closely as grabbable VR props.

### P3 — Nice-to-Have (Polish)
4. **`edredom`:** Relax the two small foot-corner pinches (`front_studio.png`) and widen the turned-back top cuff to wrap cleanly to the duvet's side edges (`top_studio.png`).
5. **`wardrobe-shirt-1/2/3`:** Seat the rear collar band onto the top fold layer and connect it continuously to the collar leaves (`left_studio.png`, `top_studio.png`).
6. **`wardrobe-shoe-box`:** Reduce cardboard wall normal-map amplitude slightly so flat panels don't look bumpy (`back_studio.png`), and thin/matte the packing tape strip.
7. **`manta_rosa` & `wardrobe-scarf`:** Slightly thicken `manta_rosa` yarn tassels and lengthen `wardrobe-scarf` tassels slightly for softer silhouettes.
8. **`cortina_esq` / `cortina_dir`:** Inset the outermost brass clip by ~1 cm so it stays inside the curtain corner (`front_studio.png`).
