# Park picnic slice — QA findings (run 2)

Branch `t3/fix-ragdoll-knockdown`, based on `feat/opening-cinematic` @ `a51c927`.
Written as the review goes, so a crash does not lose the analysis.

Severity: **S1** a player sees it every session / breaks a promised behaviour ·
**S2** visible in a common path · **S3** polish / evidence quality.

## Defect list (ordered by what a player notices)

### D1 · S1 · A knockdown never stays down, never gets up, and leaves the date sitting low

Reported by QA run 1 (killed by OOM right after finding it). Confirmed by reading
the code and reproducing it in Node with the real `npc-physical` + `npc-ragdoll` +
`hit-reactions`, wired exactly as `venue.js` wires them (floor-seated skeleton,
seat IK every frame, head hit at severity .8):

```
0.52 machine ragdoll | rig ragdoll  (diagnostic)   hipsY .153
8.52 machine ragdoll | rig recovery (diagnostic)   hipsY .096
10.93 machine animated | rig seated (diagnostic)   hipsY .136   ← never released
```

Root causes (three, not one):

1. **The body never reports `downed`.** `npc-ragdoll.mjs` only sets `downed` in
   `settleDowned()`, reached when the pelvis is ≥ .55 m from its target or the
   recovery times out. A date hit while sitting on the floor keeps the pelvis near
   the seat, so at the deadline the rig runs its own `recovery → seated` instead.
   `hit-reactions.update()` therefore never enters `downed`, `getUpAt` is never set
   and no `GetUp_From_Back/Front` clip ever plays (the brief's reading is right).
2. **The rig is never handed back to animation.** `venue.js` wires
   `onRagdoll → npcPhysics.setState(date, 'ragdoll')`, and `setState()` goes through
   `diagnosticRig()`, which sets `rig.diagnostic = true`. `commit()` skips the
   hand-back for diagnostic rigs, so after the self-recovery the rig stays alive in
   `seated` forever: the pose is the muscle-tracked physics pose, and the seat
   anchor is re-attached "where the body actually recovered", i.e. where the pelvis
   sagged. That is the 12–14 cm drop QA run 1 measured (1.9 cm on the synthetic
   skeleton). The ActionController does not yield to `seated`, so clips are
   requested but `syncSkeleton()` overwrites them after the mixer every frame.
3. **Nobody owns the deadline.** The rig had its own 3 s knockdown deadline plus a
   4 s `downedUntil` self-release; the machine had its own 4 s `getUpAt`. Two clocks,
   and a re-hit while down (`applyPhysicalImpact` clears `downed`) could make the
   rig self-recover under a machine that still thinks the date is down.

Fix: see "Fixes" below. **Status: fixed in `71ec73d`, verified live.**

## Fixes

### F1 (D1) — a ragdoll-class hit is a held knockdown the reaction machine owns — `71ec73d`

- `npc-ragdoll.mjs` `knockDown()`: enter `ragdoll` (deadline set once, on entering),
  then settle into `downed` wherever the body lies — at rest, or at the latest
  `knockdownSeconds` after the last thing that woke it, so a re-hit still moves the
  body before it settles. A held rig never self-recovers and ignores the
  `downedUntil` self-release; `releaseKnockdown()` ends it. Leaving `ragdoll` clears
  the hold.
- `npc-physical.mjs` `knockDown()/releaseKnockdown()`: a normal (non-diagnostic)
  rig, so the release goes through the usual 0.4 s pose blend back to animation.
- `hit-reactions.mjs`: a rig that falls on its own (a hard torso shove the table
  does not call a ragdoll) is adopted as a knockdown the same frame; `onRelease`
  is called exactly once, as the get-up starts and before `onGetUp`.
- `venue.js` (2 lines): `onRagdoll → npcPhysics.knockDown(date)`,
  `onRelease → npcPhysics.releaseKnockdown(date)`.

Why the seat comes back exactly: once released, the rig is disposed and the
venue's base layer rebuilds the pose from scratch every frame (root at floor
height, clip sample, floor-sit IK). Nothing physical survives the blend, so there
is no sag to carry over. During the get-up clip the floor-sit IK keeps the hips
on the seat, so `GetUp_From_Back` reads as "sit back up" for the seated date.

Tests: `tests/park-knockdown.test.mjs` (physics + machine wired as `venue.js`
wires them, floor-seated rig): the body is held `ragdoll+downed` for the whole
hold, never passes through `recovery`/`seated`, the release happens at the
get-up, the get-up starts exactly `getUpDelay` after `downed`, a re-hit moves the
body but not the deadline, and the hips end within 1 mm of the seat they started
from. Both tests fail on the old wiring (`setState`). Plus two machine tests
(release order; adoption of a self-fallen rig).

Live proof, the real chain in the real park (`tools/hit-qa/knockdown-live.mjs`,
evidence `docs/evidence/park-slice/knockdown-live/`, log `knockdown-live.json`).
A tracked-hand proxy is swept through the head; every frame is a real `date.tick`:

| t (s) | event | machine | rig | hips Y |
|---|---|---|---|---|
| 20.07 | hand slap lands | animated | active | .235 |
| 20.08 | ImpactEvent → ragdoll | ragdoll | ragdoll+held | .232 |
| 22.92 | body at rest | downed (getUpAt 26.92) | ragdoll+downed+held | .102 |
| 23.48 | re-hit on the chest | downed (getUpAt **26.92**) | ragdoll+held (woken) | .100 |
| 24.22 | settles again | downed | ragdoll+downed+held | .105 |
| 26.93 | deadline | getUp → release | — (blend) | .105 |
| 26.95–29.3 | `GetUp_From_Back` | getUp | — | → .235 |
| 29.33 | done | animated | — | **.235** (= pre-hit) |

Frames opened: `baseline` (seated), `downed` (lying back on the blanket, legs
still crossed up), `getup-start` (blend out of the lying pose), `getup-mid`
(upright, arms pushing), `getup-end` (same seat as baseline). They read correctly.
Remaining for a headset: the feel of the 0.4 s blend from the ragdoll pose and of
the ~6.8 s spent down (≈2.8 s settle + the 4 s fixed hold).

## Evidence reviewed

(filled in as images are opened)

## Needs a headset or a mic

(filled in at the end)
