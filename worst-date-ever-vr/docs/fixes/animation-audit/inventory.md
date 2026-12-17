# Animation inventory — WorstDateEver VR

Scope: every animated character/rig and every clip, gesture or procedural pose it can play.
Sources: `src/date/`, `src/cinematic/`, `src/avatar-hands.js`, `src/bedroom-avatar.js`, `src/grasp.mjs`,
`src/face/`, `content/shared/*.json`, `public/assets/bedroom/Characters/*.glb`,
`public/assets/park/dalmatian.glb`, `public/assets/bird/bird.glb`.

## 1. Animation architecture (runtime layers)

| Layer | File | What it drives |
|---|---|---|
| Base locomotion / seat | `src/date/venue.js` (`updateActor`, `animateNpc`), `src/date/npc-cadence.mjs`, `src/date/seat-ik.js` | `Idle` / `Walk` / `Talk` (`poseClip`) mixer clip, root placement + yaw, 2-bone leg IK lowering the actor onto `seatTop`, 30 Hz cadence for background extras (root offset re-applied on held frames) |
| ActionController | `src/date/action-controller.mjs`, `src/date/date-actions.mjs`, `content/shared/date-actions.json` | Catalog actions -> full-body/upper-body/head/face layers, armLead 3-part blends, procedural fallback (`npc-animation.js`), `Talk` upper overlay while speaking, head look-at, face layers, ragdoll yield. Clips only enabled for Caio (picnic: `dateActionsEnhanced`) |
| Procedural overlays | `src/date/npc-animation.js` | `gesture(kind, age, amount, direction)` for `nod, laugh, startle, look_away, wave, sip, eat, shrug, reach, clap, impact`; `dance(age, amount, stumble)`; `mood(...)`; `reach(side, point, blend)`; `lean(amount)`; `alignHand(side, direction, normal, blend)` |
| Faces | `src/face/face-rig.js`, `src/face/jali.mjs` | Authored face-bone rig (Bia, venue NPCs, `createFaceRig`) vs modelled sculpted face rig (Cowgirl, Topete, Roxo, `createModelledFaceRig`); blink, JALI lip-sync, emotion layers (`neutral`, `curious`, `warm`, `awkward`, `embarrassed`, `annoyed`, `surprised`, `disgust`, `impact`, `concerned`, `laugh`, `sigh`, `nod`, `shrug`, `wave`, `look_away`, `sip`, `eat`, `startle`) |
| Hit reactions / ragdoll | `src/date/hit-reactions.mjs`, `src/date/npc-physical.mjs`, `src/date/npc-ragdoll.mjs`, `src/date/seated-recovery.mjs` | Physics rig states `partial/staggering/ragdoll/downed/recovery` own all bones; hit overlay `impact`; reactions `pain` (`Seated_Pain_Head`/`React`), `dizzy` (`Seated_Dizzy`/`Stand_Dizzy`), `step_back` (`Seated_LeanBack`/`Stand_StepBack`); get-up (`GetUp_From_Back`/`GetUp_From_Front`; floor-seated date blends back to cushion via `seated-recovery.mjs`) |
| Departure | `src/date/departure-timeline.mjs`, `src/date/floor-departure.mjs`, `src/date/root-motion.mjs` | Non-park: procedural 0.7 s seat blend. Park (`floorSeat`): `Stand_Up_From_Floor` (cut 1.85 s, foot IK shift `.16 m`) -> optional `Stand_Disgust_Leave` (1.792 s, root-motion yaw extracted) -> venue `Walk` exit |
| Waiter service | `src/date/venue.js` (`poseWaiter`) + `npc-animation.js` | `lean`, `reach('L')` for tray, `alignHand('L')` tray flat, `reach('R')` / `alignHand('R')` delivery, `gesture('nod')`; clips `Walk`/`Idle` |
| Event causes | `src/date/event-causes.mjs`, `src/date/venue.js` (`updateEventCauses`) | Cause actors: waiter / visitor / diner. Routes + `lean`, `reach`, `gesture('shrug'|'laugh'|'clap'|'wave'|'nod'|'impact'|'sip')`, `alignHand`, tray; prop physics impulses |
| Dog | `src/date/park-scene.js`, `src/date/dog-state.mjs` | `Idle`, `Walk`, `Sit`, `Wag`, `Squat`; follow-owner leash; forced `Squat` in dog_poop event; leash line wrist -> collar |
| Birds | `src/cinematic/bird-controller.js`, `src/cinematic/bird-animation-controller.js`, `src/cinematic/bird-sequence.mjs`, `src/date/bird-heist.mjs` | 12 clips (`Idle`, `Fly_Flap`, `Fly_Glide`, `Bank_Left`, `Bank_Right`, `Descend`, `Brake_Flare`, `Landing`, `Perch_Idle`, `Head_Turn`, `Takeoff`, `Hop_In`); deterministic `setPose` crossfades; ambient perch plans; heist route/perch/hop/flee/ragdoll; opening cinematic route/landing/hop-in/head turn |
| Wedding | `src/date/wedding.js`, `src/date/wedding-couple.js`, `src/date/wedding-horse.mjs`, `src/date/wedding-decor.js`, `src/date/wedding-balloon.mjs` | Procedural balloon couple, date's original extracted head, player's joined arm/hand, photographers, confetti, horse (`jorge.glb`): approach walk stride 29 rad/s, rear/pivot, 4 leg/knee lifts, saddle, rider (`Luiza` mounted pose) |
| Opening cinematic | `src/cinematic/opening-shots.js`, `opening-sequence-controller.js`, `sleeping-bed-relief.js`, `wake-up-transition.js`, `main.js` | Opening bird (same 12 clips via `bird.sequence`: follow/city descent/window landing/head turn/hop in), sleeper blanket GLB/procedural breathing relief, eyelid wake-up shader, phone menu hand poses, city traffic/ambient birds |
| Player avatar / hands | `src/bedroom-avatar.js`, `src/avatar-hands.js`, `src/grasp.mjs`, `src/grip-pose.mjs`, `src/hand-pose.mjs`, `src/xr-hands.mjs`, `src/main.js` (`poseAvatar`) | Mirror avatar body (`Idle`/`Walk` from a loaded character GLB, per-frame arm IK, head pitch), first-person hands (`left.glb`/`right.glb`) driven by WebXR joint poses or controller grips, procedural finger flexion / phone hold / contact-grip solve, adaptive grasp proxies, mirror body hides hands < 13 cm from head |
| Bedroom/phone | `src/bedroom-phone.js`, `src/phone-interaction.mjs`, `src/bedroom-curtain.js`, `src/bedroom-cord.js`, `src/bedroom-garment.js`, `src/bedroom-wardrobe.js`, `src/main.js` | Phone screen texture/guide button highlight (2D canvas), curtain sway, cord pendulum, garment reactions, wardrobe door `open`/`close` mechanism, bedroom props physics; no animated rigged phone/bedroom character apart from the mirror avatar, first-person hands, corridor monster (`Idle`) |

## 2. Human character clips (GLB) and where each is used

Every human character GLB carries `Idle`, `Walk`, `Sit`, `Talk`, `Wave`, `Eat`, `Drink`, `React`
(plus `Idle_Neutral` on Cowgirl/Topete/Roxo; Roxo has 19 extra authored clips). Clip names may be
prefixed `Armature|`; runtime matches the last segment.

| Character | GLB | Role / persona | Clips | Runtime use |
|---|---|---|---|---|
| Luiza | `Characters/Cowgirl.glb` | date `luiza` (bar / wedding) | 9: `Idle` (3s), `Idle_Neutral` (3s), `Walk` (1s), `Sit` (2s), `Talk` (2s), `Wave`, `Eat`, `Drink`, `React` (2s) | base `Idle` seated + seat IK, `Walk` arrival/exit; catalog actions fall back to procedural `npc-animation` (no `Seated_*` clips); wedding mounted couple + extracted head |
| Rafa | `Characters/Topete.glb` | date `rafa` (sushi / picnic jogger / wedding) | 9: same as Cowgirl | same; wedding couple + extracted head; picnic extra jogger |
| Bia | `Characters/Bia.glb` | date `bia` (bistro / wedding) | 8: `Drink, Eat, Idle, React, Sit, Talk, Walk, Wave` | same; wedding couple + extracted head |
| Caio | `Characters/Roxo.glb` | date `caio` (picnic / bistro extra / wedding) | 28: `GetUp_From_Back`, `GetUp_From_Front`, `Idle`, `Idle_Neutral`, 12 `Seated_*` (`CheckPhone`, `CrossArms`, `Disgust`, `Dizzy`, `Idle_Shift`, `Laugh`, `LeanBack`, `LookAway`, `Pain_Head`, `Point`, `Shrug`, `Wave`), `Sit_Down_To_Floor`, `Stand_Disgust_Leave`, `Stand_Dizzy`, `Stand_StepBack`, `Stand_Up_From_Floor`, `Walk`, `Sit`, `Talk`, `Wave`, `Eat`, `Drink`, `React` | only date with `dateActionsEnhanced`: catalog `Seated_*` clips masked to upper body over `Idle` + floor-seat IK; floor departure `Stand_Up_From_Floor` -> `Stand_Disgust_Leave` -> `Walk`; `Seated_Dizzy`/`Stand_Dizzy`/`Stand_StepBack`; ragdoll get-up via `seated-recovery`; `Sit_Down_To_Floor` authored but runtime uses seat IK |
| Tiago | `Characters/Tiago.glb` | staff / waiter (bar, bistro guest slot; picnic jogger) | 8 generic | `Idle`/`Walk`, waiter reach/lean/alignHand, event cause waiter; procedural gestures |
| BiaWaitress | `Characters/BiaWaitress.glb` | staff / waiter (bistro, picnic vendor) | 8 generic | `Idle`/`Walk`, vendor `lean`/`reach` every 9 s, waiter poses |
| Kenji | `Characters/Kenji.glb` | staff / visitor (bar, sushi, bistro, picnic) | 8 generic | `Idle`/`Walk`, staff station `lean`/`reach`/`nod`, friend visitor `wave`/`nod`, event cause waiter/visitor |
| Yuki | `Characters/Yuki.glb` | staff / waiter / visitor (bar visitor, sushi waiter, picnic waiter) | 8 generic | `Idle`/`Walk`, waiter delivery + event causes, friend visitor |
| BarGuest | `Characters/BarGuest.glb` | guest (bar/sushi/picnic diner) | 8 generic | `Idle` + seat IK, procedural `sip`/`nod`/`laugh`/`clap`, event-cause diner (`loud_guest`) |
| BarBlond | `Characters/BarBlond.glb` | guest (bar/sushi/picnic companion) | 8 generic | `Idle` + seat IK, procedural `nod`/`laugh`/`clap` |
| ParkRedhead | `Characters/ParkRedhead.glb` | guest (bar/sushi/picnic bathroom guest / chat pair) | 8 generic | `Idle`/`Walk`, bathroom trip, picnic chat pair `Talk`/`Idle` + listener `nod`, `sip` |
| ParkCap | `Characters/ParkCap.glb` | guest / dog walker / visitor (picnic, sushi visitor) | 8 generic | `Walk` circuit with dog leash, event-cause visitor, friend arrival `wave` |
| Event visitor | first hidden cast model (`Yuki` bar, `ParkCap` sushi, `Kenji` bistro/picnic) | visitor for event causes / `awkward_friend` / `dropped_menu` | 8 generic | `Walk`/`Idle` on visitor routes + `wave`/`nod`/`lean`/`reach` |

The 8-clip generic set (venue rig, 35 bones) is shared by Tiago, BiaWaitress, Kenji, Yuki, BarGuest,
BarBlond, ParkRedhead, ParkCap. Teammate rig dates Cowgirl/Topete/Roxo have 32 bones.

### Date action catalog (`content/shared/date-actions.json`)

| Action id | Clip (seated / standing) | Fallback | Layer / face |
|---|---|---|---|
| `none`, `look_at_player` | – | none / look_at | head |
| `nod` | – | nod | head / face `nod` |
| `shrug` | `Seated_Shrug` | shrug | upper / shrug |
| `laugh` | `Seated_Laugh` | laugh | upper / laugh |
| `look_away` | `Seated_LookAway` | look_away | head / look_away |
| `wave` | `Seated_Wave`, `Wave` | wave | upper / wave |
| `sip` | – | sip | upper / sip |
| `cross_arms` | `Seated_CrossArms` | startle (0.45) | upper / annoyed |
| `lean_in` | – | nod (0.4) | upper / curious |
| `point_at_object` | `Seated_Point` | reach | upper / curious |
| `check_phone` | `Seated_CheckPhone` | reach | upper / neutral |
| `disgust` | `Seated_Disgust` / `Stand_Disgust_Leave` | look_away | upper / disgust, headAvert |
| `idle_shift` | `Seated_Idle_Shift` | shrug | upper |
| `look_around` | `Seated_LookAway` | look_away | head |
| `eat` | – | eat | upper / eat |
| `startle` | `React` | startle | upper / startle |
| `pain` | `Seated_Pain_Head` / `React` | impact | upper / impact (armLead) |
| `dizzy` | `Seated_Dizzy` / `Stand_Dizzy` | look_away | fullbody / concerned |
| `step_back` | `Seated_LeanBack` / `Stand_StepBack` | startle | fullbody / surprised |
| `sit_down` | `Sit_Down_To_Floor` | base | fullbody |
| `stand_up` | `Stand_Up_From_Floor` | base | fullbody |
| `get_up` | `GetUp_From_Back`, `GetUp_From_Front` | base | fullbody / concerned |
| `leave` | `Stand_Up_From_Floor` / `Stand_Disgust_Leave` | base | fullbody / annoyed |

Only Roxo ships the `Seated_*` / `Stand_*` / `GetUp_*` clips; other dates resolve the same catalog
entries through `npc-animation.js` procedural fallbacks.

## 3. Venue casts and seat poses

Seat data comes from `content/shared/boteco-layout.json` (bar), `sushi-layout.json`, `cantina-layout.json`
(bistro), `park-layout.json` (picnic); `venue-layout.json` is the fallback layout. `padTop` is the
seat cushion top used by `seat-ik.js` (`hipY - (seatTop + 0.075)` lowering).

| Venue | Date (actor 0) | Actor 1 | Actor 2 | Actor 3 | Actor 4 | Actor 5 waiter | Visitor (6) | Extras |
|---|---|---|---|---|---|---|---|---|
| Bar (`bar`, Luiza/Cowgirl) | Cowgirl | ParkRedhead (bathroom guest seat `restroom_guest`) | BarGuest (`chat_near`/`chat_far` pair) | BarBlond (pair) | Kenji (staff behind counter `boteco staff [-3.26,0,-7.75]`; also entry guest duty if no staff) | Tiago (service route + event waiter) | Yuki (visitor route) | – + 3 birds |
| Sushi (`sushi`, Rafa/Topete) | Topete | ParkRedhead (restroom seat `[-2.6,0,-6.49]` + bathroom route) | BarGuest (`chat_near` `[-2.6,-2.85]`) | BarBlond (`chat_far` `[-2.6,-4.09]`) | Kenji (staff `[-1.55,0,-9.12]`) | Yuki | ParkCap | – |
| Bistro (`bistro`, Bia) | Bia | Roxo (bathroom route to `[2.9,2.77]`) | Topete (`chat_near` `[-1.7002,3.9]`) | Cowgirl (`chat_far` `[-1.734,2.66]`) | Tiago (staff `[2.84,0,-6.91]`) | BiaWaitress | Kenji | – |
| Picnic (`picnic`, Caio/Roxo) | Roxo (floor cushion) | ParkRedhead (chat pair `[-5.55,-2.3]`, standing) | BarGuest (chat pair `[-4.55,-2.3]`, standing) | ParkCap (dog walker circuit `z=-3.08/-3.72`) | BiaWaitress (vendor `[4.4,-3.1]`) | Yuki (service route, hidden by default) | Kenji | Topete (track jogger), Tiago (foreground lawn circuit), Dalmatian |

### Seat poses (position [x,0,z], yaw rad, seat padTop)

| Venue | Seat | Position | Yaw | padTop/note |
|---|---|---|---|---|
| Bar | `player_seat` | [0, 0, 0.28] | π | 0.455 |
| Bar | `date_seat` | [0, 0, -0.82] | 0 | 0.455 |
| Bar | `chat_near` | [0.62, 0, -1.8479] | -π/2 | 0.455 (pair across table `[0,-1.82]`) |
| Bar | `chat_far` | [-0.62, 0, -1.7907] | +π/2 | 0.455 |
| Bar | `restroom_guest` | [-0.62, 0, -3.641] | +π/2 | 0.455 |
| Bar | `entry_guest` | [0.62, 0, -4.8428] | -π/2 | 0.455 |
| Bar | `spare_1` | [0.62, 0, -3.6992] | -π/2 | 0.455 |
| Bar | `spare_2` | [-0.62, 0, -4.8309] | +π/2 | 0.455 |
| Sushi | `player_seat` | [0, 0, 0.38] | π | 0.465 |
| Sushi | `date_seat` | [0, 0, -0.92] | 0 | 0.465 |
| Sushi | `chat_near` | [-2.6, 0, -2.85] | π | 0.465 |
| Sushi | `chat_far` | [-2.6, 0, -4.09] | 0 | 0.465 |
| Sushi | `entry_guest` | [2.6, 0, -2.85] | π | 0.465 |
| Sushi | `spare_1` | [2.6, 0, -4.09] | 0 | 0.465 |
| Sushi | `restroom_guest` | [-2.6, 0, -6.49] | 0 | 0.465 (bathroom route starts here) |
| Bistro | `player_seat` | [-4.01, 0, 2.08] | 3.076 | chair `Cadeira_Mesa_Jogador_1`, padTop 0.455 (hard-coded `bistroPadTop` from chair-pad collider) |
| Bistro | `date_seat` | [-4.04, 0, 0.66] | 6.1935 (~ -0.09) | chair `Cadeira_Mesa_Jogador_2` |
| Bistro | `chat_near` | [-1.7002, 0, 3.9] | 3.0677 | chair `Cadeira_Mesa_Centro_1_1` |
| Bistro | `chat_far` | [-1.734, 0, 2.66] | 6.168 | chair `Cadeira_Mesa_Centro_1_3` |
| Bistro | `entry_guest` | [-1.7432, 0, 0.3] | 3.1126 | chair `Cadeira_Mesa_Centro_2_1` |
| Bistro | `restroom_guest` | [0.31, 0, -2.64] | 0 | no chair (route into restroom) |
| Picnic | `player` | [0, 0.1615, 0.72] | π (seat facing) | cushion `Almofada_Jogador`, seatTop `.16` floorSeat |
| Picnic | `date` | [0, 0.1615, -0.66] | 0 | cushion `Almofada_Caio`, floorSeat seatTop `.16` |
| Picnic | `vendor`/`serviceHome` | [4.4, 0, -3.1] / [4.3, 0, -3.1] | 0 | vendor stands |
| Picnic | chat pair | [-5.55, 0, -2.3] / [-4.55, 0, -2.3] | face each other | standing |
| Picnic | waiter `serviceEnd` | [1.15, 0, -0.72] | – | route `service`: [4.3,-3.1]->[1.15,-0.72] |

Chair dynamic bodies exist for bar/sushi (`buildChairBody`, mass 7.5); bistro chairs are static
`chair-pad`/back colliders in `cantina-layout.json`; picnic has no chairs.

### Waiter service and event-cause routes

- `venueNpcRoutes` (`src/date/npc-traffic.mjs`): non-picnic `service`/`arrival`/`guest`/`visitor`/`restroom`.
- `botecoRoutes`/`sushiRoutes` (`src/date/authored-venue.js`), `cantina-layout.json` `routes`
  (`service`, `arrival`, `guest`, `visitor`, `restroom`, `entrance`), `park-layout.json` routes.
- `EVENT_CAUSE_STAGES` (`src/date/event-causes.mjs`): per-venue stages for `water_spill` (waiter reaches
  glass/jug/flask/cup + lean/reach), `dropped_menu` (visitor reaches edge/menu + lean/reach),
  `loud_guest` (diner `laugh` + `clap` + `lean(-.16)` + jaw), `awkward_friend` (visitor walk route +
  `wave` + `look_away` + `nod`), `wrong_order` (waiter route + setdown `lean`/`reach('R')` + `shrug`),
  `bathroom_mishap` (hurried visitor reaches olive oil + lean/reach).
- Dog event: `driveDogEvent` (`venue.js`) with `dogEventQA().force(age)`; dog path
  `[0.80, blanketMinZ-.35] -> [0.80, 0.25]`, turns to `DOG_SQUAT_YAW=π*.53`, plays `Squat`, drops poop
  at `DOG_POOP_REAR_OFFSET=.44` behind tail; walker frozen on lane.
- Bird heist: `createBirdHeist` (`src/date/bird-heist.mjs`) with three birds on street-side planters
  (`[1.12,.65,-.95]`, `[1.10,.65,-.12]`, `[.62,.012,-.55]`). Ambient `Perch_Idle`/`Idle`/`Head_Turn`
  plans; heist at `BIRD_HEIST_AT_SECONDS=90`: `arrive` 4.2 s (`Fly_Flap`), `perch` 1.4 s, `steal` 2.8 s
  (`Hop_In` liftoff .25 s touchdown 1.42 s, bottle attach 2.2 s, lift .9 s), `flee` 14 s
  (`window` 8 s), hit -> `Idle` ragdoll 3 s -> recover 2.2 s -> `Leave` 5 s; companions `Fly_Flap`.

## 4. Dog and birds

| Rig | Model | Clips (duration) | Animation code |
|---|---|---|---|
| Dalmatian | `public/assets/park/dalmatian.glb` (scale 0.74 runtime) | `Idle` (2.0), `Sit` (1.333), `Wag` (1.0), `Walk` (1.667), `Squat` (1.333) | `loadParkDog` (`park-scene.js`) mixer + `createDogState` (`dog-state.mjs`) mode machine; leash updates from owner's `WristR`; walk `timeScale` rises to 2.2 on sprint; `Squat` forced during dog_poop |
| Bird (sabia-laranjeira) | `public/assets/bird/bird.glb`, `bird.clips.json` | `Idle` (5), `Fly_Flap` (.667), `Fly_Glide` (2), `Bank_Left` (2), `Bank_Right` (2), `Descend` (2), `Brake_Flare` (.667), `Landing` (2.167), `Perch_Idle` (5), `Head_Turn` (5), `Takeoff` (1.917), `Hop_In` (2.083) | `createBirdAnimator` (manual `setPose` normalized crossfade or `play` crossfade), `createBirdSequence` (opening), `bird-heist.mjs` (`ambient` plan + heist controller), `bird-controller.js` (A-Frame component + loader) |

## 5. Wedding, opening, player, bedroom

- Wedding (`createWedding`): procedural balloon couple (body, dress/tuxedo, arms/hands, bouquet/rings,
  date's original extracted head from `wedding-head.mjs`), 3 photographers (static bodies + flash sprite),
  118 confetti instances, horse `jorge.glb` (`rearWeddingHorse`: `Jorge_body`/`head`/`tail`/4 legs with
  knees, saddle, approach + rear, stride/bob/breath). `WEDDING_DURATION=40`, phrase 5 s.
- Opening (`setupOpening` / `opening-shots.js`): bird `bird.glb` full sequence (route, landing, head
  turn, hop into window, perch idle); sleeper (`sleeping-bed-relief.js` / `sleeper-blanket.glb` chest
  breathing, hatch); eyelid shader `wake-up-transition.js`; credits title; city vehicles/ambient birds;
  phone menu hand poses (`avatar.poseHands`).
- Player avatar/hands: mirror body `createAvatar` loads one of ParkCap/BarGuest/Tiago (male) or
  ParkRedhead/BarBlond/Yuki (female), plays `Idle`/`Walk`, bends upper/lower arms toward tracked wrists,
  pitches skull with camera; first-person hands `createStandaloneHand` from `left.glb`/`right.glb`
  (25 joints), procedural finger curl/thumb opposition, phone hold solution, contact-grip fitting
  (`grasp.mjs` adaptive grip proxy), tracking grace `HAND_TRACKING_GRACE`, `xr-hands.mjs` articulated
  hand debug visual (`?hands=xr`).
- Bedroom/phone: `bedroom-phone.js` canvas screen + button guide; `phone-interaction.mjs` guided button
  highlight math; bedroom physics props/cord/curtain/garment; corridor monster `Idle` clip.

## 6. Clip / action inventory per animated thing (checklist used by the audit)

| Character / rig | Clips / actions to capture |
|---|---|
| Cowgirl (luiza) | 9 GLB clips + seated Idle + all 11 procedural gestures + catalog gestures in bar |
| Topete (rafa) | 9 GLB clips + seated Idle + procedural gestures (shared) |
| Bia (bia) | 8 GLB clips + seated Idle + procedural gestures (shared) |
| Roxo (caio) | 28 GLB clips + seated Idle + 12 runtime masked `Seated_*` catalog layers + procedural gestures + floor stand-up/turn/departure + hit/get-up/dizzy + dog-poop disgust sequence |
| ParkRedhead, BarGuest, BarBlond, ParkCap, Kenji, Yuki, Tiago, BiaWaitress | 8 GLB clips each + seated Idle + venue role idle/walk/talk/waiter/vendor/bathroom/visitor + procedural gestures |
| Dalmatian | 5 clips + dog_poop travel/turn/squat/poop |
| Bird | 12 clips + ambient perch plan + heist steal/flee/ragdoll + opening flight/landing/hop-in |
| Wedding | couple/head/arms (4 matchups), horse approach/rear, photographers/confetti, phrase |
| Opening | bird sequence + sleeper breathing + wake-up eyelids + phone-menu hands |
| Player | mirror body Idle/Walk, first-person hands open/pinch/grip/point/phone-hold, adaptive grasp |
| Phone/bedroom | phone guide highlight, curtain/cord/garment/wardrobe/corridor monster Idle |
