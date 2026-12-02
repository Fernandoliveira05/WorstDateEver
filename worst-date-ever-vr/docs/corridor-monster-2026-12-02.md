# Corridor monster + darker candy effects — 2026-12-02

## What changed

- Replaced the procedural corridor creature with a rigged, animated, **very
  thin and tall** monster imported from a CC0 source.
- Replaced its head face with the user-provided eyes-and-grin face mask.
- Made the candy date effects much darker and added rare, brief glimpses of
  **only the monster's eyes and grin** in the date venue.
- Added a `setFlicker(level)` hook so the corridor-lighting work can make the
  monster appear between flickers.

## Model source and license

| Item | Value |
| --- | --- |
| Body | “3D Horror Game Monster” by **HorrorGameMaker.com** |
| Source | OpenGameArt.org (CC0 / public domain; credit optional) |
| Rig / clip used | `Poses/Idle.fbx`, 70-joint deform skeleton, `Idle` clip (3.25 s) |
| Skin source | `Colors/Black/test_StingrayPBS1SG_AlbedoTransparency.png` + `..._Normal.png` |
| License note | See `public/assets/bedroom/monster/ATTRIBUTION.md` |

The original albedo has red blood splatter. It is **not** shipped as-is. The
build converts it to grayscale and compresses it to 4–13% sRGB brightness, so
the body is a near-black charcoal silhouette. The only self-lit pixels on the
monster are the eyes and grin from the user's face image.

## Reproducible build

```bash
# 1. Generate the dark skin, normal map and face mask (needs Pillow)
python3 tools/build-corridor-monster.py --textures

# 2. Import the FBX, apply the body proportions/material and export the GLB
blender -b -P tools/build-corridor-monster.py
```

Set `WDE_MONSTER_SOURCE` to the downloaded `ogamonster` folder if it lives
somewhere other than the default scratch path. The script:

1. Imports `Idle.fbx` and keeps `Creature1` + `Armature.002`.
2. Keeps the original inverse-bind matrices; the **armature node** gets a
   non-uniform scale (`x0.60`, depth `x0.74`, height `x~1.19`) instead of
   deforming skinned vertices. This makes the silhouette thin and 2.22 m tall
   without breaking the idle clip.
3. Builds a single Principled material with the darkened albedo + 1024 px normal
   map, roughness `0.88`, metalness `0`.
4. Exports `public/assets/bedroom/monster/corridor-monster.glb` with the `Idle`
   animation and embedded textures.

### Sizes

| File | Size |
| --- | --- |
| `corridor-monster.glb` | ~1.98 MiB (limit 3 MiB) |
| `skin-dark.png` | ~212 KiB (1024 px) |
| `skin-normal.png` | ~1.4 MiB (1024 px) |
| `face-mask.png` | ~167 KiB (1024×1024 RGBA) |

Only the GLB + face mask are loaded at runtime; the two skin images are the
build intermediates/embedded copies.

## How the face is mounted (and why it does not z-fight)

`src/corridor-creature-model.js` computes the skinned rest pose at load time,
then finds the skull-only bounds from the vertices above 2/3 of the head height.
It creates a curved `PlaneGeometry` (`18×18` segments) bowed 2 cm at the edges
and mounts it:

- **8 mm in front** of the skull's front-most skinned vertex,
- on the head bone closest to that face centre (`joint20` in this rig) via
  `Object3D.attach`, so idle sway moves the face with the head,
- as an additive, unlit `MeshBasicMaterial` (`depthWrite: false`,
  `polygonOffsetFactor: -2`, `polygonOffsetUnits: -2`), with the texture's
  alpha set from the bright pixels.

The black void is transparent, so the face reads as two floating eyes and a
jagged grin. Because the plane is physically offset and uses polygon offset,
it cannot z-fight with the skull. The rest of the head is the near-black body
material. The date glimpse reuses the same `face-mask.png` on a separate
additive plane, so it also shows only eyes + grin, never the lit body.

## Corridor scare integration

`src/bedroom-upgrade.js` keeps the public timing API:

- `scare(elapsed, always)`, `queuedUntil`, `creatureSight`, the piano cue and
  the `reveal` / `lean` / `turn` / `breathing` uniforms are unchanged.
- The old procedural creature is built as a **fallback** and is swapped out as
  soon as the GLB loads. If the GLB fails, the fallback remains, so the scare
  still works.
- The GLB is 2.22 m tall and is placed at the existing corridor-bend transform
  (`corridorX, .032, 4.67`) facing the player.
- `creatureSight.y` moved to `2.05` to match the taller head.

### Flicker hook (for the corridor-lighting agent)

```js
const corridor = upgradeBedroom(...); // returned object
corridor.setFlicker(level);           // 0 = darkness, 1 = full light
```

Mapping used by the scare:

- body opacity: `presence * (0.08 + 0.92 * (1 - flicker))`
- face opacity: `presence * (0.55 + 0.45 * (1 - flicker))`

So the body is fully present in the dark and fades out in the light, while the
eyes/grin remain readable. If nobody calls the hook the level defaults to `0`
(dark), which is the desired scare state.

## Darker candy date effects

`src/date/candy-effects.mjs` and `src/candies.mjs` now expose a darkness value
per candy:

| Candy | `darkness` | Notes |
| --- | --- | --- |
| Paçoca | `1.00` | nightmare extreme |
| Tamarindo | `0.85` | psychedelic hue + rain |
| Morango | `.80` | dreamlike rose |
| Hortelã | `.82` | mint |

- Base lights are multiplied down to a **4% floor** at full paçoca darkness
  (`DARKNESS_LIGHT_FLOOR = .04`; the old effect kept 7%).
- Material colours are pulled toward `#030205`, emissive values are cut, fog
  density rises, and a radial **vignette** overlay is attached to the camera.
- A warm spotlight + a soft local point lamp keep the date's face and the table
  edge readable enough to keep playing.

### Glimpse timing (pure, tested functions)

```js
GLIMPSE_TIMING = { minGap: 10, maxGap: 25, minDuration: .6, maxDuration: 1.5 }
glimpseGap(random)        // 10–25 s
glimpseDuration(random)   // 0.6–1.5 s
glimpseAllowed({ active, reduced, minigame })
createGlimpseScheduler({ random })
```

- First glimpse can only happen after the candy onset is 42% complete.
- Gaps are 10–25 s; each stare lasts 0.6–1.5 s with a ~0.18 s fade.
- The countdown pauses while `canGlimpse()` is false; a running glimpse is cut
  immediately if a QTE/minigame starts.
- **Reduced effects suppress glimpses entirely** (tested).
- Placement: 1.55–3.0 m behind the date plus a lateral offset, at 1.35–1.70 m
  height, always at least 2.5 m from the player camera, facing the player. It
  therefore reads as a doorway/corner stare, never as a face pasted over the
  date or the player.

`src/date/venue.js` only sets the hook around the existing call:

```js
candyGlimpseAllowed = !qteActive && !physicalScene.state() &&
  !(beat && ['qte', 'animate', 'choice_window'].includes(beat.phase));
candyEffects.tick(dt);
```

## Verification

- `npm test`: **325 pass, 0 fail** (new coverage for the GLB budget/rig/clip,
  face mask crop/alpha, no-red skin, timing bounds and minigame/reduced
  suppression).
- `npm run build`: passes (Vite, 116 modules).
- Headless renders (saved in the session scratchpad):
  - `monster-corridor.png` — thin monster at the door, eyes + grin reading in
    the dark.
  - `monster-glimpse.png` — dark date venue with only the eyes/grin behind the
    date.

## Left undone / notes

- Only the `Idle` clip is exported. Walk/Run were skipped because the scare is
  a short stationary reveal and the task asked to keep assets light.
- Corridor lights, doors, shell and candy-machine visuals are owned by the
  concurrent agent; this change only exposes `setFlicker()` and documents it.
- `public/assets/bedroom/Characters/CorridorCreature.glb` is legacy and remains
  unused rather than deleting another agent's asset.
- The face image is user-provided and is kept as `face-source.png` alongside the
  processed `face-mask.png`.
