# Park slice visual QA (HEAD `127af7d`, 2026-12-14)

Who did what:
- Captures and numeric checks: DeepSeek workers VQA-A (clips), VQA-B (physics/reactions) and VQA-C (scene/dog/faces/VFX/HUD). They cannot see images.
- Every verdict below comes from the orchestrator viewing the frames, frame by frame for animations.
- Raw captures: `/tmp/claude-1000/-home-archvarius-Desktop-projects-Faculdade-WorstDateEver/c4cd767a-3587-4ca8-a541-bb47aa12311e/scratchpad/visual-qa/`.

Verdict key: **OK** = reads correctly · **WEAK** = works but reads poorly · **DEFECT** = visibly wrong.

## 1. Knockdown → re-hit → get-up (live build, player eye, 18 frames)

The harness hit the chest with a hand (severity .948, 7.6 m/s). State timeline:

| t (s) | Machine state |
|---|---|
| 20.22 | ragdoll |
| 22.63 | downed; `getUpAt` 26.63 |
| 23.30 | re-hit; `getUpAt` still 26.63 ✔ |
| 26.73 | getUp, clip `GetUp_From_Front` |
| 29.15 | animated (seated) |

Frame by frame:

| Frames | What I see | Verdict |
|---|---|---|
| 001–002 | Seated idle, cross-legged | OK |
| 003–004 | Red flash on the chest, torso rocks back, mouth opens | OK |
| 005–006 | Falls back and sideways to his left. X-eyes and chest redness are clearly visible at the player's distance | OK |
| 007–010 | Slumped on his side over his crossed legs. His **glasses come off the head and lie on the blanket** | WEAK (glasses detach, then pop back at 014/015) |
| 011–012 | Re-hit: a new red flash on the shoulder. Pose barely moves. The deadline is unchanged | OK |
| 013 | Get-up starts face-down. Hips at −1.8 cm, slightly below the floor | WEAK |
| **014** | **His head fills the player's view: the `GetUp_From_Front` path sweeps his head about 0.3 m from the player's eyes** | **DEFECT (serious, comfort/VR)** |
| **015** | **Snaps to a broken seated pose: hunched, elbows out, knees up, legs through the orange plate** | **DEFECT** |
| 016–020 | Normal seated idle again (one frame later) | OK |

Root-cause hypotheses (to confirm):
- The runtime uses **standing get-up clips for a floor-seated date**.
- The clip's forward lean and the actor's re-orientation toward the downed pelvis move the head into the player's space.
- No "recover to cross-legged" path exists, so the machine jumps from the end of a standing get-up to the seat IK pose with no blend.

Fix direction:
- Add a seated recovery: either a `GetUp_To_Seated` clip (lying → sit up → cross legs), or `GetUp_*` followed by `Sit_Down_To_Floor` with a crossfade.
- Clamp the actor's root and head so they stay ≥0.6 m from the player's head while recovering.
- Keep the glasses parented through the ragdoll, or blend them back.

## 2. Roxo clips, frame by frame (VQA-A: shipped `Roxo.glb`, front view at the player's 1.38 m / 1.2 m eye point plus side view)

The strips are in `visual-qa/A/<clip>-front|side.png`, and individual get-up and sit frames are in `visual-qa/A/frames/`. Numbers come from `A/metrics.json`.

| Clip | What I see, frame by frame | Numbers (VQA-A) | Verdict |
|---|---|---|---|
| `Seated_Laugh` | f0 neutral → f6–f18 head tips back with eyes squinted, one hand to the belly → f30–f35 settles. Reads as a laugh | No pops; loop seam 0.19° | **OK** |
| `Seated_CrossArms` | f4 hands come in → f12–f35 arms clearly crossed in front of the chest, left over right → f43–f47 uncross back to the knees. Reads clearly | Wrist pops 26–42°/frame at f5–6 and f43–47 (the arms snap in and out) | **OK**; ease the in/out |
| `Seated_Wave` | f3 the forearm swings up fast → f6–f30 hand beside the head waves side to side → f33–f35 drops. Reads as a wave | Forearm pops 39–64°/frame at f3–6 and f31–32; hand up to 5 cm inside the head (hidden by the hair) | **WEAK**: the raise and drop look snappy |
| `Seated_Dizzy` | The head rolls back and forth (f12–f24 tipped back, f41–f71 drifting down and to the side). Reads as woozy. The arms never move | Fore-aft 50° vs side-to-side 7.5°, so not a circular sway | **WEAK**: add lateral sway and a hand to the head or to the floor |
| `Seated_Disgust` | f4–f8 the head turns away and the eyes squint, then the pose is held. The arms rest on the knees the whole time. No recoil, no hand up | Wrists static; head +32° then frozen f20–47 | **DEFECT for its purpose**: the dog-poop climax relies on this clip, and at 1.38 m only the head moves |
| `Seated_Pain_Head` | Side view: both hands already at the head at f0 and held for 36 frames. Only the head bows a little. The hands are buried in the hair | Hands 19–24 cm inside the head volume; no raise | **WEAK**: no clutching motion; hands intersect the head |
| `Seated_CheckPhone` | Forearms raised in front of the chest for 72 frames, head down then up. There is **no phone prop**, so it reads as hugging the knees | Static hands; elbows at shoulder height | **WEAK**: needs a phone prop in the hand and lower elbows |
| `Seated_Point` | The arm reaches forward-down toward the blanket and stays out to the end | Arm at 89 % reach, 56° downward; ends still extended (seam 36°) | **WEAK**: pointing at blanket objects is fine, but there is no return, so the controller must blend it out |
| `GetUp_From_Front` | f0 prone → f10 push-up with hands on the floor → f19–f28 knees under → f33–f43 crouch and rise → f48–f57 upright. A clean, believable get-up | Wrist 7.7 cm through the floor at f7; feet drag 6.6 cm | **OK** as a clip. The in-game problem is how it is used (see §1) |
| `GetUp_From_Back` | f0 supine → f10–f14 sits up → f19–f28 lunge → f33–f43 rises from a crouch → upright. Readable, but no hand push-off. The lunge foot slides | Floor −2.6 cm at f24; feet slide 25–48 cm; wrist pops up to 80°/frame | **WEAK** |
| `Stand_Up_From_Floor` | Starts sitting with **legs straight forward, not cross-legged**, then rises almost straight up like an elevator: no forward weight shift, no hand push, the feet skate | Feet slide 39 cm without lifting; chest ≤10° | **DEFECT**: reads as levitating; the start pose doesn't match the cross-legged seat |
| `Sit_Down_To_Floor` | The mirror of the stand-up, with the same skating and floating | Same numbers | **DEFECT** |
| `Stand_Disgust_Leave` | f0–f6 recoils with the mouth open → f9–f16 turns his back by skating in place → f18–f39 stands frozen with his back to the player | Turns 120° by f16, then 24 frames frozen; both feet slide 21 cm | **WEAK**: no steps in the turn, no disgust gesture |
| `Stand_Dizzy`, `Stand_StepBack` | Not opened yet (metrics only) | Dizzy: arms out but static, fore-aft sway only. StepBack: hips back 18 cm, then return ✓; left foot slides 16 cm | Pending |

Applies to every seated clip: the authored legs are a **chair-sit** (knees at hip height, feet forward), not cross-legged. In-game the seat IK and upper-body mask override the legs, and the live frames show a correct cross-legged pose. This only matters for full-body playback such as `Stand_Up_From_Floor` and `Sit_Down_To_Floor`, whose start/end pose therefore doesn't match the seat.

## 3. Dog-poop event, full live sequence (VQA-C, 25 frames, `visual-qa/C/dog-event/`)

Event config:
- `dog_poop`, caio only, venue `cafe`.
- Minimum 60 s elapsed and 4 conversation turns; weight 2; cooldown 110 s.
- The global scheduler's first check falls at 60–90 s.

| Frames | What I see | Verdict |
|---|---|---|
| 010–011 | The dalmatian walks in on the leash next to its walker | OK |
| 012–014 | "Squat": the dog plays the **Sit** clip, which reads as sitting, not pooping | WEAK |
| 015–016 | A small brown poop appears on the grass about 2.3 s after the sit. Readable | OK |
| 018–020 | Grabbed from the ground, held and aimed at his face | OK (headless, so no hand is visible) |
| 021 | Hit: a weak throw at 1.76 m/s registers on the left leg (severity .07) and lands on the blanket in front of him. One duplicate bounce SFX | OK; minor duplicate sound |
| 022–026 | The face changes to brows down and a wide-open shout. Hands come up in front of the chest. Reads as **angry**, not disgusted (no nose wrinkle, no recoil away from the poop) | WEAK against "disgust" |
| Audio | 4.1 s positional line: "Isso é cocô?! Você jogou cocô em mim? Eu vou embora." A single line, **no insult and no complaining build-up** as the spec asks | WEAK against spec |
| 027 | Starts to stand: hovers in a half-crouch over the cushion with arms out | WEAK (the floating stand-up clip, §2) |
| 028–030 | Walks away with real strides. The path swings past the **player's right side at close range** before exiting | OK; check the route clearance |
| after | The poop stays on the blanket where it landed. The cushion is left behind | OK (the poop is meant to stay in the environment) |
| 031–033 | Date ends (`disaster`). Desktop: a white full-screen page with **tiny text**. World view: "ENCONTRO FRACASSADO" floats with **no backing panel and low contrast** against the sky and trees | DEFECT (readability) |

## 4. Faces at 1.38 m (VQA-C `faces/`; brow drift while pain is held = 0.000 m ✔)

| Expression | What I see | Verdict |
|---|---|---|
| Neutral | Painted mouth permanently open in an "O" with the tongue showing, so the neutral face reads as mildly surprised. This is the model's design | NOTE |
| Blink / mouth open | Clear | OK |
| X-eyes | Two bold black X's, very readable | OK |
| Dizzy spirals | Orange spirals above the head. Readable in a wide shot, but **small, and they get lost against the trees and sky** | WEAK |
| Pain (held) | Brows furrowed, both hands to the temples. Reads well | OK |
| Pain onset (10 frames) | The arms **fling out wide to the sides (seq 02) before reaching the head**: an odd "jazz hands" in-between | WEAK (fix the IK/blend path) |
| Disgust | Brows furrowed, arms stiff and out. Reads as **anger/tension, not disgust** | WEAK |

## 5. Hit VFX (VQA-C `hit-vfx/`)

| Effect | What I see | Verdict |
|---|---|---|
| Torso redness | Strong red-orange glow on the chest | OK |
| Arm redness | Red patch on the shoulder/upper arm | OK |
| Head redness (cheek blush) | **Barely visible** at 1.38 m | WEAK |
| Landing puff | Grey-white dust cloud on the blanket | OK |
| X-eyes | Clear | OK |
| Dizzy spirals | Small and faint against the background (see §4) | WEAK |

## 6. Date HUD (VQA-C `date-hud/`)

| Element | What I see | Verdict |
|---|---|---|
| Timer + relationship bars | Sit at the very top edge. On a 16:9 desktop the **timer digits are clipped by the top of the view** | DEFECT (desktop); headset placement needs checking |
| "Interagir" / "Centralizar" panels | Two dark panels float either side of his head and cover the background NPCs | WEAK (clutter) |
| Objectives panel (hold) | Readable list with Pendente / Cumprido (pink) states; 0/7 → 2/7 works. The header "meta … COMEÇO" has **overlapping characters**, which look like the goal count drawn over the stage label. The canvas text is soft | DEFECT (header overlap) |
| Relationship toast | Deltas next to the bars (+x). Small, but present | OK |
| Mic chip | "Aguardando resposta · M · Silenciar". Clear | OK |

## 7. Park life (VQA-C `park-overview/`)

- **No children** ✔ (every humanoid is 1.62–1.74 m tall).
- **Dog walker and dog:** the leashed dog follows the walker (gap ≤1 m) and passes through the player's view every loop ✔.
- **Joggers:** run at about 3 m/s on the track, but they are **only visible in the wide shot, never from the seated player view**.
- **Chatting pair and vendor:** both are static.
- **Verdict:** the view from the blanket is livelier than before, but still sparse. The joggers do nothing for the seated player. A second dog walker or a cyclist on a path in front of the player would help.
- **Ambience:** 7 positional emitters active at their anchors; the park bed and wind are room beds. ✔

## 8. Thrown-object knockdown, second run (VQA-B, crate to the head at 4.4 m/s, 26 + 9 frames)

| Frames | What I see | Numbers | Verdict |
|---|---|---|---|
| 001–006 | Head hit, he tips **backwards, away from the player**, and off the cushion. Side view: lying on his back past the blanket edge | Impact local dir front; fall moves hips/head backwards | **OK** (direction correct) |
| 007–013 | Downed, then re-hit | Deadline 25.25 before and after the re-hit | **OK** |
| **014–016** | Get-up starts: **he sinks into the ground**, and only his head and shoulders show behind the cushion | Hips 0.235 → **−0.124 m** for 13 ticks; root moves 0.107 m/tick | **DEFECT** |
| 017–020 | Crouch-hovers over the cushion, then sits | Wrist turns 30.9°/tick | WEAK |
| **021–026** | Seated again, but **the X-eyes are still on** after he has recovered, so he looks unconscious while sitting upright | — | **DEFECT** |

So the get-up problem changes with the fall: a forward/side fall sends his head into the player (§1), and a backward fall sinks him through the ground (here). Both runs end in an unblended seat. The X-eyes are not cleared when the recovery ends.

## 9. Localized reactions (VQA-B `reactions/`, 36 frames, player view)

| Hit | What I see | Numbers | Verdict |
|---|---|---|---|
| Head, medium (dizzy) | The head rolls and the hands come up to the chest for about 2.8 s, with faint spirals. No fall | Severity .277; dizzy for 2.8 s | **OK** |
| Torso | **No visible change between frames** | Torso peak 4.6° | **DEFECT against spec** (doesn't read) |
| Left arm | Barely visible | Peak 11.2° | **WEAK** |
| Right leg | Not visible from the player's seat (feet hidden by props) | Foot 26.8° | **WEAK** |

The spec says "hitting an arm should cause the arm to react". At the player's distance the flinch layer is too small. It needs roughly 3–4× the amplitude on the hit limb, plus a short recoil of the upper body away from the impact.

## 10. Ragdoll falls, stacks, bounce, hit matrix (VQA-B)

- **Falls (front/back/side, 39 frames): OK.** He goes limp and slides off the cushion onto the blanket or grass. No hyperextension, no joint-limit violations; lowest point −8 mm.
- **Stacks: OK.**
  - The board lifts with the cheese on it (17 mm drift), and the plate with its bread (10 mm).
  - The crate lifts, but loses a strawberry (worst drift 96 mm, one berry ends below the crate). That's the known thin-crate-wall collider issue; physically plausible, minor.
- **Bounce on grass: OK** (rebounds of 1–5 cm), with one exception: **a thrown crate comes to rest 49 mm below the ground** (clipping).
- **Hit matrix (27 throws): DEFECT.**
  - **5 misses**: strawberries to the head never register (3/3). The sensor sphere for the head is at the wrong height: y .72 vs the ragdoll head at y .995.
  - **12 of 22 hits are counted several times** (up to 8 impact events from one throw: the prop bouncing on the body). That multiplies the sound, the reaction and the relationship penalty.

## Priority fix list (from this review)

1. **Get-up recovery for the seated date** (§1, §8). Problems: the head enters the player's face; he sinks through the ground on a backward fall; he snaps into a broken pose; the **X-eyes stay on after recovery**. Needs a get-up-to-seated path, a ground clamp, a clearance clamp to the player, clearing X-eyes when recovery ends, and the glasses kept on.
2. **Hit detection** (§10): fix the head sensor height so light props register, and debounce impacts per prop and body so one throw counts once.
3. **Localized reactions** (§9): raise the limb and torso flinch amplitude so arm, torso and leg hits are visible at 1.38 m.
4. **`Seated_Disgust` + disgust face** (§2, §3, §4). This is the dog-event climax, and it currently reads as anger. Needs a recoil/lean away, a hand covering the nose or waving the smell off, a nose-wrinkle face, and a longer complaint with the insult the spec asks for.
5. **`Stand_Up_From_Floor` / `Sit_Down_To_Floor`** (§2, §3 frame 027): the floating stand. Re-author from cross-legged, with a weight shift, a hand push and planted feet.
6. **End-of-date panel readability** (§3) and the **objectives header overlap / clipped timer** (§6).
7. Weaker items:
   - `Seated_Wave`, `Seated_CrossArms` and `GetUp_From_Back` snap; ease them in and out.
   - `Seated_Dizzy` needs lateral sway; the dizzy spirals need to be bigger.
   - `Seated_Pain_Head` needs a raise; fix the wide-arm onset.
   - `Seated_CheckPhone` needs a phone prop; `Seated_Point` needs a return.
   - The dog squat needs its own pose.
   - Head blush needs more intensity.
   - Joggers are invisible from the seat.
   - Duplicate bounce SFX on the poop hit (fixed by the debounce in item 2).
   - A thrown crate rests 49 mm under the grass.

## Fix status (2026-12-15, merged into `feat/opening-cinematic`)
| # | Fix | Branch → merge | Verified |
|---|---|---|---|
| 1 | Seated get-up recovery: ground clamp, 0.6 m head clearance from the player, capped root/bone step, X-eyes cleared, glasses confirmed weighted to Head | F1 `t3/floor-seat-getup-recovery` | Contact sheets frame by frame (front/back/side) + live re-run on the merged build: lowest bone ≥ −0.005 m, nearest head mesh to the player 0.54 m (front) / 1.02 m (back), X-eyes off after recovery. The only large per-frame jumps are during the physics fall itself. |
| 2 | Hit sensors at body-part centres, swept CCD, one ImpactEvent per throw | F2 `t3/fix-impact-sensor-events` | 27-case matrix: 22/5/12 → 27/0/0 (hit/miss/duplicate). The live dog run registers exactly one hit. |
| 3 | Visible flinches (3–5× limb amplitude, torso recoil away from the impact) | F1 | `flinch-after-eye.jpg`: torso recoil is clearly visible; arm and leg are smaller but readable. |
| 4 | Disgust face (Roxo-only sneer, squint, asymmetric brows, head turned away ~39°) + authored dog sequence (startle → "troglodita" insult → jacket complaint → "Eu vou embora" → leaves) | F4 `t3/a973fb84` | Angry-vs-disgust pair and 10-frame hold read as revulsion. Live re-run: lines in order, result `disaster`, end-screen text correct. Mouth is still an open "O". |
| 5 | Re-authored Seated_Disgust, Stand_Up_From_Floor, Sit_Down_To_Floor, Stand_Disgust_Leave, both get-ups, Wave/CrossArms/Pain_Head/Point/Dizzy/CheckPhone; dog `Squat` | F3 `t3/63d9f76e` | Blender sheets frame by frame. Wired into the departure by F6 (`t3/3ba5cbe6`): Stand_Up_From_Floor → Stand_Disgust_Leave → Walk. Feet stay within −0.8/+1.2 cm of the grass, no pop at handoffs, end screen only after he walks off. He stands up forward, so his head comes within 0.77 m of the player's eye (0.85–0.95 m during the turn). |
| 6 | HUD: timer top-left, measured header, readable end card | F5 `t3/date-hud-layout` | Screenshots on desktop and in-world. |
| 7 | Spirals 2.26× larger and orange, head blush opacity 0.6→0.88, a jogger loop inside ±38° of the seat's view, crate rests on the grass | F7 `t3/b76d0d23` | Spirals and blush seen on a live knockdown. Jogger and crate verified by numbers/tests only. |

Remaining known issues:
- GetUp_From_Back has a 34° right-foot jump.
- Front-fall downed pose: the hair fills the centre of the view for ~2 s.
- Disgust mouth is still an open "O".
- The dog event reaches server memory only on the next voice sync.
