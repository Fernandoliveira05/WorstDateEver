# Pietra Bedroom 3D Asset Review (Gemini)

**Scope:** Read-only visual & technical review of all upgraded room assets (18 nodes), 11 wardrobe props, wardrobe interior layout, drawer/furniture cavities, and before/after room renders exported from `assets/source/scenarios/bedroom.glb` and `public/assets/bedroom/props/*.glb`.
**Target:** Stylized-realistic VR game (Meta Quest / A-Frame / WebXR) viewed at **0.3–2.0 m**.
**Reference checks:** `docs/pietra-bedroom/ASSETS.md`, `docs/pietra-bedroom/evidence/assets/reports/z-fight-report.json` (0 same-facing / 0 opposite-facing coplanar pairs), `verify-glb-report.json` (88,846 tris, 31 MiB textures, 0 errors), `props-validation.json` (18,484 prop tris, 10.5 MiB textures, 0 errors; combined 107,330 tris / 41.5 MiB).

---

## 1. Orchestrator Initial Observations Verification

1. **Hanging shirts are blocky, robe-like proportions, and top view shows shard-like broken geometry:** **CONFIRMED.** All three (`wardrobe-hanging-shirt-1/2/3`) measure `0.288 × 0.738 × 0.053 m` (>2.5:1 height-to-width ratio), reading as knee-length robes/tunics with stiff tube sleeves, a detached floating collar ring, a closed flat box bottom, a wooden hanger clipping through both shoulders, and faceted shard-like geometry around the shoulders and twisted collar leaves in `top_studio.png`.
2. **Duvet (`Edredom`) is a flat slab with straight drape only on the long sides and no folds:** **CONFIRMED.** `edredom/three_quarter_studio.png`, `front_studio.png`, `top_studio.png`, and `in_room.png` show a nearly flat top with a uniform grid of shallow dimples, paper-thin razor-sharp front/back edges with no loft/thickness, stiff 90° side skirts, and no natural cloth folds or corner draping.
3. **Mirror (`Espelho`) in the after view may show the wall/transparency instead of a reflection:** **PARTIALLY CONFIRMED / CLARIFIED.** In `before_after/after_room_corner_NW.png`, the mirror *does* render a real reflection (the pink throw, wooden bed, and floor/rug are clearly visible in the lower half, unlike the smeared blur in `before_room_corner_NW.png`), while the upper half reflects the lilac wall/sky so cleanly it visually blends with the wall. However, in `espelho/in_room.png` (straight-on view), Eevee screen-space reflections have no behind-camera geometry and fall back to a flat opaque slate-blue-grey rectangle. Crucially, in **Quest / A-Frame WebXR**, a pure glTF `metallic: 1.0, roughness: 0.02` material without a runtime planar mirror component or room envmap will likewise look flat/grey/black rather than reflecting the room.

---

## 2. Summary Table

| Asset | Verdict | Top Defect |
| --- | --- | --- |
| `cadeira_escritorio` | **NEEDS WORK** | Detached armrests floating with side air gaps; asymmetric armrest heights (`front_studio.png`, `left_studio.png`) |
| `cama` | **PASS** | Minor: headboard tuft dimples/buttons are very shallow (`front_studio.png`) |
| `colchao` | **PASS** | Minor: tiny corner pinch notches where piping meets corners (`right_studio.png`) |
| `cortina_dir` | **NEEDS WORK** | Paper-thin rigid corrugated sine sheet; no thickness, top gathering, or ring attachment (`top_studio.png`, `in_room.png`) |
| `cortina_esq` | **NEEDS WORK** | Paper-thin rigid corrugated sine sheet; symmetric clone of `cortina_dir`; grainy specular highlight (`top_studio.png`, `in_room.png`) |
| `edredom` | **FAIL** | Rigid flat slab with paper-thin straight front/back edges, 90° stiff side flaps, and no cloth folds (`three_quarter_studio.png`, `in_room.png`) |
| `espelho` | **NEEDS WORK** | Straight-on `in_room.png` renders flat opaque grey-blue sky fallback; relies on SSR/envmap absent in Quest A-Frame |
| `manta_rosa` | **NEEDS WORK** | Rigid flat plank across bed top with floating corner (`in_room.png`); tassels look like jagged triangular spikes (`left_studio.png`) |
| `quadro_gato` | **PASS** | Minor: subtle facet stepping on ogee frame highlight (`three_quarter_studio.png`); text bottom touches mat |
| `quadro_lua` | **PASS** | Minor: subtle facet stepping on top moulding highlight (`three_quarter_studio.png`) |
| `quadro_paisagem` | **PASS** | None significant; crisp artwork, bevelled mat, and backing |
| `quadro_paisagem_grande` | **PASS** | None significant; crisp 1024² artwork, frame, and backing |
| `quadro_por_do_sol` | **PASS** | Minor: subtle facet stepping on top moulding highlight (`three_quarter_studio.png`) |
| `tapete` | **PASS** | Minor: crisp thin flat perimeter (`left_studio.png`) with no soft edge bevel/curl |
| `travesseiro_branco` | **NEEDS WORK** | Chamfered bar-of-soap silhouette with visible polygonal corner facets; piping/dimples absent (`front_studio.png`, `three_quarter_studio.png`) |
| `travesseiro_verde` | **NEEDS WORK** | Chamfered bar-of-soap silhouette with visible polygonal corner facets + horizontal side texture banding (`left_studio.png`, `three_quarter_studio.png`) |
| `ventilador_cordinha` | **PASS** | Clean pull cord/bob and housing attachment (`in_room.png`) |
| `ventilador_pas` | **PASS** | Clean symmetric 3-blade alignment and hub brackets (`top_studio.png`, `in_room.png`) |
| `wardrobe-hanging-shirt-1` | **FAIL** | Knee-length robe proportions, shard-like broken shoulder/collar geometry in `top_studio.png`, hanger clipping, 5th button off placket |
| `wardrobe-hanging-shirt-2` | **FAIL** | Knee-length robe proportions, shard-like broken shoulder/collar geometry in `top_studio.png`, hanger clipping, 5th button off placket |
| `wardrobe-hanging-shirt-3` | **FAIL** | Knee-length robe proportions, shard-like broken shoulder/collar geometry in `top_studio.png`, hanger clipping, 5th button off placket |
| `wardrobe-hat` | **NEEDS WORK** | Severe flat-shaded polygonal faceting on ribbon band and crown (`front_studio.png`, `three_quarter_studio.png`); scarf stacked on crown (`in_room.png`) |
| `wardrobe-scarf` | **FAIL** | Missing face / gaping rectangular hole through top fold (`top_studio.png`, `three_quarter_studio.png`, `in_room.png`); spiky tassels; placed atop hat intersecting wall |
| `wardrobe-shirt-1` | **NEEDS WORK** | Tiny collar clipping tabs on rear (`back_studio.png`); octagonal buttons (`top_studio.png`) |
| `wardrobe-shirt-2` | **NEEDS WORK** | Tiny collar clipping tabs on rear (`back_studio.png`); hidden directly behind hat/scarf in wardrobe (`in_room.png`) |
| `wardrobe-shirt-3` | **NEEDS WORK** | Tiny collar clipping tabs on rear (`back_studio.png`); octagonal buttons (`top_studio.png`) |
| `wardrobe-shoe-box` | **NEEDS WORK** | Rattan-like diagonal stripe pattern with severe UV stretching on lid bevel (`front_studio.png`, `top_studio.png`); glued disc instead of finger notch; thick floating tape plank |
| `wardrobe-storage-box-1` | **NEEDS WORK** | Floating disconnected strap gaps on tapered sides and lid step (`left_studio.png`, `three_quarter_studio.png`); pillowy over-smoothed wood shading (`back_studio.png`) |
| `wardrobe-storage-box-2` | **NEEDS WORK** | Floating disconnected strap gaps on tapered sides and lid step (`left_studio.png`, `three_quarter_studio.png`); pillowy over-smoothed wood shading (`back_studio.png`) |
| `cavities` (4 furniture sets) | **PASS** | All 4 carcasses (`Comoda`, `Criado_Mudo`, `Escrivaninha`, `Guarda_Roupa`) show clean hollow cavities and drawer clearances |
| `wardrobe-interior` (layout) | **NEEDS WORK** | `wardrobe-scarf` stacked precariously on `wardrobe-hat` (clipping divider) and occluding `wardrobe-shirt-2`; hanging shirts read as robes |
| `before_after` (room-wide) | **NEEDS WORK** | Palette, lighting, and zero z-fighting are great; held back by bed fabrics (`Edredom`/`Manta_Rosa`), mirror straight-on fallback, and wardrobe interior |

---

## 3. Per-Asset Findings

### A. Room Assets (`docs/pietra-bedroom/evidence/assets/<asset>/`)

#### `cadeira_escritorio` — **NEEDS WORK**
- **Good:** Jersey fabric cushions look soft and well-proportioned against the desk (`in_room.png`); purple 5-star base and casters fit the room's palette and sit cleanly on the floor with zero z-fighting.
- **Defects:**
  - `front_studio.png`, `back_studio.png`, `top_studio.png`, `three_quarter_studio.png`: Both purple vertical armrest posts float with a visible lateral air gap outside the rounded seat cushion (no L-bracket connecting underneath the seat).
  - `front_studio.png`, `left_studio.png`, `right_studio.png`: The two armrests are at noticeably different heights (~1–1.5 cm offset: left armrest is higher than right in `front_studio.png`, and both horizontal pads are visibly separated vertically in `left_studio.png` / `right_studio.png`).
  - `back_studio.png`, `left_studio.png`, `right_studio.png`: Small dark pinching notches appear at the bottom corners of the seat cushion; top corners of the backrest show slightly faceted bevels (`front_studio.png`, `back_studio.png`); rear spine post meets the backrest bottom edge without a mounting bracket (`back_studio.png`).

#### `cama` — **PASS**
- **Good:** Warm wood frame, turned posts/finials, and new padded velvet headboard cushion look cohesive and clean (`front_studio.png`, `three_quarter_studio.png`, `in_room.png`). Zero z-fighting; mattress and pillows sit cleanly inside the frame.
- **Minor notes:** In `front_studio.png` and `three_quarter_studio.png`, the 8 button tufts are very faint/shallow and barely read at 1–2 m. In `top_studio.png`, a thin pale gap/piping edge is visible along the back edge of the headboard cushion.

#### `colchao` — **PASS**
- **Good:** Rounded quilted top (`top_studio.png`), perimeter piping, and linen PBR weave are clean and natural (`three_quarter_studio.png`, `in_room.png`).
- **Minor notes:** Slight pinch crease at the four upper corners where piping meets the bevel (`right_studio.png`, `three_quarter_studio.png`).

#### `cortina_dir` & `cortina_esq` — **NEEDS WORK**
- **Good:** Replacing the old flat boxes with pleated panels improves the window corner silhouette (`before_after/after_room_corner_NW.png`, `SW.png`); purple hue matches the room palette.
- **Defects:**
  - `cortina_dir/top_studio.png`, `three_quarter_studio.png`, `left_studio.png` (and matching `cortina_esq/*`): Mesh is a zero-thickness corrugated sine wave sheet; from `left_studio.png` / `right_studio.png` it reads as rigid corrugated metal with small stepped wave ridges at the top edge.
  - `cortina_dir/in_room.png`, `cortina_esq/in_room.png`: Curtains lack top hems, pinched ring-gathering pleats, or grommets/hooks connecting to the brass rings on `Varao_Cortina` (rings sit just above/touching the flat wave top). Specular highlights across the weave look overly grainy/noisy under the window light (`in_room.png`). Both curtains share identical rigid wave geometry (`front_studio.png`).

#### `edredom` — **FAIL**
- **Good:** Base teal color and linen normal map align with the room palette and read smoothly from a distance (`after_room_corner_NE.png`).
- **Defects:**
  - `three_quarter_studio.png`, `front_studio.png`, `back_studio.png`, `top_studio.png`: Reads as a rigid curved shell / flat slab rather than a lofty duvet. Top surface (`top_studio.png`) has a uniform grid of shallow dimples with zero diagonal or organic cloth folds.
  - `front_studio.png`, `back_studio.png`, `three_quarter_studio.png`: Front and back edges are razor-thin and straight-cut with dark undersides and zero duvet thickness/loft or folded top cuff.
  - `left_studio.png`, `right_studio.png`, `in_room.png`: Side skirts drop at ~90° with minimal hem wave; in `in_room.png` and `cama/in_room.png`, the foot-left corner juts out stiffly above the mattress edge.

#### `espelho` — **NEEDS WORK**
- **Good:** Clean bevelled wood frame (`QT_Moldura_Clara`), crisp brass inner fillet (`QT_Latao`), closed cream backing (`back_studio.png`), clean mitres (`front_studio.png`, `three_quarter_studio.png`), zero z-fighting. In `before_after/after_room_corner_NW.png`, the lower mirror cleanly reflects the bed/throw/floor (fixing the blurry streaked reflection in `before_room_corner_NW.png`).
- **Defects:**
  - `espelho/in_room.png`: Straight-on view renders the mirror surface as a flat, opaque slate-blue-grey panel (Eevee SSR sky fallback). In `after_room_corner_NW.png`, the upper half reflects the lilac wall tone and visually blends into the wall. Because Quest A-Frame/Three.js cannot do automatic screen-space room reflections on a raw glTF `metallic: 1.0` plane without an environment cubemap or planar `Reflector` shader, players walking up to the mirror at 0.3–2 m will see a flat grey/dark slab unless paired with a runtime mirror/cubemap solution.
  - `espelho/top_studio.png`: Minor segmented shading bands along the top bevel.

#### `manta_rosa` — **NEEDS WORK**
- **Good:** Dusty-pink knit color and texture harmonize nicely with the teal duvet and lilac walls (`in_room.png`, `after_room_corner_NE.png`).
- **Defects:**
  - `front_studio.png`, `back_studio.png`, `top_studio.png`, `in_room.png`: Rigid flat plank across the top of the bed with sharp 90° folds down the sides; `in_room.png` shows a harsh bright bevel crease along the left edge and a slight air gap under the front-left corner above the duvet.
  - `left_studio.png`, `right_studio.png`, `three_quarter_studio.png`: The 14 fringe tassels per side appear as jagged, uneven triangular spikes/icicles jutting straight down from a flat-cut hem instead of soft rounded yarn cords.

#### `quadro_gato`, `quadro_lua`, `quadro_paisagem`, `quadro_paisagem_grande`, `quadro_por_do_sol` — **PASS**
- **Good:** Major visual upgrade over pre-upgrade placeholders (`before_after/pair_room_corner_NE.png`, `NW.png`). All five frames have crisp mitred ogee mouldings in dark/light wood, 45° bevelled cream passe-partout mats, clean paper backs (`back_studio.png`), subtle non-hazy glass (`alpha 0.055`), sharp public-domain artwork (cat text even legible at close range in `quadro_gato/front_studio.png`), and flush wall mounting (`in_room.png`).
- **Minor notes:** Slight flat-shaded stepping along the curved ogee highlight on the top frame rail (`quadro_gato/three_quarter_studio.png`, `quadro_por_do_sol/three_quarter_studio.png`, `quadro_lua/three_quarter_studio.png`); bottom line of text ("myself.") in `quadro_gato/front_studio.png` is slightly clipped by the mat edge.

#### `tapete` — **PASS**
- **Good:** Crisp cream border, teal field, and stepped white diamond medallion (`top_studio.png`, `three_quarter_studio.png`); hessian weave reads cleanly at 0.3–2 m; 26 neat fringe tassels per end; sits flat on the floor with zero z-fighting (`in_room.png`).
- **Minor notes:** Edge profile (`left_studio.png`, `right_studio.png`) is a thin sharp vertical slab; a small top bevel or slight fabric wave would elevate close-up inspection.

#### `travesseiro_branco` & `travesseiro_verde` — **NEEDS WORK**
- **Good:** Clean linen/jersey fabric shading and room-accurate colors (`in_room.png`), zero z-fighting.
- **Defects:**
  - `front_studio.png`, `back_studio.png`, `left_studio.png`, `right_studio.png`, `top_studio.png`, `three_quarter_studio.png` (both pillows): Silhouette reads as a **chamfered bar of soap / rounded brick** with noticeably faceted octagonal corner chamfers, flat top/bottom faces, and vertical sidewalls. The intended piping seam and soft corner/center dimples (`ASSETS.md` §2.2) are not visible.
  - `travesseiro_verde/left_studio.png`, `right_studio.png`, `three_quarter_studio.png`: Faint horizontal UV/normal banding lines along the curved sides.

#### `ventilador_cordinha` — **PASS**
- **Good:** Clean brass cord and oval pull bob; pivot at housing rim looks natural and cleanly attached in `in_room.png` (`after_room_corner_NE.png`, `NW.png`). *(Note: `top_studio.png` framing zooms on the floor shadow due to thin vertical bounds — render camera framing only, not a mesh defect.)*

#### `ventilador_pas` — **PASS**
- **Good:** Symmetric 3-blade wood fan blades + white brackets centered cleanly around the hub axis (`top_studio.png`, `three_quarter_studio.png`, `in_room.png`), zero overlap/z-fighting.

---

### B. Wardrobe Props (`public/assets/bedroom/props/*.glb`, `evidence/assets/wardrobe-*`)

#### `wardrobe-hanging-shirt-1` (rose), `wardrobe-hanging-shirt-2` (teal), `wardrobe-hanging-shirt-3` (honey) — **FAIL**
- **Good:** Color palette (rose, teal, honey) complements the room; brass hook loop wraps the rail cleanly in `wardrobe_open_front.png` / `in_room.png`; chest pocket and button placket are real 3D details.
- **Defects (shared across all 3):**
  - `top_studio.png`: **Broken shard-like geometry** — faceted triangular shoulder spikes stick forward/back, collar leaves split into detached floating curved ribbons around the brass hook, and the wooden hanger bar clips straight through the fabric along both shoulders (`front_studio.png`, `back_studio.png`, `in_room.png`).
  - `front_studio.png`, `back_studio.png`, `in_room.png`: **Robe/nightgown proportions** (`0.288 × 0.738 × 0.053 m`, >2.5:1 ratio) make them read as long robes or lab coats rather than shirts; sleeves are narrow rigid tubes pinned flat against the sides.
  - `left_studio.png`, `right_studio.png`, `front_studio.png`: Collar is a detached floating cylindrical cuff with two tiny horizontal flaps (`left_studio.png`); brass hook shaft clips through the back of the collar cuff; bottom hem is a closed 5 cm-thick flat slab (`left_studio.png`, `three_quarter_studio.png`); 5th button sits below the bottom end of the placket directly on the shirt torso (`front_studio.png`, `in_room.png`); heavy faceting along sleeve/shoulder seams (`back_studio.png`, `three_quarter_studio.png`).

#### `wardrobe-hat` — **NEEDS WORK**
- **Good:** Tartan/plaid wool weave (`top_studio.png`) and purple-grey hue look cohesive with the room; bow silhouette on the side (`left_studio.png`) is a nice detail.
- **Defects:**
  - `front_studio.png`, `back_studio.png`, `left_studio.png`, `right_studio.png`, `top_studio.png`, `three_quarter_studio.png`, `in_room.png`: **Severe flat-shading faceting** around the ribbon band (visible vertical polygon facets all around), crown wall, and brim edge.
  - `front_studio.png`, `three_quarter_studio.png`: Crown top ends in a sharp-edged flat oval disc rather than a softly rounded/dented fedora crown.
  - `in_room.png`, `wardrobe-interior/wardrobe_open_shelf.png`: Placed directly in front of `wardrobe-shirt-2` and used as a pedestal holding `wardrobe-scarf` on top of its crown.

#### `wardrobe-scarf` — **FAIL**
- **Good:** Accordion-folded knit stack concept and neutral beige/taupe knit texture (`front_studio.png`, `back_studio.png`) fit well.
- **Defects:**
  - `top_studio.png`, `three_quarter_studio.png`, `in_room.png`, `wardrobe-hat/in_room.png`: **Critical mesh hole** — a large rectangular face patch is missing on the top-right fold, creating a see-through hole straight through to the floor/wardrobe wall behind it.
  - `front_studio.png`, `back_studio.png`, `left_studio.png`, `right_studio.png`, `three_quarter_studio.png`: Fringe tassels look like stiff flat triangular needles/spikes protruding at awkward angles and slicing across the fold end in `left_studio.png` / `right_studio.png`.
  - `in_room.png`, `wardrobe-interior/wardrobe_open_shelf.png`: Positioned directly on top of `wardrobe-hat`'s crown, with the left-side tassels intersecting the teal center wardrobe divider wall.

#### `wardrobe-shirt-1` (plum), `wardrobe-shirt-2` (cream), `wardrobe-shirt-3` (rose) — **NEEDS WORK**
- **Good:** Clear folded-shirt stack silhouette (3 rounded layers, collar, placket, 3 buttons, pocket) with pleasant woven shading (`three_quarter_studio.png`, `top_studio.png`).
- **Defects:**
  - `back_studio.png`, `left_studio.png`, `right_studio.png`: Two tiny rectangular tabs clip out through the rear of the collar band (`back_studio.png`), and the collar band/leaves float slightly above the top shirt layer (`left_studio.png`).
  - `top_studio.png`: Buttons are visibly 8-sided octagons (`top_studio.png`); collar leaves and pocket read slightly pillowy.
  - `wardrobe-shirt-2/in_room.png`, `wardrobe-interior/wardrobe_open_front.png`: `wardrobe-shirt-2` (cream) is placed behind `wardrobe-hat` + `wardrobe-scarf`, nearly hidden from normal wardrobe viewing angles.

#### `wardrobe-shoe-box` — **NEEDS WORK**
- **Good:** Clean overhanging lid proportions and fit on the wardrobe floor (`in_room.png`), zero z-fighting.
- **Defects:**
  - `front_studio.png`, `back_studio.png`, `left_studio.png`, `right_studio.png`, `top_studio.png`, `three_quarter_studio.png`, `in_room.png`: Cardboard texture uses a bold diagonal stripe pattern that reads as **woven rattan/tweed** rather than kraft cardboard, with **severe UV stretching** across the chamfered lid top rim (`front_studio.png`, `back_studio.png`, `left_studio.png`, `right_studio.png`) and right side of the lid (`top_studio.png`).
  - `front_studio.png`, `three_quarter_studio.png`: "Finger notch" is a protruding dark-brown circular disc glued over the top of the label instead of a recessed cutout; "tape strip" (`three_quarter_studio.png`, `left_studio.png`) is a thick solid beige plank sticking proud of the lid and stopping at the edges rather than thin tape wrapping down the sides; white label floats slightly off the front face (`left_studio.png`, `right_studio.png`).

#### `wardrobe-storage-box-1` (plum) & `wardrobe-storage-box-2` (pink) — **NEEDS WORK**
- **Good:** Charming vintage trunk-style storage box design (stepped lid, brass buckles, brass label plate, brass feet) with nice color match (`in_room.png`, `wardrobe_open_front.png`).
- **Defects:**
  - `left_studio.png`, `right_studio.png`, `three_quarter_studio.png`: Leather straps are straight vertical strips that **float with a visible air gap** away from the curved/tapered side walls (`left_studio.png`, `right_studio.png`), and on the lid (`three_quarter_studio.png`, `front_studio.png`) the top strap stops on the upper step, leaving an exposed purple/pink gap across the lower lid step before another strap piece resumes on the rim.
  - `back_studio.png`, `left_studio.png`, `right_studio.png`: Smooth-shaded low-poly curved/beveled box faces create soft pillowy shading gradients that make the painted wood look inflated rather than crisp wood.
  - `front_studio.png`, `in_room.png`: Cream label plate is blank.

---

### C. Room-Wide Systems (`cavities/`, `wardrobe-interior/`, `before_after/`)

- **`cavities/`** (`Comoda`, `Criado_Mudo`, `Escrivaninha`, `Guarda_Roupa` cutaways & open drawers): **PASS.** All 4 carcasses show clean hollow interiors, solid enclosing walls, wood drawer trays, and clean clearances with zero z-fighting.
- **`wardrobe-interior/`** (`wardrobe_open_front/left/right/shelf.png`): **NEEDS WORK.** Layout looks tidy from afar, but close inspection (`wardrobe_open_shelf.png`) exposes `wardrobe-scarf` balanced on top of `wardrobe-hat` (with tassels clipping the left divider and a gaping mesh hole), `wardrobe-shirt-2` hidden behind the hat, and all 3 hanging shirts reading as robes with shoulder clipping.
- **`before_after/`** (`pair_room_corner_{NE,NW,SE,SW}.png`, `pair_room_top_down.png`): **NEEDS WORK.** Original art direction (lilac walls, teal furniture, warm wood) is preserved cleanly, zero z-fighting is confirmed across the whole room, and wall art + rug are big upgrades. Main room-view regressions/gaps are `Edredom` + `Manta_Rosa` slab stiffness, `Espelho` reflection behavior in VR, and wardrobe contents.

---

## 4. Prioritized Fix List

### P1 — Must-Fix (Broken geometry, severe silhouette failures, critical VR close-up flaws)
1. **Rebuild `wardrobe-scarf` mesh and fix shelf placement:**
   - Patch/rebuild the top fold mesh to eliminate the gaping rectangular missing-face hole (`top_studio.png`, `three_quarter_studio.png`, `in_room.png`).
   - Replace the needle-like triangular fringe spikes with soft rounded/cylindrical yarn fringe cords (`left_studio.png`, `right_studio.png`).
   - Reposition `wardrobe-scarf` onto the shelf itself (not balanced on top of `wardrobe-hat`'s crown or intersecting the teal divider wall in `wardrobe-interior/wardrobe_open_shelf.png`), and arrange `wardrobe-hat` + `wardrobe-shirt-1/2/3` so all folded shirts are visible.
2. **Rebuild `wardrobe-hanging-shirt-1/2/3` proportions, shoulders, collar, and hanger fit:**
   - Shorten torso length to proper shirt proportions (~0.48–0.55 m body height rather than 0.74 m robe length) and add natural hem curve + hollow lower hem opening instead of a solid 5 cm flat slab (`front_studio.png`, `left_studio.png`).
   - Fix the broken faceted shoulder/sleeve shards in `top_studio.png`, drape sleeves naturally from rounded shoulder caps, and enclose the wooden hanger bar inside the shoulders so it does not clip through the fabric (`front_studio.png`, `in_room.png`).
   - Weld/seat a proper folded shirt collar around the neck (remove floating collar cylinder and detached flaps in `left_studio.png`, `top_studio.png`), stop the brass hook from clipping the collar back, and align all 5 buttons inside the placket (`front_studio.png`).
3. **Remodel `edredom` with real duvet loft, rounded hems, and organic folds:**
   - Give the duvet volumetric loft/thickness (especially at the front/back ends — eliminate the razor-thin straight-cut edge in `front_studio.png`, `three_quarter_studio.png`, `in_room.png`).
   - Replace the uniform flat dimple grid and 90° side flaps with organic diagonal/clustered cloth folds, a softly turned-back top cuff near the pillows, and natural corner draping over the foot of the mattress (`in_room.png`).
4. **Fix `cadeira_escritorio` detached and uneven armrests:**
   - Level both armrests to identical heights (`front_studio.png`, `left_studio.png`, `right_studio.png`).
   - Connect both vertical armrest posts to the seat with proper under-seat mounting brackets/arms so they no longer float beside the cushion (`front_studio.png`, `three_quarter_studio.png`), and clean up the seat bottom-corner pinching (`back_studio.png`).
5. **Fix `wardrobe-storage-box-1/2` floating leather straps:**
   - Conform the leather straps continuously to the tapered box walls and stepped lid profile (remove the side air gaps in `left_studio.png` / `right_studio.png` and the missing middle step bridge in `three_quarter_studio.png`).

### P2 — Should-Fix (Noticeable shading/material/shape flaws at 0.3–2 m VR inspection)
6. **Upgrade `manta_rosa` folds, seating, and fringe tassels:**
   - Add soft surface folds across the bed span, seat the front-left corner cleanly onto the duvet without floating/sharp crease (`in_room.png`), and replace the jagged shark-tooth fringe triangles with rounded yarn fringe cords (`left_studio.png`, `right_studio.png`).
7. **Smooth-shade & soften `wardrobe-hat`:**
   - Enable smooth shading (with proper sharp edge split or higher radial segments) on the ribbon band, crown, and brim to eliminate the harsh vertical polygon facets (`front_studio.png`, `three_quarter_studio.png`, `in_room.png`), and soften the flat top disc into a gentle pinched fedora crown.
8. **Soften `travesseiro_branco` and `travesseiro_verde` silhouettes:**
   - Add subdivision/smoothness to eliminate octagonal corner faceting (`front_studio.png`, `top_studio.png`), add real corner/center pillow loft & dimples plus a visible perimeter piping seam, and fix the horizontal UV/normal striping on `travesseiro_verde` (`left_studio.png`).
9. **Fix `wardrobe-shoe-box` cardboard material, UV mapping, and details:**
   - Replace the high-contrast diagonal rattan-like stripe texture with subtle kraft cardboard grain + box-projected UVs free of lid-bevel stretching (`front_studio.png`, `top_studio.png`).
   - Replace the protruding brown circle disc with a recessed finger cutout or thumb tab, make the packing tape thin and wrapped over the lid edges, and flush-mount the label (`left_studio.png`, `three_quarter_studio.png`).
10. **Improve `cortina_dir` and `cortina_esq` attachment, thickness, and specular response:**
    - Add a subtle top hem/return thickness (`top_studio.png`, `left_studio.png`), pinch/gather the top pleats onto the brass curtain rings (`in_room.png`), vary left vs right fold profiles slightly, and tone down the noisy roughness/normal specular grain (`in_room.png`).
11. **Address `espelho` reflection in VR (`bedroom.glb` / A-Frame integration):**
    - Note for integration: confirm an A-Frame planar mirror (`Reflector`) or baked bedroom cubemap is bound to `Espelho`/`QT_Espelho` at runtime so players looking straight at the mirror at 0.3–2 m don't see a flat grey-blue/dark slab as in `espelho/in_room.png`.
12. **Clean up `wardrobe-shirt-1/2/3` rear collar tabs & button polycount:**
    - Remove the two small tabs clipping through the back of the collar band (`back_studio.png`), seat the collar flush onto the top shirt layer (`left_studio.png`), and increase button segment count from 8 to 16 (`top_studio.png`).
13. **Harden wood normals on `wardrobe-storage-box-1/2`:**
    - Use weighted normals / split edges on the box side panels and lid rim so painted wood reads crisply instead of inflated/pillowy (`back_studio.png`, `left_studio.png`).

### P3 — Nice-to-Have (Polish)
14. **Wall art frames (`quadro_*`):** Add smooth shading across the curved ogee moulding ring (keeping sharp outer/inner crease edges) to eliminate faint highlight stepping (`three_quarter_studio.png`), and adjust `quadro_gato` vertical UV crop slightly so "myself." has breathing room above the mat (`front_studio.png`).
15. **`cama` headboard & `colchao` corners:** Deepen headboard button tuft dimples slightly (or add subtle fabric-covered button geometry) so tufting reads clearly at 1.5 m (`cama/front_studio.png`), and smooth the minor corner piping pinch on `colchao/right_studio.png`.
16. **`tapete` edge & `wardrobe-storage-box-1/2` labels:** Add a slight chamfer/softness to the rug perimeter (`tapete/left_studio.png`) and subtle printed lines/handwriting texture to the blank cream labels on the storage boxes (`wardrobe-storage-box-1/front_studio.png`).
