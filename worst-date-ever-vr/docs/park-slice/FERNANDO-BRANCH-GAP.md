# Features on `feat/opening-cinematic` that are missing from Fernando's branch

Compared on 2026-12-14:
- Ours: `feat/opening-cinematic` at `127af7d`.
- Fernando's: `origin/feat/vr-date-objectives` at `495e313`.

## How the two branches relate
- They share the base `ef36df4`, a merge of `origin/main` on 2026-12-08.
- Fernando's branch adds exactly one commit, `495e313` ("Expand VR date objectives and venue interactions"). It adds:
  - the 50-objective regex pool;
  - the opening/middle/closing stages and 420 s timer HUD;
  - the objectives panel opened by holding Y;
  - the relationship toast;
  - the notebook hint and mic icon;
  - `amplifyPhysicalDelta`;
  - the exit-result click;
  - `ray.far = 4.7`.
- **All of these already exist on our branch.** `1889bf5` ("Improve date objectives and ElevenLabs dialogue playback") is a later version of the same work. It adds:
  - an "objective completed" notice;
  - `REQUIRED_OBJECTIVES` in the HUD;
  - a final-answer grace period when the timer hits 0.
- Our branch later replaced regex completion with the server-owned semantic judge (T12).
- **Fernando's branch has nothing that ours lacks.** The only difference is cosmetic: his objective panel's cache key also includes the time remaining.
- Ours is 124 commits ahead. Everything below is absent from his branch.

## Park picnic vertical slice (from the audit in `AUDIT.md`)
| Area | Feature | Main commits |
|---|---|---|
| Entry | `POST /api/dates/park/start`; only Caio is playable; the voice session reuses the ticket the start call returns; memory lasts for one date only (no `localStorage` resume for the park) | `3c15ee0` |
| Entry | Park opens even without a voice provider (503 fallback) | `dd49765` |
| Entry | Any Cloudflare quick-tunnel origin is accepted | `4d90771`, `0d17705` |
| Entry | Microphone permission is asked for at game start, never mid-date (this fixed the laser-press freeze) | `127af7d` |
| Objectives | Server-owned semantic judge (rubrics, judge module and provider); server holds the authoritative objective state; paraphrase and false-positive test suites | `c031541`, `48ede81`, `872d9bd` |
| Conversation | Explicit conversation state machine (spontaneous behaviour never interrupts the player) | `241864d` |
| Animation | Action catalog + ActionController: layers, priorities, interruption rules; the LLM gesture enum is generated from the catalog | `668c4c2` |
| Animation | 19 clips hand-authored for Roxo from web references, plus an art pass and the D6/D7/D10 fixes | `f7639c9`, `db23974`, `2e05ff3`, `f6a3715`, `37b8104`, `9d085d3` |
| Physics | Stacked pickup: the lower prop can be lifted and the rider is carried physically | `28739fd` |
| Physics | Grass material on the lawn (no tile bounce or tile sound) | `970fc75` |
| Physics | Ragdoll: forces applied every physics substep, anatomical joint limits, contact materials, knockdown deadline that re-hits cannot extend | `3a51406`, `24fa0fb` |
| Physics | ImpactEvent contract: 6 body regions, side relative to the date, wire schema | `8f8d019` |
| Reactions | Deterministic hit-reaction state machine and get-up; head hits cause dizziness or knockdown; flinch recoil sign fixed; held knockdown | `6fb6b84`, `05147a4`, `71ec73d`, `34fb47b` |
| Visual effects | Redness (head redness is a cheek blush), dizzy spirals, X-eyes, landing puff | `e003ab4`, `67df13c` |
| Face | Pain and disgust on the modelled face rig, readable at 1.38 m; brows no longer grow while an expression is held | `5550b43`, `8a9de26`, `00ca923` |
| Audio | Fixes from the audio audit (swallow, throw whoosh, paper/cloth/produce impacts, park ambience, outdoor departure, positional guest laugh) | `64c81c3`, `db6ef2d` |
| Audio | Character-hit sound sets per body region, ragdoll fall and recovery sounds, hit sounds fade out | `a29f2d8`, `2574c0f` |
| Audio | Working ElevenLabs voices restored; speech regenerated | `2f8c0bb` |
| Park life | Joggers, dog walker with a leashed dog, chatting pair; no children | `9a65593` |
| Event | Dog-poop event: schedule, grabbable prop, disgust reaction, the date leaves; dog walker moves on | `10c14bf`, `4080b24`, `f32c8f1` |
| Park fixes | No quick-time events in the park; static blanket; NPC listens again; a second park date mounts its scenery | `9f955af`, `20d6405`, `43153d1`, `13bf714` |
| Tooling | Mandatory visual-evidence gate and contact-sheet checker; live QA harnesses for knockdown, reactions and the dog event | `56d7644`, `e6a6d2b`, `a6fd5bb`, `f32c8f1` |

## Outside the park slice
| Area | Feature | Main commits |
|---|---|---|
| Opening | Bird cinematic, rebuilt city, phone main menu, VR opening | `baa7c4c` |
| Phone | Fixed mirrored phone hold, fingertip laser, thumb press curl, click hint; aiming hand drawn from the laser pose | `bcd26c5`, `c3a4182` |
| Hands | Player hands are violet | `029b4f6` |
| Carry | Stacked and container props follow the hand according to their real mass (bedroom/venue carry), with tests | `48d2113`, `c57e16e` |
| NPCs | NPC stability: seated extras stay seated, stalled NPCs stop wandering, no jump when the ragdoll takes over, a still hand no longer hits | `19977a4`, `a037037`, `642d7aa`, `4caf0e7`, `0abb875` |
| Liquids / bistro | Drink fits its glass; partial-fill capture | `ac7e91e`, `22de73b` |
| Audio (venue) | Scripted door swings and the kitchen-door loop are silenced during dates | `9f85ad2` |

## Not merged anywhere yet (local worker branches)
- `t3/21bbec2b`: checkpoint from the face-expression rebuild, 4 of 8 face tests red. Do not merge as is.
- `t3/6fb32f4a`: thrown-prop QA matrix that reproduces missed and repeated hits (QA only).

## Visual review
The frame-by-frame review of the current HEAD is in `VISUAL-QA.md` (being filled).
