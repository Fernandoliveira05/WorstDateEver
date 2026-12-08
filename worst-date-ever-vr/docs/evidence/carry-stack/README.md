# Carry / stack evidence (fix/carry-stack)

Quest report: *"when there are two objects on top of each other they are pretty
heavy, and the bedroom basket simply takes too much time to move to my hand
position and sometimes bugs."*

## How it was measured

`tools/game-qa/qa-carry-stack.mjs` (headless Chromium, production build,
deterministic `scenePhysics.tick`, 1/72 s frames, physics at 1/120 s). For each
case the scene settles for 3 s, so resting bodies fall asleep as they do when the
player walks up. A **physical controller hand** then approaches in the authored
wrist pose of a grip zone and grabs with `physicalHands.setPose` + `grab` +
`updateGrab` every frame, the same calls `main.js` makes for a controller.

| phase | motion | metric |
|---|---|---|
| reach | wrist rises 15 cm in 0.25 s (cosine, peak 1.2 g), then holds | time until the body is within **1 cm / 5°** of its hold target for 6 frames; 0.26 s = arrives with the hand |
| lift | +0.4 m, cosine over 0.6 s (peak ~1 m/s), hold 1.5 s | max lag; settle time to 1 cm / 5° |
| follow | 0.7 m toward the player at **0.5 m/s**, back at **1.5 m/s** (0.15 s eased ends) | mean / max lag over the cruise; settle after |
| glitches | whole run | NaN, max per-frame jump, releases (slip/overload), hand pulled off the controller, cargo drift / lost |

Cases: the bedroom laundry basket (with its 6 seeded blocks and empty), the
dessert plate with 3 biscuits, a book lying on a book (`shelf-book-4` under
`shelf-book-3`), a box on a box (`wardrobe-storage-box-1` under `-2`), and the
same bottom book or box alone as controls. `cargoInPlace` confirms the stack or
contents were really resting before the grab.

`before.json` is the build of origin/main ce0c0a2 (`dist-base`). `after.json` is
this branch (`dist-carry`). Same script, same scene.

```
npm run build -- --outDir dist-carry
WDE_QA_DIST=dist-carry node tools/game-qa/qa-carry-stack.mjs [case ...] [--trace]
```

## Before / after

Reach and settle are in seconds (`never` = not within 1 cm / 5° by the end of
the phase). Lags are in cm.

| case | reach s | lift lag (max) | follow 0.5 m/s mean / max | follow 1.5 m/s mean / max | hand pulled off controller | cargo |
|---|---|---|---|---|---|---|
| basket + 6 blocks | 1.69 → **0.26** | 10.8 → **1.4** | 3.6 / 9.9 → **0.54 / 0.68** | 40.2 / 54.1 → **1.6 / 2.0** | 10 → **2** | kept (both) |
| basket, empty | 1.71 → **0.26** | 12.2 → **1.4** | 2.1 / 6.9 → **0.53 / 0.66** | 18.7 / 20.4 → **1.6 / 2.0** | 10 → **2** | n/a |
| plate + 3 biscuits | 1.67 → **0.53** | 28.2 → **1.6** | 4.1 / 10.7 → **0.55 / 0.70** | 39.4 / 53.0 → **3.9 / 7.4** | 10 → 10 | kept, drift 2.5 → 1.1 |
| **book on book** | never → **0.26** | **55 (did not move)** → **1.35** | 68.0 / 85.6 → **0.54 / 0.68** | 61.7 / 68.8 → **1.6 / 2.1** | 10 → **3** | rides along |
| book alone (control) | 0.26 → 0.26 | 1.4 → 1.4 | 0.53 / 0.66 → same | 1.6 / 2.0 → same | 3 → 3 | n/a |
| **box on box** | never → **0.26** | **55 (did not move)** → **1.39** | 68.0 / 85.7 → **0.54 / 0.72** | 61.8 / 69.0 → **1.6 / 2.2** | 10 → **2** | rides along |
| box alone | 1.68 → **0.26** | 11.5 → **1.4** | 1.9 / 6.4 → **0.53 / 0.66** | 18.4 / 20.0 → **1.6 / 2.0** | 10 → **2** | n/a |

Before the fix, settling after the lift took `never` (more than 1.5 s) for
every container and both stacks. After the 1.5 m/s pass it also took `never`
for all of them except the empty basket (0.14 s). After the fix every case
settles in 0 s, except the plate at 0.43 s after the 1.5 m/s pass.

Glitches: no NaN, no slip/overload release, and no per-frame jump over 5 cm in
any case, before or after (max 3.6 cm after, from the plate). Before the fix,
both stacks had a 0 cm max jump because the held body never moved at all.

1.6 cm at 1.5 m/s is one frame of hand travel (1.5 m/s / 72 Hz = 2.1 cm),
which is the floor of this measurement. A single book followed with exactly
that lag before and after.

## Root causes

1. **Container hold caps** (`holdDriveOptions`, since 1c89309). Every
   `Container.supportSurface` prop was held with `maxSpeed 1.7 m/s`,
   `acceleration 3.6 m/s²` and `maxSpin 2.2 rad/s`, whatever its mass. That
   covers the 0.68 kg basket, the 0.35 kg wardrobe storage boxes and plates.
   This caused the slow drift to the hand: about 1.7 s to arrive and about
   40 cm of lag at 1.5 m/s. With the acceleration-capped PD saturated into
   bang-bang, the plate also rang ±10 cm instead of settling, and the existing
   `qa-basket-carry` lift overshot its 0.9 m target by 26 cm (1.16 m rise).
2. **A sleeping body on the held body pins it.** `settleSleep` (1.6 s
   displacement dwell) and cannon's own sleep timer put a body to sleep while
   it rests on another. cannon-es solves a sleeping body with
   `invMassSolve = 0` (infinite mass) and only wakes it when the other body's
   speed passes √2 × the sleep speed limit. A held body pressed up against a
   sleeping body never reaches that speed. The bottom book or box therefore
   did not move at all while the hand lifted 55 cm. This is the
   "two objects on top of each other are pretty heavy" report. The container
   code already had a narrower patch (`wakeContainerContents`, by AABB and
   containers only). Stacks had nothing.
3. **Hand yield fed back as an obstruction.** The physical hand yields up to
   10 cm toward a lagging prop. `physicalPoint()` then read the hand's
   displacement, including that commanded yield, as "the wrist is blocked",
   and moved the prop's target 0.65 × that back toward the prop. A slow prop
   pulled the hand, the hand pulled the target, and the prop lagged further.
   The hand was dragged up to 50 cm off the controller, with steady-state
   errors of about 8 cm.
4. **The hand proxy hits what rides on the held prop.** The carrying hand
   ignored only the held body. When the bottom book was gripped, the stiff
   55 N hand boxes overlapped the top book and flung it off: 2.6 to 4 m/s and
   80 cm in early runs. The same contact shoves the wrist, which then counts
   as an obstruction through cause 3.

Not a cause: the shared heavy-lift timer from cfba58c (`advanceGripLoad`). It
applies only to profiles with `requiresTwoHands` (> 4 kg, such as chairs and
the monitor). It never ran for books, boxes or the basket.

## Changes

- `src/interaction/body-drive.mjs`
  - `flatSupport(profile)`: only an open, non-hollow support (plate, tray)
    keeps an acceleration cap, `FLAT_SUPPORT_ACCELERATION = 6 m/s²`, close to
    the friction limit. It has no speed cap and `FLAT_SUPPORT_SPIN = 6 rad/s`.
    Walled or closed containers (basket, storage box) drive like any prop.
  - The `driveBody` `load` option is the mass resting on the body. It goes into
    gravity compensation only. The acceleration term keeps the body's own mass,
    because scaling it by a rider heavier than the base multiplies the
    effective damping past the explicit-step limit.
  - Under an acceleration cap, the corrective speed is limited to
    √(1.6 · a · distance), so a capped drive brakes into its target instead of
    ringing. The cap applies to the whole carried assembly, so riders' inertia
    does not slow the plate.
- `src/interaction/containers.mjs`: `collectRiders(heldBodies, contacts)` walks
  the last step's contacts from each held body, up to 3 links and 24 bodies.
  It returns every touching body. Only bodies stacked on top (near-vertical
  contact, above, supported by the held body or by another carried body) count
  as load.
- `src/bedroom-physics.js`
  - `updateRiders()` at the start of each step calls `wakeUp()` on every rider.
    That also resets cannon's SLEEPY timer, so a rider on a still hand never
    sleeps. `settleSleep` skips riders.
  - The carrying hand ignores its prop's riders.
  - The hold drive gets `holdDriveOptions(profile, body + load)` and
    `load: carried`. A pile past the 4 kg one-hand budget is still heavy; a
    0.4 kg book stack drives exactly like one book.
  - The hand's commanded yield (`held.handYield`) is subtracted before the
    obstruction test in `physicalPoint`.
  - A grab wakes whatever rests on any prop, not only containers.

## Deliberate weight is unchanged

Game-qa scenarios, before and after (`qa-scenarios.json`):

| scenario | before | after |
|---|---|---|
| 03-heavy-object (chair, one hand) | drop at 1.99 s (overload), 9 strain events, sags 14.6 cm | drop at 1.99 s (overload), 9 strain events, sags 10.0 cm |
| 03-heavy-object (two hands) | held 3.6 s, lifted 0.4 m | same |
| qa-heavy-object (monitor) | one-hand drop at 1.986 s, two hands held 10 s | identical |
| qa-basket-carry (mouse) | pass; lift **overshot** to 1.16 m for a 0.9 m target | pass; rises exactly 0.9 m, item drift 0.26 cm |
| 02-plate-carry / qa-plate-carry | pass | pass (drift 1.3 → 1.26 cm) |
| qa-follow (mug, 1 and 2.5 m/s) | pass, 1.32 / 3.15 cm | identical |
| 04-throw | pass | pass |
| qa-throw | **fails** `heavyTravelsLess` | **fails** the same way |

`qa-throw` fails on the base build too. Its "heavy" prop is 1 kg, under the
4 kg one-hand budget, so it throws exactly like the light one. That is outside
this change.

The heavy chair now sags 10 cm instead of 14.6 cm before the 2 s overload drop,
because the hand's yield no longer drags its target down. The sag, strain events
and drop timing are still there.

## Tests

`tests/carry-stack.test.mjs` (7 tests). The two scene tests fail on the old code
(the bottom box rises 0.000 m; the basket needs 1.03 s to reach the hand):

- walled and closed containers drive like a plain prop; a plate keeps only the
  acceleration cap;
- a light stack drives like one book; a 6 kg pile and the chair stay heavy;
- the static load holds a 0.35 kg rider on a 0.35 kg base and a 0.42 kg rider
  on a 0.1 kg base without sag or instability;
- `collectRiders`: stacked load, side neighbours woken without load, hands
  excluded, limit;
- cannon level: a sleeping rider pins the base unless riders are woken;
- `createBedroomPhysics`: a box asleep on the held box is carried, never falls
  asleep on a still hand, and the bottom box holds its target within 1 cm;
- `createBedroomPhysics`: the loaded basket is within 1 cm of the hand by
  0.8 s, lags a 0.5 m/s hand by less than 2.5 cm, pulls the hand less than
  6 cm, and keeps its blocks.

`tests/interaction-qa-fixes.test.mjs` now uses the `load` option.
`npm test`: 822 pass, 0 fail, 1 skipped.
