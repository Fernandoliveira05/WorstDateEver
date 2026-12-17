# Worst Date Ever — Trailer Shot List, Edit Plan & Worker Prompts

Target runtime **72 s** · 1920×1080 · 60 fps master (30 fps deliverable allowed) · PT-BR audio, PT-BR burned subtitles + EN subtitle track.
Everything below is taken from the repo as of 2026-12-17. Paths are relative to `worst-date-ever-vr/` unless stated otherwise.

---

## 0. Blockers and limitations (read first)

| # | Issue | Impact | Resolution |
|---|---|---|---|
| B1 | **Capture from `origin/dev`, not from `develop`.** `origin/dev` (3542c40) has the current bird heist: three ambient birds by the table from load, the heist fires on its own at date second 90 (`BIRD_HEIST_AT_SECONDS`), the reaction window is 8 s and the flight lasts 14 s. The `develop` checkout holds an older, uncommitted copy of it. | Older code gives the wrong timing and phases. | Agent A branches from `origin/dev`. `birdHeistQA().start()` runs the heist immediately (it checks `canStart()`). `state()` also returns `flock`. |
| B2 | **The bird heist is hard-gated to Ana (luiza, female) at the bar.** In `events.json` it has `personaIds:["luiza"]`, `venueIds:["bar"]`, and `director.openBeat()` rejects any other persona or venue (`src/date/director.mjs:387`). | Ana is in the bar shots. | The male-target rule still holds: in this event **the bird is hit, never the date**. Frame Ana out of shot or soft in the background, and never trigger a hit reaction on her. Do **not** move the event to a male venue: `docs/bird-heist/SPEC.md` says it "never [happens] at the park picnic". |
| B3 | **No frenetic trailer track is in the repo.** The opening song `public/assets/audio/opening/opening-song.mp3` (209.9 s, drop at 31.0 s) and `music/Bells and Bling.mp3` have **no attribution entry** in `public/assets/audio/ATTRIBUTION.md` (also flagged in `docs/pietra-bedroom/AUDIT-OPENING.md:496`). | Can't publish with unlicensed music. | The team supplies two licensed files: `calm.wav` (Act 1–2) and `snap.wav` (frenetic, 140–160 BPM, with a clean downbeat). The plan assumes **150 BPM** (beat = 0.4 s, bar = 1.6 s); Agent D re-snaps every cut to the real beat grid. Until then, `opening-song.mp3` 0–28 s (before the drop) is an animatic-only stand-in. |
| B4 | **The narrator is not voiced.** Cues `n01`–`n13` in `src/cinematic/opening-timeline.mjs:37-67` are text only ("Not voiced yet"). | No VO files exist. | Record the PT-BR deadpan VO from §3. For the animatic only, use a placeholder TTS clearly labelled as such. |
| B5 | **Lip sync is real-time.** `src/date/npc-speech.js` drives mouths from an `AnalyserNode` on a playing `Audio` element, so offline frame stepping won't animate mouths. | Dialogue shots can't be rendered offline. | Use **hybrid capture** (§4 Agent B). Dialogue and opening are captured in real time; physics and chaos shots are rendered offline, one tick per frame. |
| B6 | **The opening runs on the AudioContext clock** (`opening-music-config.js`: "The opening clock follows AudioContext time"). `date.tick()` doesn't drive it. | The opening can't be stepped offline. | Capture it in real time with `tools/opening-qa/capture-full.mjs` (CDP `Page.startScreencast`), then conform to constant frame rate. |
| B7 | **DOM overlays vs. WebGL.** `#narrator`, `#controls`, `#vr-entry`, `#opening-ui`, `#opening-skip`, `#opening-hint` and `#loading` are DOM. A `canvas.captureStream()` or render-target capture **drops** them. A CDP screencast **includes** them. All in-scene UI is WebGL meshes using DM Sans (`public/assets/fonts/DMSans-Variable.ttf`): speech captions, choice cards (`venue-interaction-*`), the `Venue qte timer`, the room timer HUD and the phone screen. | DOM text could leak into real-time shots. | Real-time shots inject CSS that hides these DOM nodes. Narration subtitles are added in the edit, not captured. Don't use `captureStream()`. Offline shots use the render-target readback from `tools/hit-qa/knockdown-live.mjs`. |
| B8 | **No QTE at the park.** `coordinator.js:100` sets `qteEnabled: !park`. The slow-motion QTE (world speed 0.15, dim 0.38, desaturate 0.48; `src/date/qte.mjs`) only runs for `water_spill`, `dropped_menu` and `bathroom_mishap` at indoor venues. | QTE shots can't feature Jons. | QTE slow-motion shots use **Enzo at sushi** (`water_spill`, `dropped_menu`). |
| B9 | **Some male lines are written in the feminine form.** `caio` and `rafa` have clips such as "Obrigada por falar com calma…" and "Obrigada por me incluir…" (shared templates). | Wrong gender for these characters. | Never use any line starting "Obrigada" for Jons or Enzo. Separately, this is a content bug worth fixing. |
| B10 | **Low-resolution logo.** `src/brand-art.js` cuts the lockup out of `public/assets/bedroom/BrandBoard.png` at 365×250 px. The large lockup at the top of the board sits on a painted background. | Not good enough for a 1080p end card. | Ask the team for a transparent high-resolution "Worst Date Ever" lockup. The fallback is the 365×250 cutout, upscaled no more than 2×, on Deep Aubergine `#271836`. |
| B11 | **Machine limits.** A known OOM happened with 6 parallel headless Chromium instances on this 15 GB machine. | Capture could crash the session. | **At most 2 Chromium instances at once.** |

---

## 1. Asset & trigger inventory

### 1.1 Entry points, URL params, global hooks

| What | Where | How |
|---|---|---|
| Single A-Frame scene | `index.html` → `<a-scene id="scene">`, `#rig` > `#camera` (`look-controls`, `wasd-controls`, fov 80, near .025, far 170), `#room` | Built from `src/main.js` (4003 lines). There are few `AFRAME.registerComponent`s; most of the world is plain three.js under `scene.object3D`. |
| Dev and QA global | `src/main.js:3543` | `window.__wde = { date, phone, scene, camera, rig, menu, opening, openingShots, scenePhysics, audio:{…}, … }`. It exists in `vite` dev, or on a build with `?perf`, `?benchmark`, `?openingQA` or `?xremu`. |
| Jump straight into a date | `src/main.js:3560` | `?venue=picnic` (Jons/caio), `?venue=sushi` (Enzo/rafa), `?venue=bar` (Ana/luiza), `?venue=bistro` (Amanda/bia). Also `&candy=pacoca\|tamarindo\|morango\|hortela`. The player avatar is male. |
| Opening start state | `src/cinematic/opening-states.mjs:openingMode` | `?opening=city` (CITY_ESTABLISHING), `=window` (LOOKING_INSIDE), `=phone` (BED_REVEAL), `=menu`, or any state name such as `=WINDOW_LANDING` or `=PHONE_FOCUS`. Harness params (`perf`, `venue`, `qa`, …) default the opening to off. |
| Opening state machine | `src/cinematic/opening-states.mjs` | 18 states. Timed durations are in `opening-timeline.mjs:17-31` (city 2 s, bird follow 4, POV 8, descent 9, approach 4, braking 2, landing 6, looking 5, entry 7, bed 8, phone 13, ring 5.2). |
| Haunted corridor | `src/main.js:329` | `?haunt=1` forces the corridor creature (`src/corridor-creature*.js`, sfx `audio/sfx/horror`). |
| Wedding ending | `src/date/coordinator.js:228` | `window.__wde.date.previewWedding('caio')` or `('rafa')`. Works for any persona; the horse loads only for luiza. Dev build or `?weddingDev=1`. |
| Advance date time | coordinator | `window.__wde.date.tick(dt)`. All date, NPC, bird and physics logic advances only through this. |
| Date view | coordinator | `date.getView()` → `{ session:{phase, venueId, matchId, relationship}, beat:{definition, phase}, choices, actions, time }` |
| Force an event beat | `director.openBeat(id)` via `date.voice().openBeat(id)` | Requires `session.phase === 'dialogue'` and no active beat, and the venue and persona must match. |
| Bird heist hook | `src/date/venue.js:3953` | `const qa = __wde.date.active().birdHeistQA(); qa.start(); qa.state(); qa.hit('punish'\|'recover')` |
| Dog poop hook | `src/date/venue.js:3949` | `__wde.date.active().dogEventQA().force(age)`, `.poop()` returns the throwable prop, `.dog()` returns the dalmatian |
| Hit reaction hook | `src/date/venue.js:3967` | `__wde.date.active().reactionQA()` → `{ hitReactions, hitVfx, dateActions, date:{actor,bones}, seatedRecovery, dateDeparture }` |
| Real hand strike | `npcPhysics.handContact('right', point, dt)` | The real sensor → rig → ImpactEvent → hit-reactions chain (`tools/hit-qa/knockdown-live.mjs:84-94`) |
| Physical minigames | `src/date/physical-interactions.mjs` | `toast`, `balance`, `juggle`, `offer_food`, `eat`, `dance`. Run via `active.pauseActions()` labels or `physicalScene.begin(id)`. |
| Lead-in to dialogue | bird-heist test | `for (540×) date.tick(1/30); then tick until getView().session.phase === 'dialogue'` |

### 1.2 Date characters (male ones are the only valid hit targets)

| id | Name in game | Model (`character-models.mjs`) | Venue | Archetype | Hit target? |
|---|---|---|---|---|---|
| `caio` | **Jons** | `Roxo` | `cafe` → park picnic (`?venue=picnic`), morning | "Esquerdo-macho": kombucha, Sartre, bell hooks | ✅ **Male** |
| `rafa` | **Enzo** | `Topete` | `sushi` (omakase), evening | "Menzinho": finance, BMW, his ex | ✅ **Male** |
| `bia` | Amanda | `Bia` | bistro | Paty | ❌ Never hit on screen |
| `luiza` | Ana | `Cowgirl` | bar (boteco) | Boiadeira | ❌ Never hit (bird heist only, bird is the target) |

### 1.3 Events available per male date (`content/shared/events.json`)

| Event | Jons (park) | Enzo (sushi) | QTE slow-mo | Trailer use |
|---|---|---|---|---|
| `dog_poop` (passive, park only) | ✅ | — | — | Poop thrown at Jons (S16, S29) |
| `water_spill` | ✅ (no QTE) | ✅ **QTE** | 5 s at 0.15× | Act 2 tension (S10) |
| `dropped_menu` | ✅ | ✅ **QTE** | 5 s at 0.15× | Feature flash |
| `wrong_order`, `loud_guest` | — | ✅ | — | optional |
| `bathroom_mishap` | ✅ (no QTE) | — | — | not used |
| `bird_heist` | — | — | no UI by design | Ana's bar only (B2) |

### 1.4 Destructibles and props (breakSpeed is in m/s)

- **Sushi** (`sushi-layout.json`, 21 breakables): `cup`, `sake-cup`, `shoyu-dish`, `flower-vase` (ceramic, 3.0); `plate` and `side-plate *` (ceramic, 3.3); `side-mug Copo_Mesa*` (glass, 2.65). Also `sushi-platter`, `sushi-nigiri*`, `sushi-maki*`, `chopsticks`, `sake-flask`.
- **Park** (`park-layout.json`): `picnic_kombucha`, `park-cup-0`, `park-cup-1` (glass, 3.0); `park-cheese-plate` (ceramic, 3.2). Non-breaking throwables: `picnic_sandwich`, `park-banana-*`, `park-napkins`.
- **Bar**: `bar-bottle` = node `Boteco_Garrafa_600_01` (glass, 0.29 kg), stolen by the bird.
- Shatter logic: `src/date/venue-impacts.js:75 shatter()`, triggered when `strike.speed >= prop.breakSpeed`.

### 1.5 Bird

- Model `public/assets/bird/bird.glb` (American robin, `bird.clips.json`). The same bird flies the opening (`src/cinematic/bird-*.js`) and steals the bottle (`src/date/bird-heist.mjs`). Use that as a trailer callback: the bird in the lore intro returns as the thief.
- Heist phases on `dev`: `idle → ambient → arrive → steal → flee (windowOpen 8 s) → hit → ragdoll → recover → leave → done`. If the date ends first: `ambient → depart → done`. Timings are in `HEIST_TIMING` in `src/date/bird-heist.mjs`. After a hit, the bottle shatters within 4 s.

### 1.6 Audio on disk

- Speech: `public/assets/date/speech/<persona>/<hash>.mp3`, mapped by exact text in `content/shared/speech-clips.json` (caio 304 and rafa 300 clips, all present).
- SFX (`public/assets/audio/sfx/`):
  - `break/glass-01..04.ogg`, `break/ceramic-01..03.ogg`
  - `character/head-hard-01..03.ogg`, `torso-hard-*`, `fall-01..03.ogg`, `recovery-*`
  - `impact/*-hard-*`
  - `throw/whoosh-01..02.ogg`
  - `ui/heartbeat-01.ogg`, `ui/tinnitus-01.ogg`, `ui/click-01..03.ogg`
  - `events/guest-laugh.ogg`
- Opening (`audio/opening/`): `wing-flap.ogg`, `feather-rustle.ogg`, `chirp-a.ogg`, `chirp-b.ogg`, `ring-first.ogg`, `ring-second.ogg`, `buzz-*.ogg`, `car-pass.ogg`.
- Venue music: `audio/music/sushi-mogomogo-jazz-06.ogg` / `-12.ogg` (attributed); park ambience `audio/ambience/park-spring-newlocknew.ogg` (CC BY 4.0).

### 1.7 Brand

`BrandBoard.png` palette: Deep Aubergine `#271836`, Warm Cream `#F7EFDF`, Dusty Rose `#C77C93`, Muted Teal `#476F73`, Tarnished Amber `#A97F43`. Title typeface on the board is a heavy rounded display face; the in-game UI font is DM Sans. The phone app is **"Deu Ruim"**.

---

## 2. Timecoded shot list

Camera presets are deterministic and computed in-page from bones and anchors, so the same angle can be repeated exactly. Act 3 cuts back to the **identical camera preset** used in Acts 1–2.

| Preset | Definition |
|---|---|
| `CAM_PARK_A` | Player POV on the picnic blanket. Position = `Head` bone of Jons at x,z, offset +1.38 m toward the player, y = player eye (`seatHeight` .96 + avatar eye). Look at Head − 0.2 m y. fov 80. (Same as `knockdown-live.mjs`.) |
| `CAM_PARK_W` | Wide 3/4: 2.6 m from the blanket centre, 1.6 m high, 35° off the player axis, fov 55. Jons, blanket and dog lane in frame. |
| `CAM_SUSHI_A` | Player POV at `player_seat` eye 1.43 m, looking at Enzo's `Head` − 0.15 m, fov 80 |
| `CAM_SUSHI_T` | Table close-up: 0.9 m above the `plate` anchor, 40° down, fov 50 |
| `CAM_BAR_A` | Player POV at the bar `player_seat`, yawed toward `bar-bottle` so Ana sits outside the left third (or is cropped out) |
| `CAM_BAR_C` | 0.8 m chase on the thief (as in `tools/game-qa/bird-heist/closeup.mjs`), bird and bottle centred |
| `OPEN_*` | The opening's own rail camera, real time, untouched |

Capture modes: **RT** = real-time screencast (audio-clock driven). **OF** = offline, one `date.tick(1/60)` per frame, 1080p render-target readback.

| Shot | Time | Scene / angle | Action / trigger | Audio / SFX cue | Cut / beat rule |
|---|---|---|---|---|---|
| **ACT 1: CALM INTRO (LORE)** | | | | `calm.wav` in at −18 dB, rising to −12 | Slow dissolves allowed only in Act 1 |
| S01 | 00:00.0–04.0 | `OPEN_*` CITY_ESTABLISHING → BIRD_FOLLOW | `?openingQA&opening=city`; start recording 0.2 s after BEGIN | City bed (in-game), VO n01 at 0:00.8 | Fade from black 0.8 s |
| S02 | 04.0–08.0 | BIRD_POV_TRANSITION / CITY_DESCENT (record and choose the best 4 s) | `?openingQA&opening=BIRD_POV_TRANSITION` | `wing-flap.ogg`, VO n02b | Hard cut on the end of the VO phrase |
| S03 | 08.0–11.0 | WINDOW_LANDING: feet on the sill | `?openingQA&opening=WINDOW_LANDING`; the contact mark is `openingShots.plan.marks().contact` | `feather-rustle.ogg`, VO n04b + n05b ("E pronto. Um pouso bastante aceitável.") | Cut on the contact frame |
| S04 | 11.0–14.0 | BED_REVEAL: the sleeper | `?openingQA&opening=BED_REVEAL` | Room tone, VO n08b + n08c | Straight cut |
| S05 | 14.0–17.0 | PHONE_FOCUS → FIRST_PHONE_RING | `?openingQA&opening=PHONE_FOCUS`; keep the last 3 s up to `ring:first` | VO n09f, then `ring-first.ogg` on 16.4 | Ring hard-cuts to S06 |
| **ACT 2: THE SETUP (MALE DATES)** | | | | `calm.wav` continues; a low pulse and riser start at 27.0 | 2–4 s holds, speech captions ON |
| S06 | 17.0–19.0 | Phone close-up: "Deu Ruim" app, swipe to a match with Jons | Bedroom gameplay after wake; `__wde.phone` screen (WebGL) | `ui/click-01.ogg` on the swipe | Cut on the match |
| S07 | 19.0–23.0 | `CAM_PARK_A`: Jons on the blanket | `?venue=picnic`, lead-in to dialogue, then `trailer.say('caio','Eu estava guardando uma do Sartre para a sobremesa, mas posso cancelar.')` (`caio/270eab90….mp3`, 4.44 s) | Speech line, park ambience −24 dB | Hold the full line |
| S08 | 23.0–27.0 | `CAM_SUSHI_A`: Enzo across the omakase counter | `?venue=sushi`, then `trailer.say('rafa','Putz. Por um segundo achei que eu tinha entrado numa conversa de concessionária.')` (`rafa/83513725….mp3`, trimmed at the first sentence end, about 4.0 s) | Speech + `sushi-mogomogo-jazz-06.ogg` −26 dB | Cut on the syllable "-ária" |
| S09 | 27.0–29.4 | `CAM_PARK_A` | `trailer.say('caio','Você sabe que pode descansar aqui, né? Não precisa me entregar um currículo no primeiro encontro.')`, using only the second sentence (start the edit at about 2.3 s into `caio/6554746c….mp3`) | Speech; riser begins | Cut mid-breath |
| S10 | 29.4–33.0 | `CAM_SUSHI_T` → `CAM_SUSHI_A`: **QTE slow-mo** (`water_spill`) | `date.voice().openBeat('water_spill')`: world drops to 0.15×, the image dims and desaturates, the cup tips. Let it run for 3.6 s of real time, with no choice taken. | `ui/heartbeat-01.ogg` ×2, then VO **n11b** "Resta saber se você vai fazer alguma coisa a respeito." at 30.2 | **32.8–33.0: 0.2 s of total silence.** The snap lands on the first downbeat of `snap.wav` at 33.0. |
| **ACT 3: THE SNAP** | | | | `snap.wav` full level, sidechained −3 dB under SFX hits | Every cut lands on a beat. 33.0–40.2: cut every 2 beats (0.8 s). 40.2–46.6: every beat (0.4 s). 46.6–50.0: 2-beat cuts again. |
| S11 | 33.0–33.8 | `CAM_BAR_A`: the bird lands by the bottle | `?venue=bar`, lead-in, `qa.start()`, tick until `phase==='steal'` | `chirp-a.ogg` on the beat | Beat 1 |
| S12 | 33.8–34.6 | `CAM_BAR_C`: the bird lifts the bottle off the table | Tick until `bottle.attached && bottle.position.y > start + .4` | `wing-flap.ogg` | Beat 3 |
| S13 | 34.6–35.4 | `CAM_BAR_C`: **slap the bird mid-air** | `qa.hit('punish')` during `flee` with `windowOpen`; the trailer hand is visible on the hit frame | `character/head-hard-02.ogg` + a downbeat accent | Hit frame exactly on the beat |
| S14 | 35.4–36.2 | `CAM_BAR_A` (low): **the bottle shatters**, the bird ragdolls | Tick until `bottle.broken` | `break/glass-02.ogg` | Shatter frame on the beat |
| S15 | 36.2–37.0 | **`CAM_SUSHI_A` (same as S08)**: **slap Enzo** | Head strike through `handContact` at severity ≥ 0.45, `hitReactions` → ragdoll | `character/head-hard-01.ogg` | Same framing as S08; the smash-cut is the joke |
| S16 | 37.0–37.8 | **`CAM_PARK_A` (same as S07/S09)**: **poop hits Jons** | `dogEventQA().force(age)`, then `trailer.throwAt(poop, 'Head', 6)` | `throw/whoosh-01.ogg`, then `caio/f1ff4917….mp3` "Ai! Que isso?!" (1.9 s, cut at 0.8 s) | Hit on the beat |
| S17 | 37.8–38.6 | `CAM_SUSHI_T`: plate thrown, **ceramic shatters** | `trailer.throwAt('plate', table edge, 5)` (speed > 3.3) | `break/ceramic-02.ogg` | — |
| S18 | 38.6–39.4 | `CAM_PARK_A`: **slap Jons**, knockdown | Head strike ≥ 0.45 | `head-hard-03.ogg` | — |
| S19 | 39.4–40.2 | `CAM_SUSHI_A`: Enzo **on the floor** (`downed`) | Tick 1.5 s after the S15 strike | `character/fall-02.ogg` | — |
| S20 | 40.2–40.6 | `CAM_BAR_C`: bird ragdoll tumble | Replay of the S14 take, a different 0.4 s window | `fall-01.ogg` pitched +5 | 1-beat cuts start |
| S21 | 40.6–41.0 | `CAM_PARK_W`: `park-cup-0` shatters on a throw | `trailer.throwAt('park-cup-0', ground, 5)` | `break/glass-03.ogg` | — |
| S22 | 41.0–41.4 | `CAM_SUSHI_T`: `side-mug Copo_Mesa0_1` shatters | Throw (speed > 2.65) | `break/glass-04.ogg` | — |
| S23 | 41.4–41.8 | `CAM_SUSHI_A`: Enzo re-hit while down | Strike during `downed` (the deadline is fixed by design) | `torso-hard-01.ogg` | — |
| S24 | 41.8–42.2 | `CAM_PARK_A`: Jons gets up (GetUp clip) | `getup-start` per knockdown-live | `recovery-01.ogg` | — |
| S25 | 42.2–43.0 | `CAM_SUSHI_A`: Enzo, upright again, says "Para. Se continuar assim, eu vou embora." | `rafa/7d835cd9….mp3` (2.85 s, cut to 0.8 s at "Para.") | Speech over the music | 2 beats |
| S26 | 43.0–44.6 | Montage: S13 hit, S15 slap, S16 poop, S18 slap at 0.4 s each | Re-cut of existing takes, different angles from the same takes | Stutter-hits on each beat | 4 × 1 beat |
| S27 | 44.6–46.6 | `CAM_PARK_W`: Jons, poop on his jacket, rants | `caio/242dc88d….mp3` "Isso é cocô?! Você jogou cocô de cachorro em mim, seu troglodita?!" (4.52 s, use 0.0–2.0 s) | Music ducked −8 dB under the line | Hold 2 s, the breather |
| S28 | 46.6–50.0 | Rapid recap at 2-beat cuts: bottle in the talons (S12 alt), Enzo ragdoll from `CAM_SUSHI_T`, Jons ragdoll from `CAM_PARK_W`, shards on the boteco floor | Alt angles from the same takes | Build to a fill; the last beat at 49.6 is a crash | Ends on a bar line at 50.0 |
| **ACT 4: FEATURE EXPLORATION** | | | | `snap.wav` continues, cuts every 4 beats (1.6 s) | Lower-third captions (edit overlay, brand font) |
| F1 | 50.0–51.6 | Bedroom: grab and throw a prop (`scenePhysics`) | Real-time desktop, or OF with the `tools/game-qa/04-throw.mjs` setup | `whoosh-02.ogg` | Caption: "Física de verdade" |
| F2 | 51.6–53.2 | Bedroom wardrobe: outfit choice (`bedroom-wardrobe.js`) | `tools/game-qa/06-wardrobe.mjs` setup | `cloth-rustle-01.ogg` | "Escolha o look" |
| F3 | 53.2–54.8 | Candy before the date (`src/candies.mjs`, Paçoca, "Mais coragem para elogiar") | `?venue=sushi&candy=pacoca` intro, candy in hand | `paper-rustle-02.ogg` | "Doces com efeitos" |
| F4 | 54.8–56.4 | Sushi: `juggle` or `balance` minigame (cup) | `physicalScene.begin('balance')` | Success line, e.g. rafa toast/balance from `physical-lines.json` | "Impressione (ou não)" |
| F5 | 56.4–58.0 | Sushi: free voice conversation, the speech caption on screen | Real time, `Falar` / mic UI visible (WebGL) | Enzo line `rafa/a374e801….mp3` "Uma dupla invencível. Agora só falta sobreviver à conta." | "Converse por voz, de verdade" |
| F6 | 58.0–59.6 | `dropped_menu` QTE slow-mo, catch | `openBeat('dropped_menu')` + `voice.choose('grab')`; reply "Boa! Eu ia pegar, juro. Você chegou primeiro." | Speech | "Reflexos em câmera lenta" |
| F7 | 59.6–61.2 | Haunted corridor creature | `?haunt=1` | `sfx/horror/*` sting | "…e outras surpresas" |
| F8 | 61.2–62.8 | Wedding ending with Jons | `__wde.date.previewWedding('caio')` | caio wedding phrase (`weddingPreviewPhrase('caio')`) | "Ou, quem sabe, um final feliz" |
| F9 | 62.8–64.0 | VR hands: articulated hand plus the teleport ring (`hand-teleport`) | Real time with `?xremu` (IWER) | — | "Feito para VR" |
| **ACT 5: BUTTON / TITLE** | | | | | |
| B1 | 64.0–64.6 | **Hard cut to black, total silence** | — | Nothing. Kill all reverb tails. | Cut exactly on a downbeat |
| B2 | 64.6–68.4 | `CAM_PARK_W`: Jons, still, poop on his jacket, staring at the player | Real-time take of the `impact_poop` sequence step at 6.2 s | `caio/1cbfb9e0….mp3` "Chega. Eu vou embora." (1.8 s), then he stands and leaves (`dateDeparture`) | Hold, no music |
| B3 | 68.4–72.0 | Title card: logo on `#271836`; opening bird `chirp-b.ogg` | Edit overlay | One impact (`head-hard-01.ogg` low-passed), then VO n13 "Bom dia. Agora podemos começar." | Logo pops on the impact frame |

---

## 3. Narrator script & subtitle callouts

The VO is **only** the narration from `src/cinematic/opening-timeline.mjs`, in the repo's wording. Delivery: deadpan, nature-documentary narrator, slightly bored.

| Shot | Cue id | VO (PT-BR, verbatim) | EN subtitle |
|---|---|---|---|
| S01 | n01 | "Mais um dia ensolarado na cidade." | Another sunny day in the city. |
| S02 | n02b | "Aparentemente, uma vida bastante invejável." | Apparently, a rather enviable life. |
| S03 | n04b | "Uma janela aberta." | An open window. |
| S03 | n05b | "E pronto. Um pouso bastante aceitável." | And there. A perfectly acceptable landing. |
| S04 | n08b / n08c | "E você ainda está na cama." / "Não se cansa de ficar deitado?" | And you're still in bed. / Don't you get tired of lying there? |
| S05 | n09f | "Vamos lá. Pegue o celular. Crie coragem." | Come on. Pick up the phone. Find some courage. |
| S10 | n11b | "Resta saber se você vai fazer alguma coisa a respeito." | The question is whether you'll do anything about it. |
| B3 | n13 | "Bom dia. Agora podemos começar." | Good morning. Now we can begin. |

**Character dialogue subtitles.** All lines are voiced in-game, and the in-game WebGL caption is already in the image for captured shots. Add EN subtitles in the edit.

| Shot | Speaker | Line (PT-BR, `speech-clips.json`) | EN |
|---|---|---|---|
| S07 | Jons | "Eu estava guardando uma do Sartre para a sobremesa, mas posso cancelar." | I was saving a Sartre quote for dessert, but I can cancel. |
| S08 | Enzo | "Putz. Por um segundo achei que eu tinha entrado numa conversa de concessionária." | Damn. For a second I thought I'd walked into a car-dealership pitch. |
| S09 | Jons | "Não precisa me entregar um currículo no primeiro encontro." | You don't have to hand me your résumé on a first date. |
| S16 | Jons | "Ai! Que isso?!" | Ow! What the—?! |
| S25 | Enzo | "Para." | Stop. |
| S27 | Jons | "Isso é cocô?! Você jogou cocô de cachorro em mim…" | Is that poop?! You threw dog poop at me… |
| F5 | Enzo | "Uma dupla invencível. Agora só falta sobreviver à conta." | An unbeatable duo. Now we just have to survive the bill. |
| F6 | Enzo | "Boa! Eu ia pegar, juro. Você chegou primeiro." | Nice! I was gonna grab it, I swear. You got there first. |
| B2 | Jons | "Chega. Eu vou embora." | That's it. I'm leaving. |

Lower-thirds in Act 4 are set in DM Sans Bold, Warm Cream `#F7EFDF` on a Deep Aubergine `#271836` pill at 80% opacity, with a Dusty Rose `#C77C93` accent bar, inside the bottom 10% safe area.

---

## 4. Worker agent prompts

Each prompt is self-contained. Run them in order A → B → C → D, with C running after every B batch. At most 2 Chromium instances at once.

### Agent A: Scene/Harness Dev

```
ROLE: Scene/Harness developer for "Worst Date Ever VR" (A-Frame 1.8 + three.js + cannon-es, Vite).
Repo root: worst-date-ever-vr/ inside the git repo at /home/archvarius/Desktop/projects/Faculdade/WorstDateEver.

BRANCH: create branch `trailer/harness` from `origin/dev` (it has the current bird heist; the `develop` checkout is stale).
Work in a separate git worktree. Do not commit to dev/develop/main. Do not push.

GOAL: add a DEV-ONLY trailer harness that gives deterministic camera presets, line playback,
throws and hits, without changing gameplay, art, lighting, shaders, HUD or fonts.

HARD RULES
- Gate everything behind `import.meta.env.DEV || new URLSearchParams(location.search).has('trailer')`.
  The production build with no ?trailer must stay byte-for-byte unchanged in behaviour.
- Do not add art, models, shaders, lights, post-processing, or new gameplay events.
- Do not change content/shared/*.json, events gating, or director rules. In particular `bird_heist`
  stays luiza/bar only.
- Reuse existing code paths: hits through `npcPhysics.handContact` and the venue prop cannon
  bodies; the bird through `active.birdHeistQA()`; the dog through `active.dogEventQA()`.
- `npm test` must still pass.

READ FIRST
- src/main.js:3543 (window.__wde), src/main.js:3560 (?venue=), src/date/coordinator.js:343 (date API)
- src/date/venue.js:3940-3975 (dogEventQA, birdHeistQA, reactionQA), venue.js:1895 replaySpeech/speech.say
- src/date/director.mjs:387 openBeat, src/date/voice.js:631
- tools/hit-qa/knockdown-live.mjs (camera, strike, render-target readback: copy this approach)
- tools/game-qa/bird-heist/bird-heist.mjs and docs/bird-heist/SPEC.md
- src/date/npc-speech.js (speech playback + analyser lip sync), content/shared/speech-clips.json

DELIVERABLES: new file src/trailer/trailer-harness.js, installed from main.js only under the gate,
exposing `window.__trailer`:
1. `leadIn()`: async. Closes the menu, hides `Menu 3D`, ticks the date (1/30) until
   `getView().session.phase === 'dialogue'`. Returns {venueId, matchId}.
2. `camera(presetId)`: creates or updates a dedicated THREE.PerspectiveCamera for these presets:
   CAM_PARK_A, CAM_PARK_W, CAM_SUSHI_A, CAM_SUSHI_T, CAM_BAR_A, CAM_BAR_C (definitions are in
   docs/trailer/TRAILER-PLAN.md §2). Compute them from bones/anchors (date.bones.Head,
   player_seat, `plate`, `bar-bottle`, the bird thief position), never hard-coded world coordinates.
   `camera(id, {freeze:true})` latches the pose so later cuts reuse the IDENTICAL matrix.
   Store latched poses in `__trailer.poses` (JSON-serialisable) so Agent B can save and reload them.
   Real-time mode: make the preset camera the scene's active camera (scene.camera swap, no new canvas).
3. `offline({width, height, fps})`: pauses the scene (`scene.pause(); renderer.setAnimationLoop(null)`),
   then `frame()` = `date.tick(1/fps)` + render the preset camera to a WebGLRenderTarget
   (samples 4, sRGB) + return a PNG dataURL, as knockdown-live.mjs does.
   `hideChrome(bool)`: hides 'User avatar', 'Avatar do jogador', camera children and the
   'Conversation and feedback' group, EXCEPT the speech caption mesh, which `captions(bool)` controls.
4. `say(personaId, exactText)`: looks up `speech-clips.json[persona][exactText]` and plays it
   through the existing NPC speech player (`speech.say`), so lip sync and caption use the real path.
   Return {file, duration}. Throw if the text is missing. Refuse any text starting with "Obrigada"
   for caio or rafa.
5. `strike(boneName, severity)`: sweeps the right hand through the bone via
   `npcPhysics.handContact('right', …)` (knockdown-live.mjs `strike()`), with speed tuned so
   severity ≥ .45 on Head gives a ragdoll. Show the player's existing avatar right hand at the
   contact point for the strike frames (pose the existing hand mesh; no new art).
   REFUSE (throw) when the active matchId is not 'caio' or 'rafa'.
6. `throwAt(propId | 'poop', target, speed)`: sets the cannon body of an existing venue prop
   (or `dogEventQA().poop()`) to a ballistic velocity toward a bone name or [x,y,z].
   Collisions, breakage (venue-impacts.js shatter) and hit reactions must come from the real
   physics path. If the target is a bone, the same caio/rafa-only rule applies.
7. `qte(eventId)`: `date.voice().openBeat(eventId)` for water_spill / dropped_menu at sushi.
8. `bird`: passthrough to `date.active().birdHeistQA()` plus `bird.untilPhase(name, maxS)`.
   Pass rule: no `strike` or `throwAt` against Ana (luiza) is possible.
9. `state()`: {time, phase, beat, hitState: reactionQA().hitReactions.snapshot(), bird: qa.state()}.

TESTS: add tests/trailer-harness.test.mjs (node --test) for the pure parts: preset maths given
mock bones, the gender guard throwing for 'bia' and 'luiza', and the line lookup or refusal.

DONE WHEN: `npm test` is green; `npm run build` with no ?trailer leaves window.__trailer undefined;
in `npx vite`, `?venue=sushi&trailer` → leadIn() → camera('CAM_SUSHI_A',{freeze:true}) →
strike('Head', .6) knocks Enzo down, and offline().frame() returns a 1920×1080 PNG.
Report: branch name, commit SHA, the API summary, and any preset you couldn't make deterministic.
```

### Agent B: Capture Runner

```
ROLE: Capture runner for the "Worst Date Ever" trailer. Use Agent A's harness (branch
trailer/harness) to produce the raw clips listed in worst-date-ever-vr/docs/trailer/TRAILER-PLAN.md §2.

MACHINE LIMITS: at most TWO Chromium instances alive at once (a 15 GB machine has run out of memory
with six). Close each browser before starting the next pair.

SETUP
- In the harness worktree: `npm ci` (if needed), then `npx vite --host 127.0.0.1 --port 5199`.
- Chromium: use tools/perf/cdp-session.mjs `launchChromium(port, {gpu:'gl', width:1920, height:1080})`
  (or the openPage helpers in tools/game-qa/bird-heist/browser.mjs). Add
  `--autoplay-policy=no-user-gesture-required`. Use GPU, not swiftshader, for final takes.
- Output root: worst-date-ever-vr/docs/trailer/capture/<shotId>/

TWO CAPTURE MODES
A) REAL-TIME (RT): opening S01–S05, dialogue S06–S09, S10 QTE, S25, S27, F1–F9, B2.
   - Opening: base the run on tools/opening-qa/capture-full.mjs, with URL
     `?openingQA&opening=<STATE>` (see plan). Record with CDP Page.startScreencast
     (format png, everyNthFrame 1), saving the metadata.timestamp of every frame.
   - Dialogue: `?venue=picnic&trailer` or `?venue=sushi&trailer`, `__trailer.leadIn()`,
     `__trailer.camera(PRESET,{freeze:true})`, then `__trailer.say(persona, text)`. Record 0.5 s
     pre-roll and 0.5 s post-roll.
   - BEFORE recording, inject CSS:
     `#narrator,#controls,#vr-entry,#opening-ui,#opening-skip,#opening-hint,#loading,#menu-status{display:none!important}`
     (for the opening, keep #opening-black visible: it is the fade).
   - Conform to constant frame rate: write frames plus timestamps to an ffconcat file with per-frame
     `duration`, then `ffmpeg -f concat -safe 0 -i list.ffconcat -vsync cfr -r 60 -pix_fmt yuv420p -crf 12 take.mp4`.
   - Do NOT record game audio from the browser. Agent D rebuilds audio from source files.
     Log the exact speech mp3 path and the start timestamp relative to the first video frame
     in take.json.
B) OFFLINE (OF): every Act 3 physics shot (S11–S24, S26, S28 sources).
   - `__trailer.offline({width:1920,height:1080,fps:60})`, `hideChrome(true)`, `captions(false)`,
     then loop `frame()` and write PNGs as 000001.png….
   - Encode `ffmpeg -framerate 60 -i %06d.png -c:v libx264 -crf 12 -pix_fmt yuv420p take.mp4`.
   - Record the frame index of each event in take.json: hit frame, shatter frame
     (bird state bottle.broken first true), ragdoll start (hitReactions state 'ragdoll'),
     downed, and getUp.

SHOT RECIPES (exact)
- Bird (S11–S14, S20, S28 alt): `?venue=bar&trailer` → leadIn() → bird.start() → camera('CAM_BAR_A')
  → frames until phase 'steal' → switch to 'CAM_BAR_C' → frames until bottle.attached and lifted
  → during 'flee' with windowOpen, call bird.hit('punish') ON the frame you log as hitFrame
  → frames until bottle.broken, plus 90 frames. Do 3 takes, changing the hit frame by ±6 frames.
  Never call strike/throwAt in this venue.
- Enzo slap (S15, S19, S23): `?venue=sushi&trailer` → leadIn() → camera('CAM_SUSHI_A',{freeze:true});
  save __trailer.poses to poses.json (S08 must reuse the same pose) → 30 idle frames →
  strike('Head', .6) → frames until downed + 60 → strike('Chest', .5) (re-hit) → frames to getUp.
- Jons slap (S18, S24): the same at `?venue=picnic`, with CAM_PARK_A reused from S07's poses.json.
- Poop (S16, S27 source): `?venue=picnic&trailer` → leadIn() → dogEventQA force (see
  tools/hit-qa/dog-event-live.mjs) → throwAt('poop','Head',6). For S27 the RT take keeps the
  impact_poop speech sequence running.
- Breakables (S17, S21, S22): throwAt('plate', [table edge], 5); throwAt('park-cup-0', ground, 5);
  throwAt('side-mug Copo_Mesa0_1', floor, 4). Log the shatter frame.
- QTE (S10, F6): RT, `?venue=sushi&trailer` → leadIn() → camera('CAM_SUSHI_T') → qte('water_spill');
  record 5 s with no choice. F6: qte('dropped_menu') then `date.voice().choose('grab')`.
- Reference keyframes: for every take, extract with ffmpeg the first frame, the last frame and
  each logged event frame to <shotId>/keyframes/*.png.

OUTPUT per take: take.mp4, take.json {shotId, mode, url, preset, poseHash, fps, frames, events{…},
speech:[{file, startS}], gitSha}, keyframes/. Also a top-level capture/index.json.
DONE WHEN every shot in §2 has at least one take that passed Agent C (re-run takes C rejects).
Report: a table of shotId → take path → pass or fail → notes.
```

### Agent C: Visual QA

```
ROLE: Visual QA for the "Worst Date Ever" trailer captures. You inspect keyframes and clips; you
never edit game code. The input is worst-date-ever-vr/docs/trailer/capture/**/take.json plus keyframes.
Apply the rubric in docs/trailer/TRAILER-PLAN.md §5 EXACTLY. Every check is PASS or FAIL with a
one-line reason; any FAIL on a hard rule (H*) rejects the take.

PROCEDURE per take
1. Read take.json. Open every keyframe PNG and view it.
2. Gender rule (H1): identify every character that is being hit, knocked down, splashed or
   hit by a thrown object. It must be Jons (caio; model "Roxo": glasses and purple outfit) or
   Enzo (rafa; model "Topete": quiff). Compare against the reference renders in
   docs/evidence (search for character captures, e.g. tools/asset-swap/capture-characters-team.mjs
   output). Amanda (bia) or Ana (luiza, cowgirl) may appear only un-hit and never centred in a
   chaos shot. A bar take where Ana reacts with a hit or ragdoll → FAIL.
3. Same-angle rule (H2): for S15/S19/S23 compare poseHash with S08; for S16/S18/S24 compare
   with S07/S09. They must be identical. Visually diff the first frames: static background
   edges must line up within 2 px.
4. Event timing (H3): the logged event frame must show the event. The hit frame shows contact;
   the shatter frame shows shards; ragdoll shows the body off its seat pose.
5. Run the motion checks on take.mp4:
   `ffprobe -show_frames` (consistent pts, CFR) and
   `ffmpeg -i take.mp4 -vf "mpdecimate=hi=64:lo=32:frac=0.33" -loglevel debug -f null -`.
   Count duplicate frames in active motion (≤ 1% allowed in OF, ≤ 3% in RT).
   Also `ffmpeg -i take.mp4 -vf freezedetect=n=-60dB:d=0.25 -f null -` (no freezes inside the used range).
6. Look and lighting (H4): compare against a reference frame from the same venue in
   docs/evidence or docs/park-slice. Colour grade, fog, baked light and shadows must match the game.
   Flag any black or magenta materials, missing textures, z-fighting, or a camera clipping geometry.
7. UI (H5): no DOM overlay text (narrator box, buttons, "Entrar em VR", loading bar). In-world
   captions are allowed only where §2 says captions ON, and must be readable at 1080p (cap-height
   ≥ 22 px). No debug helpers (axes, collider wireframes, ragdoll debug), no stray choice cards
   in chaos shots, no FPS counters.
8. Framing: the subject inside a centred 80% safe area; the head not cut at the top of the
   frame for dialogue; horizon level within ±2° unless the preset is intentionally tilted.

OUTPUT: docs/trailer/capture/qa-report.json [{shotId, take, verdict, checks:[{id, pass, reason}]}]
plus a contact sheet per shot: `python3 tools/asset-swap/contact-sheet.py` or
`ffmpeg -i take.mp4 -vf "fps=4,scale=480:-1,tile=6x4" sheet.png`.
Be strict: when unsure, FAIL with the reason and the frame number.
```

### Agent D: FFmpeg/Timeline Assembler

```
ROLE: Editor/assembler. Build the 72 s trailer from Agent B's QA-passed takes, following
worst-date-ever-vr/docs/trailer/TRAILER-PLAN.md §2 (timeline) and §3 (VO and subtitles).
Tools: ffmpeg/ffprobe, Python 3 for scripts. Work in docs/trailer/edit/.

INPUTS
- takes: docs/trailer/capture/<shot>/take.mp4 + take.json (event frame indices)
- music: docs/trailer/audio/calm.wav and snap.wav. TEAM-SUPPLIED; if missing, STOP and report.
  Do not substitute opening-song.mp3 or "Bells and Bling.mp3" in a final render: they have no
  licence entry. They are allowed only in an output named *_ANIMATIC.mp4.
- VO: docs/trailer/audio/vo/n01.wav … n13.wav (team-supplied; TTS placeholders only for ANIMATIC)
- speech: public/assets/date/speech/<persona>/<hash>.mp3 (paths from take.json and §3)
- SFX: public/assets/audio/sfx/** and public/assets/audio/opening/** (exact files named in §2)
- logo: docs/trailer/art/logo.png (transparent, high resolution). Fallback: crop
  public/assets/bedroom/BrandBoard.png at x60 y697 w365 h250 (as in src/brand-art.js), key out the
  cream background, scale ≤ 2×.

STEPS
1. Beat grid: detect the tempo and first downbeat of snap.wav
   (`python3 -c` with librosa if available, otherwise use the team-provided BPM and offset).
   Write grid.json. Re-time every Act 3 and Act 4 cut in §2 to the nearest beat. The snap
   (first downbeat) lands at 33.0 s; shift snap.wav so it does.
2. Trim each shot so its logged event frame lands exactly ON its beat:
   in-point = eventFrame/60 − (beatTime − shotStart). Use
   `ffmpeg -ss <in> -i take.mp4 -t <dur> -c:v libx264 -crf 14 -r 60 -pix_fmt yuv420p`.
   Hard cuts only from 33.0 onward. Act 1 may use 6–10 frame dissolves (xfade=fade).
3. Speech: place each mp3 at (shot start + take.json speech startS − in-point). Trim the lines
   flagged in §2 (S08 first sentence; S09 second sentence; S16 0.8 s; S25 "Para."; S27 0–2.0 s)
   using `silencedetect=noise=-35dB:d=0.12` to find word boundaries. Never time-stretch speech.
4. Mix (48 kHz stereo):
   - calm.wav 0–33.0 (fade in 1.5 s; a 0.2 s hard silence at 32.8–33.0)
   - snap.wav 33.0–64.0, hard stop at 64.0 (no tail), silence 64.0–64.6
   - Ducking: sidechaincompress the music under VO, speech and SFX (threshold −24 dB, ratio 6, release 250 ms)
   - SFX on their beats per §2; loudnorm the final mix to −14 LUFS integrated, −1 dBTP
5. Subtitles: write trailer.pt-BR.srt (VO + dialogue, verbatim from §3) and trailer.en.srt.
   Burn PT-BR into the master with the `subtitles=` filter, forcing
   FontName=DM Sans (public/assets/fonts/DMSans-Variable.ttf, fontsdir), PrimaryColour Warm Cream
   #F7EFDF, a 3 px outline in #271836, bottom margin 6%. Don't burn subtitles where the shot
   already shows the in-game caption with the same text; keep the EN track as a soft sub.
   Act 4 lower-thirds: drawbox and drawtext pills (#271836 at 80%, #C77C93 accent bar, DM Sans Bold).
6. Title card B3: #271836 background, logo scale-pops 0.85→1.0 over 6 frames on the impact frame,
   with chirp-b.ogg and VO n13 underneath.
7. Export:
   - WDE_trailer_master_1080p60.mov (ProRes 422 HQ)
   - WDE_trailer_1080p30.mp4 (H.264 High, CRF 18, AAC 320k)
   - WDE_trailer_9x16.mp4 (center crop, 1080×1920, captions moved up)
   - EDL/CSV of the final cut: shot, take, in, out, beat
8. Self-check: ffprobe duration is 72.0 s ±0.1, the mix is −14 LUFS ±0.5, and no frame in
   64.0–64.6 has a level above −60 dB. Extract one frame per shot for Agent C's final pass.
Report the output paths, measured loudness, the final beat grid, and every deviation from §2.
```

---

## 5. Visual QA rubric

Hard rules (H) reject a take. Soft checks (S) are fixed when possible.

| ID | Check | Pass criterion | Method |
|---|---|---|---|
| **H1** | Male target rule | Every hit, slap, knockdown, ragdoll or thrown-object contact on a person shows **Jons (caio, "Roxo")** or **Enzo (rafa, "Topete")**. Amanda and Ana are never hit. In bar shots Ana is out of frame or un-hit and off-centre. The harness guard log shows no strike or throw at bia or luiza. | Keyframes + take.json matchId |
| **H2** | Same-angle smash cuts | S15/S19/S23 share S08's poseHash; S16/S18/S24 share S07/S09's poseHash. Static edges align within 2 px between the setup frame and the snap frame. | poseHash compare + image diff |
| **H3** | Event on the beat | In the final edit, the hit, shatter and ragdoll-start frames fall within ±1 frame (60 fps) of the grid beat. | EDL vs grid.json |
| **H4** | Visual identity | No new lights, post-processing or materials. Venue grade matches reference evidence frames (mean ΔE ≤ 6 on matching static regions). No missing textures, black or magenta materials, or debug geometry. | Reference compare |
| **H5** | No DOM leakage | None of `#narrator`, `#controls`, `#vr-entry`, `#opening-*`, `#loading`, or browser chrome is visible. | Keyframes |
| **H6** | Content | Only lines from `speech-clips.json` or `opening-timeline.mjs`; no "Obrigada…" lines from Jons or Enzo; no unlicensed music in the final export. | Script diff + audio manifest |
| S1 | Framing | Subject inside the 80% safe area. Dialogue shots keep the eyes on the upper third and don't crop the top of the head. Chaos shots: the impact point within the centre 60%. | Grid overlay |
| S2 | Lighting read | The face of the subject is lit (mean luma ≥ 0.25) except in QTE dim shots, where the dim is intended. No crushed blacks over 5% of frame area outside the B1 black. | Histogram |
| S3 | HUD and caption clarity | The in-world caption is legible at 1080p (cap-height ≥ 22 px) and fully on screen. Act 3 shows no choice cards, QTE timer or room timer, except S10 where the QTE look is the point. | Keyframes |
| S4 | Motion: stutter | Offline takes: 0 duplicate frames in the used range. Real-time takes: ≤ 3% duplicates and constant frame rate after conform. No freeze over 0.25 s inside a used range. | mpdecimate / freezedetect |
| S5 | Motion: blur and tearing | No tearing or half-rendered frames. Camera motion uses no added blur. A ragdoll limb must not pass through the table, floor or blanket for more than 2 frames. | Frame step |
| S6 | Bird read | The bird reads as a bird (wings, silhouette) at 1080p in CAM_BAR_C, and the bottle is visibly in its talons in S12. | Keyframes |
| S7 | Continuity | Within a take, broken props stay broken (the bottle never restocks: `venue.js:1900`) and the date's outfit and props match the setup shot. | Keyframes |
| S8 | Audio sync | Speech onset is within ±2 frames of the mouth opening in real-time takes; SFX within ±1 frame of the visual event. | Waveform vs frames |
