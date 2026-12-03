# Character assets

The ten character models are by Quaternius and use [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Source packs: [Ultimate Modular Men](https://quaternius.com/packs/ultimatemodularcharacters.html) and [Ultimate Modular Women](https://quaternius.com/packs/ultimatemodularwomen.html).

The Unity copies use softened surface normals and matte material settings.

| In project | Source model |
|---|---|
| Caio.glb | [Hoodie Character](https://poly.pizza/m/gKLBoRsyKe) |
| Rafa.glb | [Casual Character](https://poly.pizza/m/kZ3DmIoGip) |
| Bia.glb | [Animated Woman](https://poly.pizza/m/nIItLV9nxS) |
| Luiza.glb | [Adventurer](https://poly.pizza/m/ZwF0K7WBmu) |
| PlayerWoman.glb | [Animated Woman](https://poly.pizza/m/qJ2gsTUBHL) |
| PlayerMan.glb | [Beach Character](https://poly.pizza/m/DojKLcO34E) |
| JacketWoman.glb | [Punk](https://poly.pizza/m/djXoqejw6w) |
| JacketMan.glb | [Punk](https://poly.pizza/m/BTALZymknF) |
| FormalWoman.glb | [Suit](https://poly.pizza/m/sOUciDsoVV) |
| FormalMan.glb | [Business Man](https://poly.pizza/m/JFrLIKqvCH) |

## Teammate-modelled characters

`Cowgirl.glb`, `Roxo.glb` and `Topete.glb` were modelled and rigged by teammate Isadora Gatto for the project. Their source `.blend` files live in `assets/characters-src/`, and `tools/build-new-characters.py` adapts them to the shared character pipeline (Quaternius bone names, `Walk` / `Idle` clips, relaxed idle pose).

## Corridor creature

`CorridorCreature.glb` is adapted from Grab3D's [Horror Monster](https://grab3d.com/models/creatures/horror-monster/).
The original is AI-assisted and released under [CC0 1.0](https://grab3d.com/dl/horror-monster/LICENSE.txt).
The browser copy uses a reduced mesh with the original textures removed. The game applies the corridor lighting material.
