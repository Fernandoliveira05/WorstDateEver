# GRIP-QA — Drawer & wardrobe contents hold quality

QA of every grabbable object listed in [AUDIT-DRAWERS.md §3](AUDIT-DRAWERS.md) after the grip fixes. The test uses the real exported `scene.glb.gz` geometry, the real shipped `wardrobe_2door.glb` contents, the real cannon colliders, and the real standalone avatar hand rigs (`public/assets/hand/{left,right}.glb`), all headlessly in Node.

## How it is verified

- **Test:** `tests/drawer-contents-grips.test.mjs` (92 tests, 46 objects × 2 hands).
- **Paths, each checked for both hands:**
  - `controller` — nearby controller grab with the authored zone.
  - `tracked-physical` — tracked hand with a physical hand proxy present, authored zone.
  - `adaptive-pinch` — adaptive profile `pinch` on the visible surface, no physical proxy.
  - `adaptive-power` — adaptive profile `wrap` on a face edge/corner (or sphere crown), palm skin placed on the surface.
- **Screenshot pose = gameplay/test pose:** the capture harness now resolves the authored zone from the same canonical zone frame used by the test (`local_normal`, `local_tangent`, `local_wrist_direction`, `thumb_up`, `local_palm_normal`) and parses its pose with `physics.handOnObject()`, not an arbitrary `forward` basis plus `heldGripPose()`/duplicated tangent sign. This removed the previous harness bug where `handle_hook` zones (the hanger) flipped the wrist tangent and floated the hand above the hook, and where the test and screenshot could resolve different hand rolls. The test also re-resolves the capture grip for each object's captured zone and asserts the zone, wrist position (< 1e-6 m) and orientation (< 1e-6 rad) are identical to the tested grip.
- **Rendered fixed-hold assertions** (measured immediately after the grab on the actual `physics.handOnObject()` pose the screenshot renders, for both `controller` and `tracked-physical` and both hands):
  - **Palm faces the object:** palm normal points at the closest point on the object surface (`dot > 0.6`; worst authored `0.86`). Soft cloth uses the real oriented visual bounds proxy that follows the cloth core; rigid props use the closest collider surface point.
  - **Fingertip contact:** at least 3 fingertips, including the thumb, are within 15 mm of the object surface and no tip is more than 2 mm inside it (worst authored: 4 near tips, max thumb tip `12.00 mm`).
  - **Thumb/index opposition:** the line between the thumb and index surface-contact points enters the solid (or visible cloth) volume by more than 0.5 mm (worst authored `-0.76 mm`).
  - **Finger curl matches the grip:** wrap/handle requires 3 non-thumb fingers at ≥ 55° cumulative curl, hook ≥ 45° on 2 fingers, pinch/fabric/precision ≥ 35° on 2, rim/flat-edge ≥ 25° on 2; thumb ≥ 20° (worst authored finger curl `46.3°`, worst thumb `33.9°`).
  - **Rendered cloth clearance:** fixed authored cloth holds keep every sampled phalanx/joint outside the oriented visual cloth bounds (worst authored `+8.38 mm`).
- **Settled hold assertions (all paths):**
  - No finger phalanx or joint centre enters the solid collider (tolerance 1 mm); worst across all 406 rows `-0.44 mm`.
  - Palm/wrist-plane clearance from the chosen zone anchor equals the authored `clearance_m` within ±1 cm (adaptive power: palm-skin contact plane within ±1 cm; adaptive pinch: bounded palm point).
  - Seat alignment error < 20° (worst 1.00°) and no large grab jump (< 35 cm; worst 5.74 mm).
  - No drift > 1 cm from the grasp target during 2 s of 120 Hz ticks after a 0.5 s seating window (worst 5.96 mm).
  - Smooth 0.25 s hand motion followed by `release(hand, true)` drops the hold, emits `throw`, produces dynamic velocity, and the prop moves after release (0.86 m/s minimum, 406/406 throw events).
- **Worst-case measured margins across the 406 exercised scenario rows:**

| Metric | Worst case |
| --- | ---: |
| Hold drift from grasp target (2 s) | 5.96 mm |
| Finger free of solid collider (all paths, negative = inside) | −0.44 mm |
| Rendered fixed-pose finger clearance from visual cloth bounds (authored) | +8.38 mm |
| Palm/zone clearance error (vs `clearance_m`) | 5.38 mm |
| Seat orientation error | 1.00° |
| Grab jump | 5.74 mm |
| Body orientation change during settled hold | 1.00° |
| Release speed / throw events | 0.86 m/s / 406 of 406 |
| Palm faces closest object surface (authored) | 0.86 dot |
| Thumb tip to surface (authored) | 12.00 mm |
| Fingertips within 15 mm (authored), minimum | 4 |
| Thumb/index straddle depth through object (authored) | 0.76 mm |
| Minimum finger curl among authored holds | 46.3° |

`PASS*` in the matrix means the adaptive pinch path is intentionally not offered by the adaptive scorer for that body: its main shape is thicker than `GRASP.pinchThickness` = 40 mm, so the code supports adaptive power only; the test asserts that thickness rule and marks the pinch row as not-applicable rather than forcing an invalid pinch. The 14 thin objects (sock/outfit cloth, stamp, teeth box) exercise adaptive pinch for both hands.

## Object × hand × grab path matrix

| Object (id) | Decision | L ctrl | L phys | L ad. pinch | L ad. power | R ctrl | R phys | R ad. pinch | R ad. power | Held shot |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | --- |
| Meia sem par (`wde_47`) | Fixed — fitted fabric zones | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_47.png) |
| Meia sem par (`wde_48`) | Fixed — fitted fabric border zone | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_48.png) |
| Meia sem par (`wde_49`) | Fixed — fitted fabric border zone | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_49.png) |
| Camiseta de algodão (`wde_140`) | Fixed — fitted fabric zones | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_140.png) |
| Borda esquerda (`wde_141`) | Fixed — fitted fabric border zone | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_141.png) |
| Borda direita (`wde_142`) | Fixed — fitted fabric border zone | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_142.png) |
| Jaqueta com zíper (`wde_143`) | Fixed — fitted fabric zones | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_143.png) |
| Borda esquerda (`wde_144`) | Fixed — fitted fabric border zone | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_144.png) |
| Borda direita (`wde_145`) | Fixed — fitted fabric border zone | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_145.png) |
| Paletó com lapelas (`wde_146`) | Fixed — fitted fabric zones | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_146.png) |
| Borda esquerda (`wde_147`) | Fixed — fitted fabric border zone | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_147.png) |
| Borda direita (`wde_148`) | Fixed — fitted fabric border zone | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_148.png) |
| Carimbo de emergência (`wde_53`) | Fixed — knob hook + top-edge pinch sides | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_53.png) |
| Caixa de dentes de mentira (`wde_55`) | Fixed — top-edge pinch sides + top/bottom wrap caps | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | [png](evidence/grips/wde_55.png) |
| Bolinha de borracha (`wde_57`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_57.png) |
| Bolinha de borracha (`wde_58`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_58.png) |
| Bolinha de borracha (`wde_59`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_59.png) |
| Bolinha de borracha (`wde_60`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_60.png) |
| Bolinha de borracha (`wde_61`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_61.png) |
| Bolinha de borracha (`wde_62`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_62.png) |
| Bolinha de borracha (`wde_63`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_63.png) |
| Bolinha de borracha (`wde_64`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_64.png) |
| Bolinha de borracha (`wde_65`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_65.png) |
| Bolinha de borracha (`wde_66`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_66.png) |
| Bolinha de borracha (`wde_67`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_67.png) |
| Bolinha de borracha (`wde_68`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_68.png) |
| Bolinha de borracha (`wde_69`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_69.png) |
| Bolinha de borracha (`wde_70`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_70.png) |
| Bolinha de borracha (`wde_71`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_71.png) |
| Bolinha de borracha (`wde_72`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_72.png) |
| Bolinha de borracha (`wde_73`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_73.png) |
| Bolinha de borracha (`wde_74`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_74.png) |
| Bolinha de borracha (`wde_75`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_75.png) |
| Bolinha de borracha (`wde_76`) | Fixed — fitted sphere zones | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_76.png) |
| Sapo de mola (`wde_150`) | Fixed — fitted horizontal side wraps + caps | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wde_150.png) |
| Camiseta dobrada do armário 1 (`wardrobe-shirt-1`) | Fixed — top-edge pinch | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-shirt-1.png) |
| Camisa pendurada do armário 1 (`wardrobe-hanging-shirt-1`) | Fixed — fitted hanger hook + body wrap | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-hanging-shirt-1.png) |
| Camiseta dobrada do armário 2 (`wardrobe-shirt-2`) | Fixed — top-edge pinch | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-shirt-2.png) |
| Camisa pendurada do armário 2 (`wardrobe-hanging-shirt-2`) | Fixed — fitted hanger hook + body wrap | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-hanging-shirt-2.png) |
| Camiseta dobrada do armário 3 (`wardrobe-shirt-3`) | Fixed — top-edge pinch | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-shirt-3.png) |
| Camisa pendurada do armário 3 (`wardrobe-hanging-shirt-3`) | Fixed — fitted hanger hook + body wrap | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-hanging-shirt-3.png) |
| Caixa de sapatos do armário (`wardrobe-shoe-box`) | Fixed — top-edge flat-edge pinch | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-shoe-box.png) |
| Chapéu do armário (`wardrobe-hat`) | Fixed — top-edge pinch | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-hat.png) |
| Cachecol do armário (`wardrobe-scarf`) | Fixed — top-edge pinch | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-scarf.png) |
| Caixa de armazenamento do armário 1 (`wardrobe-storage-box-1`) | Fixed — top-edge flat-edge pinch + face wraps | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-storage-box-1.png) |
| Caixa de armazenamento do armário 2 (`wardrobe-storage-box-2`) | Fixed — top-edge flat-edge pinch + face wraps | PASS | PASS | PASS* | PASS | PASS | PASS | PASS* | PASS | [png](evidence/grips/wardrobe-storage-box-2.png) |

**Footnote:** the matrix is generated from `docs/pietra-bedroom/evidence/grips/drawer-contents-grips.json` (406 scenario rows + 64 not-offered adaptive-pinch rows) and the captures in `docs/pietra-bedroom/evidence/grips/manifest.json`.

## Per-object visual verdict (each PNG inspected after recapture)

All 46 held-in-hand PNGs were recaptured with `node tools/hand-qa/capture-drawer-grips.mjs` and individually viewed. Verdict is written from the final image, not only from the numeric checks.

| Object (id) | Verdict | What the image shows |
| --- | --- | --- |
| `wde_47` | Natural | Hand pinches the top of the folded sock, fingers curled down onto the fold, thumb visible opposing on the near/under side; sock remains visible. |
| `wde_48` | Natural | Same edge pinch on the left helper: fingertips rest on top and thumb wraps the opposite side; no hovering gap. |
| `wde_49` | Natural | Right helper pinch: fingers curl around the top edge and thumb opposes under the fold. |
| `wde_140` | Natural | Hand clamps the top fold edge with fingers curled down across the cloth and thumb opposing along the edge. |
| `wde_141` | Natural | Edge pinch at the left border of the shirt; fingers touch the visible cloth, thumb tucked under/opposite the fold. |
| `wde_142` | Natural | Right border pinch from the other side; fingers press the top seam and thumb opposes. |
| `wde_143` | Natural | Jacket fold edge pinched with curled fingers and opposing thumb; zipper/cloth remains visible. |
| `wde_144` | Natural | Left border pinch touches the jacket fold; fingers curled, thumb opposing. |
| `wde_145` | Natural | Right border pinch mirrors the left; contact is on the visible cloth, not hovering. |
| `wde_146` | Natural | Blazer lapel/fold edge pinch with fingers curled onto the top and thumb under the edge. |
| `wde_147` | Natural | Left border pinch on the blazer; fingers and thumb close across the fold edge. |
| `wde_148` | Natural | Right border pinch on the blazer; fingers curled, thumb opposing. |
| `wde_53` | Natural | Fingers form a closed ring around the stamp knob with thumb/index pinching the knob sides; hand no longer hovers over the base. |
| `wde_55` | Natural (edge clamp) | Hand clamps the top/side edge of the teeth box with index/middle over the lid and thumb under the edge. The box/teeth are partly occluded by the hand, but it reads as a real grasp, not an open hand beside it. |
| `wde_57` | Natural | Hand cups the small ball from above; fingers wrap around the visible lower hemisphere and the thumb is visible on the right side opposing them. Ball is visible between palm and fingers. |
| `wde_58` | Natural | Same cup grip; ball visible between fingers/thumb, not buried in palm mesh. |
| `wde_59` | Natural | Same cup grip; fingers wrap, thumb visible opposing. |
| `wde_60` | Natural | Same cup grip; ball visible. |
| `wde_61` | Natural | Same cup grip; ball visible. |
| `wde_62` | Natural | Same cup grip; ball visible. |
| `wde_63` | Natural | Same cup grip; ball visible. |
| `wde_64` | Natural | Same cup grip; ball visible. |
| `wde_65` | Natural | Same cup grip; ball visible. |
| `wde_66` | Natural | Same cup grip; ball visible. |
| `wde_67` | Natural | Same cup grip; ball visible. |
| `wde_68` | Natural | Same cup grip; ball visible. |
| `wde_69` | Natural | Same cup grip; ball visible. |
| `wde_70` | Natural | Same cup grip; ball visible. |
| `wde_71` | Natural | Same cup grip; ball visible. |
| `wde_72` | Natural | Same cup grip; ball visible. |
| `wde_73` | Natural | Same cup grip; ball visible. |
| `wde_74` | Natural | Same cup grip; ball visible. |
| `wde_75` | Natural | Same cup grip; ball visible. |
| `wde_76` | Natural | Same cup grip; ball visible. |
| `wde_150` | Natural | Hand cups the frog from side/top with thumb over the top/back and fingers curling around the side/bottom; frog stays visible and palm faces it. |
| `wardrobe-shirt-1` | Natural | Hand pinches the folded shirt's top edge; finger pads wrap down the front/top and thumb closes on the opposite side. |
| `wardrobe-shirt-2` | Natural | Same edge pinch on the cream shirt; visible contact and curl. |
| `wardrobe-shirt-3` | Natural | Same edge pinch on the rose shirt; visible contact and curl. |
| `wardrobe-hanging-shirt-1` | Natural (hand small in frame) | Hand grips the wire hook at the top of the hanger; a 2× crop confirms the hook loops between the curled fingers and thumb. The full-shirt framing makes the hand small, but it touches and wraps the hook. |
| `wardrobe-hanging-shirt-2` | Natural (hand small in frame) | Same hook grip; hook is inside the fingers, not floating beside them. |
| `wardrobe-hanging-shirt-3` | Natural (hand small in frame) | Same hook grip; hook is inside the fingers. |
| `wardrobe-shoe-box` | Natural | Hand clamps the top edge/corner of the shoebox with fingers extending over the lid and thumb wrapping the side edge. |
| `wardrobe-hat` | Natural | Hand pinches the top edge of the hat/storage block with fingers over the top and thumb down the near side. |
| `wardrobe-scarf` | Natural | Hand pinches the folded scarf top edge with fingers curled over the fold and thumb wrapping the edge. |
| `wardrobe-storage-box-1` | Natural (edge clamp) | Hand clamps the top edge/corner of the large storage box; fingers press the top and thumb wraps the side edge. Hand-to-box scale is necessarily small, but it reads as carrying the box by its rim/corner and not hovering. |
| `wardrobe-storage-box-2` | Natural (edge clamp) | Same rim/corner clamp on the cream storage box; fingers/thumb contact the edge. |

No image shows the previously reviewed failure modes: no open upright hand beside `wde_150`/`wde_55`, no splayed hover over the `wde_53` knob, no floating hand over the hanger hook, no absent thumb in the sock/outfit pinch, and the ball stays visibly between palm/fingers/thumb. The only honest caveats are framing/occlusion notes in the table (large boxes read as rim clamps; the hanger hand is small in the full-shirt shot but verified in a crop).

## Fixed vs adaptive decisions and what changed

| Group / ids | Decision | Why | Change |
| --- | --- | --- | --- |
| Sock `wde_47` + borders `wde_48/49` | **Fixed** — fitted `soft_pinch` fabric zones | Old hand hovered 3-14 cm off the visible cloth because the fabric profile used `avoidOnly` conform and the thumb was never fitted. | Fabric zones anchored on visible top edges with `contact_grip` fit solver on the visual cloth proxy; border zones use matching top-edge pinch and a thumb target on the side/under fold. |
| Outfits `wde_140–148` (3 soft groups) | **Fixed** — fitted `soft_pinch` fabric zones | Same hover/thumb defect; visible fold is ~2× wider than collider. | Same fabric/border fit solver; collider + oriented visual proxy both checked for clearance. |
| Stamp `wde_53` | **Fixed** — knob hook + top-edge pinch sides | Old knob pose left fingers splayed onto the base and thumb sideways. | Knob zone uses fitted pinch around the knob sphere; side zones are flat top-edge pinches with fitted fingers/thumb. |
| False-teeth box `wde_55` | **Fixed** — top-edge pinch sides + top/bottom wrap caps | Old side wrap stood the hand beside the box with thumb far from surface. | Flat-box side zones use top-edge pinch geometry; top/bottom caps remain fitted wraps. |
| Rubber balls `wde_57–76` | **Fixed** — fitted sphere zones | Old pose closed the hand into a fist around/hiding the ball with thumb 5 cm away. | All sphere zones use fitted digit solver with palm on sphere, wrapped fingers, opposing thumb. |
| Frog `wde_150` | **Fixed** — fitted horizontal side wraps + top/bottom caps | Old side pose put palm beside the cube with straight-looking curled fist and thumb off object. | Side zones use horizontal tangent/thumb-up wrap frames and fitted digits; caps remain fitted wraps. |
| Folded wardrobe shirts `wardrobe-shirt-1/2/3` | **Fixed** — top-edge pinch | Old edge zones had reach 0.162 m, leaving a vertical fist beside the folded box. | Top-edge pinch zones with fitted fingers/thumb, palm above edge. |
| Hanging shirts `wardrobe-hanging-shirt-1/2/3` | **Fixed** — fitted hanger hook + body wrap | Old hanger zone reach 0.169 m and capture harness tangent flip floated the hand ~10 cm above the hook; hook fingertips were 9–10 cm off surface. | Hanger zone anchored on the real top bar, fitted digits to the hook colliders; capture harness uses the same canonical zone frame as the test. |
| Shoe box `wardrobe-shoe-box` | **Fixed** — top-edge `flat_edge` pinch | Old across-edge pose put the hand under the box corner with little visible grip. | Top-edge pinch with fitted flat-edge digits. |
| Hat `wardrobe-hat` | **Fixed** — top-edge `pinch` | Old block side grip pressed a vertical slab on the side of the hat. | Top-edge pinch on the visible rim. |
| Scarf `wardrobe-scarf` | **Fixed** — top-edge `pinch` | Old block wrap gripped the side face like a wall. | Top-edge pinch with fitted fabric digits. |
| Storage boxes `wardrobe-storage-box-1/2` | **Fixed** — top-edge `flat_edge` pinch + face wrap zones | Old block side grip pressed the side of the large box; face centers are still needed by carry-stack gameplay. | Top-edge rim zones drive the screenshot/QA scenarios; fitted face wrap zones remain for gameplay grabs at the box face. |

### Framework fixes

- **Digit-fitting contact solver (`src/avatar-hands.js`):** authored and adaptive `contact_grip` holds with `fit: true` now fit each finger with a collision-aware joint-angle search over flexion/splay targets, and fit the thumb to a reachable surface point opposite the fingers. It handles closed/folded digits that the old single-extension `fitThumb` path could not reach, enforces collider + visual-proxy clearance, and uses the cloth core's oriented visual proxy for soft props. Adaptive holds synthesize the same fitted contact with a pose-relative cache so they re-fit when the object settles relative to the hand.
- **Soft cloth surface (`src/bedroom-physics.js`, `src/grip-pose.mjs`):** fixed/adaptive hand poses for soft props carry the real oriented visual grasp proxy; border helpers use the core cloth's proxy so fingers clear both the physical border collider and the visible cloth.
- **Capture harness (`tools/hand-qa/capture-drawer-grips.mjs`):** renders `physics.handOnObject()` from the canonical authored zone frame; test asserts the capture grip equals the tested grip. Added regression assertions for zone, wrist and orientation equality.
- **Zone table (`src/bedroom-grips.mjs`):** added `surfaceGrip` contact fit descriptors, flat-box top-edge pinch side zones, horizontal side wraps for chunky blocks, fitted fabric/border zones, and top-edge pinch helpers for wardrobe contents.
- **Existing soft-cloth physics fix retained:** held soft borders still use the anchor inertia scaling and skip held-body bend torque so freed cloth cannot spin the held border out of the hand.

## Evidence

- Machine-readable rows: [drawer-contents-grips.json](evidence/grips/drawer-contents-grips.json)
- Capture manifest: [manifest.json](evidence/grips/manifest.json)
- Held-in-hand studio screenshots (46 objects, right hand, authored representative zone): [evidence/grips/](evidence/grips/) — generated with `node tools/hand-qa/capture-drawer-grips.mjs` using the Vite dev page + headless Chromium/CDP hand-QA plumbing. Each PNG renders the actual runtime prop geometry/materials plus the actual posed avatar hand mesh posed through `physics.handOnObject()`; the full script completed 46/46 captures.

## Test run

- `node --test tests/drawer-contents-grips.test.mjs` — 92 tests pass (46 objects × 2 hands; 406 scenario holds + 64 rejected-pinch checks).
- `npm test` — full suite passes: 1261 tests, 1261 pass, 0 fail.

## Files changed

- `src/bedroom-grips.mjs` — contact-fit grip descriptors, flat top-edge pinch sides, horizontal block wraps, fitted fabric/border zones, top-edge wardrobe grips, storage face-wrap compatibility zones.
- `src/avatar-hands.js` — fitted digit/thumb solver for `contact_grip.fit`, visual-proxy clearance, adaptive fitted contact with pose-relative caching.
- `src/grip-pose.mjs` — carries fitting flags/custom thumb directions on authored contact grips.
- `src/bedroom-physics.js` — attaches oriented visual cloth proxy to fixed/adaptive soft holds so rendering and collision checks use the real fold.
- `tests/drawer-contents-grips.test.mjs` — strengthened rendered-pose contact/palm/opposition/curl/visual-clearance assertions, capture-pose equivalence assertions, and updated wardrobe scenarios.
- `tools/hand-qa/capture-drawer-grips.mjs` — canonical zone-frame + `physics.handOnObject()` capture pose (identical to gameplay/test).
- `docs/pietra-bedroom/GRIP-QA.md` — this report with per-object visual verdicts.
- `docs/pietra-bedroom/evidence/grips/` — 46 recaptured PNGs, `manifest.json`, `drawer-contents-grips.json`.
- `docs/evidence/hand-grips/bedroom-grips.md` — regenerated by the existing `tests/bedroom-object-grips.test.mjs` after the zone retunes.
