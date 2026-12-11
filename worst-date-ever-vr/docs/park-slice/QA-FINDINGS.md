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

Fix: see "Fixes" below.

## Fixes

(filled in as each fix lands)

## Evidence reviewed

(filled in as images are opened)

## Needs a headset or a mic

(filled in at the end)
