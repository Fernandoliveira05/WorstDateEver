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
    colliders: [{ position: [0.55, .843, -2.21], rotation, shape }],
    props: [], pulls: [], drawers: [], soft: [],
    phone: { id: 'phone' }, door: { id: 'door', shapes: [shape] },
    station: { position: [9, 9, 9], shape }
  };
  // A loose cube to drop and cause a real `impact` event.
  const cube = new THREE.Mesh(new THREE.BoxGeometry(.12, .12, .12),
    new THREE.MeshStandardMaterial({ color: 0xffffff }));
  cube.position.set(.34, 1.3, -2.21);
  root.add(cube);
  data.props.push({ id: 'test-cube', name: 'Cube', shapes: [{
    position: [0, 0, 0], rotation, size: [.12, .12, .12], friction: .6, bounce: .2
  }] });

  const objects = new Map(addBedroomLaptop(THREE, root, data, { yaw: 0 }));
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
  cubeProp.body.position.set(.34, 1.6, -2.21);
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

const impact = (id, point = { x: -1.55, y: .3, z: 4 }) => ({
  objectIdA: id, objectIdB: 'floor', materials: ['metal', 'wood'],
  normalSpeed: 2, impulse: 1, point
});

test('installed audio uses the live clock for impact cooldown and voice expiry', async () => {
  const { installInteractionAudio } = await import('../src/interaction/audio-wiring.mjs');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const context = { currentTime: 0 };
  const events = createInteractionEvents();
  const played = [];
  const audio = installInteractionAudio({ context, events, onImpact: plan => played.push(plan) });
  events.emit('impact', impact('tin'));
  context.currentTime = .31;
  events.emit('impact', impact('tin'));
  assert.equal(played.length, 2);
  context.currentTime = 3;
  audio.update();
  assert.equal(audio.subscriber.resolver.state().voices.length, 0);
});

test('empty cups, released grips, stale joints and room changes retire loops', async () => {
  const { installInteractionAudio } = await import('../src/interaction/audio-wiring.mjs');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const context = { currentTime: 0 };
  const events = createInteractionEvents();
  const audio = installInteractionAudio({ context, events });
  const mixer = audio.subscriber.mixer;
  const commands = [];
  audio.runtime.playContinuous = batch => commands.push(...batch);
  events.emit('liquid', { objectId: 'cup', kind: 'empty', fill: 0, rate: 0 });
  assert.equal(mixer.count, 0);
  assert.ok(commands.some(command => command.action === 'one-shot'));
  events.emit('strain', { objectId: 'chair', amount: 1, mass: 8 });
  assert.ok(mixer.voices.some(voice => voice.id === 'chair' && voice.gain > 0));
  events.emit('release', { objectId: 'chair', hands: 0 });
  assert.ok(mixer.voices.every(voice => voice.gain === 0));
  events.emit('joint', { objectId: 'hinge', kind: 'hinge', velocity: 2 });
  assert.ok(mixer.voices.some(voice => voice.id === 'hinge' && voice.gain > 0));
  for (const time of [.26, .6]) {
    context.currentTime = time;
    audio.update();
  }
  assert.equal(mixer.count, 0);
  events.emit('joint', { objectId: 'hinge', kind: 'hinge', velocity: 2 });
  audio.setRoom('corridor');
  assert.equal(mixer.count, 0);
});

test('venue impacts, doors and chairs reach the audio graph only while mounted', async () => {
  const { installInteractionAudio } = await import('../src/interaction/audio-wiring.mjs');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const { createSceneEvents } = await import('../src/date/scene-profile-runtime.js');
  const { addDynamicBox, addStaticBox, createPhysicsWorld } = await import('../src/physics-world.mjs');
  const events = createInteractionEvents();
  const venue = createInteractionEvents();
  const world = createPhysicsWorld();
  createSceneEvents(world, venue);
  const box = addDynamicBox(world, { size: [.2, .2, .2], position: [0, 1, 0], mass: 1 });
  box.userData.interactionId = 'venue-box';
  addStaticBox(world, [4, .1, 4], [0, -.05, 0]);
  const played = [];
  const levels = [];
  const commands = [];
  const audio = installInteractionAudio({ events, context: { currentTime: 1 },
    onImpact: (_, hit) => played.push(hit.objectIdA ?? hit.objectIdB) });
  audio.runtime.playContinuous = batch => commands.push(...batch);
  audio.attachBus(venue);
  audio.setVenueMusic({ setFeeling: feeling => levels.push(feeling.level) });
  for (let i = 0; i < 72; i++) world.step(1 / 72);
  venue.emit('joint', { objectId: 'venue-door-restroom', kind: 'hinge', velocity: 2 });
  venue.emit('impact', { ...impact('chair'), finish: 'scrape', normalSpeed: .4, massA: 7.5 });
  audio.update();
  assert.deepEqual(played, ['venue-box']);
  assert.ok(commands.some(command => command.kind === 'hinge'));
  assert.ok(commands.some(command => command.kind === 'scrape'));
  assert.ok(levels[0] < 1);
  audio.detachBus(venue);
  venue.emit('impact', impact('unmounted'));
  events.emit('impact', impact('bedroom'));
  assert.deepEqual(played, ['venue-box', 'bedroom']);
});

test('the bedroom portal attenuates corridor impacts and updates the actual continuous voice', async () => {
  const { installInteractionAudio } = await import('../src/interaction/audio-wiring.mjs');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const context = { currentTime: 0 };
  const events = createInteractionEvents();
  const audio = installInteractionAudio({ context, events, room: 'bedroom' });
  const played = [];
  const targets = new Map();
  audio.runtime.playImpact = (_, { occlusion }) => played.push(occlusion);
  audio.runtime.setOcclusion = (key, value) => targets.set(key, value);
  events.emit('impact', impact('corridor-tin'));
  events.emit('joint', { objectId: 'corridor-door', kind: 'hinge', velocity: 2, point: impact().point });
  audio.update();
  const key = audio.subscriber.mixer.voices[0].key;
  const closed = targets.get(key);
  audio.setDoorOpen(1);
  context.currentTime = .1;
  events.emit('impact', impact('other-corridor-tin'));
  audio.update();
  assert.ok(20 * Math.log10(played[1].gain / played[0].gain) >= 6);
  assert.ok(played[0].lowpassHz < played[1].lowpassHz);
  assert.ok(closed.gain < targets.get(key).gain);
});

test('the date relationship state drives the venue music emotion layers', async () => {
  const { installInteractionAudio } = await import('../src/interaction/audio-wiring.mjs');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const events = createInteractionEvents();
  const relationships = [];
  const audio = installInteractionAudio({
    events, context: { currentTime: 1 },
    venueMusic: { setFeeling() {}, setRelationship: relationship => relationships.push(relationship) }
  });
  audio.update(1 / 72, { relationship: { interest: 90, awkwardness: 5, patience: 90, safety: 90 } });
  assert.equal(relationships.length, 1, 'relationship reaches the venue music');
  assert.equal(relationships[0].interest, 90);
  audio.update(1 / 72, { relationship: { interest: 5, awkwardness: 95, patience: 10, safety: 10 } });
  assert.equal(relationships.at(-1).awkwardness, 95);
  // No relationship on the frame -> no call, no throw.
  audio.update(1 / 72, {});
  assert.equal(relationships.length, 2);
});

test('the impact graph applies portal gain and low-pass to the dry path and reverb send', async () => {
  const { createPhysicsAudioRuntime, runtimeOcclusion } = await import('../src/interaction/audio-runtime.mjs');
  const parameter = () => ({
    value: 0,
    setValueAtTime(value) { this.value = value; },
    setTargetAtTime(value) { this.value = value; },
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {}
  });
  const node = () => ({
    connections: [],
    gain: parameter(), frequency: parameter(), Q: parameter(),
    threshold: parameter(), knee: parameter(), ratio: parameter(), attack: parameter(), release: parameter(),
    connect(target) { this.connections.push(target); return target; },
    disconnect() {}, start() {}, stop() {}
  });
  const panners = [], filters = [], gains = [];
  const context = {
    currentTime: 0, sampleRate: 256,
    createGain: () => { const gain = node(); gains.push(gain); return gain; },
    createPanner: () => { const panner = node(); panners.push(panner); return panner; },
    createBiquadFilter: () => { const filter = node(); filters.push(filter); return filter; },
    createDynamicsCompressor: node, createConvolver: node, createOscillator: node, createBufferSource: node,
    createBuffer: (_, length) => ({ getChannelData: () => new Float32Array(length) })
  };
  const runtime = createPhysicsAudioRuntime({ context, output: node() });
  runtime.setRoom('bedroom');
  const gainsAndCutoffs = [0, 1].map(doorOpen => {
    const occlusion = runtimeOcclusion({ sourceRoom: 'corridor', listenerRoom: 'bedroom', doorOpen });
    runtime.playImpact({ play: true, filter: { frequency: 11000 }, character: { decay: .08 } }, { occlusion, position: [1, 0, 0] });
    const panner = panners.at(-1);
    const transmission = gains.find(gain => gain.connections.includes(panner));
    const lowpass = filters.find(filter => filter.connections.includes(transmission));
    assert.ok(transmission.connections.length > 1, 'reverb send receives the attenuated signal');
    return { gain: transmission.gain.value, cutoff: lowpass.frequency.value };
  });
  const [closed, open] = gainsAndCutoffs;
  assert.ok(20 * Math.log10(open.gain / closed.gain) >= 6);
  assert.ok(closed.cutoff < open.cutoff);
  runtime.dispose();
});

test('a heavy object strained in mid-air does not scrape; against a surface it does', async () => {
  const { createInteractionAudioSubscriber } = await import('../src/interaction/interaction-audio-bus.mjs');
  const subscriber = createInteractionAudioSubscriber({ now: 0 });
  // Playtest: holding the 8 kg chair up played a floor-drag scrape.
  const lifted = subscriber.handle('strain', { objectId: 'desk-chair', material: 'wood', mass: 8, amount: 1, touching: false }, 1);
  assert.equal(lifted.kind, 'scrape');
  assert.equal(lifted.active, false);
  assert.equal(lifted.gain, 0);
  const dragged = subscriber.handle('strain', { objectId: 'desk-chair', material: 'wood', mass: 8, amount: 1, touching: true }, 1.3);
  assert.ok(dragged.active && dragged.gain > 0, 'forced along the floor it scrapes');
});
