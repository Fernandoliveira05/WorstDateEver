# Opening cinematic: the bird

Workstream B. The bird is sourced from the internet and adapted: rig, animation
clips, runtime controller and evidence. It covers spec §3 and §10, and Cenas 01–07
of the script.

## Asset selection

The two candidates were downloaded and inspected in Blender 5.3. The render is
`evidence/bird/00-candidates-robin-top-sparrow-bottom.png`.

| | **Soltorch "American Robin" (chosen)** | vinish.dev "House Sparrow" (rejected) |
|---|---|---|
| Source | soltorchgames.itch.io/animated-low-poly-bird-sample | vinish-models.pages.dev/birds/house-sparrow.glb |
| License | Soltorch asset license: commercial use, modification, no credit, ship-in-product only | CC BY 4.0 |
| Triangles / materials | **1,424 / 1** (256² palette texture, flat shaded) | 47,279 / 7 (normal maps, clearcoat) |
| Rig | 53 bones: 3-bone neck, head, beak, shoulder/base/mid/tip wings, 5 feather groups per wing, tail base and tail L/R/centre, leg IK, **3-segment front toe plus 3-segment hallux per foot**, `Wings_Folded` shape key | 54 bones, but **one `Toes` bone per foot**, so the feet cannot grip |
| Look | Angular, faceted and mature. Matches the game's low-poly guide | Rounded, soft and realistic. Reads as "cute" next to the game's characters |
| Clips | 20 hand-keyed clips (flap cycle, glide, idles, hops, flutter, …) | 6 clips |

The robin's genus, *Turdus*, is the same as the **sabiá-laranjeira**, Brazil's
national bird, which is common in urban gardens. Retinting the robin turns it
into a Brazilian urban bird without remodelling:
`evidence/bird/00-blender-sabia-retint-perch.png`.

The third suggested source, 3dassets.dev "Birds and Flying Creatures", was not
needed once the robin met every requirement.

### License caveat

The Soltorch license allows the bird to ship inside the game, but not the asset
files themselves. This GitHub repository is public, so only the game asset
`public/assets/bird/bird.glb` is meant to be committed. The source `.blend`, the
texture and the derived `tools/blender/bird/bird.blend` stay local; see
`tools/blender/bird/.gitignore`. The pipeline rebuilds them:

```sh
python3 -I tools/blender/bird/fetch_source.py                 # source -> tools/blender/bird/source/
blender -b --python tools/blender/bird/build_bird.py          # bird.blend + build/bird.raw.glb + bird.clips.json
node tools/blender/bird/optimize_bird.mjs                     # -> public/assets/bird/bird.glb (meshopt)
blender -b tools/blender/bird/bird.blend --python tools/blender/bird/check_contact.py   # toe/sill contact gate
```

## Rig changes

- The robin rig needed no new bones. Toes and the hallux already have three
  segments each.
- The cinematic clips are layered actions with two slots, one for the
  armature and one for the `Wings_Folded` shape key. Each is exported through a
  same-named NLA track pair, so a glTF animation carries both TRS and morph
  `weights`.
- In Landing and Brake_Flare, the body pitch sits on the **Body** bone, not
  on Root. Root carries the IK foot targets, so pitching it would rotate the
  toes into the sill.
- `export_anim_slide_to_zero` makes loops start at t = 0. Constant scale
  channels and their samplers are stripped during optimisation.

## Clips

All clips run at 24 fps.

| Clip | Seconds | Loop | Notes |
|---|---|---|---|
| Idle | 5.00 | ✓ | Soltorch ground idle (breathing and looking around) |
| Fly_Flap | 0.667 | ✓ | Soltorch flap cycle with a consistent leg tuck. One beat is 0.667 s |
| Fly_Glide | 2.00 | ✓ | Wings almost fully spread with a slight dihedral, slow breathing undulation and tail corrections |
| Bank_Left / Bank_Right | 2.00 | ✓ | Glide with an 18° roll baked into Root (`left_wing_down_deg` ±18). The inner wing tucks, the outer wing reaches, the tail twists and the head counter-rolls to stay level |
| Descend | 2.00 | ✓ | Wings swept and raised, nose down 12° (`nose_up_deg` −12), head pitched to look at the street |
| Brake_Flare | 0.667 | ✓ | Body up 32° about the hips, wings forward with a high angle of attack, primaries and tail fanned, legs reaching and toes open |
| Landing | 2.167 | – | **Root motion.** Starts 0.90 m behind and 0.34 m above the contact point and eases in at 2.31 m/s. The flare builds to two and a half braking beats; the legs extend and the toes open. **Contact is at 0.833 s** (frame 20). After that come absorption, a balance wobble, the wings held high and then folded (shape key 0→1), and the toe grip. It ends exactly on the perch pose |
| Perch_Idle | 5.00 | ✓ | Soltorch idle with the feet pinned and the toes gripping |
| Head_Turn | 5.00 | – | Quick avian snaps: left 62° (street), right 70°, centre, then a long curious tilted look into the room |
| Takeoff | 1.917 | – | Root motion: crouch, lean, wings open, push at 0.417 s, flapping climb to (0, 0.45, 1.3) m |
| Hop_In | 2.083 | – | In place; the runtime moves the bird. Crouch, liftoff at 0.25 s, three short beats, legs forward, touchdown at 1.417 s, wing fold and wobble |

`public/assets/bird/bird.clips.json` stores the same timings (contact and
liftoff/touchdown times, landing offset and entry speed). The runtime reads it,
so re-authoring a clip never needs a code change.

## GLB

`public/assets/bird/bird.glb`:

- 445 KB (181 KB gzipped).
- 1,424 triangles, 1 skinned mesh, 1 material (`Bird_Mat`).
- 256² PNG, 53 joints, 1 morph target (`Wings_Folded`).
- 12 animations.
- `EXT_meshopt_compression` + `KHR_mesh_quantization`, decoded by the game's existing `MeshoptDecoder`.

`npx gltf-transform inspect public/assets/bird/bird.glb` validates it.

**Axes and scale:**

- +Y is up, **+Z is forward (beak)**, +X is the bird's left wing.
- 1 unit = 1 m, at real sabiá size: about 0.19 m long, about 0.36 m wingspan when spread.
- The origin is between the feet, on the contact plane.

## Runtime API (`src/cinematic/`)

- `bird-flight-path.mjs` (pure): `createFlightPath(points)` builds a
  centripetal Catmull-Rom curve parameterised by arc length.
  `createSpeedProfile(length, speed | [[fraction, m/s]…])` gives
  `distanceAt(t)` and `duration`. `flightPose(path, s, v)` returns position,
  yaw and pitch, plus a coordinated-turn bank `atan(v²κ/g)`. `landingEntry(sill, meta)`
  and `hopArc` cover landing and hops. Euler order is **YXZ**:
  - yaw 0 faces +Z;
  - **pitch > 0 is nose down**;
  - **roll > 0 lifts the left wing**.
- `bird-sequence.mjs` (pure) holds deterministic, seekable choreography.
  `evaluate(t)` returns `{phase, position, rotation:{yaw,pitch,roll}, speed, clips:[{name,time,weight}]}`.
- `bird-animation-controller.js`: `createBirdAnimator(THREE, root, animations)`
  with `setPose(entries)` (deterministic weights, normalised) or
  `play(name, {fade, timeScale, loop})` + `update(dt)`. A-Frame component
  `bird-animation-controller` (`registerBirdAnimationComponent(AFRAME)`).
- `bird-controller.js`:
  - `await loadBird(THREE, gltfLoader)` loads `assets/bird/bird.glb` and
    `bird.clips.json`; for an already-loaded glTF, use
    `createBirdController(THREE, gltf, meta, {scale})`.
  - The returned controller exposes:

  ```js
  bird.object3D                                   // add to the scene
  bird.setRoute(points, { speed: [[0, 8], [1, 6]], flaps: [{ at: 1.2, beats: 2 }],
                          maxBank: 38, brakeDistance: 3.2, approachLead: 1.6 })
  const L = bird.landAt({ position, normal, edgeInset })  // -> {contact, yaw, entry, direction, speed, contactTime}
  bird.headTurn(t)                                // seconds on the bird clock
  bird.hopInto({ position, forward }, t, { height: .12 })
  bird.takeoff(t)
  bird.marks()   // {routeEnd, brakeStart, contact, landed, headTurnStart/End, hopStart, hopLift, hopTouch, hopEnd, ...}
  bird.play(); bird.pause(); bird.seek(t); bird.update(dt)   // update returns the evaluated frame
  bird.phase     // 'flight' | 'braking' | 'landing' | 'settling' | 'perched' | 'hopping' | ...
  bird.getHeadPose(outVec3, outQuat, { ahead: .045, above: .024 })   // bird-POV camera pose (camera looks -Z)
  ```

  - A-Frame component `bird-controller` (`registerBirdControllerComponent(AFRAME, () => loader)`)
    exposes the controller as `el.bird`.

### Landing on the real window (for the opening sequence)

- `landAt.position` is the contact point on the sill top.
- `normal` is the **outward** wall normal (window → street). The bird lands
  facing `-normal`, into the room.
- `landAt` appends a straight final approach of `approachLead` metres to the route,
  ending at `entry = contact + R(yaw)·(0, 0.34, −0.90)` in the Landing clip's
  entry direction. It also decelerates to the clip's 2.31 m/s over `brakeDistance`,
  playing Brake_Flare with its phase aligned to Landing frame 0, and levels pitch
  and roll.
- At the hand-off, the object jumps to the sill while the root motion keeps the
  mesh where the route left it. The test checks that the mesh moves less than 1 cm.
- No position is ever teleported.

**Contact rules:**

- **Keep the contact point within about 5 cm of the sill's outer edge.**
  `edgeInset: .035` with `position` on the outer edge is the recommended setting.
  At touchdown the tail hangs down to about 44 mm below the sill top, 84–121 mm
  behind the feet. It must hang outside the wall.
- `bedroom-anchors.mjs` currently sets `opening.window_landing` 0.07 m inside the
  outer face. Moving it to 0.035 m is recommended.
- The sill should be at least 0.10 m deep.

**Shot 02 (into the bird's view):** blend the camera from a trailing offset
toward `getHeadPose()`. The default pose sits above and past the beak tip, so a
camera with `near = 0.025` never renders the bird's own head. Increase `ahead` to
hide the beak completely.

**Cena 07:** `hopInto(target, t)` hops from the sill to any perch inside the
room, for example the window stool, desk or bed foot. Use Takeoff to fly out of
frame instead.

## Preview and evidence

```sh
npx vite --port 5182      # http://localhost:5182/bird-preview.html
node tools/blender/bird/shoot_preview.mjs   # screenshots + in-engine contact report
```

`bird-preview.html` has two modes:

- `?clip=<name>` plays one clip;
- `?seq=1` plays the whole flight, brake, landing, perch, head turn and hop.

Further parameters: `&t=<s>` freezes time, `&cam=`
`orbit|back|side|q|follow|track|pov|sill|feet|sillwide|inside|room`. It has a fake
wall and window: the sill top is at y = 3, the street is −Z, and an inner desk
serves as the hop target.

`docs/opening-cinematic/evidence/bird/` holds the evidence:

- 00-*: Blender candidate comparison, retint and Landing filmstrip.
- 01–08: glide from behind with wings open, flap down/up, bank, descend, brake flare three-quarter and side.
- 10–23: sequence frames: follow, POV, POV toward the window, braking reveal,
  legs reaching, foot contact, stabilising, wing fold, perch, toe-grip macros,
  head left/right/inside, hop airborne and hop landed.
- `report.json`: in-engine contact check from three.js CPU skinning of the
  shipped GLB. Toes stay within 0.6 mm of the sill top while perched, and no
  vertex over the sill or wall goes below it.

The Blender gate `check_contact.py` measures toe height against the contact
plane for Landing (after contact), Perch_Idle, Head_Turn and Hop_In, and fails
below −2 mm. Current values are −0.46 mm while perched.

## Known gaps

- The bird has not yet been integrated into the real city route or bedroom
  window; that is workstreams A and C. The route above is a stand-in.
- Hop_In lands with the root on the target plane. The caller must pick a target
  on a real surface.
- After Takeoff the bird flies straight ahead (Fly_Flap) at 3.2 m/s with no
  route.
- Foot contact uses a fixed pinned stance. A sill sloped by more than a few
  degrees would need a per-foot IK raycast.
- The bird needs testing on Quest 3. At 1.4k triangles, one skinned draw call
  and 12 clips, it should be negligible, but that is not measured.
