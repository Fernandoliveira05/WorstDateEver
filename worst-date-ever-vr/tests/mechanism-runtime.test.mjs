import test from 'node:test';
import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import { createInteractionEvents } from '../src/interaction/events.mjs';
import { interactableProfile } from '../src/interaction/profiles.mjs';
import {
  createHingeMechanism, createKnobMechanism, createSliderMechanism
} from '../src/interaction/mechanism-runtime.mjs';
import { hollowBoxShapes } from '../src/interaction/containers.mjs';

const dt = 1 / 120;
const V = (x = 0, y = 0, z = 0) => new CANNON.Vec3(x, y, z);

function world({ gravity = [0, -9.81, 0], iterations = 14 } = {}) {
  const w = new CANNON.World({ gravity: V(...gravity) });
  w.solver.iterations = iterations;
  return w;
}

function dynamicBox(w, { mass = 1, size = [.4, .4, .4], position = [0, 0, 0], hollow = null } = {}) {
  const body = new CANNON.Body({ mass, allowSleep: false, position: V(...position) });
  if (hollow) {
    for (const part of hollowBoxShapes(hollow.size, hollow.thickness, hollow.center)) {
      body.addShape(new CANNON.Box(V(...part.size.map(s => s / 2))), V(...part.position));
    }
  } else {
    body.addShape(new CANNON.Box(V(...size.map(s => s / 2))));
  }
  w.addBody(body);
  body.updateInertiaWorld(true);
  return body;
}

function staticBox(w, size, position) {
  const body = new CANNON.Body({ mass: 0, position: V(...position) });
  body.addShape(new CANNON.Box(V(...size.map(s => s / 2))));
  w.addBody(body);
  return body;
}

test('door stays latched under a push until the knob turns, then swings with inertia and re-latches', () => {
  const w = world({ gravity: [0, 0, 0] });
  const body = dynamicBox(w, { mass: 18, size: [.85, 2.12, .071] });
  const events = createInteractionEvents();
  const moments = [];
  events.on('joint', event => { if (event.moment) moments.push(event.moment); });

  const joint = interactableProfile('wde_187').modules.MechanicalJoint;
  const door = createHingeMechanism(w, { body, objectId: 'wde_187', joint, events });

  const step = (count, push = 0, target = null) => {
    for (let i = 0; i < count; i++) {
      if (push) body.angularVelocity.y += push;
      door.step(dt, { target });
      w.step(dt);
    }
  };

  // Latched: a push impulse must not open it beyond a hair, and it returns shut.
  body.angularVelocity.y = -1.0;
  step(40);
  assert.equal(door.latched, true, 'door is latched');
  assert.ok(Math.abs(door.value) < 0.05, `latched door opened to ${door.value}`);
  assert.ok(Math.abs(door.value) < 0.01, `door returned shut after the push: ${door.value}`);

  // Turning the knob unlatches the hinge.
  door.unlatch();
  assert.equal(door.latched, false);
  assert.ok(moments.includes('unlatch'));

  // A push now swings it open, and it keeps moving (inertia) before damping.
  step(1, -7);
  const afterPush = door.value;
  assert.ok(afterPush < -0.02, `door opened to ${afterPush}`);
  const coastVelocity = door.velocity;
  assert.ok(Math.abs(coastVelocity) > 0.3, 'door carries momentum after the push');
  step(8);
  assert.ok(door.value < afterPush, 'door kept swinging after the push');
  assert.ok(Math.abs(door.velocity) < Math.abs(coastVelocity) + 1e-9, 'damping slows the door');

  // Hand-drive it back to closed; it re-latches with a click near closed.
  step(240, 0, 0);
  assert.equal(door.latched, true, 'door re-latches on closing');
  assert.ok(moments.includes('latch'));
  assert.ok(Math.abs(door.value) < 0.02, `closed at ${door.value}`);
});

test('knob twist past the unlatch angle drives the door latch moments', () => {
  const w = world({ gravity: [0, 0, 0] });
  const body = dynamicBox(w, { mass: .23, size: [.13, .03, .044] });
  const events = createInteractionEvents();
  const moments = [];
  events.on('joint', event => { if (event.moment) moments.push(event.moment); });

  const joint = interactableProfile('wde_36').modules.MechanicalJoint;
  const knob = createKnobMechanism(w, { body, objectId: 'wde_36', joint, events, axis: [0, 0, 1] });

  const step = (count, target = null) => {
    for (let i = 0; i < count; i++) { knob.step(dt, { target }); w.step(dt); }
  };

  // Twist counter-clockwise past the unlatch angle.
  step(30, -40 * Math.PI / 180);
  assert.equal(knob.latched, false);
  assert.ok(moments.includes('unlatch'));
  assert.ok(knob.value < -0.3, `knob twisted to ${knob.value}`);

  // Release: spring returns it to rest and re-latches.
  step(120, null);
  assert.ok(Math.abs(knob.value) < 0.02, `knob returned to ${knob.value}`);
  assert.equal(knob.latched, true);
  assert.ok(moments.includes('latch'));
});

test('drawer slider clamps to its travel limits under hard pulls both ways', () => {
  const w = world({ gravity: [0, -9.81, 0] });
  const body = dynamicBox(w, { mass: 1.1, size: [.4, .12, .3] });
  const events = createInteractionEvents();
  const limitEvents = [];
  events.on('joint', event => { if (event.limitHit) limitEvents.push(event.kind); });

  const joint = interactableProfile('wde_46').modules.MechanicalJoint;
  const slider = createSliderMechanism(w, { body, objectId: 'wde_46', joint, events, axis: [0, 0, 1] });

  // Pull way past the 0.31 m travel.
  for (let i = 0; i < 180; i++) { slider.step(dt, { target: 2 }); w.step(dt); }
  assert.ok(slider.value <= .34 + 1e-6, `open travel ${slider.value}`);
  assert.ok(slider.value > .33, `drawer opened to ${slider.value}`);
  assert.ok(limitEvents.length > 0, 'limit hit was reported');

  // Push way past closed.
  for (let i = 0; i < 180; i++) { slider.step(dt, { target: -1 }); w.step(dt); }
  assert.ok(slider.value >= 0, `closed travel ${slider.value}`);
  assert.ok(slider.value < .005, `drawer closed to ${slider.value}`);
});

test('hinge clamps to its angular limits when slammed open', () => {
  const w = world({ gravity: [0, 0, 0] });
  const body = dynamicBox(w, { mass: 2.4, size: [.6, 1.9, .03] });
  const events = createInteractionEvents();
  const joint = interactableProfile('wardrobe-door-left').modules.MechanicalJoint; // [-95, 0]
  const door = createHingeMechanism(w, { body, objectId: 'wardrobe-door-left', joint, events });

  for (let i = 0; i < 240; i++) {
    body.angularVelocity.y = -9;
    door.step(dt);
    w.step(dt);
  }
  const limit = -95 * Math.PI / 180;
  assert.ok(door.value >= limit - 1e-6, `door past min limit: ${door.value}`);
  assert.ok(door.value <= 0 + 1e-6, `door past max limit: ${door.value}`);
});

test('wardrobe contents settle without tunneling over 10 s of simulation', () => {
  const w = world();
  // Interior floor + four walls form the shelf/rod space.
  staticBox(w, [1.2, .1, .6], [0, -.05, 0]);
  staticBox(w, [.05, .8, .6], [-.625, .4, 0]);
  staticBox(w, [.05, .8, .6], [.625, .4, 0]);
  staticBox(w, [1.2, .8, .05], [0, .4, -.325]);
  staticBox(w, [1.2, .8, .05], [0, .4, .325]);

  const contents = [];
  for (let i = 0; i < 6; i++) {
    const x = (i % 3 - 1) * .28;
    const z = (Math.floor(i / 3) - .5) * .2;
    contents.push(dynamicBox(w, { mass: .09, size: [.22, .03, .18], position: [x, .6 + i * .05, z] }));
  }
  for (let i = 0; i < Math.round(10 / dt); i++) w.step(dt);

  for (const body of contents) {
    assert.ok(body.position.y > .012, `content sank to ${body.position.y}`);
    assert.ok(body.position.x > -.6 && body.position.x < .6, `content escaped in x: ${body.position.x}`);
    assert.ok(body.position.z > -.3 && body.position.z < .3, `content escaped in z: ${body.position.z}`);
    assert.ok(body.velocity.length() < .4, `content still moving: ${body.velocity.length()}`);
  }
});

test('a drawer carrying contents moves them without letting them escape', () => {
  const w = world();
  staticBox(w, [2, .1, 2], [0, -.05, 0]);
  const events = createInteractionEvents();

  // Open-top tray: a thick bottom plus four walls form the drawer interior.
  const tray = new CANNON.Body({ mass: 1.1, allowSleep: false, position: V(0, .3, 0) });
  tray.addShape(new CANNON.Box(V(.23, .04, .15)), V(0, -.04, 0));       // bottom
  tray.addShape(new CANNON.Box(V(.04, .08, .15)), V(.21, .04, 0));      // +x
  tray.addShape(new CANNON.Box(V(.04, .08, .15)), V(-.21, .04, 0));     // -x
  tray.addShape(new CANNON.Box(V(.23, .08, .04)), V(0, .04, .13));      // +z
  tray.addShape(new CANNON.Box(V(.23, .08, .04)), V(0, .04, -.13));     // -z
  w.addBody(tray);
  tray.updateInertiaWorld(true);
  const content = dynamicBox(w, { mass: .05, size: [.08, .08, .08], position: [0, .35, 0] });

  const joint = { type: 'slider', role: 'drawer', axis: [0, 0, 1], limitsM: [0, .31], latch: 'friction', damping: .3, friction: .4 };
  const slider = createSliderMechanism(w, { body: tray, objectId: 'drawer', joint, events, axis: [0, 0, 1], maxDriveSpeed: .5 });

  // Slide open then closed, letting the solver carry the content along.
  for (let i = 0; i < 240; i++) { slider.step(dt, { target: .31 }); w.step(dt); }
  assert.ok(slider.value > .29, 'drawer opened');
  const relZ = () => content.position.z - tray.position.z;
  assert.ok(Math.abs(relZ()) < .12, `content stayed in tray while open: ${relZ()}`);

  for (let i = 0; i < 240; i++) { slider.step(dt, { target: 0 }); w.step(dt); }
  assert.ok(slider.value < .005, 'drawer closed');
  assert.ok(Math.abs(relZ()) < .12, `content remained inside z: ${relZ()}`);
  assert.ok(content.position.y > .3, `content did not fall through: ${content.position.y}`);
  assert.ok(content.position.x > -.2 && content.position.x < .2, `content stayed in tray x: ${content.position.x}`);
});

test('break torque threshold is reported by the hinge', () => {
  const w = world({ gravity: [0, 0, 0] });
  const body = dynamicBox(w, { mass: 18, size: [.85, 2.12, .071] });
  const events = createInteractionEvents();
  const joint = { ...interactableProfile('wde_187').modules.MechanicalJoint, breakTorqueNm: 2 };
  const door = createHingeMechanism(w, { body, objectId: 'wde_187', joint, events });
  const result = door.step(dt, { breakLoad: 3 });
  assert.equal(result.broken, true);
  assert.equal(door.step(dt, { breakLoad: 1 }).broken, false);
});

test('bedroom lever follows wrist twist, stays unlocked while turned, and opens only with leaf motion', async () => {
  const THREE = await import('three');
  const { createBedroomPhysics } = await import('../src/bedroom-physics.js');
  const { default: authored } = await import('../public/assets/bedroom/scene.json', { with: { type: 'json' } });
  const root = new THREE.Group(), leaf = new THREE.Group(), lever = new THREE.Group();
  leaf.add(lever);
  root.add(leaf);
  lever.position.set(.72, 1, -.12);
  const data = {
    door: authored.door, props: [authored.props.find(prop => prop.id === authored.door.handle)],
    pulls: [authored.pulls.find(pull => pull.id === authored.door.handle)], colliders: [],
    drawers: [], soft: [], phone: { id: 'phone' }, station: authored.station
  };
  const node = id => id === data.door.id ? leaf : id === data.door.handle ? lever : null;
  const physics = createBedroomPhysics(THREE, root, data, node, () => {});
  const handle = physics.props.get(data.door.handle);
  const point = lever.getWorldPosition(new THREE.Vector3());
  const basis = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), .9);
  const turned = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), .52).multiply(basis);
  const latch = physics.doorMechanism;
  assert.ok(physics.grab('left', point, basis, handle));
  const step = (position, orientation, count = 90) => {
    for (let i = 0; i < count; i++) {
      physics.updateGrab('left', position, orientation);
      physics.tick(1 / 120);
    }
  };
  step(point.clone().add(new THREE.Vector3(0, -.024, 0)), basis);
  assert.equal(latch.latched, true, 'pure vertical translation cannot release the bolt');
  step(point, turned);
  assert.equal(latch.latched, false, 'the bolt stays retracted while the wrist is turned');
  assert.ok(Math.abs(latch.value) < .02, 'unlatching does not kick the leaf');
  step(point.clone().add(new THREE.Vector3(0, 0, .32)), turned);
  assert.ok(latch.value < -.2, 'pulling the turned lever opens the leaf');
  step(point, turned);
  assert.equal(latch.latched, false, 'closing with the lever turned keeps the bolt retracted');
  step(point, basis);
  assert.equal(latch.latched, true, 'both the leaf and the lever returned to rest');
});

function contentsTray(w) {
  const tray = new CANNON.Body({ mass: 1.1, allowSleep: false, position: V(0, .3, 0) });
  tray.addShape(new CANNON.Box(V(.23, .01, .15)), V(0, -.01, 0));       // bottom
  tray.addShape(new CANNON.Box(V(.01, .06, .15)), V(.22, .05, 0));      // +x
  tray.addShape(new CANNON.Box(V(.01, .06, .15)), V(-.22, .05, 0));     // -x
  tray.addShape(new CANNON.Box(V(.23, .06, .01)), V(0, .05, .14));      // front (+z, opening direction)
  tray.addShape(new CANNON.Box(V(.23, .06, .01)), V(0, .05, -.14));     // back
  w.addBody(tray);
  tray.updateInertiaWorld(true);
  return tray;
}

test('a resting drawer is not pushed open by its own settling contents', () => {
  // In the live bedroom, props resting in the cabinet drawers keep the solver
  // handing the tray ~0.1 m/s along its rail every step (measured in-browser:
  // wde_185/wde_186 crept ~9 cm open with no input). Reproduce that residual
  // contact velocity directly while a prop rests inside.
  const w = world();
  const events = createInteractionEvents();
  const tray = contentsTray(w);
  const joint = { type: 'slider', role: 'drawer', axis: [0, 0, 1], limitsM: [0, .33], latch: 'friction', damping: .3, friction: .9 };
  // A prop resting in the tray, as in the cabinet drawers.
  dynamicBox(w, { mass: .4, size: [.1, .06, .1], position: [0, .33, -.08] });
  const slider = createSliderMechanism(w, { body: tray, objectId: 'drawer', joint, events, axis: [0, 0, 1] });
  for (let i = 0; i < 600; i++) {
    tray.velocity.z += .1 * (i % 2 ? 1 : .6);
    slider.step(dt);
    w.step(dt);
  }
  assert.ok(slider.value < .004, `drawer crept open to ${slider.value.toFixed(4)} m without input`);
});

test('a firm bump still slides a resting drawer', () => {
  const w = world();
  const tray = contentsTray(w);
  const joint = { type: 'slider', role: 'drawer', axis: [0, 0, 1], limitsM: [0, .33], latch: 'friction', damping: .3, friction: .9 };
  const slider = createSliderMechanism(w, { body: tray, objectId: 'drawer', joint, axis: [0, 0, 1] });
  for (let i = 0; i < 120; i++) { slider.step(dt); w.step(dt); }   // past spawn settling
  tray.velocity.set(0, 0, .8);   // an open-hand slap along the rail
  for (let i = 0; i < 120; i++) { slider.step(dt); w.step(dt); }
  assert.ok(slider.value > .03, `bumped drawer moved ${slider.value.toFixed(4)} m`);
});


test('spawn-time overlap does not push a free drawer open while the scene settles', () => {
  const w = world();
  const tray = contentsTray(w);
  const joint = interactableProfile('wde_139').modules.MechanicalJoint;
  const slider = createSliderMechanism(w, { body: tray, objectId: 'wde_185', joint, axis: [0, 0, 1] });
  // Depenetration impulses in the first frames, with nothing resting inside yet.
  for (let i = 0; i < 80; i++) { tray.velocity.z += .25; slider.step(dt); w.step(dt); }
  assert.ok(slider.value < .001, `drawer opened ${slider.value.toFixed(4)} m during spawn settling`);
  // After settling, a real push from outside still slides it.
  for (let i = 0; i < 20; i++) { slider.step(dt); w.step(dt); }
  tray.velocity.set(0, 0, .8);
  for (let i = 0; i < 60; i++) { slider.step(dt); w.step(dt); }
  assert.ok(slider.value > .03, `drawer moved ${slider.value.toFixed(4)} m after settling`);
});

test('static structure overlapping a closed drawer does not push it open', () => {
  // Live bedroom: the cabinet carcass (room-structure, static) overlaps the
  // closed wde_185 tray and depenetration shoved it ~7.5 cm open at 0.4 m/s.
  const w = world();
  const tray = contentsTray(w);
  const carcass = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, position: V(0, .3, -.17) });
  carcass.addShape(new CANNON.Box(V(.3, .1, .04)));   // 1 cm into the tray's back wall
  w.addBody(carcass);
  const joint = interactableProfile('wde_139').modules.MechanicalJoint;
  const slider = createSliderMechanism(w, { body: tray, objectId: 'wde_185', joint, axis: [0, 0, 1], settleSteps: 0 });
  for (let i = 0; i < 600; i++) { slider.step(dt); w.step(dt); }
  assert.ok(slider.value < .002, `static overlap pushed the drawer ${slider.value.toFixed(4)} m open`);
});
