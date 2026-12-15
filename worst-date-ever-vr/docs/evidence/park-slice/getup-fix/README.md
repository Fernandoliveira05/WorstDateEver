# Floor-seated get-up, X eyes and flinch: before / after

These runs use the live park picnic (venue `cafe`, variant `picnic`, Roxo on the floor cushion) in headless Chromium. Every step is a real `date.tick(1/60)`.

- **Harness:** `tools/hit-qa/getup-live.mjs --scenario back|front|side|flinch`
- **Before:** base `127af7d`
- **After:** this branch

Each scenario folder keeps its per-tick `metrics.json`. The raw PNG frames were dropped (about 140 MB); the harness regenerates them. The contact sheets in `sheets/` show the frames, sampled evenly from the eye camera (the player's seat) and the side camera.

How each fall is produced: a head knockout through the reaction machine, then rig impulses in the actor frame (see `PUSH` in the harness). While he is down, a re-hit plus a head knock checks two things: the getUp deadline doesn't move, and the X eyes come on.

## Get-up (live, worst frame during getUp + recovery)

| metric | back before → after | front before → after | side before → after |
|---|---|---|---|
| lowest bone y (m) | **−0.253** → 0.035 | **−0.315** → 0.043 | **−0.324** → 0.062 |
| lowest skinned vertex y (m) | **−0.354** → −0.044 | **−0.372** → −0.040 | **−0.382** → −0.044 |
| head mesh → player head (m) | 0.864 → 1.149 | **0.087** → 0.730 | **0.087** → 0.729 |
| max root step / tick (cm) | **4.0** → 2.0 | **5.9** → 2.0 | **5.8** → 2.0 |
| max bone turn / tick (°) | **30.9** → 3.5 | **129.4** → 3.9 | **129.5** → 3.4 |
| X eyes after recovery | **on** → off | **on** → off | **on** → off |
| glasses → Head bone | rigid | rigid | rigid |

Notes:
- The vertex minimum of about −4 cm is the physics downed pose itself; the downed frame shows the same value. The idle seated pose sits at −1 cm.
- In the before runs, the get-up clip blends from the limp pose straight through the ground. On the front and side falls the head then sweeps into the camera; see frames 010–015 in `sheets/front-before-eye.jpg`.
- In the after run, the front fall (face down, head toward the player) first slides back a few cm. He sits up once his head clears the 0.6 m + 0.12 m soft zone, or after 2.5 s. That recovery ends at 3.8 s; back and side end at 1.5 s.

Sheets: `sheets/{back,front,side}-{before,after}-{eye,side}.jpg`.

## Flinch (synthetic ImpactEvents, severity 0.3)

| region | peak bone deviation before → after | peak watch-point travel before → after | time to peak |
|---|---|---|---|
| torso | 5.5° → 13.8° | 4.9 → 18.4 cm | 0.33 s → 0.07 s |
| armL | 5.3° → 30.0° | 5.9 → 24.3 cm | 0.33 s → 0.07 s |
| legR | 5.4° → 19.4° | 7.7 → 24.1 cm | 0.10 s → 0.07 s |

After the change:
- Every limb hit also recoils the upper body away from the impact.
- The flinch decays to zero by the end of the hold.
- It only runs in the `flinch` state.

Sheets: `sheets/flinch-{before,after}-eye.jpg`.

## Findings

- **X eyes stuck on:** venue never passed `onAnimated`, and nothing ever called `onX(false)`. The machine now clears them when getUp ends, and in `stop()`.
- **"Detached glasses":** the glasses (`Roxo_10`, material `P1_oculos`, 270 vertices) are 100 % Head-weighted in the GLB, so they ride the head in every pose. The glasses-to-Head offset stays constant at 0.5331 in every run. The QA report most likely mistook the crown seen at an angle.
- **Not checked without a headset:** comfort of the 2 cm/tick slide at 72/90 Hz, and the stereo depth of the 0.6 m clearance.
