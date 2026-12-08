import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBedroomPhysics } from '../src/bedroom-physics.js';
import { classifyHandActions, emptyHandActions } from '../src/hand-actions.mjs';
import {
  HAND_GRAB,
  createHandGrabState,
  palmCenter,
  resetHandGrab,
  updateHandGrab
} from '../src/hand-grab.mjs';

const shape = (size, extra = {}) => ({
  position: [0, 0, 0], rotation: [0, 0, 0, 1], size,
  sphere: false, friction: .56, bounce: .05, ...extra
});

function physicsFor({ props, pulls = [], door, groups }) {
  const root = new THREE.Group();
  const nodes = {};
  for (const [id, group] of Object.entries(groups)) {
    nodes[id] = group;
    if (!group.parent) root.add(group);
  }
  const data = {
    colliders: [], soft: [], props, pulls, drawers: [],
    phone: { id: 'phone' }, door: door ?? { id: 'door', shapes: [shape([.85, 2.12, .071])] },
    station: { position: [9, 9, 9], shape: shape([.1, .1, .1]) }
  };
  return createBedroomPhysics(THREE, root, data, id => nodes[id], () => {});
}

function groupAt(position) {
  const group = new THREE.Group();
  group.position.set(...position);
  return group;
}

function openHand() {
  const matrices = Array.from({ length: 25 }, () => new THREE.Matrix4());
  const set = (index, x, y, z) => matrices[index].makeTranslation(x, y, z);
  set(0, 0, 1.5, 0);
  const chains = [
    [[1, 2, 3, 4], -.07],
    [[6, 7, 8, 9], -.045],
    [[11, 12, 13, 14], -.015],
    [[16, 17, 18, 19], .015],
    [[21, 22, 23, 24], .045]
  ];
  for (const [chain, x] of chains)
    chain.forEach((joint, i) => set(joint, x, 1.5, -i * .03));
  return matrices;
}

test('the palm probe sits between the wrist and the middle knuckle', () => {
  const wrist = new THREE.Vector3(0, 1, 0);
  const mcp = new THREE.Vector3(0, 1.2, 0);
  const palm = palmCenter(wrist, mcp);
  assert.ok(Math.abs(palm.y - (1 + .2 * HAND_GRAB.palmBlend)) < 1e-9);
  assert.ok(palm.distanceTo(mcp) < palm.distanceTo(wrist));
  assert.equal(HAND_GRAB.palmRadius, .10);
});

test('the palm picks the closest prop and ignores objects outside its radius', () => {
  const near = groupAt([0, 1.2, .05]);
  const far = groupAt([0, 1.2, 0]);
  const outside = groupAt([0, 1.2, -.2]);
  const physics = physicsFor({
    groups: { near, far, outside, door: groupAt([-4, 0, 0]), phone: groupAt([2, 1.2, 0]) },
    props: [
      { id: 'near', mass: .2, shapes: [shape([.04, .04, .04])] },
      { id: 'far', mass: .2, shapes: [shape([.04, .04, .04])] },
      { id: 'outside', mass: .2, shapes: [shape([.04, .04, .04])] }
    ]
  });
  const palm = new THREE.Vector3(0, 1.2, .1);
  const target = physics.nearest(palm, HAND_GRAB.palmRadius, palm, 'right', { palmProbe: true });
  assert.equal(target, physics.props.get('near'));

  const empty = new THREE.Vector3(0, 1.2, .5);
  assert.equal(physics.nearest(empty, HAND_GRAB.palmRadius, empty, 'right', { palmProbe: true }), undefined);
});

test('a closed hand holds while closed and releases when it opens', () => {
  const state = createHandGrabState();
  const target = { id: 'mug' };
  const palm = new THREE.Vector3(0, 1.2, .1);

  let step = updateHandGrab(state, { closed: true, palm, target });
  assert.equal(step.grab, target);
  assert.equal(state.holding, true);

  const moved = palm.clone().add(new THREE.Vector3(0, .08, 0));
  step = updateHandGrab(state, { closed: true, palm: moved });
  assert.equal(step.grab, null);
  assert.equal(step.release, false);
  assert.equal(step.hold, moved);

  step = updateHandGrab(state, { closed: false, open: true, palm: moved });
  assert.equal(step.release, true);
  assert.equal(state.holding, false);
});

test('a hand closed just before touching still grabs, a long-closed fist does not', () => {
  const state = createHandGrabState();
  const palm = new THREE.Vector3(0, 1.2, .2);
  const target = { id: 'mug' };

  let step = updateHandGrab(state, { closed: true, palm, now: 1, findTarget: () => null });
  assert.equal(step.grab, null);
  // Still closed and inside the grace window: the palm reaching the mug grabs.
  step = updateHandGrab(state, { closed: true, palm, now: 1 + HAND_GRAB.closeGrace * .5, findTarget: () => target });
  assert.equal(step.grab, target);

  const fist = createHandGrabState();
  updateHandGrab(fist, { closed: true, palm, now: 1, findTarget: () => null });
  // A fist resting on furniture long after closing does not pick it up.
  step = updateHandGrab(fist, { closed: true, palm, now: 1 + HAND_GRAB.closeGrace + .2, findTarget: () => target });
  assert.equal(step.grab, null);

  updateHandGrab(fist, { closed: false, open: true, palm, now: 3 });
  step = updateHandGrab(fist, { closed: true, palm, now: 3.1, findTarget: () => target });
  assert.equal(step.grab, target);
});

test('a pinch inside a closed hand does not release the hold', () => {
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(source, /pinchStart = webHand\.justPinched && !grabbing/);
  assert.match(source, /if \(!grabState\.holding\) finish\(side, false\)/);
});

test('a one or two frame tracking dropout keeps the object held', () => {
  const state = createHandGrabState();
  const palm = new THREE.Vector3(0, 1.2, .1);
  assert.ok(updateHandGrab(state, { closed: true, palm, target: { id: 'mug' } }).grab);

  for (let frame = 0; frame < HAND_GRAB.dropoutFrames; frame++) {
    const step = updateHandGrab(state, { active: false });
    assert.equal(step.release, false);
    assert.ok(step.hold.distanceTo(palm) < 1e-9);
    assert.equal(state.holding, true);
  }
  const released = updateHandGrab(state, { active: false });
  assert.equal(released.release, true);
  assert.equal(state.holding, false);
});

test('a pinch without a closed hand never grabs a physics prop', () => {
  const matrices = openHand();
  const hand = { worldMatrices: matrices, pinched: true, justPinched: true, justReleased: false };
  const actions = classifyHandActions(hand, emptyHandActions());
  assert.equal(actions.pinch, true);
  assert.equal(actions.grab, false);

  const state = createHandGrabState();
  const step = updateHandGrab(state, {
    closed: actions.grab,
    open: actions.open,
    pinched: actions.pinch,
    palm: new THREE.Vector3(0, 1.2, 0),
    target: { id: 'mug' }
  });
  assert.equal(step.grab, null);
  assert.equal(state.holding, false);
});

test('the pinch path cannot start a physics prop grab', () => {
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /nearest\(pinchPosition/);
  assert.match(source, /pinchStart[\s\S]{0,500}allowPropGrab: false/);
});

test('the grabbed door handle unlatches with wrist twist and follows the pull', () => {
  const door = groupAt([0, 0, 0]);
  const handle = groupAt([.426, 1.075, -.015]);
  door.add(handle);
  const events = [];
  const root = new THREE.Group();
  root.add(door);
  const doorShape = shape([.85, 2.12, .071], { position: [.426, 1.075, -.015] });
  const physics = createBedroomPhysics(THREE, root, {
    colliders: [], soft: [], drawers: [],
    props: [{
      id: 'handle', mass: .23, isKinematic: true,
      shapes: [shape([.133, .027, .044])]
    }],
    pulls: [{ id: 'handle', direction: [0, -1, 0], Travel: .057, drawer: null, cord: null }],
    phone: { id: 'phone' },
    door: { id: 'door', handle: 'handle', shapes: [doorShape] },
    station: { position: [9, 9, 9], shape: doorShape }
  }, id => ({ door, handle })[id], name => events.push(name));

  const prop = physics.props.get('handle');
  const palm = handle.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0, .06));
  assert.equal(physics.nearest(palm, HAND_GRAB.palmRadius, palm, 'right', { palmProbe: true }), prop);
  const orientation = new THREE.Quaternion();
  assert.ok(physics.grab('right', palm, orientation, prop, { contact: palm, from: palm }));
  assert.equal(physics.handOnObject('right', { position: palm, orientation, tracked: {} }).preset, 'handle');

  const twisted = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), .52);
  physics.updateGrab('right', palm, twisted);
  for (let i = 0; i < 30; i++) physics.tick(1 / 120);
  assert.ok(events.includes('latch'), events.join(','));
  assert.ok(!events.includes('door'));
  physics.updateGrab('right', palm.clone().add(new THREE.Vector3(0, 0, .65)), twisted);
  for (let i = 0; i < 120; i++) physics.tick(1 / 120);
  assert.ok(events.includes('door'), events.join(','));
  assert.equal(prop.held, 'right');
  assert.ok(physics.release('right', false));
  assert.equal(prop.held, false);
});

test('resetHandGrab clears a cancelled hold', () => {
  const state = createHandGrabState();
  updateHandGrab(state, { closed: true, palm: new THREE.Vector3(), target: { id: 'mug' } });
  resetHandGrab(state);
  assert.equal(state.holding, false);
  assert.equal(state.target, null);
});
