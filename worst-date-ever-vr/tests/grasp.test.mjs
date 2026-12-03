import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  GRASP,
  GRIP_PROFILE,
  classifyGrip,
  createGraspHoldState,
  createGraspProxy,
  evaluateGrips,
  gripCategory,
  pinchReleased,
  updateGraspHold
} from '../src/grasp.mjs';

const v = (x, y, z) => new THREE.Vector3(x, y, z);

function proxyFor(size, {
  position = [0, 1.2, 0], rotation = [0, 0, 0, 1], scale = 1,
  id = '', category = null, shapes = null, gripZones = null, hasHandle = null, override = null
} = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
  mesh.position.fromArray(position);
  mesh.quaternion.fromArray(rotation);
  mesh.scale.setScalar(scale);
  mesh.updateWorldMatrix(true, true);
  const pose = { position: new THREE.Vector3().fromArray(position), quaternion: new THREE.Quaternion().fromArray(rotation) };
  return createGraspProxy(mesh, pose, { id, category, shapes, gripZones, hasHandle, override });
}

function sample(proxy, {
  thumb, index, middle = v(0, 1.6, 0), ring = v(0, 1.7, 0), pinky = v(0, 1.8, 0),
  palm = v(0, 1.6, 0), palmNormal = v(0, 1, 0), curls = {}, pinched = true, closing = true,
  closed = false, open = false, holdType = null
} = {}) {
  return {
    proxy,
    palm,
    palmNormal,
    tips: { thumb, index, middle, ring, pinky },
    curls: { thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0, ...curls },
    pinched, closing, closed, open, holdType
  };
}

test('a 4 mm card edge is pinch-grabbed by thumb and index', () => {
  const proxy = proxyFor([.004, .054, .086], { id: 'menu' });
  const out = evaluateGrips(sample(proxy, {
    thumb: v(.002, 1.2, .043), index: v(-.002, 1.2, .043)
  }));
  assert.equal(out.contact, true);
  assert.equal(out.type, 'pinch');
  assert.equal(out.profile, GRIP_PROFILE.pinch);
  assert.ok(out.thickness < .01, out.thickness);
});

test('a pinch 2.5 cm away from a card does not grab', () => {
  const proxy = proxyFor([.004, .054, .086], { id: 'menu' });
  const out = evaluateGrips(sample(proxy, {
    thumb: v(.027, 1.2, .043), index: v(-.027, 1.2, .043),
    curls: {}
  }));
  assert.equal(out.contact, false);
  assert.equal(out.type, null);
});

test('a palm power grab closes around a 7 cm bottle body', () => {
  const proxy = proxyFor([.07, .25, .07], { id: 'bar-bottle' });
  const out = evaluateGrips(sample(proxy, {
    thumb: v(.02, 1.45, 0), index: v(.02, 1.1, 0), middle: v(.02, 1.0, 0),
    palm: v(.065, 1.2, 0), palmNormal: v(-1, 0, 0),
    curls: { thumb: .5, index: .9, middle: .9, ring: .9, pinky: .8 },
    pinched: false, closing: false, closed: true
  }));
  assert.equal(out.contact, true);
  assert.equal(out.type, 'power');
  assert.equal(out.profile, GRIP_PROFILE.power);
});

test('a bottle body cannot be pinch-grabbed but its thin neck can', () => {
  const body = proxyFor([.07, .25, .07], { id: 'bar-bottle' });
  const bodyOut = evaluateGrips(sample(body, {
    thumb: v(.036, 1.2, 0), index: v(-.036, 1.2, 0),
    curls: {}, pinched: true
  }));
  assert.equal(bodyOut.type, null, 'the 7 cm body is too thick for a pinch');

  const group = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.BoxGeometry(.08, .20, .08), new THREE.MeshBasicMaterial());
  shell.position.y = -.05;
  const neck = new THREE.Mesh(new THREE.BoxGeometry(.03, .06, .03), new THREE.MeshBasicMaterial());
  neck.position.y = .10;
  group.add(shell, neck);
  group.position.set(0, 1.2, 0);
  group.updateWorldMatrix(true, true);
  const bottle = createGraspProxy(group, { position: [0, 1.2, 0], quaternion: [0, 0, 0, 1] }, {
    id: 'bar-bottle',
    shapes: [
      { size: [.08, .20, .08], position: [0, -.05, 0], rotation: [0, 0, 0, 1] },
      { size: [.03, .06, .03], position: [0, .10, 0], rotation: [0, 0, 0, 1] }
    ]
  });
  const neckOut = evaluateGrips(sample(bottle, {
    thumb: v(.015, 1.3, 0), index: v(-.015, 1.3, 0),
    curls: {}, pinched: true
  }));
  assert.equal(neckOut.type, 'pinch');
  assert.ok(neckOut.thickness <= GRASP.pinchThickness, neckOut.thickness);
});

test('a plate rim is a lateral grip, and an open palm supports it from below', () => {
  const plate = proxyFor([.20, .015, .20], { id: 'sushi-sushi-plate' });
  const rim = evaluateGrips(sample(plate, {
    thumb: v(.099, 1.207, 0), index: v(.099, 1.193, 0), palm: v(.16, 1.22, 0),
    palmNormal: v(-1, 0, 0), curls: {}, pinched: false, closing: true
  }));
  assert.equal(rim.type, 'lateral');
  assert.equal(rim.profile, GRIP_PROFILE.lateral);

  const support = evaluateGrips(sample(plate, {
    thumb: v(.06, 1.208, 0), index: v(.06, 1.208, .05), palm: v(0, 1.19, 0),
    palmNormal: v(0, 1, 0), curls: {}, pinched: false, closing: true
  }));
  assert.equal(support.type, 'lateral');
  assert.equal(support.profile, GRIP_PROFILE.support);
});

test('a mug is hooked by its authored handle and wrapped at the body', () => {
  const zones = [{
    zone_id: 'handle', finger_pose: 'handle_hook',
    local_position_m: [-.070, .005, 0], local_normal: [-1, 0, 0], local_tangent: [0, 1, 0]
  }];
  const proxy = proxyFor([.10, .11, .10], {
    id: 'coffee-mug', gripZones: zones,
    shapes: [
      { size: [.10, .11, .10], position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      { size: [.02, .07, .02], position: [-.060, .005, 0], rotation: [0, 0, 0, 1] }
    ]
  });
  const hook = evaluateGrips(sample(proxy, {
    thumb: v(-.075, 1.205, .01), index: v(-.070, 1.205, -.02),
    palm: v(-.085, 1.22, 0), palmNormal: v(1, 0, 0),
    curls: { thumb: .4, index: .6, middle: .7, ring: .7, pinky: .6 },
    pinched: false, closing: true, closed: true
  }));
  assert.equal(hook.type, 'hook');
  assert.equal(hook.profile, GRIP_PROFILE.hook);

  const wrap = evaluateGrips(sample(proxy, {
    thumb: v(.03, 1.23, .04), index: v(.02, 1.1, .04),
    palm: v(.065, 1.2, 0), palmNormal: v(-1, 0, 0),
    curls: { thumb: .5, index: .9, middle: .9, ring: .9, pinky: .8 },
    pinched: false, closing: true, closed: true
  }));
  assert.equal(wrap.type, 'power');
});

test('a phone pinched at the edge upgrades to a power wrap without dropping', () => {
  const phone = proxyFor([.008, .16, .08], { id: 'phone' });
  const pinch = evaluateGrips(sample(phone, {
    thumb: v(.004, 1.24, .04), index: v(-.004, 1.24, .04),
    curls: {}, pinched: true
  }));
  assert.equal(pinch.type, 'pinch');
  const state = { mode: 'pinch', profile: 'pinch', score: pinch.score, thickness: pinch.thickness };
  const stillPinched = updateGraspHold(state, sample(phone, {
    thumb: v(.004, 1.24, .04), index: v(-.004, 1.24, .04),
    curl: {}, curls: {}, pinched: true, holdType: 'pinch'
  }));
  assert.equal(stillPinched.release, false);

  const upgraded = updateGraspHold(state, sample(phone, {
    thumb: v(.06, 1.28, .04), index: v(.06, 1.1, .04),
    palm: v(.062, 1.2, 0), palmNormal: v(-1, 0, 0),
    curls: { thumb: .5, index: .9, middle: .9, ring: .9, pinky: .8 },
    pinched: false, closing: true, closed: true, holdType: 'pinch'
  }));
  assert.equal(upgraded.release, false, 'an upgrade must not drop the phone');
  assert.equal(upgraded.switched, 'power');
  assert.equal(state.mode, 'power');
});

test('a power wrap releases when the closed-hand action exits', () => {
  const bottle = proxyFor([.07, .25, .07], { id: 'bar-bottle' });
  const state = { mode: 'power', profile: 'wrap', score: .8, thickness: .07 };
  const held = updateGraspHold(state, sample(bottle, {
    thumb: v(.02, 1.45, 0), index: v(.02, 1.1, 0),
    palm: v(.065, 1.2, 0), palmNormal: v(-1, 0, 0),
    curls: { thumb: .5, index: .9, middle: .9, ring: .9, pinky: .8 },
    pinched: false, closing: false, closed: true, holdType: 'power'
  }));
  assert.equal(held.release, false);
  const opened = updateGraspHold(state, sample(bottle, {
    thumb: v(0, 1.5, 0), index: v(0, 1.55, 0),
    palm: v(.4, 1.2, 0), palmNormal: v(1, 0, 0),
    curls: {}, pinched: false, closing: false, closed: false, holdType: 'power'
  }));
  assert.equal(opened.release, true);
  assert.equal(state.mode, null);
});

test('a pinch releases when the thumb-index gap opens past the hysteresis margin', () => {
  const proxy = proxyFor([.004, .054, .086], { id: 'menu' });
  const state = { mode: 'pinch', profile: 'pinch', score: .8, thickness: .004 };
  const held = updateGraspHold(state, sample(proxy, {
    thumb: v(.002, 1.2, .043), index: v(-.002, 1.2, .043),
    pinched: true, holdType: 'pinch'
  }));
  assert.equal(held.release, false);

  const opened = updateGraspHold(state, sample(proxy, {
    thumb: v(.05, 1.2, .043), index: v(-.05, 1.2, .043),
    pinched: false, closing: false, holdType: 'pinch'
  }));
  assert.equal(opened.release, true);
  assert.equal(state.mode, null);
  assert.equal(pinchReleased({ gap: .1, thickness: .004, thumbDistance: .01, indexDistance: .01 }), true);
  assert.equal(pinchReleased({ gap: .005, thickness: .004, thumbDistance: .01, indexDistance: .01 }), false);
});

test('the OBB follows a rotated and scaled model in world space', () => {
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const proxy = proxyFor([1, 1, 1], {
    position: [1, 1, 1], rotation: rotation.toArray(), scale: .04
  });
  assert.ok(Math.abs(proxy.size.x - .04) < 1e-9);
  assert.ok(Math.abs(proxy.size.y - .04) < 1e-9);
  assert.ok(Math.abs(proxy.size.z - .04) < 1e-9);
  // The box turned 90 deg about Y, so its local +X face now faces world -Z.
  assert.ok(Math.abs(proxy.distance(v(1, 1, .98)) - .0) < 1e-6);
  assert.ok(Math.abs(proxy.distance(v(1, 1, .94)) - .04) < 1e-6);
  const closest = proxy.closest(v(1, 1, .94), new THREE.Vector3());
  assert.ok(closest.distanceTo(v(1, 1, .98)) < 1e-6);
});

test('grip priors follow the interaction matrix categories', () => {
  assert.equal(gripCategory('sushi-chopsticks'), 'pinch');
  assert.equal(gripCategory('bistro-menu-book'), 'pinch');
  assert.equal(gripCategory('bar-bottle'), 'power');
  assert.equal(gripCategory('sushi-sushi-plate'), 'lateral');
  assert.equal(gripCategory('picnic-basket'), 'hook');
  assert.equal(classifyGrip({ dimensions: [.004, .05, .09] }), 'pinch');
  assert.equal(classifyGrip({ dimensions: [.07, .07, .25] }), 'power');
  assert.equal(classifyGrip({ dimensions: [.02, .2, .2] }), 'lateral');
  assert.equal(classifyGrip({ dimensions: [.07, .07, .25], override: 'pinch' }), 'pinch');
});

test('adaptive venue holds start in the grip mode chosen at grab time', () => {
  const pinch = createGraspHoldState('pinch', .012);
  assert.equal(pinch.mode, 'pinch');
  assert.equal(pinch.thickness, .012);
  assert.equal(pinch.profile, GRIP_PROFILE.pinch);

  const power = createGraspHoldState('power', .07);
  assert.equal(power.mode, 'power');
  assert.equal(power.thickness, .07);
  assert.equal(power.profile, GRIP_PROFILE.power);

  // A bottle held in a power wrap that opens releases through the explicit
  // power branch; the same contacting sample against a mode-less hold was the
  // old venue behaviour, which only looked for lost contact and never applied
  // the open-hand/hysteresis rule.
  const proxy = proxyFor([.07, .25, .07], { id: 'bar-bottle' });
  const open = sample(proxy, {
    thumb: v(.02, 1.45, 0), index: v(.02, 1.1, 0), middle: v(.02, 1.0, 0),
    palm: v(.065, 1.2, 0), palmNormal: v(-1, 0, 0),
    curls: { thumb: .5, index: .9, middle: .9, ring: .9, pinky: .8 },
    pinched: false, closing: false, closed: true, open: true
  });
  assert.equal(updateGraspHold(createGraspHoldState('power', .07), open).release, true);
  assert.equal(updateGraspHold(createGraspHoldState(null), open).release, false);
});
