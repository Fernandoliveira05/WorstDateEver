/**
 * Recover-to-seated: the floor-seated date's get-up after a knockdown.
 *
 * The authored GetUp_From_Back / GetUp_From_Front clips are standing get-ups.
 * Played under a date sitting cross-legged on a cushion 1.38 m from the
 * player, the front variant swept his head ~0.3 m from the player's eyes, the
 * back variant sank the hips 12 cm below the grass, and both ended in a
 * one-frame snap into the seat IK pose (VISUAL-QA §1, §8).
 *
 * Instead, the seated date sits back up from wherever the ragdoll left him:
 * the pose blends from the downed ragdoll pose to the live seated pose (base
 * idle + seat IK + whatever upper-body clip is current), so the target is
 * always the real cushion seat. The blend pivots on the hips: the actor's
 * orientation turns upright about the hips while the hips slide back onto the
 * cushion; the trunk and the crossed legs turn with it and the arms follow.
 * Lying on his back that reads as a sit-up; face down as a push back up; on a
 * side as a roll up. Every frame the result is clamped:
 *   - no tracked bone goes below its ground margin (y >= 0 with body radius);
 *   - the head stays at least `clearance` (0.6 m) from the player's head,
 *     pushing the body away from the player when needed;
 *   - per 1/60 s tick the root moves at most ~2 cm and no bone turns more than
 *     ~8° relative to the previous output, so nothing snaps.
 * The recovery ends once the output has converged on the live pose, so the
 * hand-back to animation is seamless.
 *
 * Frame protocol (venue.js):
 *   restore()        frame start, after npcPhysics.restoreAnimation(): puts
 *                    back last frame's animated target so the mixer/IK sample
 *                    from a clean pose;
 *   sampleTarget()   after the animation layers ran, before npcPhysics.commit:
 *                    records this frame's animated (seated) pose;
 *   apply(dt)        after npcPhysics.commit / hitReactions.update: writes the
 *                    blended pose. A physics rig that owns the body again (a
 *                    re-hit during the get-up) cancels the recovery.
 */

export const SEATED_RECOVERY = Object.freeze({
  rootDelay: 0, rootSeconds: 1.3,   // orientation turns upright over this
  hipsDelay: 0, hipsSeconds: 1.35,
  trunkDelay: .05, trunkSeconds: 1.3,
  armsDelay: .15, armsSeconds: 1.3,
  // The legs gather with the root turn, not after it: legs still in their
  // lying pose would swing through the grass as the body turns upright.
  legsDelay: 0, legsSeconds: 1.3,
  clearance: .6,           // min head-to-player-head distance, metres
  clearanceSoft: .12,      // inside clearance + this, ease the body away
  // The clearance is kept from the visible head, not the Head bone: Roxo's
  // head and afro fit a 0.36 m sphere centred midway between Head and
  // Head_end (measured on the skinned mesh in the park).
  headRadius: .36,
  maxRootStep: .02,        // metres per 1/60 s tick
  maxTurnDeg: 8,           // degrees per 1/60 s tick (root and each bone)
  riseGateSeconds: 2.5,    // after this the rise resumes even if the player leans in
  maxSeconds: 5,           // hard stop, even if the target keeps moving
  groundY: 0
});

/**
 * Order used when he lies toward the player (a forward fall: his head is
 * nearer the player than it is when seated). The hips slide back onto the
 * cushion first and the trunk only rises once they are under way, so he sits
 * up away from the player instead of rising into the player's face.
 */
export const TOWARD_PLAYER_ORDER = Object.freeze({
  hipsDelay: 0, hipsSeconds: 1.0,
  rootDelay: .4, rootSeconds: 1.2,
  trunkDelay: .45, trunkSeconds: 1.2,
  armsDelay: .45, armsSeconds: 1.2,
  legsDelay: .4, legsSeconds: 1.2
});

/** Ground margins (bone origin above the ground), by sanitized bone name. */
export const GROUND_MARGINS = Object.freeze({
  Hips: .08, Abdomen: .09, Torso: .09, Chest: .09, Neck: .08, Head: .09,
  UpperLegL: .06, UpperLegR: .06, LowerLegL: .05, LowerLegR: .05,
  FootL: .045, FootR: .045, ToeL: .035, ToeR: .035,
  UpperArmL: .05, UpperArmR: .05, LowerArmL: .04, LowerArmR: .04, WristL: .03, WristR: .03
});

export const smootherstep = x => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export function boneGroup(name) {
  if (/Leg|Foot|Toe/.test(name)) return 'legs';
  if (/Arm|Wrist|Shoulder|Thumb|Index|Middle|Pinky/.test(name)) return 'arms';
  return 'trunk';
}

/** Blend weights at `age` seconds: 0 = downed pose, 1 = live seated pose. */
export function recoveryWeights(age, c = SEATED_RECOVERY) {
  return {
    root: smootherstep((age - (c.rootDelay ?? 0)) / c.rootSeconds),
    hips: smootherstep((age - c.hipsDelay) / c.hipsSeconds),
    trunk: smootherstep((age - c.trunkDelay) / c.trunkSeconds),
    arms: smootherstep((age - c.armsDelay) / c.armsSeconds),
    legs: smootherstep((age - c.legsDelay) / c.legsSeconds)
  };
}

export function recoverySeconds(c = SEATED_RECOVERY) {
  return Math.max((c.rootDelay ?? 0) + c.rootSeconds, c.hipsDelay + c.hipsSeconds, c.trunkDelay + c.trunkSeconds,
    c.armsDelay + c.armsSeconds, c.legsDelay + c.legsSeconds);
}

export function createSeatedRecovery(THREE, {
  actor, bones = {}, playerHead = () => null, physicsOwned = () => false, config = {}
} = {}) {
  const base = { ...SEATED_RECOVERY, ...config };
  let c = base;
  let total = recoverySeconds(c);
  let order = 'default';
  const nameOf = new Map(Object.entries(bones).map(([name, bone]) => [bone, name]));
  const hips = bones.Hips;
  const head = bones.Head;
  const headEnd = bones.Headend ?? bones.HeadEnd ?? null;
  const headScratch = new THREE.Vector3();
  // Centre of the visible head and its radius (the bone alone if no Head_end).
  const headCentre = out => {
    head.getWorldPosition(out);
    if (headEnd) out.lerp(headEnd.getWorldPosition(headScratch), .5);
    return out;
  };
  const headRadius = () => headEnd ? c.headRadius : 0;
  let pending = false;        // start() called, start pose not captured yet
  let active = false;
  let age = 0;
  let riseAge = 0;            // advances only while the head is clear of the player
  let lastHeadDistance = Infinity;
  let clearanceFloor = 0;     // hard clearance in force: ratchets up to c.clearance
  const backOff = new THREE.Vector3();  // persistent push away from the player (parent space)
  let list = [];              // [{ bone, group, from, target, out }]
  const root = {
    fromPosition: new THREE.Vector3(), fromQuaternion: new THREE.Quaternion(),
    targetPosition: new THREE.Vector3(), targetQuaternion: new THREE.Quaternion(),
    outPosition: new THREE.Vector3(), outQuaternion: new THREE.Quaternion(),
    fromHips: new THREE.Vector3(), targetHips: new THREE.Vector3(), targetHead: new THREE.Vector3()
  };
  let sampled = false;
  let haveOutput = false;
  const stats = { starts: 0, frames: 0, lifted: 0, pushed: 0, maxLift: 0, maxPush: 0, minFraction: 1, finished: 0, cancelled: 0 };
  const wantQuaternion = new THREE.Quaternion(), wq = new THREE.Quaternion();
  const wantHips = new THREE.Vector3(), lastHipsGoal = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  const q = new THREE.Quaternion(), turn = new THREE.Quaternion();
  const clampBones = Object.keys(GROUND_MARGINS).map(name => [bones[name], name]).filter(([bone]) => bone);
  const floor = new Map();    // bone -> effective margin for this recovery

  function start(driven = null) {
    const set = new Set((driven?.length ? driven : Object.values(bones)).filter(Boolean));
    list = [...set].filter(bone => bone.isBone !== false && bone !== bones.Root).map(bone => ({
      bone, group: boneGroup(nameOf.get(bone) ?? bone.name),
      from: new THREE.Quaternion(), target: new THREE.Quaternion(), out: new THREE.Quaternion(),
      prev: new THREE.Quaternion(), prevWorld: new THREE.Quaternion()
    }));
    pending = true;
    active = true;
    sampled = false;
    haveOutput = false;
    age = 0;
    riseAge = 0;
    lastHeadDistance = Infinity;
    stats.starts++;
    return true;
  }

  function capture() {
    actor.updateWorldMatrix(true, true);
    root.fromPosition.copy(actor.position);
    root.fromQuaternion.copy(actor.quaternion);
    hips?.getWorldPosition(root.fromHips);
    for (const entry of list) entry.from.copy(entry.bone.quaternion);
    // Never demand more clearance than the downed pose already had: lifting
    // a bone that physics left at 6 cm up to an 8 cm margin would be a pop.
    floor.clear();
    for (const [bone, name] of clampBones)
      floor.set(bone, Math.min(GROUND_MARGINS[name], bone.getWorldPosition(a).y - base.groundY));
    // Pick the order from the downed pose: lying toward the player, slide
    // back first and rise after; otherwise sit up while sliding back.
    const player = playerHead();
    const flat = (from, to) => Math.hypot(from.x - to.x, from.z - to.z);
    const toward = Boolean(player && head) &&
      flat(head.getWorldPosition(a), player) < flat(root.targetHead, player) - .1;
    order = toward ? 'towardPlayer' : 'default';
    lastHeadDistance = player && head ? headCentre(a).distanceTo(player) - headRadius() : Infinity;
    // Like the ground margins: never pop him away from where physics left
    // him. The hard limit starts at the downed clearance and only grows.
    clearanceFloor = Math.min(c.clearance, lastHeadDistance);
    c = toward ? { ...base, ...TOWARD_PLAYER_ORDER } : base;
    total = recoverySeconds(c);
    backOff.set(0, 0, 0);
    // The downed pose is the first "previous output": the very first blended
    // frame is rate limited against it like every later one.
    root.outPosition.copy(root.fromPosition);
    root.outQuaternion.copy(root.fromQuaternion);
    for (const entry of list) { entry.prev.copy(entry.from); entry.bone.getWorldQuaternion(entry.prevWorld); }
    lastHipsGoal.copy(root.fromHips);
    haveOutput = true;
    pending = false;
  }

  function cancel() {
    if (!active) return false;
    active = pending = sampled = haveOutput = false;
    stats.cancelled++;
    return true;
  }

  function restore() {
    if (!active || pending || !sampled) return;
    actor.position.copy(root.targetPosition);
    actor.quaternion.copy(root.targetQuaternion);
    for (const entry of list) entry.bone.quaternion.copy(entry.target);
  }

  function sampleTarget() {
    if (!active) return;
    if (physicsOwned()) { sampled = false; return; }
    actor.updateWorldMatrix(true, true);
    root.targetPosition.copy(actor.position);
    root.targetQuaternion.copy(actor.quaternion);
    hips?.getWorldPosition(root.targetHips);
    head?.getWorldPosition(root.targetHead);
    for (const entry of list) entry.target.copy(entry.bone.quaternion);
    sampled = true;
  }

  const parentToLocal = vector => actor.parent ? actor.parent.worldToLocal(vector) : vector;

  function limitTurn(out, previous, maxRad) {
    if (out.angleTo(previous) <= maxRad) return;
    turn.copy(out);
    out.copy(previous).rotateTowards(turn, maxRad);
  }

  function apply(dt = 1 / 60) {
    if (!active) return false;
    // The rig that held the knockdown is detached by the next physics commit
    // after start(); until then the body is still the ragdoll's. A rig that
    // owns the body once the recovery is running is a re-hit: stand down.
    if (physicsOwned()) {
      if (!pending) cancel();
      return false;
    }
    if (!sampled) return false;
    if (pending) capture();
    age += dt;
    // The hips slide back on their own clock. The sit-up (orientation, trunk,
    // arms, legs) only advances while the head is clear of the player's soft
    // zone, so a body lying at the player's feet slides away before it rises.
    const gate = Math.max(smootherstep((lastHeadDistance - c.clearance - c.clearanceSoft) / .1),
      smootherstep((age - c.riseGateSeconds) / .5));
    riseAge += dt * gate;
    stats.frames++;
    const w = recoveryWeights(riseAge, c);
    w.hips = recoveryWeights(age, c).hips;
    const ticks = Math.max(.25, dt * 60);
    const maxTurn = c.maxTurnDeg * Math.PI / 180 * ticks;

    // 1. The wanted orientation (root about the hips, then the local pose),
    //    turn-limited against the previous output.
    q.slerpQuaternions(root.fromQuaternion, root.targetQuaternion, w.root);
    if (haveOutput) limitTurn(q, root.outQuaternion, maxTurn);
    wantQuaternion.copy(q);
    for (const entry of list) {
      entry.out.slerpQuaternions(entry.from, entry.target, w[entry.group]);
      if (haveOutput) limitTurn(entry.out, entry.prev, maxTurn);
    }
    wantHips.lerpVectors(root.fromHips, root.targetHips, w.hips);
    const player = playerHead();
    const maxStep = c.maxRootStep * ticks;

    // 2-5. Pose the body a fraction s of the way from the previous output to
    //    the wanted pose, then apply the hard limits (ground, clearance).
    //    Returns the root displacement against the previous output.
    const place = (s, commit) => {
      actor.quaternion.slerpQuaternions(root.outQuaternion, wantQuaternion, s);
      for (const entry of list) entry.bone.quaternion.slerpQuaternions(entry.prev, entry.out, s);
      // The hips follow their own path (downed spot -> cushion) instead of
      // the body swinging about the actor origin; plus the standing back-off.
      actor.position.copy(root.targetPosition);
      actor.updateWorldMatrix(true, true);
      hips?.getWorldPosition(a);
      b.copy(lastHipsGoal).lerp(wantHips, s);
      if (hips) actor.position.add(parentToLocal(b.clone()).sub(parentToLocal(a.clone())));
      actor.position.add(backOff);
      actor.updateWorldMatrix(true, true);
      // Soft rate limit before the hard limits.
      d.copy(actor.position).sub(root.outPosition);
      if (d.length() > maxStep) {
        actor.position.copy(root.outPosition).addScaledVector(d.normalize(), maxStep);
        actor.updateWorldMatrix(true, true);
      }
      // Ground: lift the whole body until every tracked bone clears its margin.
      let lift = 0;
      for (const [bone] of clampBones) {
        const y = bone.getWorldPosition(a).y - c.groundY;
        lift = Math.max(lift, (floor.get(bone) ?? 0) - y);
      }
      if (lift > 1e-5) {
        a.set(0, 0, 0); b.set(0, lift, 0);
        actor.position.add(parentToLocal(b.clone()).sub(parentToLocal(a.clone())));
        actor.updateWorldMatrix(true, true);
        if (commit) { stats.lifted++; stats.maxLift = Math.max(stats.maxLift, lift); }
      }
      // Player clearance (hard): keep his head sphere out of the player's face.
      if (head && player) {
        const radius = clearanceFloor + .002 + headRadius();
        headCentre(a);
        if (a.distanceTo(player) < radius) {
          d.copy(a).sub(player).setY(0);
          if (d.lengthSq() < 1e-8) d.set(0, 0, -1).applyQuaternion(root.targetQuaternion);
          d.normalize();
          const dy = a.y - player.y;
          const horizontal = Math.hypot(a.x - player.x, a.z - player.z);
          const need = Math.sqrt(Math.max(0, radius * radius - dy * dy)) - horizontal;
          if (need > 0) {
            const before = actor.position.clone();
            a.set(0, 0, 0); b.copy(d).multiplyScalar(need);
            actor.position.add(parentToLocal(b.clone()).sub(parentToLocal(a.clone())));
            actor.updateWorldMatrix(true, true);
            if (commit) { backOff.add(actor.position.clone().sub(before)); stats.pushed++; }
          }
        }
      }
      if (!haveOutput) return 0;
      // How far over budget this pose is: root travel, and the world-space
      // turn of every bone (root and chain turns add up along the limb).
      let over = actor.position.distanceTo(root.outPosition) / maxStep;
      for (const entry of list) {
        entry.bone.getWorldQuaternion(wq);
        over = Math.max(over, wq.angleTo(entry.prevWorld) / maxTurn);
      }
      return over;
    };
    // The previous output already met every hard limit, so some fraction of
    // the step always fits the root rate limit: take the largest that does.
    // A body that would need to jump (a lift or a push) simply rises slower.
    let s = 1;
    if (place(1, false) > 1 + 1e-6) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        if (place(mid, false) > 1 + 1e-6) hi = mid; else lo = mid;
      }
      s = lo;
    }
    place(s, true);
    lastHipsGoal.lerp(wantHips, s);
    for (const entry of list) entry.out.copy(entry.bone.quaternion);
    stats.minFraction = Math.min(stats.minFraction, s);

    // Soft zone: grow the standing back-off a little each tick (applied from
    // the next frame, through the rate limit); with room again, let it relax
    // so he settles back onto the cushion.
    if (head && player) {
      headCentre(a);
      const surface = a.distanceTo(player) - headRadius();
      const zone = c.clearance + c.clearanceSoft;
      if (surface < zone) {
        d.copy(a).sub(player).setY(0);
        if (d.lengthSq() < 1e-8) d.set(0, 0, -1).applyQuaternion(root.targetQuaternion);
        const grow = Math.min(maxStep * .5, (zone - surface) * .25);
        a.set(0, 0, 0); b.copy(d.normalize()).multiplyScalar(grow);
        backOff.add(parentToLocal(b.clone()).sub(parentToLocal(a.clone())));
        stats.pushed++;
      } else if (surface > zone + .03 && backOff.lengthSq() > 0) {
        const relax = Math.min(backOff.length(), maxStep * .25);
        backOff.addScaledVector(backOff.clone().normalize(), -relax);
      }
      stats.maxPush = Math.max(stats.maxPush, backOff.length());
    }

    if (head && player) {
      lastHeadDistance = headCentre(a).distanceTo(player) - headRadius();
      clearanceFloor = Math.min(c.clearance, Math.max(clearanceFloor, lastHeadDistance));
    }
    root.outPosition.copy(actor.position);
    root.outQuaternion.copy(actor.quaternion);
    for (const entry of list) { entry.prev.copy(entry.bone.quaternion); entry.bone.getWorldQuaternion(entry.prevWorld); }
    haveOutput = true;

    // 6. Done once the blend is complete and the output sits on the live pose.
    if (riseAge >= total && age >= total) {
      const converged = actor.position.distanceTo(root.targetPosition) < .003 &&
        actor.quaternion.angleTo(root.targetQuaternion) < .02 &&
        list.every(entry => entry.bone.quaternion.angleTo(entry.target) < .02);
      if (converged || age >= c.maxSeconds) {
        active = pending = sampled = haveOutput = false;
        stats.finished++;
      }
    }
    return true;
  }

  return {
    start, cancel, restore, sampleTarget, apply,
    get active() { return active; },
    get age() { return age; },
    get duration() { return total; },
    get order() { return order; },
    stats
  };
}
