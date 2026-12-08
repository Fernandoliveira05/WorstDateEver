# Character assets

Every character in the game is now modelled by the team. The sourced
(Quaternius bank) character models — Caio, Rafa, Luiza, PlayerMan, PlayerWoman,
JacketMan, JacketWoman, FormalMan and FormalWoman — were removed from the game
in the `feat/new-maps-characters` asset swap and their GLBs deleted.

## Teammate-modelled characters

Modelled and rigged by teammate **Isadora Gatto** ("Isa"). The date cast uses
the team's best-quality models, and the venue staff/extras are the team's
rigid-part sculpts skinned to the shared skeleton.

| In project | Source (.blend) | Build script |
|---|---|---|
| `Bia.glb` (Paty, the bistro date) | `paty-suavizada.blend` | `tools/build-paty-date.py` |
| `Cowgirl.glb` (the bar date, Boiadeira) | `cowgirl.blend` | `tools/build-new-characters.py` |
| `Roxo.glb` (the picnic date, Esquerdomacho) | `roxo.blend` | `tools/build-new-characters.py` |
| `Topete.glb` (the sushi date, Menzinho) | `topete.blend` | `tools/build-new-characters.py` |
| `Kenji.glb` / `Yuki.glb` | `japones-01-kenji-garcom.blend` / `japones-02-yuki-garconete.blend` | `tools/build-venue-npc.py` |
| `Tiago.glb` / `BiaWaitress.glb` | `almoco-01-tiago-garcom.blend` / `almoco-02-bia-garconete.blend` | `tools/build-venue-npc.py` |
| `BarGuest.glb` / `BarBlond.glb` | `bar-01-cliente.blend` / `bar-02-cliente-loira.blend` | `tools/build-venue-npc.py` |
| `ParkRedhead.glb` / `ParkCap.glb` | `parque-01-garota-ruiva.blend` / `parque-02-rapaz-bone.blend` | `tools/build-venue-npc.py` |

Cowgirl, Roxo and Topete are Catmull-Clark subdivided (`tools/build-new-characters.py`)
so they hold up in date close-ups: ~18–22 k triangles, under the 30 k budget.

The park dalmatian (`public/assets/park/dalmatian.glb`) was modelled by
teammate **Pietra** and is built by `tools/build-park-dog.py`.

## Corridor creature

`CorridorCreature.glb` is adapted from Grab3D's [Horror Monster](https://grab3d.com/models/creatures/horror-monster/).
The original is AI-assisted and released under [CC0 1.0](https://grab3d.com/dl/horror-monster/LICENSE.txt).
It has no teammate equivalent, so it stays as the corridor horror monster.
The browser copy uses a reduced mesh with the original textures removed; the
game applies the corridor lighting material.
