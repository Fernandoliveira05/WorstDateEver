# NPC stability: jitter, snapping and collision twitching

Player report (Quest): NPCs jitter, tremble, bump against the floor and the
furniture, slide, twitch, get stuck and snap between positions.

Branch `fix/npc-jitter` (from `origin/main` ce0c0a2).

## How it was measured

`tools/game-qa/npc-stability.mjs` loads each venue (`?perf&venue=…`) in one
headless Chromium. It detaches the A-Frame loop and steps the date
coordinator at a fixed 1/72 s (the Quest refresh rate), so runs are
deterministic. After every frame it records, for every NPC:

- the root world position and yaw;
- the hips, head, foot and toe joint world positions;
- the floor height under the feet (a downward ray against non-NPC meshes);
- whether a cannon-es ragdoll rig owns the body, and its state;
- the navigation state.

It also counts every physical contact event.

**Scenarios** (in order, one session per venue):

| scenario | what happens |
|---|---|
| `arrival` | the date walks in and sits; extras do their routines |
| `idle` | 10 s of seated dialogue, no input |
| `hoverExtra` | a tracked hand held still (1 mm tremor) 20 cm in front of a seated extra's chest, 6 s |
| `slapExtra` | a 4 m/s open-hand swipe through that extra's head, then 12 s to recover |
| `hover` | the same still hand in front of the date's chest, 6 s |
| `rest` | the hand resting on the date's shoulder (light overlap), 6 s |
| `slap` | a 4 m/s swipe through the date's head, then 12 s to recover |

**Metrics.** "HP" is the RMS of the joint position minus its centred
7-frame mean, so it is pure frame-to-frame jitter.

| metric | definition |
|---|---|
| hip y-steps | frames whose hips move ≥ 1 cm vertically |
| root / head jerks | frames whose second difference is ≥ 1 cm, i.e. a position snap not explained by steady motion |
| max root step | largest root move in one frame |
| hip vel flips/s | sign changes of the hips velocity (any axis, \|v\| > 5 cm/s) per second |
| hip / head HP mm | high-pass jitter, as above |
| foot below floor | lowest foot/toe joint below the ground under it |
| rig creates | number of times a ragdoll rig was created |

Reproduce:

```
npm run build -- --outDir dist-npc
node tools/game-qa/npc-stability.mjs dist-npc after.json
node docs/evidence/npc-stability/compare.mjs before.json after.json
```

**Files here:**

- `before.json` is the baseline (ce0c0a2 + the QA accessor only).
- `after.json` is the branch head.
- `comparison.json` holds every metric for every NPC and scenario, before and after.
- `tables.md` is the full table.

Both runs used the same tool.

## Root causes and fixes

Each fix below lists its regression test; except where noted, the test fails on the old code.

### 1. Seated extras popped up 16 cm on two of every three frames

**Cause.** Background NPCs sample their skeleton at a reduced rate
(`animationInterval`, every 3rd frame at 72 Hz). The seat IK lowers the
actor root onto the cushion. But `updateActor` re-places the root at y = 0
every frame, so on held frames the seated body stood 16 cm above the chair
(bistro). The same held frames also stacked the additive gesture and lean
overlays (nods, the staff's lean), and walking extras had a 24 Hz skeleton
under a 72 Hz root.

**Fix.** The animation step moved to `src/date/npc-cadence.mjs`:

- held frames re-apply the cached seat drop and clear last frame's overlays;
- walkers and sit/stand transitions sample every frame;
- still and seated extras keep the CPU-saving cadence.

**Test.** `tests/npc-cadence.test.mjs`.

### 2. The seated date wandered off its chair

**Cause.**

- **Bistro.** The stepper treats the seat's own chair as an obstacle. The
  date sat 17.5 cm short of the seat and every 0.8 s re-planned a detour that
  stepped her ~31 cm out and back while seated.
- **Bar.** She sat 4.5 cm from a goal blocked by a nearby actor, and the
  stepper side-stepped 3.4 cm left/right every frame, with the walk clip
  playing (110 hip velocity flips/s).

**Fix** (`npc-traffic.mjs`, `venue.js`):

- a sitting NPC glides straight onto its seat (0.6 m/s);
- a walker stalled within 0.5 m of a blocked goal settles;
- the substitute stance is the free point on the walker's side;
- no side-steps within 12 cm of the goal.

### 3. Walkers zig-zagged passing a standing actor

**Cause.** The park walker passing the park guest re-chose its side-step
every frame and overshot its moving goal: 18 direction reversals in one
pass.

**Fix.** Side-step hysteresis with a finer fan of angles on the committed
side, and a walker waits for a nearby goal instead of stepping back.

**Test.** `tests/npc-traffic.test.mjs` (4 new tests).

### 4. A still hand "slapped" NPCs

**Cause.** The tracked-hand proxy is a dynamic body driven toward the hand at
up to 9 m/s. A hand resting against a limb was pushed out by the contact and
pulled back hard. The contact was classified from the solver's closing
speed, so a 1 mm tremor registered pushes, slaps and a punch:

- bistro hover + rest: 21 contact events, and the date **left the date** (`ending`);
- sushi: a hovering hand knocked a seated extra 1.3 m.

**Fix** (`npc-physical.mjs`, `npc-ragdoll.mjs`):

- the proxy drive is capped at 1.6× the tracked hand speed (min 0.8 m/s);
- a hand contact is classified at no more than the real hand's speed.

### 5. Ragdoll rigs were created and destroyed ~3 times a second

**Cause.** A hand hovering inside the sensor zone but clear of the bodies
created a rig, which was handed back 0.35 s later for lack of contact and
created again: 17 rigs in 6 s for the date in every venue, each a twitch
plus a 0.4 s blend.

**Fix.** A rig is kept while a hand stays within 9 cm of the body sensors.

**Test.** `tests/npc-hand-contact.test.mjs` (14 creates in 5 s on the old code).

### 6. Limbs spun on the first step of every new rig

**Cause.** cannon-es builds a cone-twist joint's twist reference from
`axis.tangents()` in each body's local frame. The bodies took each bone's
orientation, and GLB bones are rolled arbitrarily, so the bind pose read as
a twist violation. One solver step spun the arms and legs at ~100 rad/s
(probe: 92–122 rad/s on the bistro date's arms from rest).

**Fix.** All bodies start in the actor's frame, and the bone orientation sits
on the collision shape.

**Test.** `tests/npc-ragdoll-bind.test.mjs`. First-step spin with the old
code: 0.02 / 3 / 15 / 26 (cap) rad/s for bone rolls of 0 / 0.9 / 1.6 / 2.6;
now below 1.5 at every roll.

### 7. The skeleton jumped when a rig took over

**Cause.** `syncSkeleton` called cannon-es `vadd`/`mult` without a target
(they then return a new object), so every physics-driven bone was parked at
its body's centre:

- hips +4.4 cm, chest +6.4 cm, head +20 cm on the frame a rig took over;
- the same jump back on hand-off.

This was latent since the active-ragdoll commit.

**Fix.** The results are now written into the target vectors.

**Test.** `tests/npc-ragdoll-bind.test.mjs`: bones stay within 1 cm and 0.05 rad of the animated pose after the first step.

### Not a cause

- **Ground penetration.** In idle and walking no foot/toe joint went below
  the floor in any venue, before or after. The park keeps y = 0 for NPC
  roots. The terrain under the walker lanes varies by −3.4…+2.2 cm, and the
  lowest toe joint stays ≥ 4.3 cm above it, so walkers float/sink by up to
  ~3 cm along the path smoothly, with no frame-to-frame effect. Joints only
  went below the floor in ragdoll falls (the physics floor is the flat y = 0
  plane; ≤ 5 cm on the park's blanket date, unchanged).

## Results (before → after)

Contact events and the date's phase at the end of each scenario:

| venue | scenario | contact events | date phase at end |
|---|---|---|---|
| bistro | hover | 10 (7 push, 2 slap) → 0 | dialogue → dialogue |
| bistro | rest | 11 (10 push, 1 slap) → 0 | **ending** → dialogue |
| bistro | slap (date) | 0 (date had already left) → 1 slap, staggered and returned | completed → dialogue |
| bar | hoverExtra | 4 (incl. a punch) → 0 | |
| sushi | hoverExtra | 5 push → 0 | |

Selected per-NPC rows (full table: `tables.md`):

| venue / scenario / NPC | hip y-steps ≥1 cm | head jerks ≥1 cm | max root step cm | hip vel flips/s | head HP mm | rig creates |
|---|---|---|---|---|---|---|
| bistro idle, diner (seated) | 479 → 0 | 718 → 0 | 16.0 → 0.02 | 47.8 → 0 | 64.3 → 0.21 | 0 → 0 |
| bar idle, diner (seated) | 479 → 0 | 718 → 0 | 13.7 → 0 | 47.8 → 0 | 55.3 → 0.09 | 0 → 0 |
| sushi idle, diner (seated) | 479 → 0 | 718 → 0 | 12.7 → 0 | 47.8 → 0 | 51.3 → 0.09 | 0 → 0 |
| bistro idle, date (seated) | 0 → 0 | 30 → 0 | 3.54 → 0 | 1.9 → 0 | 11.1 → 0.02 | 0 → 0 |
| bar idle, date (seated) | 0 → 0 | 718 → 0 | 3.58 → 0.01 | 110 → 0 | 19.6 → 0.05 | 0 → 0 |
| picnic idle, walker A | 43 → 1 | 121 → 32 | 3.4 → 3.4 | 16.5 → 8.7 | 7.3 → 4.7 | 0 → 0 |
| picnic idle, walker B | 51 → 1 | 102 → 22 | 1.7 → 3.4 | 8.0 → 8.7 | 3.1 → 4.0 | 0 → 0 |
| bistro rest, date | 38 → 0 | 55 → 7 | 32.6 → 5.3 | 26.2 → 2.3 | 36.2 → 1.5 | 9 → 1 |
| bar hover, date | 1 → 0 | 33 → 0 | 4.1 → 0.16 | 4.2 → 0 | 9.2 → 0.23 | 17 → 1 |
| sushi hover, date | 1 → 0 | 33 → 0 | 2.6 → 0.19 | 0.5 → 0 | 6.4 → 0.24 | 17 → 1 |
| picnic hover, date | 1 → 0 | 33 → 0 | 4.8 → 0.19 | 0.5 → 0 | 6.1 → 0.23 | 17 → 1 |
| bistro hoverExtra, diner | 15 → 0 | 27 → 0 | 16.2 → 3.6 | 7.5 → 0.5 | 16.5 → 1.0 | 14 → 1 |
| sushi hoverExtra, diner | 1 → 0 | 16 → 0 | **133.7** → 0 | 0 → 0 | 47.3 → 0.09 | 2 → 0 |

Notes on these rows:

- **Max root step and the walkers.** Walkers legitimately move up to 3.4 cm a
  frame: the stepper's catch-up speed, 2.45 m/s, which is unchanged
  behaviour. The remaining park head jerks are those catch-up accelerations
  after yielding, not oscillation.
- **Which extra was tested.** In bar and sushi the harness picked a different
  seated extra in the two runs (the diner before, the companion after). Its
  "first seated extra within 6.5 m" check reads positions that jumped in the
  baseline. The companion after the fix: hover head HP 0.55–0.62 mm, one rig,
  0 contact events.

**Behaviour kept.**

- A 4 m/s slap still knocks NPCs over and they recover. Date and extras reach
  staggering or ragdoll → recovery and return to animation
  (`returnedToAnimation: true`) in every venue.
- Arrivals, seating, the restroom guest's walk and the park walkers all run.
- Waiter table service was not exercised headlessly (see below).
- `npm test`: 830 pass, 0 fail (baseline 815). `tools/game-qa/08-slap.mjs`
  and `04-throw.mjs` (bedroom hand/throw physics) pass.

## Network sync

There is none for NPCs. The server (`server/src/first-date.mjs`) only offers:

- `POST /v1/date/session`;
- the speech endpoints `/v1/date/speech/*`;
- the voice WebSocket `/v1/voice/session/:id`, which carries dialogue and orders.

NPC roots, navigation, animation and ragdolls are simulated locally in each
client. None of the jitter has a network component.

## Not verified headlessly (needs a Quest pass)

- How the seated date looks with a rig held for the whole time a hand rests
  near her. Headless the pelvis/head move less than 2 mm (high-pass). Whether
  the arms resting on the table read as natural in the headset needs a look.
- Hand-tracking jitter on the Quest is larger than the 1 mm synthetic tremor.
  The keep-alive margin (9 cm) and the drive cap (1.6× hand speed, min
  0.8 m/s) should still hold, but a deliberate slow push into an NPC should
  be checked for feel.
- CPU cost on the headset. Walking extras now sample their skeleton every
  frame (two walkers in the park, transient walkers indoors). Seated and
  standing extras keep the reduced cadence.
- Waiter table service ran only in the unit/integration tests here. The
  headless session has no voice orders, so the tray-delivery walk was not
  exercised.
