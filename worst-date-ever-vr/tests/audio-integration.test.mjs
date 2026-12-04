import test from 'node:test';
import assert from 'node:assert/strict';

// Headless integration: every interaction event the bedroom/corridor runtime
// publishes (Agent A grips, Agent B joints/damage/liquid, the laptop lid) must
// reach the Agent C audio subscriber with the payload it expects and resolve a
// playable plan. The bedroom physics world is built for real; events that are
// awkward to trigger (a tracked-hand slap, an empty-cup resonance) are emitted
// with the exact payload shapes documented in INTERACTION_EVENTS.md.
test('bedroom physics events reach the audio subscriber with the documented payload', async () => {
  const THREE = await import('three');
  const { addBedroomLaptop, LAPTOP_LID_ID } = await import('../src/bedroom-laptop.js');
  const { createBedroomPhysics } = await import('../src/bedroom-physics.js');
  const { createInteractionAudioSubscriber, INTERACTION_EVENT_TYPES } =
    await import('../src/interaction/interaction-audio-bus.mjs');

  const root = new THREE.Group();
  const door = new THREE.Group();
  door.position.set(-5, 0, 0);
  root.add(door);
  const rotation = [0, 0, 0, 1];
  const shape = { position: [0, 0, 0], rotation, size: [.35, .022, .24], friction: .56, bounce: 0 };
  const data = {
    colliders: [{ position: [1.41, .917, 2.75], rotation, shape }],
    props: [], pulls: [], drawers: [], soft: [],
    phone: { id: 'phone' }, door: { id: 'door', shapes: [shape] },
    station: { position: [9, 9, 9], shape }
  };
  // A loose cube to drop and cause a real `impact` event.
  const cube = new THREE.Mesh(new THREE.BoxGeometry(.12, .12, .12),
    new THREE.MeshStandardMaterial({ color: 0xffffff }));
  cube.position.set(1.2, 1.3, 2.75);
  root.add(cube);
  data.props.push({ id: 'test-cube', name: 'Cube', shapes: [{
    position: [0, 0, 0], rotation, size: [.12, .12, .12], friction: .6, bounce: .2
  }] });

  const objects = new Map(addBedroomLaptop(THREE, root, data));
  objects.set('door', door);
  objects.set('test-cube', cube);
  const physics = createBedroomPhysics(THREE, root, data, id => objects.get(id), () => {});

  // Collect resolved plans by category.
  const plans = { impact: [], gesture: [], continuous: [], liquid: [] };
  const subscriber = createInteractionAudioSubscriber({
    bus: physics.events, now: 0,
    onImpact: plan => plans.impact.push(plan),
    onGesture: gesture => plans.gesture.push(gesture),
    onContinuous: message => plans.continuous.push(message),
    onLiquid: message => plans.liquid.push(message)
  });
  assert.equal(subscriber.attach(physics.events), true);
  assert.deepEqual(subscriber.subscriptions.sort(), [...INTERACTION_EVENT_TYPES].sort());

  // --- Agent A: grab → drive the lid (joint) → release/throw ---------------
  const lid = physics.props.get(LAPTOP_LID_ID);
  for (let i = 0; i < 30; i++) physics.tick(1 / 120);
  const edge = new THREE.Vector3().copy(lid.body.pointToWorldFrame(
    new (await import('cannon-es')).Vec3(0, 0, -.094)));
  const basis = new THREE.Quaternion();
  assert.ok(physics.grab('mouse', edge, basis, lid, { remote: true,
    from: edge.clone().add(new THREE.Vector3(0, .12, -.18)) }));
  const pivot = edge.clone().add(new THREE.Vector3(0, 0, .185));
  for (let i = 0; i < 90; i++) {
    const angle = Math.min(1.1, i * .012);
    physics.updateGrab('mouse', pivot.clone().add(new THREE.Vector3(0, Math.sin(angle) * .185, -Math.cos(angle) * .185)), basis);
    physics.tick(1 / 120);
  }
  physics.release('mouse', true);
  for (let i = 0; i < 60; i++) physics.tick(1 / 120);

  // A grab and a release/throw gesture were produced for the lid.
  const gestureTypes = plans.gesture.map(g => g.type);
  assert.ok(gestureTypes.includes('grab'), gestureTypes);
  assert.ok(gestureTypes.includes('release') || gestureTypes.includes('throw'), gestureTypes);
  // The laptop lid publishes `kind: 'lid'` joints that map to the lid voice.
  const lidJoint = plans.continuous.find(message => message.kind === 'lid');
  assert.ok(lidJoint, `no lid continuous plan; kinds: ${plans.continuous.map(m => m.kind)}`);
  assert.ok(lidJoint.mapping, 'the lid joint resolved a continuous mapping');

  // --- A real impact: drop the loose cube onto the desk ---------------------
  const cubeProp = physics.props.get('test-cube');
  physics.setPropActive(cubeProp, true);
  cubeProp.body.position.set(1.2, 1.6, 2.75);
  cubeProp.body.velocity.set(0, -2.4, 0);
  cubeProp.body.wakeUp();
  for (let i = 0; i < 40; i++) physics.tick(1 / 120);
  assert.ok(plans.impact.some(plan => plan.play === true),
    'a dropped cube produced a resolved impact plan');

  // --- Events that are impractical to trigger by hand are emitted with the
  // documented payloads and must each resolve a plan. ------------------------
  const body = (material, mass, id) => ({ material: { name: material }, mass, userData: { interactionId: id } });

  // slap (Agent A open-hand strike: the contact sound is the shared `impact`;
  // the gesture still resolves with a material-aware gain)
  const slap = subscriber.handle('slap', {
    objectId: 'wde_77', material: 'plastic', speed: 2, mass: .08
  }, 1);
  assert.equal(slap.type, 'slap');
  assert.ok(slap.gain > 0, 'slap resolved a gesture gain');

  // strain (two-hand effort window)
  const strain = subscriber.handle('strain', {
    objectId: 'desk-monitor', material: 'metal', mass: 4.2, amount: .8, seconds: .5
  }, 1.1);
  assert.equal(strain.kind, 'scrape');
  assert.ok(strain.gain > 0);

  // drop (overload release)
  const drop = subscriber.handle('drop', {
    objectId: 'desk-chair', material: 'wood', mass: 8, reason: 'overload'
  }, 1.2);
  assert.equal(drop.type, 'drop');
  assert.ok(drop.gain > 0, 'drop resolved a gesture gain');

  // catch (grab-assist entry pulse)
  const caught = subscriber.handle('catch', {
    objectId: 'coffee-cup', material: 'ceramic', mass: .3
  }, 1.3);
  assert.ok(caught.cue, 'catch resolved a cue');

  // hand-impact (resolved like an impact)
  const handImpact = subscriber.handle('hand-impact', {
    bodyA: body('wood', 2, 'desk-chair'), bodyB: body('tile', 0, 'floor'),
    materials: ['wood', 'tile'], normalSpeed: 1.2, impulse: .5
  }, 1.4);
  assert.equal(handImpact.play, true);

  // damage + break (Agent B breakables; laptop screen)
  subscriber.handle('damage', {
    objectId: 'Notebook dobrável', component: 'screen', amount: .6, material: 'glass'
  }, 1.5);
  assert.ok(plans.gesture.some(g => g.type === 'damage' && g.component === 'screen'));
  const broke = subscriber.handle('break', {
    objectId: 'Notebook dobrável', component: 'screen', material: 'glass',
    point: { x: 1.4, y: 1, z: 2.7 }, normalSpeed: 3.2
  }, 1.6);
  assert.equal(broke.play, true);
  assert.equal(broke.break, true);

  // liquid (drink from a cup)
  const liquid = subscriber.handle('liquid', {
    objectId: 'desk-water-bottle', kind: 'drink', rate: .3, fill: .5,
    point: { x: 1.1, y: 1.2, z: 2.8 }, material: 'plastic'
  }, 1.7);
  assert.equal(liquid.liquidKind, 'drink');
  assert.ok(liquid.gain > 0);

  // Every documented event type reached the subscriber without throwing.
  subscriber.detach();
  assert.equal(subscriber.subscriptions.length, 0);
});
