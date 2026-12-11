# Park Picnic Vertical Slice — Phase A Audit & Phase B Plan

Date: 2026-12-10 · Branch inspected: `feat/opening-cinematic` (with uncommitted hand/grip WIP) · Baseline tests: `node --test tests/*.test.mjs` → **936/936 pass**.

Method: five parallel read-only audits (physics, rig/animation, backend/LLM/objectives, audio/VFX, park/NPCs). Agents viewed evidence screenshots directly and measured audio with ffmpeg/numpy + spectrograms rather than trusting filenames.

---

## 1. Architecture map

| Layer | Facts |
|---|---|
| Runtime | A-Frame **1.8.0**, Vite 7, three.js mixer. Physics **cannon-es 0.20** (vendored), one world `src/physics-world.mjs:74-84` (SAP, sleep on, 12 iters, default friction .42 / restitution .04). |
| Stepping | `world.step(1/72, dt, 3)` at `src/date/venue.js:2149`; meshes copy `body.position` (not interpolated) at `venue.js:2170`. |
| Park date | Internally venue `cafe` + `sceneVariant:"picnic"`, persona `caio` (displayName "Jons"), model `public/assets/bedroom/Characters/Roxo.glb` (`venue.js:984`), Blender source `assets/source/characters/roxo.blend`. |
| Date geometry | Date on cushion z=−0.66, player z=+0.72 → **1.38 m apart** across the blanket. |
| Date body | No physics body normally; active ragdoll (15 bodies, hinge elbows/knees, cone joints, PD "muscles") spawned on demand by a sensor (`npc-physical.mjs:309-364`, `npc-ragdoll.mjs`). States: active/seated → partial/staggering → ragdoll → recovery → active, or `downed`. |
| Animation | Only `Idle`/`Walk` wired to mixer (`venue.js:1003`). Sit is leg IK (`seat-ik.js`). Gestures = procedural 1.5 s bone offsets (`npc-animation.js`), picked by an if/else chain (`venue.js:1878-1889`). Clips Sit/Talk/Wave/Eat/Drink/React exist in the GLB but are unused. |
| Rig | 32 Quaternius-style joints (not Mixamo), no face/jaw/eye bones, **no morph targets**. Face = CPU vertex edits on `_escuro`/`_boca` material regions (`face-rig.js:330-406`): blink + mouth only; brows/frown/sneer/gaze ignored. |
| Backend | `worst-date-ever-vr/server/` — plain `node:http` + `ws`, no framework. `POST /v1/date/session` (`server/src/first-date.mjs:98-124`) → in-memory `Map`; one WS per voice turn. Vite proxies only `/v1` and `/health`. |
| LLM | Gemini → DeepSeek → Gemma → OpenAI fallback (`providers.mjs`). Structured `replySchema` (`providers.mjs:19-29`): text, emotion, gesture (7-value enum), intent, playerAssessment, memory, suggestedEventId, eventActionId, requestedMenuItemId, objectiveEvidence. LLM never touches physics today ✔. |
| Session memory | Server: last 8 exchanges, ≤10 facts, latest summary only, 20-min idle expiry. Client: **`localStorage` director checkpoint resumed across sessions** (`coordinator.js:12,56,150`) — violates the "date-scoped only" rule for the park. |
| Objectives | Client-owned in `director.mjs` / `objectives.mjs` (7 drawn from a pool of 50, 3 for good ending, 420 s timer, stages 90/300 s). Completion = LLM `objectiveEvidence` + literal quote verification (`objectives.mjs:162-194`) + regex add-on for 2 objectives. |
| Events | `events.json` + `event-core.mjs` scheduler (weights, per-event cooldown, 34 % per check, ≥90 s apart, ≤4/date). Visuals hard-coded per event in `venue.js`. |
| Ambient park | 6 fixed actor slots: date, 1 standing, 2 straight-line walkers, vendor, waiter; plus a looping unleashed dalmatian (`park-scene.js:49-90`). No joggers/cyclists/dog-walkers/chatting groups; no child models (two leftover "crianças" anchors/audio slots). |
| Audio | Solid core: HRTF panners, inverse distance tuned for metres (`audio-design.mjs:43-58,338-353`), listener follows XR head (`main.js:2251`), date voice positional at Head bone. All SFX measured are mono ✔. |
| Flow | Opening → phone menu → bedroom → dating app (`bedroom-phone.js`, `eligibleProfiles` in `src/profiles.mjs`) → `date.start` (`main.js:522`). |

## 2. System dependencies

```
throw (venue.js release) ──► cannon contact ──► npc-ragdoll collide ──► npc-physical event
                                                                     ├─► director.react(impact_light|hard) ─► dialogue line + stats ─► server summary (lossy)
                                                                     ├─► audio (wood knock ×2)
                                                                     └─► venue-impacts (shatter)
LLM reply ─► director (validate gesture/intent/evidence) ─► venue animation if/else ─► npc-animation / face-rig
events.json ─► event-core ─► director phases ─► venue.js eventVisual switch
```
`venue.js` (4389 lines) is the integration hub touched by almost every task → main merge-conflict hotspot.

## 3. Root causes — confirmed vs hypothesis

| Issue | Confirmed root cause (evidence) | Hypotheses (need runtime) |
|---|---|---|
| **Stacked pickup** | (a) `driveHeldBody` zeroes velocity into *every* contact incl. a lighter body resting on top (`physics-world.mjs:256-266`); (b) picnic props start asleep and sleeping bodies act infinitely heavy (`venue.js:684,722`, cannon `:3519`); (c) selection prefers the smaller (upper) body and controller path only tries the first candidate (`venue.js:3079-3086,2981,2962`). Bedroom already fixed this (`containers.mjs:56 collectRiders`, `body-drive.mjs`, `tests/carry-stack.test.mjs`) — park never adopted it. | — |
| **Excessive bounce** | Lawn gets `venue-structure` → **tile** profile (`scene-profile-runtime.js:154`) overriding `soundMaterial:'grass'`; max-restitution combine makes plastic .35 dominate. Same bug makes landings sound like tile. | Release sweep re-placing props 2.5 mm inside contact adds a pop. |
| **Tunnelling / no reaction** | Sensor needs speed×mass ≥ .35 → light props (strawberry, biscuit, napkin) never spawn the ragdoll; anti-tunnel sweep skips moving bodies & cylinders (`physics-world.mjs:173`); held-prop swings ignored (`npc-physical.mjs:311`, `npc-ragdoll.mjs:430`). | — |
| **Twitching** | Muscle forces applied once per *frame* but cannon clears forces per *substep* → 0/2/3-step frames get doubled/missing force. Ragdoll contact material only pairs with `defaultMaterial` so it never applies (softer contacts). | 8-sided cylinder limb hulls jitter at rest. Missing render interpolation causes judder. |
| **Unnatural falls** | Hinges have no angle limits (soft limit torque disabled in `ragdoll` state, `npc-ragdoll.mjs:507`) → hyperextension; symmetric cone limits; hinge axis from near-zero cross product; recovery = pelvis yanked up at 10× force, no get-up anim; `downed` never cleaned. Evidence: `docs/evidence/ragdoll/fall-contact.png` backbend over chair; knockdown capture shows date launched off-frame. | — |
| **No localized reaction** | Part/point/source/object are dropped before director/LLM (`npc-physical.mjs:199-220`); `side` is world-X not actor-local; trunk muscles 8× stronger so limb hits barely show. | — |
| **Objective failures** | Literal-quote verification (one-letter diff fails), same-turn only, NPC questions rejected by `?` rule, initiative turns never evaluated, turns with order/boundary/event skipped, regex false positives ("Vou te matar com uma faca" → `future`). Client is source of truth (spoofable). Reproduced against real functions. The brief's "keyword" hypothesis is **partially** right: main path is literal-quote matching, which is equally brittle. | — |
| **Memory** | History `.slice(-8)`, summary overwritten each impact, impacts not in memory; `localStorage` checkpoint leaks state across sessions. | — |
| **Turn-taking** | No explicit state machine; scattered flags (`director canSpeak/reflecting/wantsInitiative`, `voice busy/awaitingPlayerReply`). Mic blocked during NPC speech. Works strictly half-duplex. | Whether initiative ever collides with VAD start in practice. |
| **Audio defects** | Character hits play two "wood" sounds with constant intensity (`audio-design.mjs:1187` reads `speed` not `intensity`); `swallow` emitted but unhandled (`liquid-runtime.mjs:212`); paper/cloth "impacts" have 225–1116 ms attack (fruit tagged cloth); `wood-hard` is a <250 Hz boom; park bed ≈ −49 LUFS effective and all 4 positional ambience emitters `todo`; `guest-laugh.mp3` via non-spatial `HTMLAudio`; departure = door-close at volume 0. | — |
| **Missing VFX/feedback** | No spirals, X-eyes, redness, pain/disgust faces, throw whoosh, landing puff, knockdown cues. Face rig can't render brows/sneer. | — |

## 4. Recommended implementation architecture

1. **ImpactEvent contract (single source of truth, physics-authoritative).** `{id, t, objectId, objectKind, material, mass, speed, impulse, worldDir, localDir(actor-space), region: head|torso|armL|armR|legL|legR, bone, point, severity, source: thrown|held|hand|env}` emitted by `npc-physical`; consumed by reaction controller, audio, VFX, director, server memory. LLM receives a *description* of it, never forces.
2. **Reaction state machine** (deterministic, outside LLM): `animated → additiveFlinch(region) → stagger/dizzy → ragdoll → downed(fixed timer, set once) → getUp → animated`. Head thresholds: low/med → pain face + dizzy + balance sway; high → full ragdoll. Re-hits while down apply impulses but never touch the get-up deadline.
3. **Action catalog** `content/shared/date-actions.json` → generates the LLM `gesture` enum (replaces `providers.mjs:8`) with intent descriptions; runtime `ActionController` with layers (base / full-body clip / upper-body masked clip / head look-at / additive hit / ragdoll override), priorities, interruptibility, cooldowns.
4. **Conversation state machine** `idle | playerSpeaking | npcThinking | npcSpeaking | reflecting | spontaneous` — spontaneous topics/gestures only from `idle`, cancelled when VAD fires.
5. **Server-owned DateMemory** per sessionId (transcript ring, rolling summary, facts, weighted event log — player actions > environment), deleted on end/timeout; park skips `localStorage` restore.
6. **Objectives** — see alternatives below; recommendation **B now + C-style steps for the park's fixed objectives**.
7. **Park entry** `POST /api/dates/park/start` in `first-date.mjs` via an extracted `openDateSession(handoff)` shared with `/v1/date/session`; `PLAYABLE` filter in `eligibleProfiles` with Caio fallback.

### Objective architecture alternatives
| | Approach | Pros | Cons |
|---|---|---|---|
| A | Patch: fuzzy (token-overlap) evidence, last-4-turn window, evaluate initiative turns, regex only as fallback | Cheap, small diff | Speaking LLM still judges while in character; still client-owned |
| **B** | Separate server-owned **judge** call (cheap structured LLM) over transcript window + per-objective rubric → `{id, progress 0/1/2, evidenceTurnIds, confidence}`; server validates & records | Semantic, off critical path, unspoofable, testable with fixtures | ~2× tokens, +0.3–1 s async |
| C | Narrative objective tree (topic opened → disclosure gated by relationship → player reaction; branches; terminal states) | Most controllable, uses progress=1 | Most authoring; overkill if applied to all 50 objectives |

## 5. Prioritized task breakdown

Legend — Model: **FF** DeepSeek V4.1 Flash Free, **FP** Flash paid, **C** Claude. Complexity S/M/L, Risk L/M/H.

| ID | Task | Files | Deps | Model | Cx/Risk | Acceptance / tests |
|---|---|---|---|---|---|---|
| T1 | Park ground `grass` material + stop `applyStaticSceneProfiles` overwriting tagged bodies | `scene-profile-runtime.js`, `interaction-profiles.json`, `venue.js:356` (1 line) | — | FF | S/L | Drop test: restitution ≤.05 on grass; sound material = grass |
| T2 | Stacked pickup: adopt bedroom `driveBody`/`collectRiders`, wake riders, candidate fallback & lower-object preference | `physics-world.mjs`, `venue.js` grab section | — | C | M/M | New `park-carry-stack.test.mjs` (lift board with cheese asleep on it; both keep colliding) |
| T3 | Ragdoll correctness: per-substep forces (`preStep`), contact-material pairing, hinge limits, asymmetric cones, sensor threshold for light props, held-prop melee, `downed` cleanup/blend | `npc-ragdoll.mjs`, `npc-physical.mjs`, `physics-world.mjs` sweep | — | C | L/H | Force-per-step test, hinge-limit test, light-prop activation test; **headset check** of falls |
| T4 | ImpactEvent contract + propagation (actor-local side, region, object, source) to director & server | `npc-physical.mjs`, `director.mjs`, `first-date.mjs`, contracts schema | T3 (same files → same worker or sequential) | C | M/M | Contract schema test; director receives region/object |
| T5 | Reaction state machine: region flinches (additive), head dizzy vs ragdoll thresholds, non-resettable get-up timer, get-up animation (procedural placeholder → clip) | new `date/hit-reactions.mjs`, `npc-ragdoll.mjs`, `npc-animation.js` | T3,T4 | C | L/H | Timer-not-extended test; threshold table tests; runtime visual check |
| T6 | Feedback VFX: spirals sprite ring, X-eye decal meshes, localized redness (vertex-colour/decal fade), pain/disgust faces (extend modelled face rig: brows/sneer) | `face-rig.js`, `jali.mjs`, new `date/hit-vfx.js` | T4 (event), T5 (states) | C (face rig) + FF (sprites) | M/M | Screenshot QA contact sheet |
| T7 | Audio: flesh banks scaled by intensity/region, drop duplicate wood knock, throw whoosh, grass landing bank, wire `swallow`, replace slow paper/cloth, ragdoll/recovery grunts, park ambience emitters + level, positional guest laugh, outdoor departure footsteps | `interaction-audio-bus.mjs`, `physics-audio.mjs`, `audio-design.json/.mjs`, `liquid-runtime.mjs`, sample library | T1 (grass), T4 for hit payload | FF/FP | M/L | Audio tests; ffmpeg loudness/mono checks; headset listen |
| T8 | Action catalog + ActionController (layers, priority, interrupt), wire existing clips (Talk/Wave/React), LLM enum generated from catalog | new `content/shared/date-actions.json`, new `date/action-controller.mjs`, `venue.js:1878-1889`, `providers.mjs`, `personas.json`, `director.mjs` | — | C (controller) + FF (catalog data) | L/M | Enum-sync test; priority/interruption unit tests |
| T9 | Conversation state machine + spontaneous topics/idle gestures that never interrupt | `director.mjs`, `voice.js`, `voice-activity.mjs` | T8 | C | M/M | State-transition tests (VAD during spontaneous → cancel) |
| T10 | Park entry point `POST /api/dates/park/start` + `PLAYABLE` filter + voice ticket reuse + `/api` proxy | `first-date.mjs`, `profiles.mjs`, `voice.js:129`, `vite.config.js` | — | FF | S/L | Endpoint integration test; `game-machine` tests unchanged |
| T11 | Date-scoped server memory (DateMemory, event log weighting, rolling summary), park skips `localStorage` restore | `first-date.mjs`, `session-core.mjs`, `coordinator.js` | T10 (same file → same worker, after T10) | FP | M/M | Memory lifetime test; no cross-session leak test |
| T12 | Objectives (option chosen by user) — server-owned judge, rubric for park objectives, keep timer & choices | `objectives.mjs`, `director.mjs`, `first-date.mjs`, `providers.mjs`, prompts | T11 | C | L/M | Paraphrase fixture suite (incl. "tenho medo do escuro"), false-positive suite |
| T13 | Ambient NPCs: joggers (track, sped Walk), dog-walker with leash, chatting pair, distant cyclist (needs asset), remove "crianças" leftovers | `park-scene.js`, `npc-traffic.mjs`, `venue.js` actor slots, `park-layout.json`, `audio-design.json` | — | FF (+asset) | M/M | Perf budget (`npm run perf -- --venue caio`), screenshots |
| T14 | Dog-poop event: dog state machine trigger, hidden pre-built grabbable poop prop + profile, `events.json` entry (park-only, cooldown/probability), disgust reaction sequence → date leaves → end | `park-scene.js`, `events.json`, `venue.js`, `director.mjs`, `date-reactions.json`, `interaction-profiles.json` | T4,T5,T8,T13,T7 | C | M/M | Event scheduling test; hit-with-poop → departure test; runtime check |
| T15 | Animation assets (Blender): get-up, dizzy, disgust, cross arms, point, check phone, step back, seated-safe variants | `roxo.blend`, `Roxo.glb`, `character-spec.json` | Pipeline decision | Human/Blender (optional Tripo motion + retarget) | L/M | `character-audit`, clip contact sheets |

## 6. Execution order & parallelization

Each task in its own git worktree; `venue.js` edits are kept narrow and merged in wave order.

- **Wave 1 (parallel, disjoint files):** T1 (FF) · T3→T4 same worker (C) · T10→T11 same worker (FF→FP) · T8 catalog + controller (C) · T7a audio-only subset not needing hit payload (FF)
- **Wave 2:** T2 (C) · T5 (C) · T12 (C, after objective decision) · T13 (FF)
- **Wave 3:** T6 · T7b hit audio · T9 · T14
- **Wave 4:** T15 clip integration · full validation (tests, perf, browser + headset runs) · report

Runtime (browser/headset) validation required for: ragdoll/fall look, twitch at 72/90 Hz, throw feel, stacked pickup by hand-tracking vs controller, head-hit thresholds, VFX legibility, positional audio, NPC density perf on Quest, dog event pacing. Unit tests cover the rest.

## 7. Decisions (user, 2026-12-10)
1. Objectives: **B** — separate server-owned semantic judge.
2. Animations: **hand-animated in Blender**, using reference images from the web for comparison.
3. Date position: **keep** at 1.38 m.
4. WIP committed and pushed (`bcd26c5`); worktrees branch from it.

## 8. Progress log

Integration branch: `feat/opening-cinematic` (base `bcd26c5`). Full suite after each merge: `node --test tests/*.test.mjs`.

| When | What | Commit | Suite |
|---|---|---|---|
| 2026-12-10 | T2 stacked-prop pickup reviewed and merged (branch `t3/fix-park-stacked-object-grab`) | `3963d0c` ← `28739fd` | 943 tests, 942 pass, 1 skip |
| 2026-12-10 | T8 action catalog + ActionController reviewed and merged (branch `t3/date-action-controller`) | merge of `668c4c2` | 956 tests, 956 pass |
| 2026-12-10 | AUDIT committed so every worktree can read it | `85407c2` | — |
| 2026-12-10 | T1 grass ground reviewed and merged (branch `t3/2883c7f8`) — lawn resolves to a `grass` material (restitution `.02`, min-combine), keep its `soundMaterial`, grass row in the audio matrix | merge of `970fc75` | 940 → 942 tests, 0 fail |
| 2026-12-10 | T10+T11 reviewed and merged (branch `t3/park-entry-session-memory`) — `POST /api/dates/park/start` shares `openDateSession()`, ticket reuse in `voice.js`, `PLAYABLE = {caio}` deck, DateMemory (96-turn ring, weighted event log, 420 s + 5 min expiry, rollback on rejected context), park skips every `localStorage` checkpoint read/write | merge of `3c15ee0` | 972 tests, 0 fail |
| 2026-12-10 | T13 reviewed and merged (branch `t3/animate-park-ambience`) — lanes from `park-layout.json`, two joggers on the authored track, dog walker looping both lanes with a wrist-to-collar leash and a `dog-state.mjs` machine (`stage.dog()` for T14), chatting pair alternating `Talk`/nod, children labels gone. Perf 9 skinned / 89 draws / 241k tris (budget 24/200/500k). Cyclist left out: no license-safe bicycle model in the repo | merge of `9a65593` | 979 tests, 0 fail |
| 2026-12-10 | T7a reviewed and merged (branch `t3/picnic-audio-defects-1`) — swallow wired to the recorded bank, cloth/paper impacts replaced with 0.20–0.24 s / 0.13–0.17 s thuds (attack 5 ms), new `impact.produce` bank, wood split into prop click + body boom, throw whoosh emitted from `venue.release()` and rate-scaled by speed, park bed +9.3 dB with a 120 Hz high-pass (≈ −41 LUFS effective), six mono park emitters on the existing anchors, guest laugh as an HRTF emitter, picnic departure = 2.9 s grass footsteps, 104 Caio clips normalised to −21…−19 LUFS. Conflict with T13 resolved on the shared anchor label. Independently verified with ffprobe/ffmpeg: mono 48 kHz Vorbis, durations as reported, speech at −20.4 LUFS | merge of `64c81c3` | 988 tests, 0 fail |
| 2026-12-10 | T12 reviewed and merged (branch `t3/7275adb4`) — separate structured judge call over a turn-id transcript window + per-objective rubric (`content/shared/objective-rubrics.json`, one rubric per pooled objective: 48/48, no gaps); fire-and-forget off the reply path; results validated (turn ids in transcript, active set, monotonic, confidence 0.5/0.75, 20 s cooldown per objective) and pushed as `npc.reply.objectiveState`, which the director applies monotonically; `objectiveIds` is suppressed while the judge is on; no provider key → exactly today's behaviour. Fixtures: "tenho medo do escuro" completes `fear`, "Vou te matar com uma faca" scores 0, a result citing turn 999 is rejected | merge of `872d9bd` | 1021 tests, 0 fail |
| 2026-12-11 | Second-date limbo fixed (branch `t3/fix-second-date-limbo`) — `dressParkScenery` moved `ParkStatic`/`ParkFoliage` out of the page-wide cached GLTF into the first venue, and that venue's dispose freed them, so every later park date mounted only the blanket, props and NPCs in fog. It now mounts clones and leaves the cache intact. Added `coordinator.debugState()` (read-only) and a behavioural test: three dates in a row, start during the leave fade and its warm-up hold, cancel while loading, a failing warm-up | merge of `13bf714` | 1107 tests, 0 fail |
| 2026-12-11 | Runtime fixes merged from the interrupted agent (branch `t3/fix-park-runtime-defects`) — the park was starting its ambience with the session venue id (`cafe`), so it played the quiet 0.28 cafe bed and none of T7a's park emitters; the ambience is now keyed by the audio room (`picnic`). The aiming hand is drawn from the same raw grip pose the laser and the click use, instead of the lagging physics proxy, so the fingertip points at the button that gets pressed | merge of `c3a4182` | 1102 tests, 0 fail |
| 2026-12-11 | T14 reviewed and merged (branch `t3/add-dog-poop-event`) — park-only `dog_poop` event in the existing scheduler (weight 2, 110 s cooldown, ≥60 s elapsed, ≥4 turns, once per date); the walker stops, the dalmatian goes to a squat point and holds `Sit`, a real 0.05 kg grabbable poop prop appears and is cleaned up on resolve; throwing or carrying it at the date routes an `objectKind: poop` ImpactEvent into `impact_poop` → disgust face + `Seated_Disgust` + line → departure ending; ignoring it resumes the walk quietly. Tests: 8 new, 1102 total. Evidence: squat/throw/disgust/departure at 1.38 m, gate green. Gap: the 3 new lines ship as silent placeholders because ElevenLabs returns `voice_not_found` for the configured voice ids | merge of `4080b24` | 1102 tests, 0 fail |
| 2026-12-11 | T15c reviewed and merged (branch `t3/fix-roxo-animation-defects`) — cross-arms now folds the forearms in front of the chest with each hand on the opposite upper arm, wave brings the hand beside the head at ear height instead of reaching forward, and both get-ups were rebuilt (roll to hip and half-kneel; all-fours and hips over the feet) with ground contact within 2 cm. The clip verifier now also tests hands/forearms against the vest, and it fails the old cross-arms on 16/25 samples. GLB 718→729 KB. I opened the cross-arms and get-up sheets: both read correctly now. Left open: fingertips touch the pelvis in LeanBack/Stand_Up/Sit_Down | merge of `3718915` | 1094 tests, 0 fail |
| 2026-12-11 | QA pass 2 reviewed and merged (branch `t3/fix-ragdoll-knockdown`) — the knockdown now keeps the body down for the fixed hold and restores the exact seat (hips 0.235 m before and after, live). Causes: the rig never reached `settleDowned()` from a floor seat, `setState` flagged the rig diagnostic so it never handed control back (the 12–14 cm sag), and rig/machine kept two deadlines. Fixes: `knockDown`/`releaseKnockdown` on the rig and system, the machine treats any self-fall as a knockdown and releases once before the get-up, two venue lines. Also fixed: face-mask blush → cheek blush capped at 60 %, pain/disgust offsets scale with brow width (Roxo ×2.04), all 9 torso hit sounds were cut ~20 dB early (25 ms fade-out), woozy get-up used the standing clip while seated. New live tools under `tools/hit-qa/`; the old T5/T3 evidence was invalid and replaced by `knockdown-live/` | merge of `bb86ce7` | 1092 tests, 0 fail |
| 2026-12-11 | T6b reviewed and merged (branch `t3/modelled-face-pain-disgust`) — brow band split from the `_escuro` region (raise/furrow/sad), mouth-corner smile/frown and an asymmetric sneer on `_boca`, additive over the existing blink/mouth writes so neutral stays byte-identical; `impact` (pain) retuned with squeezed eyes and open jaw, new `disgust` layer, catalog faceLayer synced. Authored `Face*` bone sculpts untouched | merge of `6e437ab` | 1085 tests, 0 fail |
| 2026-12-11 | T5 reviewed and merged (branch `t3/deterministic-hit-reactions`) — `hit-reactions.mjs` owns animated → flinch(region) → dizzy → ragdoll → downed → getUp → animated with an injected clock; head <0.18 pain, 0.18–0.45 dizzy, ≥0.45 ragdoll; props under 0.06 kg sting but never ragdoll; `getUpAt` is assigned once on entering downed and later hits only run feedback, so the deadline cannot be extended; get-up picks GetUp_From_Back/Front by chest orientation then Stand_Dizzy; drives hit-vfx and the action controller (new `clip` override). Fixed during the run: the flinch pitch sign was inverted, and the capture harness was not sampling the clip. Evidence: 8 frames at 1.38 m | merge of `05147a4` | 1085 tests, 0 fail |
| 2026-12-11 | T15b reviewed and merged (branch `t3/roxo-clip-art-pass`) — reference index recorded (17 pose families; spot-checked one page and its quoted text matches), 10 clips fixed (laugh hand starts/ends on the knee, shrug raises clavicles, phone lowered, pain hands to temples, lean-back arms out, get-up flattened start, step-back spans the clip, feet flat in stand/sit), 9 kept; `verify_roxo_clips.py` 19/19 and the GLB export checked; GLB 707→718 KB through the lossless pipeline. I opened the changed sheets (pain, check-phone, get-up) and they read correctly. The worker cannot see pixels, so this was geometric verification against written reference descriptions — the visual comparison is handed to the QA pass | merge of `06ecf44` | 1064 tests, 0 fail |
| 2026-12-11 | T7b reviewed and merged (branch `t3/character-impact-audio`) — hit banks per region × severity (head/torso/arm/leg × light/medium/hard) driven by the ImpactEvent, gain 0.30+0.70·severity^0.70, `character.fall` + `character.recovery` for ragdoll and get-up, missing bank falls back to torso.medium then a synth; the duplicate wood cue on ragdoll hits is gone and the speed-based intensity guess was removed (it also threw on a cannon vec3). 42 mono 48 kHz samples. Independent check: head-hard centroid 2.4 kHz / 47 % <250 Hz, torso-hard 101 Hz / 96 %, leg 837 Hz, fall 106 Hz / 97.5 %, recovery 449 Hz — the design direction holds | merge of `a29f2d8` | 1064 tests, 0 fail |
| 2026-12-11 | T3+T4 reviewed and merged from the interrupted run (branch `t3/d3629788`) — light props and held-prop swings wake the rig, ImpactEvent built at the collision with actor-local direction/region/object, director keeps the compact impact log and a readable summary line, server validates (date-context schema), dedupes and folds impacts into the event log, `dispose()` owns rig bodies/limits/hook, downed bodies release on the deadline, sweep accepts cylinder movers. Evidence: fall front/side/back at 0/0.2/0.5/0.9/1.5 s, light-prop contact, downed blend | merge of `24fa0fb` | 1041 tests, 0 fail |
| 2026-12-11 | T6a reviewed and merged from the interrupted run (branch `t3/58c55047`) — dizzy spirals, X eyes, landing puff and regional redness as a standalone module. **The committed redness never drew** (spooled sprite with a map stayed invisible on this rig while a mesh with the same map rendered); replaced with a camera-facing quad + flatter blush texture, then re-captured the whole sheet from the real venue at eye height. Evidence checked panel by panel with `verify-evidence.mjs` | merge of `e003ab4` | 1055 tests, 0 fail |
| 2026-12-11 | T15 reviewed and merged from the interrupted run (branch `t3/author-roxo-vr-clips`) — 19 hand-authored clips (12 seated, 7 standing/get-up) authored in `tools/blender/roxo_clips.py`, exported through the existing pipeline, GLB re-run through the lossless pipeline (815→707 KB), section-8 test flipped to assert the clips exist, one contact sheet per clip. Gap: no web reference sheet was recorded; poses came from anatomical IK targets | merge of `f7639c9` | 1055 tests, 0 fail |

| 2026-12-10 | T9 reviewed and merged (branch `t3/conversation-state-machine`) — `conversation-machine.mjs` owns the floor: idle / playerSpeaking / npcThinking / npcSpeaking / reflecting / spontaneous, fed by voice.js events and venue per-frame guards; VAD cancels a spontaneous beat in the same call; no barge-in over the NPC; leave-dialogue and QTE/menu disable spontaneous; stuck `npcThinking` recovers on the injected clock. Conflicts with T10 resolved (ticket + machine in the same `createDateVoice`) | merge of `241864d` | 1004 tests, 0 fail |

| 2026-12-11 | Player hands recoloured violet (user request) — one exported `PLAYER_HAND_COLOR = 0xb995ff` used by the XR articulated hands and the mirror avatar's standalone hands; the hand GLBs are flat grey, so the tint is exact. Locked by a test that both consumers use the constant | — | 1022 tests, 0 fail |

Task state (2026-12-10, 23:3x America/Sao_Paulo):

| Task | Branch | State |
|---|---|---|
| T1 grass | `t3/2883c7f8` | **merged** |
| T2 stacked pickup | `t3/fix-park-stacked-object-grab` | **merged** |
| T3+T4 ragdoll + ImpactEvent | `t3/d3629788` | **merged** |
| T7a audio subset | `t3/picnic-audio-defects-1` | **merged** |
| T8 catalog + controller | `t3/date-action-controller` | **merged** |
| T10+T11 park entry + memory | `t3/park-entry-session-memory` | **merged** |
| T13 ambient NPCs | `t3/animate-park-ambience` | **merged** |
| T15 Blender clips | `t3/author-roxo-vr-clips` | **merged** (art pass against live references still open) |
| T6a VFX assets | `t3/58c55047` | **merged** (module only; T5 wires it) |
| T9 conversation machine | `t3/conversation-state-machine` | **merged** |
| T5 reaction machine | `t3/deterministic-hit-reactions` | **merged** |
| T12 judge | `t3/7275adb4` | **merged** |
| T6b faces | `t3/modelled-face-pain-disgust` | **merged** |
| T7b hit sounds | `t3/character-impact-audio` | **merged** |
| T14 dog event | `t3/add-dog-poop-event` | **merged** (voice lines silent, see row) |
| T15c clip defects | `t3/fix-roxo-animation-defects` | **merged** (fingertip/pelvis contact still open) |
| T15b reference pass | `t3/roxo-clip-art-pass` | **merged** (visual comparison pending QA) |

2026-12-11: the paid DeepSeek balance ran out mid-run. Three workers (T3+T4, T6a, T15) stopped without a report; their work was sitting uncommitted in their worktrees. I recovered all three myself: committed each branch, ran its suite, fixed what was red (T6a's invisible redness, T15's stale manifest and section-8 assertion), checked the evidence images, merged and re-ran the full suite after every merge. No new paid agent was started.

Model routing: Claude quota exhausted (5-hour limit; message says it resets 01:30). Two Codex attempts (T3+T4, T15) came back empty — T3+T4 hit a dependency-install wall, T15 produced only a references file — so both moved to **DeepSeek V4 Pro** with a dependency recipe (`cp -a` the parent `node_modules`, never `npm install`: the lockfile has a `git+ssh` package this machine cannot fetch). T9 and the restarted T15 run on V4 Pro; asset/VFX work stays on paid DeepSeek Flash. Nothing runs on the free tier.

## 9. Shared clip IDs (contract between T15 assets and T8 controller)
Authored in `roxo.blend`, exported into `Roxo.glb`. Seated (floor, cross-legged) unless marked standing:
`Seated_Idle_Shift`, `Seated_CrossArms`, `Seated_LookAway`, `Seated_Laugh`, `Seated_Shrug`, `Seated_Point`, `Seated_CheckPhone`, `Seated_Wave`, `Seated_Disgust`, `Seated_Pain_Head`, `Seated_Dizzy`, `Seated_LeanBack` (step-back equivalent while seated), `Stand_Up_From_Floor`, `Sit_Down_To_Floor`, `GetUp_From_Back`, `GetUp_From_Front`, `Stand_Dizzy`, `Stand_StepBack`, `Stand_Disgust_Leave` (turn-away start).
The ActionController must fall back to procedural gestures when a clip is absent.

## 10. Evidence gate (animations, VFX, falls)

A worker reporting "I looked at the frames" is not evidence. Every visual task must commit rendered frames, and the frames must pass `tools/verify-evidence.mjs` before its branch is merged:

```
node tools/verify-evidence.mjs docs/evidence/roxo-actions --expect Seated_CrossArms,Seated_Laugh --frames 6
node tools/verify-evidence.mjs docs/evidence/park-slice/ragdoll --frames 5
node tools/verify-evidence.mjs docs/evidence/park-slice/vfx
```

It fails on a missing sheet, a blank panel, an image under 256 px, and — for contact sheets — on every panel being the same image (a frozen render). It does NOT flag a one-shot clip holding its pose: holds are legitimate, so the tool compares the top row only and fails when nothing changes anywhere. Pose quality is the reviewer's job, not the gate's; the reviewer also opens the sheets directly.

Rules for visual work:
- Render from the player's eye (1.38 m from the date), not a debug camera, for anything judged in-game.
- Contact sheets for clips: at least 6 evenly spaced frames from the side plus a three-quarter view; the first frame must match the pose the clip chains from (seated clips start cross-legged, get-up clips start from the ragdoll pose).
- Verify the exported GLB, not only the `.blend`: a wrong export must fail before it reaches the runtime.
- Fix what looks wrong and re-render. Report the paths and what was seen; an unreadable effect or a broken fall is a finding, not a note.
