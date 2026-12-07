import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
  createRagdollRig, jointTwistDeviation, RAGDOLL_LIMITS
} from '../src/date/npc-ragdoll.mjs';

const STEP = 1 / 90;

function makeSkeleton(activity = 'seated', bent = false) {
  const actor = new THREE.Group();
  const bone = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent?.add(b);
    return b;
  };
  const hips = bone('Hips', actor, 0, .95, 0);
  const chest = bone('Chest', hips, 0, .28, 0);
  const neck = bone('Neck', chest, 0, .22, 0);
  const head = bone('Head', neck, 0, .13, 0);
  bone('Head_end', head, 0, .15, 0);
  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    const shoulder = bone('Shoulder.' + side, chest, sign * .13, .17, 0);
    const upper = bone('UpperArm.' + side, shoulder, sign * .07, 0, 0);
    const lower = bone('LowerArm.' + side, upper, 0, -.26, 0);
    const wrist = bone('Wrist.' + side, lower, 0, -.24, 0);
    bone('Middle2.' + side, wrist, 0, -.07, 0);
    const thigh = bone('UpperLeg.' + side, hips, sign * .09, -.06, 0);
    const shin = bone('LowerLeg.' + side, thigh, 0, -.40, 0);
    const foot = bone('Foot.' + side, shin, 0, -.38, 0);
    bone('Foot.' + side + '_end', foot, 0, .02, .10);
  }
  if (bent) {
    // Non-identity bind pose: production skeletons never have all-identity
    // bone rotations, and a rotation-based hinge limit must handle that.
    const rotate = (name, axis, angle) => {
      let node = null;
      actor.traverse(object => { if (object.name === name) node = object; });
      node?.rotateOnAxis(new THREE.Vector3(...axis), angle);
    };
    rotate('UpperLeg.L', [1, 0, 0], .85); rotate('UpperLeg.R', [1, 0, 0], .85);
    rotate('LowerLeg.L', [1, 0, 0], -1.25); rotate('LowerLeg.R', [1, 0, 0], -1.25);
    rotate('UpperArm.L', [0, 1, 0], -.35); rotate('UpperArm.R', [0, 1, 0], .35);
    rotate('LowerArm.L', [1, 0, 0], -.6); rotate('LowerArm.R', [1, 0, 0], -.6);
  }
  actor.updateMatrixWorld(true);
  actor.userData.activity = activity;
  const bones = {};
  actor.traverse(object => {
    if (object.isBone) bones[object.name.replaceAll(/[^a-zA-Z0-9]/g, '')] = object;
  });
  const bind = [];
  actor.traverse(object => {
    if (object.isBone) bind.push([object, object.quaternion.clone(), object.position.clone()]);
  });
  return { actor, bones, bind };
}

function makeRig({ activity = 'seated', iterations = 16, bent = false } = {}) {
  const skeleton = makeSkeleton(activity, bent);
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.allowSleep = true;
  world.solver.iterations = iterations;
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(ground);
  const rig = createRagdollRig(THREE, {
    character: skeleton, world, profile: { name: 'Solver' }, rigIndex: 0
  });
  return { ...skeleton, world, rig };
}

function reset(skeleton) {
  for (const [bone, quaternion, position] of skeleton.bind) {
    bone.quaternion.copy(quaternion);
    bone.position.copy(position);
  }
  skeleton.actor.quaternion.identity();
  skeleton.actor.position.set(0, 0, 0);
  skeleton.actor.updateMatrixWorld(true);
}

function step(state, frames = 1, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) {
    reset(state);
    state.rig.prepare(dt);
    state.world.step(STEP, dt, 5);
    state.rig.commit(dt);
  }
}

function worstJointGap(rig) {
  let worst = 0;
  for (const joint of rig.constraints) {
    const a = joint.parent.body.pointToWorldFrame(joint.constraint.pivotA);
    const b = joint.child.body.pointToWorldFrame(joint.constraint.pivotB);
    worst = Math.max(worst, a.distanceTo(b));
  }
  return worst;
}

function bodyAngularPeak(rig) {
  let peak = 0;
  for (const entry of rig.entries) {
    peak = Math.max(peak, entry.body.angularVelocity.length());
  }
  return peak;
}

test('hinge deviation has no ±π branch cut at a straight joint', () => {
  const axis = new CANNON.Vec3(1, 0, 0);
  const identity = new CANNON.Quaternion();
  const deviation = angle => {
    const current = new CANNON.Quaternion().setFromAxisAngle(axis, angle);
    return jointTwistDeviation(identity, identity, identity, current, axis);
  };
  assert.ok(Math.abs(deviation(0)) < 1e-9);
  assert.ok(Math.abs(deviation(1e-3) - 1e-3) < 1e-6);
  assert.ok(Math.abs(deviation(.3) - .3) < 1e-6);
  assert.ok(Math.abs(deviation(-.3) + .3) < 1e-6);
  // A straight joint is the singular point of the old atan2 formula. Tiny
  // noise must still read as tiny, not as a full 2π correction.
  assert.ok(Math.abs(deviation(-1e-4) + 1e-4) < 1e-6);
  // Crossing the branch cut must stay continuous rather than jumping by 2π.
  assert.ok(Math.abs(deviation(Math.PI - .01) - (Math.PI - .01)) < 1e-3);
  assert.ok(Math.abs(deviation(-Math.PI + .01) + (Math.PI - .01)) < 1e-3);
  // Rotating parent and child together is not a joint deviation.
  const shared = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), 1.1);
  assert.ok(Math.abs(jointTwistDeviation(shared, shared, shared, shared, axis)) < 1e-9);
});

test('hinge deviation is measured from a non-identity reference joint', () => {
  const axis = new CANNON.Vec3(1, 0, 0);
  const parent = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), .7);
  const rest = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 0, 1), 1.3);
  const delta = new CANNON.Quaternion().setFromAxisAngle(axis, .2);
  const referenceChild = parent.mult(rest);
  const currentChild = parent.mult(delta.mult(rest));
  const measured = jointTwistDeviation(parent, referenceChild, parent, currentChild, axis);
  assert.ok(Math.abs(measured - .2) < 1e-6,
    `expected .2 rad from a bent reference, measured ${measured.toFixed(4)}`);
  const back = jointTwistDeviation(parent, referenceChild, parent,
    parent.mult(delta.conjugate().mult(rest)), axis);
  assert.ok(Math.abs(back + .2) < 1e-6, `expected -.2 rad, measured ${back.toFixed(4)}`);
});

test('muscle PD gains are inside the explicit-integration stability envelope', () => {
  const state = makeRig();
  for (const entry of state.rig.entries) {
    const dampingFactor = entry.dampingGain * STEP / entry.inertia;
    const springFactor = entry.torqueGain * STEP * STEP / entry.inertia;
    assert.ok(dampingFactor < 2, `${entry.key} damping ${dampingFactor.toFixed(2)} > 2`);
    assert.ok(springFactor < 2, `${entry.key} spring ${springFactor.toFixed(2)} > 2`);
  }
});

test('active/seated pose is quiescent: no oscillation, no joint stretch', () => {
  const state = makeRig();
  step(state, 120);
  let peakAngular = 0;
  let peakLinear = 0;
  let worstGap = 0;
  for (let i = 0; i < 300; i++) {
    step(state, 1);
    peakAngular = Math.max(peakAngular, bodyAngularPeak(state.rig));
    for (const entry of state.rig.entries) {
      peakLinear = Math.max(peakLinear, entry.body.velocity.length());
    }
    worstGap = Math.max(worstGap, worstJointGap(state.rig));
  }
  assert.equal(state.rig.state, 'active');
  assert.ok(peakAngular < 2, `peak angular velocity ${peakAngular.toFixed(2)} rad/s`);
  assert.ok(peakLinear < .15, `peak linear velocity ${peakLinear.toFixed(3)} m/s`);
  assert.ok(worstGap < .02, `joint gap ${worstGap.toFixed(3)} m`);
});

test('creating a rig raises the shared solver to the documented floor', () => {
  const state = makeRig({ iterations: 4 });
  assert.equal(state.world.solver.iterations, 16);
});

test('bent reference pose with rotated bones stays quiescent', () => {
  const state = makeRig({ bent: true });
  step(state, 150);
  let peakAngular = 0;
  let peakLinear = 0;
  let worstGap = 0;
  for (let i = 0; i < 240; i++) {
    step(state, 1);
    peakAngular = Math.max(peakAngular, bodyAngularPeak(state.rig));
    for (const entry of state.rig.entries) {
      peakLinear = Math.max(peakLinear, entry.body.velocity.length());
    }
    worstGap = Math.max(worstGap, worstJointGap(state.rig));
  }
  assert.equal(state.rig.state, 'active');
  assert.ok(peakAngular < 3, `peak angular velocity ${peakAngular.toFixed(2)} rad/s`);
  assert.ok(peakLinear < .25, `peak linear velocity ${peakLinear.toFixed(3)} m/s`);
  assert.ok(worstGap < .02, `bent-pose joint gap ${worstGap.toFixed(3)} m`);
});

test('solver iterations tighten joint pivots', () => {
  const run = iterations => {
    const state = makeRig();
    state.world.solver.iterations = iterations;
    step(state, 180);
    return worstJointGap(state.rig);
  };
  const loose = run(6);
  const tight = run(32);
  assert.ok(tight < loose, `32 iterations ${tight.toFixed(4)} should beat 6 ${loose.toFixed(4)}`);
  assert.ok(tight < .01);
});

test('ragdoll fall does not tunnel through the floor or lose joint pivots', () => {
  const state = makeRig({ activity: 'idle' });
  state.rig.setMusclesEnabled(false);
  let lowest = Infinity;
  let lowestKey = null;
  let worstGap = 0;
  for (let i = 0; i < 420; i++) {
    step(state, 1);
    for (const entry of state.rig.entries) {
      entry.body.updateAABB();
      if (entry.body.aabb.lowerBound.y < lowest) {
        lowest = entry.body.aabb.lowerBound.y;
        lowestKey = entry.key;
      }
      for (const value of [entry.body.position.x, entry.body.position.y, entry.body.position.z,
        entry.body.quaternion.x, entry.body.quaternion.w]) {
        assert.ok(Number.isFinite(value), entry.key + ' left the simulation');
      }
    }
    worstGap = Math.max(worstGap, worstJointGap(state.rig));
  }
  assert.equal(state.rig.state, 'ragdoll');
  assert.ok(lowest > -.04, `${lowestKey} clipped ${(-lowest).toFixed(3)} m through the floor`);
  assert.ok(worstGap < .05, `ragdoll joint gap ${worstGap.toFixed(3)} m`);
});

test('settled ragdoll keeps non-adjacent bodies separated', () => {
  const state = makeRig({ activity: 'idle' });
  state.rig.setMusclesEnabled(false);
  step(state, 420);
  // Conservative core radii: a limb centre inside another part's core means
  // the primitive colliders have merged, not merely touched at a socket.
  const R = { pelvis: .08, chest: .10, neck: .04, head: .08, handL: .035, handR: .035,
    footL: .045, footR: .045, upperArmL: .035, upperArmR: .035, lowerArmL: .028,
    lowerArmR: .028, thighL: .05, thighR: .05, shinL: .04, shinR: .04 };
  for (const entry of state.rig.entries) {
    for (const other of state.rig.entries) {
      if (entry === other) continue;
      if (entry.spec.parent === other.key || other.spec.parent === entry.key) continue;
      const distance = entry.body.position.distanceTo(other.body.position);
      assert.ok(distance > (R[entry.key] + R[other.key]) * .9,
        `${entry.key} merged into ${other.key} (${distance.toFixed(3)} m)`);
    }
  }
});

test('a strong impulse either recovers near support or settles downed without teleporting', () => {
  const state = makeRig();
  step(state, 120);
  const chest = state.rig.byKey.get('chest');
  state.rig.applyImpulse('chest', { x: 20, y: 2, z: 0 },
    { x: chest.body.position.x, y: chest.body.position.y, z: chest.body.position.z });
  assert.equal(state.rig.state, 'ragdoll');
  const states = ['ragdoll'];
  let previous = state.rig.byKey.get('pelvis').body.position.clone();
  let recoveryJump = 0;
  let peakSpeed = 0;
  let settled = false;
  for (let i = 0; i < 1600 && !settled; i++) {
    step(state, 1);
    const pelvis = state.rig.byKey.get('pelvis').body.position;
    peakSpeed = Math.max(peakSpeed, pelvis.distanceTo(previous) * 60);
    if (state.rig.state === 'recovery' || state.rig.state === 'seated' ||
      state.rig.state === 'active') {
      recoveryJump = Math.max(recoveryJump, pelvis.distanceTo(previous));
    }
    previous = pelvis.clone();
    if (states.at(-1) !== state.rig.state) states.push(state.rig.state);
    settled = state.rig.state === 'recovery' || state.rig.state === 'seated' ||
      state.rig.state === 'active' || state.rig.snapshot().downed;
  }
  assert.ok(settled, `rig never settled (${states.join(' -> ')})`);
  if (states.includes('recovery')) {
    // Re-seating must not snap the pelvis; the fall itself is allowed to move.
    assert.ok(recoveryJump < .06, `pelvis teleported ${recoveryJump.toFixed(3)} m during recovery`);
  } else {
    assert.equal(state.rig.snapshot().downed, true);
    assert.ok(state.rig.snapshot().fastest < RAGDOLL_LIMITS.settleSpeed);
  }
  assert.ok(peakSpeed < 8, `pelvis speed ${peakSpeed.toFixed(2)} m/s exceeded the rig cap`);
});

test('setState("ragdoll") keeps motors enabled and settles', () => {
  const state = makeRig();
  step(state, 120);
  assert.equal(state.rig.setState('ragdoll'), true);
  assert.equal(state.rig.snapshot().musclesEnabled, true,
    'forcing the ragdoll state must not disable the motors permanently');
  let settled = false;
  for (let i = 0; i < 1600 && !settled; i++) {
    step(state, 1);
    settled = state.rig.state === 'recovery' || state.rig.state === 'seated' ||
      state.rig.state === 'active' || state.rig.snapshot().downed;
  }
  assert.ok(settled, `state stuck at ${state.rig.state}`);
  if (state.rig.snapshot().downed) {
    assert.ok(state.rig.snapshot().fastest < RAGDOLL_LIMITS.settleSpeed);
  }
});

test('a seated rig recovers when it is already near its support', () => {
  const state = makeRig();
  step(state, 120);
  state.rig.enterState('recovery');
  let recovered = false;
  for (let i = 0; i < 500 && !recovered; i++) {
    step(state, 1);
    recovered = state.rig.state === 'seated' || state.rig.state === 'active';
  }
  assert.ok(recovered, `near-seat recovery stuck at ${state.rig.state}`);
});

test('updateImpact accepts scalar and vector impulses without producing NaN', () => {
  const state = makeRig();
  step(state, 30);
  state.rig.updateImpact(1.1);
  state.rig.updateImpact({ x: 12, y: 0, z: 0 });
  assert.ok(Number.isFinite(state.rig.instability));
  assert.ok(Number.isFinite(state.rig.totalImpulse));
  assert.ok(state.rig.lastImpact);
  assert.ok(Number.isFinite(state.rig.lastImpact.impulse));
  assert.equal(state.rig.state, 'ragdoll');
  assert.ok(RAGDOLL_LIMITS.ragdollImpulse > RAGDOLL_LIMITS.staggerImpulse);
});

test('ragdoll contact jitter cannot hold a body in the settling transition forever', () => {
  const { rig } = makeRig();
  rig.setState('ragdoll');
  rig.stateTime = RAGDOLL_LIMITS.settleTimeout;
  rig.smoothFastest = 2;
  rig.byKey.get('pelvis').body.position.x += 2;
  rig.commit(1 / 60);
  assert.equal(rig.snapshot().downed, true);
  assert.equal(rig.state, 'ragdoll');
});

test('a get-up that cannot reach its reference becomes downed at the recovery deadline', () => {
  const { rig } = makeRig();
  rig.enterState('recovery');
  rig.stateTime = RAGDOLL_LIMITS.recoveryTimeout;
  rig.byKey.get('pelvis').body.position.x += 2;
  rig.commit(1 / 60);
  assert.equal(rig.snapshot().downed, true);
  assert.equal(rig.state, 'ragdoll');
});
