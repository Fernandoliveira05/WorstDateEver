# Corridor monster assets

## Body model

- **Asset:** “3D Horror Game Monster” (rigged gaunt humanoid, Idle/Walk/Run/Jump poses)
- **Author / credit:** HorrorGameMaker.com
- **Source:** OpenGameArt.org, `https://opengameart.org/` (downloaded 2026-12-02)
- **License:** CC0 / public domain. Credit is optional; it is recorded here anyway.
- **Files used:** `Poses/Idle.fbx`, `Colors/Black/test_StingrayPBS1SG_Normal.png`
  and `Colors/Black/test_StingrayPBS1SG_AlbedoTransparency.png` as the source for
  the darkened surface detail.
- **Rebuild:** `tools/build-corridor-monster.py`. Run the texture step with
  `python3 tools/build-corridor-monster.py --textures`, then export with
  `blender -b -P tools/build-corridor-monster.py`. The script is deterministic
  and documents the thinning/tallening factors.

The original albedo contains red blood splatter. It is **not** shipped as-is:
the build converts it to grayscale and compresses it to 4–13% brightness, so
the body reads as near-black charcoal and only the normal map supplies surface
detail. The only self-lit parts of the monster are the eyes and grin.

## Face

- **Asset:** `face-source.png` — supplied by the project owner for this feature.
  It is a black void with two staring human eyes and a huge jagged grin.
- **Processed asset:** `face-mask.png` (1024×1024 RGBA). The build crops the
  eyes + grin, keeps the teeth/eyes as the brightest pixels and makes the black
  void transparent. It is mounted as a curved additive face plate a few
  millimetres in front of the skull (with polygonOffset) so it cannot z-fight
  with the head and reads first in a dark corridor.

## Runtime files

| File | Purpose | Approx. size |
| --- | --- | --- |
| `corridor-monster.glb` | skinned body + Idle clip + dark material | ~2.0 MiB |
| `skin-dark.png` | 1024 px desaturated near-black albedo | ~210 KiB |
| `skin-normal.png` | 1024 px normal map | ~1.4 MiB |
| `face-mask.png` | 1024 px transparent face mask | ~210 KiB |
| `face-source.png` | original user-provided face | ~340 KiB |

The GLB stays below the 3 MiB budget for Meta Quest.
