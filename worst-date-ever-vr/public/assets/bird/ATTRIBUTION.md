# Opening-cinematic bird

`bird.glb` is derived from **"Animated Low Poly Bird – American Robin (Free)"** by
**Soltorch Games Inc.** (from the game *Look to the Birds*).

- Source: https://soltorchgames.itch.io/animated-low-poly-bird-sample
- Downloaded: 2026-12-10, `LookToTheBirds_FreeSample_AmericanRobin_v1.0.zip`
  (sha256 `bf13c091fc9df8171ef0de6bf562d96742451773bffd6046f3ce2cee06aa4ecb`)
- License: Soltorch Games asset license, full text in
  [LICENSE-soltorch-american-robin.txt](LICENSE-soltorch-american-robin.txt).
  Commercial use and modification allowed, no credit required (given anyway:
  "Birds by Soltorch Games"). The assets may only ship inside a product. They
  may not be redistributed as asset files, and may not be used to train
  generative models.

Changes made for Worst Date Ever (`tools/blender/bird/build_bird.py`):

- The texture is retinted from an American robin to a **sabiá-laranjeira** (*Turdus
  rufiventris*, same genus): an olive/grey-brown head and back, a muted rufous
  belly, and an olive-yellow beak.
- Twelve cinematic clips are authored on the original 53-bone rig from Soltorch's
  hand-keyed poses: Idle, Fly_Flap, Fly_Glide, Bank_Left, Bank_Right,
  Descend, Brake_Flare, Landing, Perch_Idle, Head_Turn, Takeoff and Hop_In.
- The asset is exported as meshopt-compressed glTF.

The original `.blend`, the loose texture and the derived `bird.blend` are not
committed, because this repository is public and the license forbids
redistributing the asset files. `tools/blender/bird/fetch_source.py` downloads the
source again.
