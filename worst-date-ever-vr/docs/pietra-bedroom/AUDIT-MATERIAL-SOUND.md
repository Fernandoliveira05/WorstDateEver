# Audit — Bedroom physical materials, sound library, audio engine and visual material setup

Scope: `worst-date-ever-vr/` (Vite / A-Frame / three.js / cannon-es). No source file was modified.
Paths below are relative to `worst-date-ever-vr/`. `public/assets/bedroom/scene.json` is a single-line JSON file, so its citations use `:1`; mesh names in the binary GLB are cited where the code matches them.

---

## 1. How a mesh/object gets a physical material class

### 1.1 The audio class is the CANNON body material name, not the three.js material

1. `createBedroomPhysics` creates one profile runtime per scene: `createRuntimeProfiles(CANNON, world, ...)` (`src/bedroom-physics.js:120`).
2. `createCannonMaterialSet(CANNON)` creates one `CANNON.Material(name)` per material in `PROFILE_DATA.materials` and pairwise `ContactMaterial`s (`src/interaction/profiles.mjs:198-219`). The material names are `ceramic, glass, wood, metal, plastic, paper, cloth, tile, grass` (`content/shared/interaction-profiles.json` materials section; exported in `src/interaction/profiles.mjs:18-19`).
3. For each prop/scene body, `bodyAt` resolves the profile by `config.profileId ?? config.id` (`src/bedroom-physics.js:170`) and uses `profile.modules.PhysicsBody.material` for the body material (`src/bedroom-physics.js:175`). `runtime.apply` overwrites `body.material = materials[physics.material]` and stores `body.userData = { profile, profileId, interactionId }` (`src/interaction/runtime-profiles.mjs:23-32`).
4. Scene props are built from `data.props` with id `def.id` or `def.profileId` (`src/bedroom-physics.js:240-243`, `src/bedroom-physics.js:282-289`). Thus the class comes from the object's entry in `content/shared/interaction-profiles.json`, optionally through its `extends` template (`src/interaction/profiles.mjs:96-106`, material composition at `src/interaction/profiles.mjs:231-238`, `src/interaction/profiles.mjs:251-253`).
5. If a body has no profile (only possible for test-only/unregistered bodies), `bodyAt` falls back to an anonymous `CANNON.Material(friction, bounce)` (`src/bedroom-physics.js:157-165`, `src/bedroom-physics.js:183`) whose `name` is absent; consumers then default to `wood` (`src/bedroom-physics.js:1653`, `src/bedroom-physics.js:1666`; `src/interaction/physics-audio.mjs:27`, `src/interaction/physics-audio.mjs:92-96`; `src/interaction/interaction-audio-bus.mjs:45-49`).

**Consequence:** renaming a three.js mesh or its render material does not change sound class. Changing the sound class requires changing the interaction profile (`material`, or `profileId` pointing to a profile with the desired material) or the collider profile.

### 1.2 Static colliders (room shell, bed, desk, nightstand, shelf, wardrobe carcass)

GLB/`scene.json` static colliders arrive without a `profileId`. `staticColliderProfile(collider)` (`src/bedroom-physics.js:49-55`) assigns:

- explicit `collider.profileId`, if present (`src/bedroom-physics.js:50`);
- `room-structure` (`material: "tile"`, `content/shared/interaction-profiles.json:4208-4230`) when `y <= .05 || y >= 2.7 || height >= 1.5` (`src/bedroom-physics.js:51-54`);
- otherwise `room-furnishing` (`material: "wood"`, `content/shared/interaction-profiles.json:4230-4252`) (`src/bedroom-physics.js:54`).

The split is deliberate: the shell (floor, ceiling, tall walls) is `tile`; free-standing furniture that objects can rest on is `wood` (`src/bedroom-physics.js:42-48`). Explicit colliders added in code:

- wardrobe carcass fallback `profileId: 'wardrobe'` (`wood`) (`src/bedroom-physics.js:204-207`; profile `content/shared/interaction-profiles.json:3241-3280`);
- new wardrobe plinth/carcass/shelves/rail colliders all `profileId: 'wardrobe'` (`src/bedroom-wardrobe.js:389-405`);
- nightstand lamp `profileId: 'bedside-lamp-static'` (`wood`) (`src/bedroom-upgrade.js:95-102`; profile `content/shared/interaction-profiles.json:4252-4274`);
- added shelf collider `profileId: 'room-furnishing'` (`wood`) (`src/bedroom-style.js:226-229`);
- lamp in `bedroom-props.js` uses `profileId: lamp.name` = `'Luminária de lava'` (`glass`) (`src/bedroom-props.js:96-100`, profile `content/shared/interaction-profiles.json:2590-2640`).

Current bedroom collider classification (all from `public/assets/bedroom/scene.json:1`, order in `colliders[]`):

| Surface | Collider(s) in `scene.json` | Resulting profile / class | Evidence |
| --- | --- | --- | --- |
| Floor | `[0,-.08,.55]`, size `[4.6,.16,5.7]` | `room-structure` / `tile` (not wood!) | `src/bedroom-physics.js:51-54`; `content/shared/interaction-profiles.json:4217` |
| Walls / ceiling / tall shell pieces | height `2.9` or y `1.45`/`2.9`, wall at x `±2.3`, z `-2.3`, etc. | `room-structure` / `tile` | `src/bedroom-physics.js:51-54`; `public/assets/bedroom/scene.json:1` |
| Corridor floor/walls | height `2.72` or y `-.08` | `room-structure` / `tile` | `src/bedroom-physics.js:51-54` |
| Bed / mattress | `[-.94,.512,-1.01]` size `[1.418,.246,1.838]` and `[-1.13,.670,-.41]` size `[.59,.068,.34]` | `room-furnishing` / `wood` | `src/bedroom-physics.js:54`; `public/assets/bedroom/scene.json:1` |
| Nightstand top | `[.19,.895,-1.68]` size `[.6,.07,.59]` (+ 3 small accessory boxes) | `room-furnishing` / `wood` | `src/bedroom-physics.js:54`; `public/assets/bedroom/scene.json:1` |
| Desk top | `[1.27,.86,2.96]` size `[1.46,.08,.69]` | `room-furnishing` / `wood` | `src/bedroom-physics.js:54`; `public/assets/bedroom/scene.json:1` |
| Desk shelf/cubby/chair-monitor boxes | y `.28`–`1.205`, height `<1.5` | `room-furnishing` / `wood` | `src/bedroom-physics.js:54`; `public/assets/bedroom/scene.json:1` |
| Shelf | code-added collider at `[.36,2.25,-2.075]` | `room-furnishing` / `wood` | `src/bedroom-style.js:225-229` |
| Wardrobe carcass | code-added/created `profileId: 'wardrobe'` | `wardrobe` / `wood` | `src/bedroom-physics.js:204-207`; `src/bedroom-wardrobe.js:389-405`; `content/shared/interaction-profiles.json:3241-3250` |
| Door frame (collider 34 at `[-2.159,1.2,.86]`, height `2.2`) | height `>=1.5` | `room-structure` / `tile` | `src/bedroom-physics.js:51-54`; `public/assets/bedroom/scene.json:1` |
| Door leaf | prop `wde_187` (`profileId` from scene prop id) | `wde_187` / `wood` | `content/shared/interaction-profiles.json:3446-3454` |
| Door lever | prop `wde_36` | `metal` | `content/shared/interaction-profiles.json:1467-1471` |
| Drawer trays | `wde_181`–`wde_186` | `wood` | `content/shared/interaction-profiles.json:3926-3930`, `3969`, `4008`, `4047`, `4086`, `4125` |
| Drawer fronts / pulls | `wde_46, wde_52, wde_54, wde_56, wde_139, wde_149` extend `drawer-front` | `wood` | template `content/shared/interaction-profiles.json:283-286`; overrides at `:1547`, `:1685`, `:1745`, `:1804`, `:2295`, `:2401` |
| Wardrobe bottom drawer | prop `wardrobe-drawer` | `wood` | `content/shared/interaction-profiles.json:3389-3398` |
| Wardrobe doors | `wardrobe-door-left`, `wardrobe-door-right` | `wood` | `content/shared/interaction-profiles.json:3293-3302`, `:3335-3350` |
| Nightstand clock | prop `bedside-clock` | `plastic` | `content/shared/interaction-profiles.json:2544-2553`; spawned `src/bedroom-upgrade.js:93-94` |
| Bedroom props / loose items | `wde_*` ids or added ids | per profile (see examples below) | `src/bedroom-physics.js:240-243`; `content/shared/interaction-profiles.json` |

### 1.3 Dynamic objects — material classes currently in the bedroom

Representative mappings from `content/shared/interaction-profiles.json`:

- **cloth**: soft bedding/garments/clothes (`wde_37`–`wde_49`, `wde_128`–`wde_130`, `wde_140`–`wde_148` via `soft-linen` / `folded-cloth` / `soft-border` templates, material `cloth` at `content/shared/interaction-profiles.json:190`, `:222`, `:254`, and overrides e.g. `:1512`); curtains `wde_34`, `wde_35` (`:3539-3547`, `:3600`); wardrobe hat/scarf/shirts (`:4663-4705`); hand body `player-hand` (`:4327`).
- **ceramic**: mug `wde_78` (`:2101`), dessert plate `wde_106` (`:2125`), shelf plant `shelf-plant` (`:3207`); `ceramic-breakable` template (`:318`).
- **glass**: mirror `wde_32` (`:3495-3503`), bottle `wde_137` (`:2190-2193`), lava lamp `Luminária de lava` (`:2595`), picture frames `picture-1..3` (`:3654`, `:3698`, `:3742`).
- **metal**: door lever `wde_36` (`:1471`), keys `wde_133` (`:2101` area), frog `wde_150` (`:2441`), ceiling fan `ceiling-fan` (`:3786`), monitor `desk-monitor` (`:3147`).
- **plastic**: cord pull `wde_50` (`:1610`), stamp `wde_53` (`:1726`), teeth box `wde_55` (`:1785`), mouse `wde_77` (`:1844`), keyboard `wde_132` (`:2060-2063`), laptop `Notebook dobrável` and `laptop-lid` (`:2644-2653`, `:2810-2819`), `bedside-clock` (`:2553`), headphones (`:3000`), thermos bottle (`:3028`), all rubber balls `wde_57`–`wde_76` via `rubber-ball` template (`:160`, explicit overrides on `wde_53`/`wde_55`/etc.).
- **paper**: books `shelf-book-1..5` via `book` template (`:346-349`, `:3827-3920`), notebook `wde_131` (`:1649-1652` + `book`), bag/vial items `wde_135`, `wde_136`, `wde_138` (`:2145-2148`, `:2167-2170`, `:2272-2275`), shoe box `wardrobe-shoe-box` (`:4636`).
- **wood**: drawers/trays/fronts (`:283-286`, `:3926-4125`), door leaf `wde_187` (`:3454`), wardrobe carcass/doors/drawer (`:3250`, `:3302`, `:3350`, `:3398`), laundry basket (`:2954`), storage boxes (`:2878`, `:2916`, `:4735`, `:4773`), pencil `wde_134` (`:2125` area), chair (`:3109`).

`src/interaction/profiles.mjs` is the only resolver for these JSON entries; `interactableProfile(id)` composes templates and modules (`src/interaction/profiles.mjs:96-106`, `:409-415`).

### 1.4 Soft-body "material" names are a second, separate taxonomy

`scene.json` `soft[].material` names (`"Filled Linen"`, `"Cotton Jersey"`, `"Heavy Knit"`, `"Soft Rubber"`) select bend/drape/damping parameters in `src/bedroom-soft-materials.js` (`const materials` at `:2-7`, `softMaterial(name)` fallback at `:9-11`). `bedroom-physics.js` uses this only for soft-body dynamics/joints (`src/bedroom-physics.js:382-408`, `:462-480`). **It does not feed sound or rendering.** Audio still reads the CANNON/body material (`cloth`) from the interaction profile (`src/bedroom-physics.js:1666-1675`). This file is unrelated to `three.js` material setup despite its name.

### 1.5 Name-based lookups that *do* exist (must be preserved or replaced)

Even though render mesh names do not choose material class, several gameplay/audio branches use ids/names:

- **Drawer end-stop bank choice** (`mechanism.drawer-open` / `mechanism.drawer-close` vs ordinary impact): `resolved.drawer === true` OR regex `/drawer|gaveta|criado|nightstand|wardrobe|arm[aá]rio|c[oô]moda/i` on `resolved.objectId` (`src/interaction/sample-library.mjs:131-140`). The runtime sets `drawer: mapped.kind === 'slider'` from joint events (`src/interaction/interaction-audio-bus.mjs:335-340`), so any slider gets drawer banks regardless of id, but the regex is a second path.
- **Wardrobe hinge continuous bank**: regex `/wardrobe|arm[aá]rio|closet/i` on `command.id`; otherwise `continuous.hinge` (`src/interaction/sample-library.mjs:169-174`). `command.id` is the joint `objectId`, i.e. `wardrobe-door-left/right` (`src/bedroom-wardrobe.js:331`; `src/bedroom-physics.js:648-651`).
- **Electronics break bank**: regex `/notebook|laptop|teclado|keyboard|monitor|eletr[oô]nic|electronic/i` on `objectId + component` selects `break.electronics` (`src/interaction/sample-library.mjs:107-115`). Laptop `Notebook dobrável`, keyboard `wde_132`/`Teclado`, monitor `desk-monitor` depend on this.
- **Material aliases for audio**: `tile → ceramic` (breaks) / `tile → ceramic` (sample library), `stone → tile`, `cardboard → paper`, `carpet/grass/fabric → cloth` (`src/interaction/sample-library.mjs:20-29`); `carpet/grass → cloth`, `stone → tile` in physics resolver (`src/interaction/physics-audio.mjs:28-30`).
- **Visual style lookups** match three.js mesh/material names (`src/bedroom-style.js:68-145`, detailed in §4).
- **Node id collection**: any scene node whose name starts with `wde_` is indexed into `named` (`src/main.js:319-321`), which drives `node(id)` for props, drawers, door, curtains, mirror, monitor, fracture fragments, etc. (`src/main.js:351`; `src/scene-objects.js:29-52`).

### 1.6 Bedroom room surfaces tagged today, by mesh/material name

From the shipped `public/assets/bedroom/scene.glb.gz` and the style rules that target it:

| Surface | Current mesh/material names (source) | Style/behaviour override | Sound class source |
| --- | --- | --- | --- |
| Floor | `room_Surface-Floorboards-FFFFFF-0.6-0.6-1.00-0.19-Projected` (GLB material, matched by `name.includes('Floorboards-FFFFFF')`) | tinted `0xf1c694`, roughness `.9`, `floor` surface texture strength `1` (`src/bedroom-style.js:58`, `:76`) | collider → `room-structure` / `tile` (`src/bedroom-physics.js:51-54`) |
| Walls | `room_Surface-Powdercoat-{A3969E,8B8086,93878E,DBCCB2}-14-14-...` plus `room_Paint-DBCCB2` split by world position | wall batches tinted lavender variants, roughness `.96`, wall texture `.57` (`src/bedroom-style.js:68-75`); `room_Paint-DBCCB2` gets per-vertex wood/cream split and wood `.87` (`src/bedroom-style.js:79-91`) | colliders → `room-structure` / `tile` |
| Wood furniture batches (bed/desk/carcasses) | `room_Surface-Walnut-{CCAB8A,FADEBA,B59178,...}`, `room_Surface-Walnut-D6BDA6`, `room_Surface-Weave-C5C7CB`, `room_carcass*`, `room_Paint-{477073,80A694,AB824A}`, `room_Surface-Powdercoat-3B404A...` | tinted honey/oak/teal/brass/plum per name (`src/bedroom-style.js:77-78`, `:92-97`), wood/weave/painted textures (`:58-60`) | colliders → `room-furnishing` / `wood`; `room_carcass` old wardrobe pieces are now hidden by `createWardrobe` (`src/bedroom-wardrobe.js:38-52`) |
| Bed | export mattress/wood batches above; added group `Costuras e madeira da cama` (`src/bedroom-style.js:155-157`) with `Colcha acolchoada`, `Manta rosa`, tube stitches (`:199-223`); bedding soft props `wde_37..` | added frame honey wood texture `.82`, cover weave texture `.88` (`src/bedroom-style.js:162-169`, `:210-215`) | collider `room-furnishing` / `wood`; soft props `cloth` |
| Desk | export wood batches; extracted dynamic props `desk-chair` from `room_black*` + `room_Surface-Weave-C5C7CB` (`src/bedroom-furniture.js:5-13`), `desk-monitor` from `room_Paint-{3B404A,24262B,131618,85BA66}*` + `room_Surface-Powdercoat-3B404A` (`src/bedroom-furniture.js:14-21`); added props `desk-headphones`, `desk-water-bottle`, `Notebook dobrável`, `laptop-lid`, `Luminária de lava` (`src/bedroom-props.js:7-165`) | `styleBedroom` tints `room_carcass*` teal painted, `Paint-477073/80A694` teal, `Paint-AB824A` brass, `Powdercoat-3B404A` plum (`src/bedroom-style.js:92-95`); chair restyled teal/plum (`:103-107`) | collider `room-furnishing` / `wood`; chair `wood`, monitor `metal`, laptop/lid `plastic`, lamp `glass`, bottle `plastic`, headphones `plastic` |
| Nightstand | export boxes + old lamp/shade meshes trimmed by regex `oldLamp` / `oldStand` (`src/bedroom-upgrade.js:15-25`, `:48`); new `Abajur de cúpula canelada` and `bedside-clock` built in code (`src/bedroom-nightstand.js:10-12`, `:56-69`); runner meshes added (`src/bedroom-upgrade.js:152-158`) | bedside lamp wood base tex `.85`, fabric shade tex `.67` (`src/bedroom-nightstand.js:60-68`); clock uses standard plastic/brass/ink materials (`:4-8`, `:20-46`) | top collider `room-furnishing` / `wood`; lamp static profile `bedside-lamp-static` / `wood`; clock prop `bedside-clock` / `plastic` |
| Wardrobe (replaced model) | Original export names hidden: `room_carcass`, `room_clay_2`, `room_mustard_1`, `room_sage_1`, `Portas do armário`, plus any mesh inside old volume `[.90,.15,-2.25]..[2.25,2.22,-1.55]` (`src/bedroom-wardrobe.js:38-52`). Replacement `wardrobe_2door.glb` materials `carcass`, `walnut`, `oak`, `metal`, `black` recolored (`:59-84`); model `Armário de dois batentes`, interior `Interior do armário`, bottom drawer `Gaveta de base` / group `Gaveta inferior do armário` (`:54-57`, `:88-120`, `:355-384`). Contents ids `wardrobe-shirt-*`, `wardrobe-hanging-shirt-*`, `wardrobe-shoe-box`, `wardrobe-hat`, `wardrobe-scarf`, `wardrobe-storage-box-*` (`:154-233`). Door nodes `door-left`, `door-right`, handles `<side>-handle` (`:252-337`). | material-name recolor map `carcass: deepTeal, walnut/oak: honey, metal/black: brass` (`:59-76`); rough/metal `.44/.34` for metal else `.78/0` (`:72-73`); interior back/shelf teal, rail brass (`:88-120`) | carcass collider `wardrobe` / `wood`; doors/drawer `wood`; contents profiles cloth/paper/wood; hinge audio bank `continuous.wardrobe` by id regex |
| Drawers (nightstand/desk/wardrobe) | Tray nodes `wde_181`–`wde_186`; fronts/pulls `wde_46, wde_52, wde_54, wde_56, wde_139, wde_149`; front mesh names matched by `^drawer-\dcarcass` / `^Frente_de_nogueira` / `^Fundo_forrado` (`src/bedroom-style.js:109-114`; names are sanitized `drawer-N_carcass`, `Frente_de_nogueira`, `Fundo_forrado` in three.js) | drawer carcass/front tinted teal wood `.85`, lining tinted flax weave `.91` (`src/bedroom-style.js:109-114`) | tray/front profiles `wood`; slider mechanisms created in `src/bedroom-physics.js:590-633` |

Door meshes: `Folha_da_porta` tinted cream painted `.86`, `Painel_da_porta*` tinted wood `0xd2a775`, `*fechadura*` brass `.48` (`src/bedroom-style.js:118-122`); door handle is prop `wde_36` (`metal`), door leaf `wde_187` (`wood`).

---

## 2. Sound library: bedroom-relevant files in `public/` and playback paths

Catalog base is `assets/audio/sfx` (`content/shared/audio-design.json:4003-4006`); all files are OGG under `public/assets/audio/sfx/`. Bank → file mapping lives in `samples.banks` (`content/shared/audio-design.json` `samples.banks`, e.g. `:7800-8490`), metadata/credits in `samples.files` (`:4355` etc.) and `public/assets/audio/ATTRIBUTION.md`. Bedroom preload scope covers `impact, break, continuous, mechanism, liquid, horror, ui, throw, footsteps, character, ambience.bedroom/night/street/wind` (`src/interaction/sample-library.mjs:209-214`; `src/interaction/audio-wiring.mjs:68`). Runtime preloads these via `preloadSamples('bedroom')` (`src/audio-design.mjs:1177-1214`).

### 2.1 Recorded impact / break banks

| Bank family | Files under `public/assets/audio/sfx/` | Played by |
| --- | --- | --- |
| `impact.{ceramic,glass,wood,metal,plastic,paper,cloth,tile}.{soft,medium,hard}` | `impact/<material>-<layer>-01..03.ogg` (3 each; `wood` hard uses `wood-prop-hard-*.ogg`; `produce` also exists) | `impactSampleBanks(resolved)` → `runtime.playImpact` (`src/interaction/sample-library.mjs:143-155`; `src/interaction/audio-runtime.mjs:281-298`; bank list `content/shared/audio-design.json` `samples.banks`, `impact.*` entries around `:7400-7600`; metadata entries e.g. `impact/ceramic-hard-01.ogg`) |
| `impact.wood.body` | `impact/wood-hard-01..03.ogg` | defined in banks (`content/shared/audio-design.json`) but not selected by the current layer logic (which asks `impact.wood.<layer>`) |
| `break.ceramic`, `break.glass`, `break.plastic`, `break.electronics` | `break/ceramic-01..03.ogg`, `break/glass-01..04.ogg`, `break/plastic-01..04.ogg`, `break/electronics-01..03.ogg` | `resolved.break` → `break.<material>` or `break.electronics` regex (`src/interaction/sample-library.mjs:107-115`; `src/interaction/audio-runtime.mjs:281-298`), with procedural fallback `src/interaction/audio-runtime.mjs:374-386` |

**Pair vs single-material detail:** impact *character* is selected by the material pair (`materialA` object, `materialB` surface) from the 9×9 matrix in `content/shared/audio-design.json` `physicsAudio.materialOrder`/`characters`/`matrix` (`:8625-8900`; resolver `src/interaction/physics-audio.mjs:49-84`, `:380-382`), and the surface also applies damping/lowpass (`content/shared/audio-design.json` `surfaces` `:30-90`; `src/interaction/physics-audio.mjs:381-383`, `:437-442`). But the *recorded file bank* is chosen by the moving object's material and energy layer only (`impact.<materialA>.<soft|medium|hard>`), not by the surface (`src/interaction/sample-library.mjs:104-156`). Surface materialB changes gain, lowpass, character/scatterer key, and thresholds; it does not select a `wood-on-glass` file. Example pair characters: `glass` on `wood` → `muted-clink`; `wood` on `glass` mirrors to the same character (`tests/physics-audio.test.mjs:34-40`).

`impact.wood`/`tile`/etc. banks exist for all 8 materials × 3 layers; `audio-samples.test.mjs:63-70` and `tools/audio/verify-samples.mjs:74-103` require them.

### 2.2 Mechanisms (drawers, door, wardrobe, laptop, keys, switches)

| Bank | Files | Playback path |
| --- | --- | --- |
| `mechanism.drawer-open` | `mechanism/drawer-open-01..03.ogg` | Slider joint end-stop: `handleJoint` → `oneShotImpact({ kind: 'end-stop', drawer: true, direction })` (`src/interaction/interaction-audio-bus.mjs:335-340`); `impactSampleBanks` chooses open when `direction === 'open'` (`src/interaction/sample-library.mjs:131-140`); resolved as impact then `runtime.playImpact` (`src/interaction/audio-runtime.mjs:259-298`) |
| `mechanism.drawer-close` | `mechanism/drawer-close-01..03.ogg` | Same, `direction !== 'open'` (`src/interaction/sample-library.mjs:137-140`) |
| `continuous.slider` | `scrape/plastic-02.ogg`, `scrape/plastic-03.ogg`, `scrape/wood-03.ogg` | Continuous slider loop while drawer/wardrobe slider moves: `mapSlider` (`src/interaction/continuous-audio.mjs:135-159`) → `continuousSampleBank('slider')` (`src/interaction/sample-library.mjs:175`) → `runtime.playContinuous` (`src/interaction/audio-runtime.mjs:555-602`) |
| `continuous.hinge` | `mechanism/door-creak-01..03.ogg` | Hinge creak loop when id is not wardrobe: `mapHinge` (`src/interaction/continuous-audio.mjs:98-131`) → `continuousSampleBank('hinge')` (`src/interaction/sample-library.mjs:169-174`) |
| `continuous.wardrobe` | `mechanism/wardrobe-hinge-01..03.ogg` | Same hinge path for ids matching `/wardrobe|arm[aá]rio|closet/i` (`src/interaction/sample-library.mjs:171-174`) |
| `mechanism.wardrobe-hinge` | `mechanism/wardrobe-hinge-01..03.ogg` | Defined bank (`content/shared/audio-design.json`) but current hinge loop selects `continuous.wardrobe`; `mechanism.wardrobe-hinge` is not referenced by `impactSampleBanks`/`continuousSampleBank` |
| `continuous.knob` | `scrape/metal-02.ogg`, `scrape/metal-03.ogg`, `mechanism/door-knob-01.ogg` | Knob twist loop from door handle joint (`src/interaction/continuous-audio.mjs:163-193`; `src/interaction/sample-library.mjs:175-177`) |
| `mechanism.door-latch` | `mechanism/door-latch-01..03.ogg` | Knob latch one-shot `kind: 'latch'` (`src/interaction/interaction-audio-bus.mjs:331-332`; `src/interaction/sample-library.mjs:119-121`); also `playDesignEvent('door_latch')` cue has `sample: mechanism.door-latch` (`src/main.js:639-643`; `content/shared/audio-design.json:3767-3773`) and `door_locked` uses the same sample (`:3774-3780`) |
| `mechanism.door-knob` | `mechanism/door-knob-01..03.ogg` | Knob detent one-shot `kind: 'detent'` (`src/interaction/interaction-audio-bus.mjs:333-334`; `src/interaction/sample-library.mjs:122-124`); `door_knob` event cue (`content/shared/audio-design.json:3781-3788`) |
| `mechanism.door-close` | `mechanism/door-close-01..03.ogg` | Catalog events `date_leaves` etc. (`content/shared/audio-design.json` around `:3880-3900`) |
| `mechanism.laptop-lid-open` / `-close` / `mechanism.laptop-click` | `mechanism/laptop-lid-open-01..02.ogg`, `laptop-lid-close-01.ogg`, `laptop-click-01.ogg` | Laptop lid publishes `kind: 'lid'` joints (`src/bedroom-laptop.js:230-252`); `mapLid` emits open/close one-shots (`src/interaction/continuous-audio.mjs:197-228`), `handleJoint` resolves `kind: 'lid-open'/'lid-close'` (`src/interaction/interaction-audio-bus.mjs:341-349`), bank choice `src/interaction/sample-library.mjs:125-130`; `continuous.lid` bank used for lid creak loop (`src/interaction/sample-library.mjs:177`) |
| `mechanism.key` | `mechanism/key-01..05.ogg` | Key touch gesture (`src/interaction/audio-wiring.mjs:134-143`); `key_jingle` event cue (`content/shared/audio-design.json:3822-3827`) |
| `ui.click` | `ui/click-01..03.ogg` | Lamp/fan toggles, hint, match etc. event cues (`content/shared/audio-design.json:3808-3820`, other events) |
| `break.electronics` | `break/electronics-01..03.ogg` | Keyboard/laptop/monitor break path via regex (`src/interaction/sample-library.mjs:110-114`) |

Door physical events: door hinge mechanism created with `events`, publishing `joint` events (`src/bedroom-physics.js:540-555`; `src/interaction/mechanism-runtime.mjs:46-50`, `:460-462`); lever knob emits `joint` `kind: 'knob'`, `material: 'metal'` every frame it turns (`src/bedroom-physics.js:2095-2101`); latch crossing calls `event('latch', ...)` (`src/bedroom-physics.js:1945-1950`) → `propEvent('latch')` → `playDesignEvent('door_latch')` (`src/main.js:637-643`). Wardrobe doors/drawer create hinge/slider mechanisms with the shared `events` bus (`src/bedroom-physics.js:636-704`).

### 2.3 Continuous physics sounds (scrape, rolling, cloth, liquid)

- **Scrape** (`continuous.scrape.{wood,ceramic,metal,plastic,cloth,paper}`): contact-derived at ~12 Hz; top 3 tangential-speed voices emit `impact` with `finish: 'scrape'` (`src/bedroom-physics.js:1631-1639`, `:1682-1713`). Subscriber routes `finish === 'scrape'` to `mapScrape`/`voices.modulate` (`src/interaction/interaction-audio-bus.mjs:187-200`); mapping `src/interaction/continuous-audio.mjs:41-69`; bank selection `src/interaction/sample-library.mjs:161-166`; files `scrape/<material>-01..03.ogg` (cloth uses `cloth-rustle-*.ogg`, paper uses `paper-rustle-*.ogg`).
- **Rolling** (`continuous.rolling.{ceramic,metal,plastic,wood}`): sphere/cylinder contacts with angular speed > .8 and rim speed > .16 emit `rolling` (`src/bedroom-physics.js:1686-1698`, `:1714-1722`); mapping `src/interaction/continuous-audio.mjs:71-90`; bank `:167-168`; files `rolling/*.ogg`.
- **Fabric rustle / cloth** (`continuous.cloth`): held cloth or soft-garment body with speed > .07 emits `cloth` (`src/bedroom-physics.js:1667-1675`, `:1723-1731`); mapping `mapCloth` (`src/interaction/continuous-audio.mjs:231-249`); bank `continuous.cloth` = `cloth-rustle-01..03.ogg` at repo audio root (`content/shared/audio-design.json` bank entry; metadata `:4355-4394`); bank selection `src/interaction/sample-library.mjs:178`. `continuous.scrape.cloth` also points at the same `cloth-rustle-*.ogg` files.
- **Liquid** (`continuous.liquid.{slosh,pour,drink,empty}`, `liquid.swallow`): liquid runtime events from `createLiquidRuntime` (`src/bedroom-physics.js:374`); mapping `src/interaction/continuous-audio.mjs:255-...`; banks `src/interaction/sample-library.mjs:179-180`; files `liquid/*.ogg`.
- **Paper rustle**: `continuous.scrape.paper` = `paper-rustle-01..03.ogg` (`content/shared/audio-design.json` bank; metadata `:6170-6208`).

### 2.4 Pickup / place / throw / drop

- **Pickup (grab)**: `grab()` emits `grab` with `objectId`, `body`, `profile`, `material: prop.body.material?.name` (`src/bedroom-physics.js:822-825`, `:942`). `handleGesture('grab')` computes `cue = objectCuePath(objectId,'hit') ?? materials.<material>.hit` and gain `0.22 + mass*.02` clamped `.08–.62` (`src/interaction/interaction-audio-bus.mjs:219-245`). `audio-wiring` resolves the cue path and calls `design.playCue` (`src/interaction/audio-wiring.mjs:145-164`). Catalog `materials.<m>.hit` is `synth:prop` (`content/shared/audio-design.json:92-337`, e.g. wood `:156-175`), so it plays the procedural `playPropSound` (`src/audio-design.mjs:1206-1222`; `src/date/prop-audio.js:1-86`), **not** a recorded impact file. Object overrides in `audio-design.json` can redirect it (`src/audio-design.mjs:622-643`). Touch/catch reuse the same hit cue (`src/interaction/interaction-audio-bus.mjs:238-241`).
- **Place / release / drop**: `release()` emits `release`, `throw` (if launch speed > .55 or angular > 3), and `drop` for overload/tracking-lost/slip (`src/bedroom-physics.js:1066-1118`). `handleGesture` only assigns a cue for `throw` (`events.throw` = recorded `throw.whoosh`, files `throw/whoosh-01..02.ogg`, bank `content/shared/audio-design.json:3990-4000` area) or `grab/touch/catch`; `release` and `drop` get `cue: null` (`src/interaction/interaction-audio-bus.mjs:227-242`), so `audio-wiring` plays nothing for the gesture itself (`src/interaction/audio-wiring.mjs:145-153`). **There is no dedicated "place" cue/sample.** Placing an object sounds when it contacts the desk/floor via `observeImpacts` (`src/interaction/events.mjs:18-43`) → `impact` resolver/recorded impact bank (`src/interaction/audio-wiring.mjs:123-131`). `tests/audio-integration.test.mjs:10-150` verifies this event chain, including grab/release/throw gestures and real dropped-cube impact.
- **Throw whoosh**: `throw` gesture cue `events.throw` (`content/shared/audio-design.json` events `throw`, bank `throw.whoosh`, files `throw/whoosh-01..02.ogg`); rate/volume follow release speed (`src/interaction/interaction-audio-bus.mjs:227-235`).

### 2.5 Footsteps

- There is **no player footstep system in the bedroom**. `walkBedroom` only does capsule collision/path projection with no audio (`src/bedroom-locomotion.js:1-39`), and there is no `step` emission from movement in `src/main.js` or `src/bedroom-physics.js`.
- The only footstep-like recorded bank loaded in the bedroom is `horror.step`: `horror/step-wood-01..03.ogg` + `horror/step-carpet-01..02.ogg` (`content/shared/audio-design.json` `samples.banks.horror.step` around `:8330-8345`; `tools/audio/README`/`docs/interaction-framework/SOUND_LIBRARY.md:77`). It is used by horror ambient cue `events.ambient_footstep_corridor` (`content/shared/audio-design.json:3948-3954`), mapped by `horrorSampleBank('step','ambient') → 'horror.step'` (`src/interaction/sample-library.mjs:191-196`) and played by `playAmbient`/`playScoreAmbient` (`src/interaction/audio-runtime.mjs:673-686`, `:1064-1075`).
- `footsteps.grass-departure` (`footsteps/grass-departure-01.ogg`) is park-date departure only (`content/shared/audio-design.json:3990-4001`; `src/date/departure-cue.mjs`), not bedroom.
- Opening bird `foot-tap.ogg` (`public/assets/audio/opening/foot-tap.ogg`) is the opening bird flight, not player footsteps (`src/cinematic/opening-city-audio.js:15-24`).

### 2.6 Bedroom ambience beds

`ambience.bedroom` (3 room tones), `ambience.night` (crickets), `ambience.street`, `ambience.wind` (`content/shared/audio-design.json` `ambience.bedroom` and `samples.banks` `:7700`). Started by `startBedroomAmbience()` via `design.startAmbience('bedroom', ...)` when the AudioContext starts (`src/main.js:248`, `:2106-2117`; audio cue list `content/shared/audio-design.json` `ambience.bedroom`); night group crossfades via `setGroupScale('ambience.night', ...)` (`src/main.js:2125-2129`; `src/audio-design.mjs:1643-...`) and stops/resumes around dates (`src/main.js:2788-2791`). Bonus procedural room tone/hall/corridor buzz live in `makeBedroomSound` (`src/main.js:3327-3435`).

---

## 3. Audio engine details

### 3.1 Spatialization / positional audio

- Listener pose: each frame `cameraListenerPose(viewer())` reads world position/forward/up from the camera or XR head actor and calls `setListenerPose` and `advanceSpatialVoices` (`src/main.js:2280-2288`; `src/audio-design.mjs:267-325`, `:460-475`). `updateListener` writes AudioListener AudioParams (or legacy `setPosition/setOrientation`) (`src/audio-design.mjs:281-304`).
- Panner setup (`configurePanner`): `panningModel = 'HRTF'`, `distanceModel = 'inverse'`, `refDistance`, `rolloffFactor`, `maxDistance` from the attenuation table, optional cone angles (`src/audio-design.mjs:349-365`).
- Attenuation categories (`ATTENUATION_DEFAULTS`, `src/audio-design.mjs:44-63`):
  - `object`: ref `.6`, rolloff `1.1`, max `18`
  - `impact`: ref `.8`, rolloff `1.2`, max `22`
  - `door`: ref `1.2`, rolloff `.9`, max `26`
  - `emitter`: ref `1.6`, rolloff `.85`, max `32`
  - `room`: ref `1`, rolloff `0`, max `1000`
  - `head`: ref `1`, rolloff `0`, max `1000`
  - plus `dialogue`, `fan`, `kitchen`, `street`, `radio`, `clock`, `music`.
  Category is chosen from explicit `cue.category`, anchor regexes, event regexes (`door`, `impact`), then section/spatial mode (`src/audio-design.mjs:75-106`).
- Spatial voice pool: short spatial voices come from a per-context panner pool, max `MAX_SPATIAL_VOICES = 16`; when full, the oldest active voice is released/reused (tail cut) (`src/audio-design.mjs:31`, `:380-401`). Sustained emitters (`createSpatialEmitter`/`createFollowingEmitter`) are un-pooled and follow providers (`:404-450`).
- Room convolution/reverb: `createPhysicsAudioRuntime.setRoom` builds a generated impulse convolver with `wetGain` (default catalog `reverbSpec`), crossfades old/new beds over `1.2 s` (`src/interaction/audio-runtime.mjs:622-650`; impulse generator `:55-75`). Impact chains send `.22` wet (`:269`), continuous `.18` (`:396`), ambience `.35` (`:678`).
- Continuous voices use `createChain` with lowpass, portal/occlusion lowpass, occlusion gain, optional panner, wet send (`src/interaction/audio-runtime.mjs:158-181`); panner position updated each modulate (`:591-597`).
- Occlusion: `runtimeOcclusion` uses same-room air absorption or portal/door computation; `setOcclusion` smooths gain/lowpass with attack `.1 s`, release `.3 s` (`src/interaction/interaction-audio-bus.mjs` wiring at `src/interaction/audio-wiring.mjs:84-93`, `:194-197`; `src/interaction/audio-runtime.mjs:604-620`, `:793-805`; `src/interaction/occlusion.mjs`).
- Bedroom-specific `makeBedroomSound` legacy synths (`latch`, `lockedRattle`, `shatter`, `croak`, etc.) are mostly StereoPanner + distance formula rather than HRTF: e.g. `latch` pan `offset.x/max(.1,d)`, volume `.32/(1+distance*.68)` (`src/main.js:3428-3457`); `lockedRattle` `.38/(1+distance*.6)` (`:3459-3525`); `shatter` `.min(.32,.09+impact*.026)/(1+distance*.45)` (`:3537-3572`). Corridor buzz uses an HRTF emitter at fixed position (`src/main.js:3385-3390`; `src/audio-design.mjs:404-417`).

### 3.2 Volume / gain / mix bus

- `createPhysicsAudioRuntime`: master gain `reduced ? .65 : 1`; local DynamicsCompressor limiter threshold `-10 dB`, knee `8`, ratio `8`, attack `.003`, release `.18`; connects into catalogue diegetic bus (`categoryBus('sfx','diegetic')` / `layerBus`) (`src/interaction/audio-runtime.mjs:111-124`).
- Impact gain is resolved in `physics-audio.mjs`: intensity from energy vs threshold, character gain, size gain, ±1.4 dB jitter, break ×1.12, divided by layer sum (`src/interaction/physics-audio.mjs:432-447`). Runtime multiplies by `volume` and `reduced ? .7 : 1` for samples / `.55` for synth (`src/interaction/audio-runtime.mjs:286-291`, `:315`). Sample bank adds its own `gainDb` clamped ±12 dB (`src/audio-design.mjs:1122-1136`; `src/interaction/sample-library.mjs:62-64`).
- Procedural `playPropSound` volume: `voice.level * min(1,.18+speed*.13) / (1+distance*.6) * (reduced ? .66 : 1) * (1-surfaceDamp) * volume` (`src/date/prop-audio.js:20-21`); lowpass `1700` for cloth/grass, `5200` reduced, else `10000` or override (`:31`).
- Cue volume from catalog: `cue.volume * options.volume`, clamped 0..1 (`src/audio-design.mjs:1256-1258`). Bedroom scene mix uses per-category gains / ducking (`src/audio-design.mjs:722-780`; `src/audio-design.mjs:1793`).
- Continuous mixer maps gain/rate from physics (`src/interaction/continuous-audio.mjs:41-249`); runtime applies target with `setParam` using `setTargetAtTime` (`src/interaction/audio-runtime.mjs:140-147`, `:491-535`).

### 3.3 Debounce / dedupe / voice limits / scatterer

- **Impact resolver limits** (`content/shared/audio-design.json` `physicsAudio.impact`): `minEnergyJ .0015`, `restingSpeedMps .16`, `cooldownMs 70`, `groupingMs 260`, `voiceHoldMs 140`, `voiceLimit 20`, `detuneCents 38`, `gainJitterDb 1.4`, `scatterWindow 2`, `softEnergyJ .012`, `hardEnergyJ .55`. Defaults fall back in `createImpactResolver` (`src/interaction/physics-audio.mjs:323-343`).
  - Resting gate, threshold gate, contact grouping, per-body cooldown, global voice limit 20 with weakest-voice replacement (`src/interaction/physics-audio.mjs:387-421`).
  - Weighted scatterer with no immediate repeat over `scatterWindow` (default 2) (`src/interaction/physics-audio.mjs:275-306`, `:423-428`).
- **Break dedupe**: 150 ms per object in subscriber (`breakDedupeMs = 150`, `src/interaction/interaction-audio-bus.mjs:156-160`, `:179-185`, `:203-216`).
- **Same-impact chain dedupe**: `playImpact` drops if same emitter key fires at the same `currentTime` with same break flag; replaces previous chain for same key otherwise (`src/interaction/audio-runtime.mjs:265-275`).
- **Joint one-shot cooldown**: latch/detent/end-stop/lid one-shots gated to ≥ `.12 s` per `kind:objectId` (`src/interaction/interaction-audio-bus.mjs:288-351`).
- **Cue limiter** (`createCueLimiter` default `windowMs 80`, `maxVoices 3`): per `[emitter, identity]` key; `playCue` drops repeats inside window and over voice cap (`src/audio-design.mjs:528-566`, `:1267-1289`).
- **Spatial pool cap**: 16 short HRTF voices, oldest released (`src/audio-design.mjs:31`, `:380-401`).
- **Continuous mixer cap**: `maxVoices = 8`, oldest evicted with stop command (`src/interaction/continuous-audio.mjs:340-350`, `:385-405`); runtime node guard `maxVoices = 12` evicts oldest continuous voice (`src/interaction/audio-runtime.mjs:99`, `:445-450`).
- **Contact audio throttle**: emission every `.08 s` (~12 Hz), max 3 voices per category (scrape/rolling/cloth) (`src/bedroom-physics.js:1631-1639`, `:1703-1708`).
- **Sample variation picker**: `createSamplePicker` no-repeat window 2 per bank (`src/interaction/sample-library.mjs:18`, `:71-97`); sample playback adds ±2 dB and ±100 cents jitter (plus determinant options) (`src/audio-design.mjs:1122-1123`).
- **Bedroom procedural debounce**: lamp touch `.27 s` (`src/main.js:599-605`), corridor latch `.5 s` (`src/main.js:608-613`), horror ambient `.8 s`, scare `.5 s` (`src/interaction/audio-runtime.mjs:673-676`, `:756-759`).

### 3.4 Fades / ramps / tails

- `setParam` uses `setTargetAtTime` with `max(.002, seconds/3)` unless seconds `<= 0` (`src/interaction/audio-runtime.mjs:140-147`).
- Continuous attack/release time constants via `automationFor` (`attackS`/`releaseS` per mapper; default `.06`/`.2`; tau = seconds/3) (`src/interaction/continuous-audio.mjs:318-338`; `:340-350`). Stop fade default `.15 s` (`src/interaction/audio-runtime.mjs:537-549`).
- Voice bank swap crossfade: new sample fades in over `.18 s`, old source fades out and stops (`swapContinuousSample`, `src/interaction/audio-runtime.mjs:459-489`).
- One-shot sample envelopes: `.006 s` attack (except loop `.04 s`), stop/fade `playSampleBank` looping stop fade default `.15 s` (`src/audio-design.mjs:1102-1162`).
- Impact chain disposal after tail `.35 + decay*.4 + (break ? .5 : 0)` seconds (`src/interaction/audio-runtime.mjs:388-390`).
- Room reverb bed crossfade `1.2 s` linear ramps (`src/interaction/audio-runtime.mjs:622-649`); bedroom ambience crossfade `2 s` in catalog (`content/shared/audio-design.json` `ambience.bedroom` entries).
- Ocean/lo-note: room tone gain ramps in `makeBedroomSound.mixAmbience` via `setTargetAtTime` `.28`/`.44` (`src/main.js:3354-3357`); echo delay `.125 s` (`src/main.js:3315-3325`, `src/date/prop-audio.js:34-39`).
- Attack/decay envelopes for noise/tones use exponential ramps with floor `.0001` (`src/interaction/audio-runtime.mjs:224-250`; `src/date/prop-audio.js:56-75`).

---

## 4. Lighting and rendering material setup for the bedroom

### 4.1 Global material-name parse (`src/main.js`)

Before any style pass, `main.js` scans every mesh material whose name starts with `Surface` (`<kind>-<...>-<tint>-<...>-<...>-<strength>`), sets `material.color` from `tint`, installs shader hook with `wdeSurfaceStrength` uniform and program cache key `bedroomSurface` (`src/main.js:324-349`). This is the base for all exported `Surface-*` finishes; `applySurfaceTexture` reuses the same program key and adds a texture mix (`src/bedroom-style.js:18-39`).

### 4.2 `src/bedroom-style.js`

- Palette `bedroomPalette` (`:4-8`): lavender, plum, cream, flax, honey, oak, teal, deepTeal, rose, brass, clay, olive.
- Texture sources pulled by exact object names (`bedroomTextures`, `:10-16`):
  - `room_Surface-Walnut-FADEBA-10-13-062-024-Projected` → wood map
  - `room_Surface-Weave-95ADC5-60-60-039-012-Projected` → weave map
  - `room_Surface-Powdercoat-A3969E-14-14-025-010-Projected` → powdercoat map
- `tint(mesh, color, roughness, terrain)` clones the original material per `(color, roughness, terrain)`, assigns color/roughness, re-applies `onBeforeCompile`/cache key/strength, and `applySurfaceTexture` with strength map `{ wood:.82, weave:.77, wall:.57, painted:.34, floor:1 }` (`:45-63`). Cloned material caching per original avoids mutating shared materials.
- `styleBedroom` rules by mesh/material name (`:71-101`):
  - `room_` meshes only; `room_Surface-Powdercoat-<hex>-14-14` wall batches with mapped hexes (`A3969E`→lavender, `8B8086`→`0x947d9d`, `93878E`→`0xa28aac`, `DBCCB2`→`0xeee0c8`) (`:68-75`).
  - `Floorboards-FFFFFF` → `0xf1c694`, `.9`, floor texture (`:76`).
  - `Walnut-(CCAB8A|FADEBA|B59178)` or `Walnut-D6BDA6` → honey wood `.82` (`:77-78`).
  - `room_Paint-DBCCB2` → per-vertex colors: world `x > .30 && y > .9` wood honey else cream; roughness `.87`, wood texture (`:79-91`).
  - `room_carcass*` → deepTeal `.83` painted; `room_Paint-477073` / `80A694` → teal `.85` painted; `room_Paint-AB824A` → brass `.56`; `room_Surface-Powdercoat-3B404A-...` → plum; `Weave-95ADC5` → flax weave `.91`; `Weave-C5C7CB` → oak wood `.85`; `room_clay_1` → rose weave; `room_sage` → teal weave; `room_clay` → flax weave (`:92-100`).
  - `desk-chair` subtree: `Weave-C5C7CB` → teal weave `.9`, else plum (`:103-107`).
  - Each drawer id in `data.drawers`: `drawer-\dcarcass` / `Frente_de_nogueira` → teal wood `.85`; `Fundo_forrado` → flax weave `.91` (`:109-114`).
  - pulls without cord → brass `.52` (`:115-117`).
  - door: `Folha_da_porta` cream painted `.86`; `Painel_da_porta*` wood `0xd2a775` `.82`; `*fechadura*` brass `.48` (`:118-122`).
  - curtains → muted plum `0x9b7aa8`, roughness `.98`, weave texture (`:123-128`).
  - soft garments `wde_37/40/43/140/143/146`: `Modelo|Manga|Capuz|Bolso_canguru` tinted outfit color weave; `Costura|Cordão|Canelada|Pesponto` thread color; `wde_131` cover/elastic; `wde_78` `0xe9d5b3` `.44` (`:130-145`).
- `addBedAndShelf` (`:148-281`) adds geometry in code:
  - group `Acabamentos do quarto` (`:152-154`), bed group `Costuras e madeira da cama` (`:155-157`), shelf group `Prateleira de madeira e livros` (`:158-161`);
  - local material cache: `MeshStandardMaterial({color, roughness:.85})`, honey/oak gets wood texture `.82` (`:162-170`);
  - bed frame meshes honey wood (`:183-187`), `cover()` creates `Colcha acolchoada` / `Manta rosa` double-sided weave `.88` (`:191-217`), stitches (`:218-223`), shelf board honey (`:225`), shelf books ids `shelf-book-1..5` (`:235-246`), plant `shelf-plant` with clay pot/leaves or fitted sourced model (`:248-279`). Adds shelf collider `room-furnishing` (`:226-229`).

### 4.3 `src/bedroom-soft-materials.js`

Only four soft-body dynamics tables keyed by `scene.json` `soft[].material`: `'Filled Linen'`, `'Cotton Jersey'`, `'Heavy Knit'`, `'Soft Rubber'` (`:2-7`; unknown falls back to `Cotton Jersey` at `:9-11`). Consumed exclusively by `softMaterial(soft.material)` in physics (`src/bedroom-physics.js:3`, `:382`). **No lighting/rendering override exists here.**

### 4.4 `src/bedroom-material-merge.mjs` (Quest draw-call palette collapse)

- Only opaque, non-transparent, untextured `MeshStandardMaterial`/`MeshBasicMaterial` without `vertexColors`, without `onBeforeCompile`/`customProgramCacheKey`, without `userData`, and non-emissive materials are eligible (`flatColorMaterial`, `:27-44`). `METALLIC_FLOOR = .03` (`:25`); metallic materials (>= .03) are skipped and counted (`:100-103`). Basic materials with maps skipped (`:38-42`). Shared geometry with conflicting colors skipped (`:104-113`).
- Groups are keyed by quantized roughness/metalness/side/flatShading (`quant = round(v*20)/20`, `:46`, `:66-88`), or for Basic by side/flatShading/toneMapped/fog (`:73`). A shared clone with white color + vertex colors named `Prop palette <key>` is created, geometry positions get baked `color` attribute, mesh material replaced (`:75-87`, `:115-125`).
- Called from `main.js` on all non-excluded meshes before `createPropBatches` (`src/main.js:472-476`); exclusions cover screens, monitor, mirror, curtain, corridor monster and hint mesh (`:455-467`).
- Because textured/`Surface-*` materials have `onBeforeCompile` hooks, metallic brass etc. are skipped, and custom `userData` materials are skipped, the merge leaves those intact. Tests `tests/bedroom-material-merge.test.mjs:16-68` pin palette collapse, metallic/textured/animated preservation, roughness quantization.

### 4.5 `src/bedroom-upgrade.js`

- `trimExport` cuts triangles by world bounding boxes and mesh-name regexes:
  - `oldLamp = /^room_(Paint-(AB824A|F0E3CC|9C544A|24262B)|Surface-Weave-F7F2E7|clay|sage)/` (`:15`, `:20`)
  - `oldStand = /^room_Paint-(3B404A|80A694|24262B)/` (`:16`, `:21`)
  - plus boxes for old lamp/stand/door jamb/step (`:22-24`, `:18-41`); non-indexed meshes skipped (`:28`).
- Rebuilds data copy: filters out 3 colliders at old lamp/stand/corridor spots (`:73-77`), makes phone prop dynamic (`:78`), drops `Abajur` / `Luz do corredor` lights (`:79`), relocates cord pull (`:80-82`).
- Builds new group `Ventilador, quadros e corredor` (`:44-46`); moves phone to `[.20,.944,-1.70]` with custom Euler + purple point glow (`:13-14`, `:85-91`).
- Calls `buildNightstandAccessories` (`:93`), adds clock prop and lamp static colliders `bedside-lamp-static` (`:94-102`).
- Calls `addBedroomProps` (`:104`), builds ceiling fan group `Pás do ventilador` from sourced `bedroom-fan.glb` or procedural brass/walnut fallback (`:105-143`), moves pull knob (`:144-149`).
- Adds wall wood rail `walnut` + brass, runner meshes with standard materials (`:152-158`).
- Builds corridor shell + candy shop (`:160-204`), monster creature group and shader materials (`:206-263`), three picture frames with walnut/brass/glass pane (`:272-307`) and `frame.userData.profileId = 'picture-N'` (`:331-334`), glass `standard(0xa4b3b3,.12)` transparent `.24` (`:272-275`). Returns data, frames, corridor events, shop etc. (`:335-371`).
- **Sourced/extra models** in `main.js`: `loadSourcedSet([...STREET_MODELS, 'wood-panel-door', 'bedroom-fan', 'bedroom-headphones', 'bedroom-shelf-plant'])` (`src/main.js:177`) — `bedroom-fan`, `bedroom-headphones`, `bedroom-shelf-plant` are fitted into bedroom code-created props (`src/bedroom-upgrade.js:111-127`; `src/bedroom-props.js:129-140`; `src/bedroom-style.js:252-253`) and inherit code-defined colliders/profiles, not their GLB material names.
- **Wardrobe replacement** (`src/bedroom-wardrobe.js`, called from `src/main.js:377`): hides original `room_carcass`, `room_clay_2`, `room_mustard_1`, `room_sage_1`, `Portas do armário` and any mesh centered in the old wardrobe volume (`:37-52`), then loads `wardrobe_2door.glb` with material-name recolor mapping `{ carcass: deepTeal, walnut: honey, oak: honey, metal: brass, black: brass }` and roughness/metalness (`:59-84`). Creates interior, rail, shelves, contents, hinged doors, bottom drawer, colliders (`:86-405`).

### 4.6 Other material/look passes touching the bedroom

- `mergePropMaterials` runs before `createPropBatches` (`src/main.js:472-476`); the property batcher groups by material signature and leaves stateful materials (`onBeforeCompile`/`customProfileKey`/userData) on their own key (`src/bedroom-prop-batching.mjs:39-66`).
- Static groups `STATIC_BEDROOM_GROUPS = ['Neighborhood meshes','Static bedroom meshes','Acabamentos do quarto']` share identical materials and batch statics (`src/bedroom-batching.mjs:9`; `src/main.js:429-433`); shared materials exclude custom shader hooks, userData, emissive (`src/bedroom-batching.mjs:150-177`).
- Backface culling config (`applyBackfaceCulling(THREE, root, 'bedroom')`, `src/main.js:468`), VR compatibility preview materials (`src/main.js:480-491`), light budget (`src/main.js:486-501`), vertex lights installed before materials compile (`src/main.js:101-103`), default A-Frame fill muted at night (`src/main.js:506-525`). Bedroom authored lights are imported from `scene.json` and replaced/filtered by `bedroom-upgrade.js:79`, with new point lights added for bedside lamp (`src/bedroom-nightstand.js:90-93`), phone glow (`src/bedroom-upgrade.js:89-91`), lava lamp (`src/bedroom-props.js:69-71`), corridor shell.

---

## 5. Relevant tests and QA tools

Node tests (`npm test`, `node --test tests/*.test.mjs`):

- **Audio catalog / samples / timing**
  - `tests/audio-samples.test.mjs:23-121` — every sample file exists and has metadata/credit, loops flags/crossfades, material×intensity coverage, sample bank selection for impact/break/scrape/continuous.
  - `tests/audio-sample-onset.test.mjs:29-55` — one-shot samples lead with ≤ 10 ms silence.
  - `tests/audio-sound-timing.test.mjs:75-156` — sample start lookahead ≤ one 72 Hz frame; every one-shot bank in bedroom preload scope; bus forwards audio clock; break resolves immediately.
  - `tests/audio-design.test.mjs:29-150` — catalog cue validity, synth presets, surface damping data, every interactive prop has catalog object/valid material, fallback order, surface profile resolution; spatial runtime tests further down same file.
  - `tests/audio-ambience.test.mjs:27-52` — every scene has an audible file-backed bed; bedroom included.
  - `tests/audio-warmup.test.mjs:4-18` — AudioContext prewarm.
  - `tests/audio-qa-fixes.test.mjs:61-242` — preload URLs/counts (254 files), continuous bank crossfade, drawer open/close direction and lid banks, rolling/cloth events, scrape contract, 150 ms break dedupe, **static desk collider classified `room-furnishing`/wood, floor/wall `room-structure`/tile**, ambience group crossfade.
- **Physics/audio integration**
  - `tests/audio-integration.test.mjs:10-232` — real bedroom physics events reach audio subscriber; grab/release/throw, lid joint, dropped-cube impact, slap, strain, drop, catch, hand-impact, damage/break, liquid; installed audio live clock; release/joint/room retire loops.
  - `tests/interaction-audio-bus.test.mjs:17-150` — payload normalization from provisional and `observeImpacts` shapes, joint mapping (hinge/slider/knob/lid), material/profile fallback.
  - `tests/physics-audio.test.mjs:18-...` — 9×9 matrix complete/symmetric, pair character mirror/fallback, surface aliases, grass lowpass, object acoustics override order.
  - `tests/continuous-audio.test.mjs`, `tests/interaction-profiles.test.mjs`, `tests/mechanism-runtime.test.mjs`, `tests/mechanisms.test.mjs` — mapping/mixer/profiles/mechanisms.
  - `tests/audio-content-match.test.mjs`, `tests/park-audio-defects.test.mjs`, `tests/character-hit-audio.test.mjs`, `tests/venue-materials.test.mjs` — content/label and venue material checks (pattern for profile/material verification).
- **Bedroom surfaces / mechanisms / rendering**
  - `tests/bedroom-drawers.test.mjs:6-70` — drawer front/tray/handle coherence opening/closing; handles nearest/ray inside/outside.
  - `tests/wardrobe-mechanisms.test.mjs:48-150` — wardrobe contents profiles are soft cloth/paper, doors/drawer mechanisms, starts quiet, handle grab/id binding.
  - `tests/wardrobe-handle-standoff.test.mjs:33-123` — wardrobe handle geometry/standoff, grip anchor/collider, batched hardware moves with hinge.
  - `tests/laptop-hinge.test.mjs:45-182` — laptop lid hinge, tear-off, bedroom desktop path, re-latch publishes closing cue (`kind:'lid'`, material plastic).
  - `tests/bedroom-physics-sleep.test.mjs:27-167` — balls/garments sleep, drawer tray rail, substeps, sleeping matrices.
  - `tests/bedroom-physical-runtime.test.mjs:38-...` — all exported bodies resolve profiles; Cannon uses Phase 1 material pair coefficients; runtime materials.
  - `tests/bedroom-soft-materials.test.mjs:37-64` — soft garment drape by material (`Filled Linen` vs `Cotton Knit` etc.).
  - `tests/bedroom-material-merge.test.mjs:16-68` — palette collapse, batching, metallic/textured/animated preserved, roughness quantization.
  - `tests/bedroom-batching.test.mjs:13-59`, `tests/bedroom-prop-batching.test.mjs`, `tests/bedroom-container-hiding.test.mjs`, `tests/bedroom-garment.test.mjs`, `tests/bedroom-curtain.test.mjs`, `tests/bedroom-cord.test.mjs`, `tests/bedroom-scenery.test.mjs`, `tests/scene-objects.test.mjs` (if present) — visual batching/object/room plumbing.
  - `tests/opening-anchors.test.mjs`, `tests/opening-controller.test.mjs` — bedroom anchors/cinematic not material-sound but may break if node names disappear.
- **QA tools**
  - `tools/audio/verify-samples.mjs` — checks sample files, metadata, ATTRIBUTION, bank crossfades, required banks, cue sample references; `--measure` ffprobe.
  - `tools/audio/sample-report.json`, `tools/audio/README.md` — loudness/seam report.
  - `tools/audio-design-report.mjs` — catalog/material/object spatial report.
  - `tools/game-qa/qa-sound-timing.mjs` — boots production bedroom, wraps AudioBufferSource/Oscillator starts, measures event→onset latency for ball impact, mug break, grab/release, hinge end-stop, knob latch, liquid pour, keyboard touch; asserts ≤14 ms.
  - `tools/game-qa/audio-audit.mjs` + `tools/audio-audit/{measure,classify,judge}.py` — runtime sound capture/classification and occlusion evidence.
  - `tools/game-qa/01-drinking.mjs`, `05-laptop.mjs`, `06-wardrobe.mjs`, `07-door.mjs` — audio hooks for drink, laptop closing cue, wardrobe, door.
  - `tools/asset-quality-gate.mjs` — asset deliverable quality gate including material coherence weighting (`materialCoherence:0.15` at `:5`).

---

## Contract for a replacement room

The replacement GLB is **not** allowed to rely on three.js material names for sound. To preserve per-surface material sound, do both (A) preserve or provide the physics/profile contract and (B) preserve/replace the visual name contract.

### A. Sound contract (mandatory)

1. **Dynamic/grabbable objects** listed by `scene.json` `props[]`, `drawers[]`, `door`, `pulls[]`, `soft[]`, `garments[]` must keep their exact ids (`wde_36`, `wde_46`, `wde_50`, `wde_52`, `wde_54`, `wde_56`, `wde_139`, `wde_149`, `wde_181`–`wde_186`, `wde_187`, `wardrobe-*`, `Notebook dobrável`, `laptop-lid`, `desk-chair`, `desk-monitor`, `shelf-plant`, `shelf-book-1..5`, `bedside-clock`, `Luminária de lava`, `laundry-basket`, `wardrobe-box-*`, `desk-headphones`, `desk-water-bottle`, `picture-1..3`, `ceiling-fan`, etc.) **or** update the ids in `public/assets/bedroom/scene.json` and add matching entries to `content/shared/interaction-profiles.json` with the same `material` class. The sound class is `PhysicsBody.material` via `profileId ?? id` (`src/bedroom-physics.js:170`, `:282-289`; `content/shared/interaction-profiles.json`).
2. **Static room surfaces (floor, walls, ceiling, bed, desk, nightstand, shelf, wardrobe, drawer carcasses, door frame)** must carry an explicit `profileId` on each collider in the exported `scene.json` colliders (or the mapping table in the exporter) instead of relying on the geometric heuristic (`src/bedroom-physics.js:49-55`). Today the heuristic assigns `room-structure` = `tile` to the floor/walls/ceiling and `room-furnishing` = `wood` to bed/desk/nightstand/chair; `wardrobe` = `wood`; `bedside-lamp-static` = `wood`. If the new room's floor is wood, do **not** leave it as `room-structure` (`tile`): assign a profile whose `material` is `wood` (or add e.g. `bedroom-floor` in `interaction-profiles.json` with `"material": "wood"` and reference it via `profileId`). Same for new glass/metal/ceramic/fabric surfaces: add profile entries with the right `material` and assign `profileId` per collider.
3. **Required tags / userData for a new GLB** (if the loader is to pick them up automatically, the loader/mapping layer must be written; the current code does not read GLB userData for sound):
   - Every mesh node that represents a physical surface must have a stable, unique **mesh name** (see visual names below) and, ideally, an explicit **`userData` map** or exported collider `profileId`: minimum fields `{ "profileId": "<id>", "material": "wood|metal|glass|cloth|plastic|ceramic|paper|tile" }`. Current runtime only consumes `collider.profileId` and `prop.profileId`, plus `prop.id` → `objects[id]`; either extend the loader to read `userData.profileId`/`material` or write a mapping table consumed by the exporter to stamp `profileId` into `scene.json`.
   - Dynamic nodes must keep their exact `scene.json` ids: `wde_36` (door lever, metal), `wde_46` (nightstand drawer front, wood), `wde_50` (lamp cord, plastic), `wde_52/54/56` (desk drawer fronts, wood), `wde_139/149` (wardrobe drawer fronts, wood), `wde_181`–`wde_186` (drawer trays, wood), `wde_187` (door leaf, wood), `wde_37..` soft cloth groups, `wde_78` mug ceramic, `wde_106` plate ceramic, `wde_131` notebook paper, `wde_132` keyboard plastic, `wde_133` keys metal, `wde_137` bottle glass, `wde_150` frog metal, `wardrobe-door-left/right` wood, `wardrobe-drawer` wood, `laptop-lid`/`Notebook dobrável` plastic, `shelf-book-*` paper, `shelf-plant` ceramic, `bedside-clock` plastic, `Luminária de lava` glass, `desk-monitor` metal, `desk-chair` wood.
   - Drawer fronts/trays/door/wardrobe must preserve mechanism ids and joint kinds (`slider` for drawers/wardrobe drawer, `hinge` for door/wardrobe doors, `knob` for `wde_36` door lever) and `material` values (`wood` for drawer/door/hinge sheets; `metal` for door knob/latch) because `mechanism.drawer-open/close`, `continuous.slider`, `continuous.hinge`/`wardrobe`, and `mechanism.door-latch` are selected from these events/ids (`src/bedroom-physics.js:540-633`, `:648-704`, `:2095-2101`; `src/interaction/interaction-audio-bus.mjs:288-352`; `src/interaction/sample-library.mjs:119-177`).
   - Keep `wardrobe`/`armário`/`closet` substring in wardrobe joint ids (or update the bank regex in `src/interaction/sample-library.mjs:171-174`) so wardrobe hinges use `continuous.wardrobe` rather than `continuous.hinge`. Keep `drawer|gaveta|criado|nightstand|wardrobe|arm[aá]rio|c[oô]moda` in drawer ids if the joint `drawer` flag is ever absent (`src/interaction/sample-library.mjs:133-139`). Keep `notebook|laptop|teclado|keyboard|monitor|eletr[oô]nic` in device ids/component names for `break.electronics` (`src/interaction/sample-library.mjs:110-114`).
   - Soft/bedding cloth objects must have `soft[]` entries with `core`/`ends` and profiles on `cloth` (template `soft-linen`/`folded-cloth`/`soft-border`, `content/shared/interaction-profiles.json:187-260`); if they should emit continuous cloth rustle, they must be held/dynamic (`src/bedroom-physics.js:1667-1675`).
   - Ceiling fan, door, wardrobe, laptop lid and drawers must preserve the `joint` event payloads (`objectId`, `kind`, `value`, `velocity`, `latched`, `limitHit`, `direction`, `material`) so `mapHinge/mapSlider/mapKnob/mapLid` keep driving `continuous.*` and one-shot banks (`src/interaction/mechanism-runtime.mjs:462-475`; `src/bedroom-laptop.js:230-252`; `src/interaction/interaction-audio-bus.mjs:288-352`).

### B. Visual/style contract (names/materials the current renderer matches)

If the new model keeps these exact names/material names, existing style passes work without edits; otherwise update/replace `bedroom-style.js`, `bedroom-upgrade.js`, `bedroom-wardrobe.js`, `bedroom-furniture.js`, `bedroom-material-merge.mjs` rules and the material-name parser in `main.js`:

| Visual target | Required/current name or material name | Matching code |
| --- | --- | --- |
| Surface texture source nodes | `room_Surface-Walnut-FADEBA-10-13-062-024-Projected`, `room_Surface-Weave-95ADC5-60-60-039-012-Projected`, `room_Surface-Powdercoat-A3969E-14-14-025-010-Projected` | `src/bedroom-style.js:10-16`; `src/bedroom-upgrade.js:67-68` |
| Exported `Surface-*` materials | name split by `-`: kind `Surface`, tint hex at index 2, strength at index 5; must have `map` | `src/main.js:327-348` |
| Walls | `room_Surface-Powdercoat-{A3969E,8B8086,93878E,DBCCB2}-14-14-*`, `room_Paint-DBCCB2` | `src/bedroom-style.js:68-75`, `:79-91` |
| Floor | `room_Surface-Floorboards-FFFFFF-*` | `src/bedroom-style.js:76` |
| Wood batches | `room_Surface-Walnut-{CCAB8A,FADEBA,B59178}*`, `room_Surface-Walnut-D6BDA6*`, `room_Surface-Weave-C5C7CB*`, `room_Paint-AB824A` | `src/bedroom-style.js:77-78`, `:94`, `:97` |
| Teal/painted batches | `room_carcass*` (or `room_carcass_N`), `room_Paint-477073`, `room_Paint-80A694`, `room_Surface-Powdercoat-3B404A-30-30-030-029-Projected`, `room_clay_1`, `room_sage`, `room_clay`, `Weave-95ADC5*` | `src/bedroom-style.js:92-100` |
| Soft furniture/outfits | `Modelo*`, `Manga*`, `Capuz*`, `Bolso_canguru*`, `Costura*`, `Cordão*`, `Canelada*`, `Pesponto*`, `Capa_de_tecido*`, `Elástico*` | `src/bedroom-style.js:130-145` |
| Curtains | nodes `wde_34`, `wde_35` (`data.curtains`) | `src/scene-objects.js:35`; `src/main.js:572-586`; `src/bedroom-style.js:123-128` |
| Drawers | node ids `wde_181`–`wde_186`; mesh names `drawer-<N>carcass` or `drawer-N_carcass`, `Frente_de_nogueira`, `Fundo_forrado` | `src/bedroom-style.js:109-114`; `src/bedroom-physics.js:590-633` |
| Door | `Folha_da_porta`, `Painel_da_porta*`, `*fechadura*`; prop `wde_187`, lever `wde_36`; `Espelho_de_metal*` plate duplicated | `src/bedroom-style.js:118-122`; `src/bedroom-physics.js:578-588` |
| Chair/monitor extraction | `desk-chair` from `room_black*` / `room_Surface-Weave-C5C7CB` in box bounds; `desk-monitor` from `room_Paint-{3B404A,24262B,131618,85BA66}*` + `room_Surface-Powdercoat-3B404A` | `src/bedroom-furniture.js:4-22` |
| Old lamp/stand trim | `room_Paint-{AB824A,F0E3CC,9C544A,24262B}`, `room_Surface-Weave-F7F2E7`, `room_clay*`, `room_sage*`, `room_Paint-{3B404A,80A694,24262B}` plus box bounds | `src/bedroom-upgrade.js:15-41` |
| Wardrobe old pieces | `room_carcass`, `room_clay_2`, `room_mustard_1`, `room_sage_1`, `Portas do armário`, old volume center `[.90,.15,-2.25]..[2.25,2.22,-1.55]` | `src/bedroom-wardrobe.js:37-52` |
| New wardrobe GLB | material names `carcass`, `walnut`, `oak`, `metal`, `black`; node `door-left`, `door-right`; internal `wardrobe-2-door_3` rail hidden | `src/bedroom-wardrobe.js:59-120`, `:252-275` |
| Soft-body scene data | `scene.json` `soft[].material` in `Filled Linen | Cotton Jersey | Heavy Knit | Soft Rubber` (dynamics only, not sound/render) | `src/bedroom-soft-materials.js:2-11`; `src/bedroom-physics.js:382` |
| Colliders | explicit `profileId` per static collider; code-added shelf `room-furnishing`, wardrobe `wardrobe`, lamp `bedside-lamp-static`, lava lamp `Luminária de lava`, pictures `picture-1..3`, door `wde_187`, drawer fronts/trays with linked ids | `src/bedroom-physics.js:49-55`, `:204-207`; `src/bedroom-style.js:226-229`; `src/bedroom-upgrade.js:95-102`, `:331-334`; `src/bedroom-props.js:96-100` |
| Material merge eligibility | Keep textured surfaces, metallic materials, transparent glass, emissive, `onBeforeCompile`/`customProgramCacheKey` or `userData`-bearing materials separate; flat opaque dielectric paints may be collapsed into vertex-color palettes | `src/bedroom-material-merge.mjs:24-44`, `:60-103` |

**Minimum mapping table that must be written for a replacement room** (since GLB userData is not read today): for each new mesh/collider — `meshName` → `scene.json` node id → `profileId` in `interaction-profiles.json` → `PhysicsBody.material` → optional catalog `objects[id].material`/override → visual style rule/terrain (`wood|weave|wall|painted|floor`) and texture source. Any row missing from this table will fall back to `room-furnishing` (`wood`) or `room-structure` (`tile`) by collider bounds and `playPropSound` default `wood` (`src/bedroom-physics.js:49-55`; `src/interaction/physics-audio.mjs:27`, `:92-96`), i.e. wrong surface sound.
