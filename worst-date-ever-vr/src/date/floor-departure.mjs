/**
 * The floor-seated park date's departure, from the cushion to the exit walk,
 * on Roxo's authored clips (departure-timeline.mjs has the timings):
 *
 *   standUp  Stand_Up_From_Floor, in place (root motion on the actor), at full
 *            weight from the first frame: its frame 0 is the seat-IK pose, so
 *            the seat IK is dropped in the same frame with nothing in between.
 *            While each foot is in the air, it is moved further forward
 *            (two-bone leg IK, STAND_UP_SHIFT) so it lands clear of the
 *            cushion; the hips follow over the same distance while they rise.
 *            Cut at STAND_UP_CUT_S, upright over the feet.
 *   turn     (disgust exits) Stand_Disgust_Leave, in place: the 120 degree
 *            stepping turn moves onto the actor yaw. Its first step goes back
 *            toward the cushion, so it gets the same treatment (TURN_SHIFT).
 *   walk     the venue's exit walk takes over (updateActor) from the actor
 *            transform this module leaves, with the in-place clip still active
 *            so updateActor cross-fades it into Walk. Both are authored over
 *            the actor origin facing +Z, so the root does not pop.
 *
 * Game state stays in the director; this only draws the timeline it is given.
 */
import { extractRootMotion } from './root-motion.mjs';
import { kneePoint } from './seat-ik.js';
import {
  STAND_UP_CLIP, LEAVE_TURN_CLIP, STAND_UP_CUT_S, STAND_UP_BLEND_S, STAND_UP_SHIFT, TURN_SHIFT,
  smooth01, windowRamp
} from './departure-timeline.mjs';

const shortName = clip => clip.name.split('|').at(-1);

/**
 * Forward shift (m, along the seat's forward) of the body and each foot's IK
 * offset at clip time `t` of a shift `schedule` (departure-timeline.mjs).
 */
export function shiftAt(schedule, t) {
  const hips = schedule.distance * windowRamp(schedule.hips, t);
  // How far each foot is through its own step (0 planted before, 1 after).
  const step = { L: windowRamp(schedule.feet.L, t), R: windowRamp(schedule.feet.R, t) };
  return {
    hips, step,
    // Foot IK offset: where the foot should be minus where the body put it.
    L: schedule.distance * step.L - hips,
    R: schedule.distance * step.R - hips
  };
}

export function createFloorDeparture(THREE, { mixer, animations = [], bones = {}, actor }) {
  const find = name => animations.find(clip => shortName(clip) === name);
  const standSource = find(STAND_UP_CLIP);
  if (!standSource || !mixer || !actor) return null;
  const standUp = extractRootMotion(THREE, standSource);
  const turnSource = find(LEAVE_TURN_CLIP);
  const turn = turnSource ? extractRootMotion(THREE, turnSource) : null;
  if (!standUp) return null;
  const actions = {
    standUp: mixer.clipAction(standUp.clip),
    turn: turn ? mixer.clipAction(turn.clip) : null
  };
  for (const action of Object.values(actions)) {
    if (!action) continue;
    action.setEffectiveTimeScale(0);
    action.setEffectiveWeight(0);
    action.enabled = false;
  }
  const legs = ['L', 'R'].map(side => ({ side, thigh: bones['UpperLeg' + side],
    shin: bones['LowerLeg' + side], foot: bones['Foot' + side] }))
    .filter(leg => leg.thigh && leg.shin && leg.foot);

  const v = () => new THREE.Vector3();
  const scratch = { hip: v(), knee: v(), ankle: v(), goal: v(), pole: v(), a: v(), b: v(), forward: v(),
    q: new THREE.Quaternion(), r: new THREE.Quaternion(), foot: new THREE.Quaternion() };
  const sample = { x: 0, z: 0, yaw: 0 };
  let seat = null;
  let stage = 'none';
  let shift = { hips: 0, L: 0, R: 0, step: { L: 1, R: 1 } };
  // Where each foot stood at the end of the stand-up (world): the turn holds
  // it there until that foot's own first step, so the cross-fade between the
  // two clips' stances does not skate a planted foot.
  const pins = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  let pinned = false;
  let last = null;

  function show(action, time, weight) {
    if (!action) return;
    if (weight <= 0) {
      action.setEffectiveWeight(0);
      action.enabled = false;
      return;
    }
    if (!action.isRunning()) action.play();
    action.enabled = true;
    action.setEffectiveTimeScale(0);
    action.time = time;
    action.setEffectiveWeight(weight);
  }

  /** Actor-frame offset (x, z) + yaw relative to the seat -> world placement. */
  function place(x, z, yaw, out) {
    const c = Math.cos(seat.yaw), s = Math.sin(seat.yaw);
    out.x = seat.x + x * c + z * s;
    out.z = seat.z - x * s + z * c;
    out.yaw = seat.yaw + yaw;
    return out;
  }

  const world = { x: 0, z: 0, yaw: 0 };
  /**
   * Draw `stage` at `time` (seconds into that stage). Call before the mixer
   * samples; returns the actor's world placement { x, z, yaw }.
   *   base: the venue's base action (Idle/Walk) to silence at the start.
   */
  function update(nextStage, time, { base = null } = {}) {
    if (!seat) throw new Error('floor departure: start() first');
    if (base && !Object.values(actions).includes(base)) {
      // Seated Idle + seat IK -> stand-up frame 0: the same pose, no fade.
      base.stop();
    }
    stage = nextStage;
    if (stage === 'standUp') {
      const t = Math.min(time, STAND_UP_CUT_S);
      show(actions.standUp, t, 1);
      show(actions.turn, 0, 0);
      shift = shiftAt(STAND_UP_SHIFT, t);
      standUp.sample(t, sample);
      last = actions.standUp;
      return place(sample.x, sample.z + shift.hips, sample.yaw, world);
    }
    standUp.sample(STAND_UP_CUT_S, sample);
    const baseX = sample.x, baseZ = sample.z + STAND_UP_SHIFT.distance;
    if (stage === 'turn' && actions.turn) {
      const blend = smooth01(time / STAND_UP_BLEND_S);
      const t = Math.min(time, turn.duration - 1e-4);
      show(actions.standUp, STAND_UP_CUT_S, 1 - blend);
      show(actions.turn, t, blend);
      shift = shiftAt(TURN_SHIFT, t);
      turn.sample(t, sample);
      last = actions.turn;
      // The turn's travel is in the frame of the standing body (seat yaw).
      return place(baseX + sample.x, baseZ + sample.z + shift.hips, sample.yaw, world);
    }
    shift = { hips: 0, L: 0, R: 0, step: { L: 1, R: 1 } };
    // 'walk' (or a missing turn clip): the final placement of the departure.
    if (last === actions.turn && turn) {
      turn.sample(turn.duration, sample);
      return place(baseX + sample.x, baseZ + sample.z + TURN_SHIFT.distance, sample.yaw, world);
    }
    return place(baseX, baseZ, 0, world);
  }

  // Rotate `bone` so the direction to `endpoint` points at `goal` (world).
  function aim(bone, endpoint, goal) {
    const { a, b, q, r } = scratch;
    const origin = bone.getWorldPosition(a);
    const from = endpoint.getWorldPosition(b).sub(origin).normalize();
    const to = goal.clone().sub(origin).normalize();
    q.setFromUnitVectors(from, to);
    bone.getWorldQuaternion(r).premultiply(q);
    setWorldRotation(bone, r);
  }
  function setWorldRotation(bone, world) {
    const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parent.invert().multiply(world));
    bone.updateWorldMatrix(false, true);
  }

  /**
   * After the mixer sampled: move each foot by its shift (two-bone IK, the
   * foot keeps its authored world orientation and height); in the turn, a
   * foot is held where the stand-up left it until it takes its first step.
   */
  function afterSample() {
    if (!['standUp', 'turn'].includes(stage) || !legs.length) return;
    actor.updateWorldMatrix(true, true);
    const { hip, knee, ankle, goal, pole, forward, foot } = scratch;
    // The seat's forward: the direction the body shifts in (not the actor's
    // facing, which turns during the leave turn).
    forward.set(Math.sin(seat.yaw), 0, Math.cos(seat.yaw));
    const turning = stage === 'turn' && pinned;
    for (const leg of legs) {
      const offset = shift[leg.side];
      leg.foot.getWorldPosition(ankle);
      goal.copy(ankle).addScaledVector(forward, offset);
      if (turning) goal.lerp(pins[leg.side], 1 - shift.step[leg.side]);
      if (goal.distanceToSquared(ankle) < 1e-8) {
        if (stage === 'standUp') { pins[leg.side].copy(ankle); pinned = true; }
        continue;
      }
      leg.thigh.getWorldPosition(hip);
      leg.shin.getWorldPosition(knee);
      const upper = hip.distanceTo(knee), lower = knee.distanceTo(ankle);
      pole.copy(knee).sub(hip);
      const bent = kneePoint(THREE, hip, goal, upper, lower, pole.normalize());
      leg.foot.getWorldQuaternion(foot);
      aim(leg.thigh, leg.shin, bent);
      aim(leg.shin, leg.foot, goal);
      setWorldRotation(leg.foot, foot);
      if (stage === 'standUp') {
        leg.foot.getWorldPosition(pins[leg.side]);
        pinned = true;
      }
    }
  }

  return {
    actions,
    hasTurn: Boolean(actions.turn),
    standUp, turn,
    /** Seat placement { x, z, yaw } the departure starts from. */
    start(at) {
      seat = { x: at.x, z: at.z, yaw: at.yaw };
      stage = 'none';
      last = null;
      pinned = false;
    },
    get started() { return Boolean(seat); },
    get stage() { return stage; },
    update,
    afterSample,
    /** The action the walk cross-fades from (updateActor's `active`). */
    handoffAction: () => last,
    reset() {
      seat = null;
      stage = 'none';
      last = null;
      for (const action of Object.values(actions)) if (action) show(action, 0, 0);
    }
  };
}
