// The bar's three birds are part of the venue from the start of the date, and
// the thief takes the beer at one fixed point of the date, slowly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { addDynamicBox, createPhysicsWorld } from '../src/physics-world.mjs';
import { BIRD_HEIST_AT_SECONDS, HEIST_TIMING, createBirdHeist } from '../src/date/bird-heist.mjs';
import { BIRD_CLIPS } from '../src/cinematic/bird-animation-controller.js';
import { chooseEligibleEvent, evaluateEventOpportunity, seededRandom } from '../src/date/event-core.mjs';

const content = name => JSON.parse(readFileSync(new URL('../content/shared/' + name + '.json', import.meta.url)));
const meta = JSON.parse(readFileSync(new URL('../public/assets/bird/bird.clips.json', import.meta.url)));
const { events: catalog } = content('events');
const DT = 1 / 30;

// bird.glb stand-in: the rig nodes the controller looks for plus every clip,
// with the authored durations and no tracks.
function fakeTemplate() {
  const scene = new THREE.Group();
  const head = new THREE.Bone(); head.name = 'Head';
  const beak = new THREE.Bone(); beak.name = 'Beak';
  head.add(beak);
  scene.add(head);
  const animations = BIRD_CLIPS.map(name => new THREE.AnimationClip(name, meta.clips[name].seconds, []));
  return { gltf: { scene, animations }, meta };
}

function fakeBottle(world) {
  const position = [0.1608, 0.9075, -0.4651];
  const body = addDynamicBox(world, { size: [0.07, 0.315, 0.07], mass: 0.31, position });
  const mesh = new THREE.Group();
  mesh.visible = true;
  return { id: 'bar-bottle', body, mesh, position, broken: false, owner: null };
}

function setup({ choose = () => true, heistAt, openBeat } = {}) {
  const world = createPhysicsWorld();
  const parent = new THREE.Group();
  const bottle = fakeBottle(world);
  const opened = [];
  const heist = createBirdHeist(THREE, {
    template: fakeTemplate(), parent, world, bottleProp: bottle, choose,
    openBeat: id => { opened.push(id); return openBeat ? openBeat(id) : true; },
    ...(heistAt === undefined ? {} : { heistAt })
  });
  return { heist, world, parent, bottle, opened };
}

// A stand-in for the director's view: date clock, session phase, current beat.
const viewAt = (time, { phase = 'dialogue', beat } = {}) => ({ time, session: { phase }, beat });

function run(heist, seconds, view) {
  for (let t = 0; t < seconds - 1e-9; t += DT) heist.tick(DT, typeof view === 'function' ? view() : view);
}

test('the heist moment is one named constant and every duration is slower than before', () => {
  assert.equal(typeof BIRD_HEIST_AT_SECONDS, 'number');
  assert.ok(BIRD_HEIST_AT_SECONDS > 0 && BIRD_HEIST_AT_SECONDS < 7 * 60);
  // old: steal 1.15, attach .55, hop .8, lift .45, flee 8.2, window 5, leave 3.2
  assert.ok(HEIST_TIMING.STEAL_SECONDS >= 2 * 1.15);
  assert.ok(HEIST_TIMING.ATTACH_AT >= 2 * 0.55);
  assert.ok(HEIST_TIMING.HOP_TOUCHDOWN - HEIST_TIMING.HOP_LIFTOFF >= 2 * 0.8 * 0.7, 'hop is at least ~1.4x longer');
  assert.ok(HEIST_TIMING.LIFT_SECONDS >= 2 * 0.45);
  assert.ok(HEIST_TIMING.FLEE_SECONDS >= 14);
  assert.ok(HEIST_TIMING.WINDOW_SECONDS >= 8);
  assert.ok(HEIST_TIMING.LEAVE_SECONDS > 3.2);
  assert.ok(HEIST_TIMING.ATTACH_AT < HEIST_TIMING.STEAL_SECONDS);
  assert.ok(HEIST_TIMING.WINDOW_SECONDS < HEIST_TIMING.FLEE_SECONDS);
});

test('the three birds are in the bar from the first tick, resting beside the table', () => {
  const { heist, parent } = setup();
  assert.equal(heist.state().phase, 'idle');
  heist.tick(DT, viewAt(0, { phase: 'waiting' }));
  const state = heist.state();
  assert.equal(state.phase, 'ambient');
  assert.equal(state.birds, 3);
  assert.equal(parent.children.length, 3);
  assert.ok(parent.children.every(bird => bird.visible));
  assert.equal(heist.active(), false, 'the bottle is not locked while the birds are only resting');
  assert.equal(heist.ambient(), true);
  const table = { minX: -0.345, maxX: 0.345, minZ: -0.62, maxZ: 0.08, top: 0.75 };
  const date = [0, -0.82], player = [0, 0.28], bottle = [0.1608, -0.4651];
  const away = (p, q, r) => Math.hypot(p[0] - q[0], p[2] - q[1]) >= r;
  for (const bird of state.flock) {
    const [x, y, z] = bird.position;
    const onTable = x > table.minX - 0.1 && x < table.maxX + 0.1 && z > table.minZ - 0.1 && z < table.maxZ + 0.1;
    assert.equal(onTable, false, `${bird.name} must not rest on or against the table at ${bird.position}`);
    assert.ok(away(bird.position, date, 0.65), `${bird.name} clear of the date`);
    assert.ok(away(bird.position, player, 0.7), `${bird.name} clear of the player`);
    assert.ok(away(bird.position, bottle, 0.3), `${bird.name} clear of the beer`);
    assert.ok(x > 0.4, `${bird.name} sits on the open street side, clear of the waiter and visitor routes`);
    assert.ok(y >= 0 && y < 0.7, `${bird.name} rests on the ground or the planter ledge`);
  }
  assert.ok(state.flock[0].position[0] > 0.9 && state.flock[0].position[1] < 0.7, 'the thief rests on the planter ledge beside the table, not on it');
  assert.deepEqual(state.thief.holding, null);
  assert.ok(state.bottle.present && !state.bottle.attached);
});

test('ambient birds keep looking around without leaving their spots, until the scheduled time', () => {
  const { heist, opened } = setup();
  const seen = new Set();
  heist.tick(DT, viewAt(5));
  const start = heist.state().flock.map(bird => bird.position);
  for (let t = 5; t < 60; t += 0.5) {
    run(heist, 0.5, viewAt(t));
    for (const bird of heist.state().flock) seen.add(bird.clip);
  }
  const end = heist.state();
  assert.equal(end.phase, 'ambient');
  assert.deepEqual(end.flock.map(bird => bird.position), start);
  assert.ok(seen.has('Head_Turn') && (seen.has('Idle') || seen.has('Perch_Idle')), [...seen].join());
  assert.deepEqual(opened, [], 'no heist before its time');
});

test('the heist starts once, at the scheduled date time, and not before', () => {
  const { heist, opened } = setup();
  run(heist, 1, viewAt(BIRD_HEIST_AT_SECONDS - 0.5));
  assert.equal(heist.state().phase, 'ambient');
  assert.deepEqual(opened, []);
  heist.tick(DT, viewAt(BIRD_HEIST_AT_SECONDS));
  assert.deepEqual(opened, ['bird_heist']);
  assert.equal(heist.state().phase, 'arrive');
  assert.equal(heist.active(), true);
  // The thief is the only bird that moves at first.
  const state = heist.state();
  assert.equal(state.birds, 3);
});

test('the scheduled heist waits for a free slot: it never opens over another world event', () => {
  let beat = { definition: { id: 'water_spill' }, phase: 'choice_window' };
  const { heist, opened } = setup();
  run(heist, 3, () => viewAt(BIRD_HEIST_AT_SECONDS + 5, { beat }));
  assert.deepEqual(opened, []);
  assert.equal(heist.state().phase, 'ambient');
  beat = undefined;
  heist.tick(DT, viewAt(BIRD_HEIST_AT_SECONDS + 9, { beat }));
  assert.deepEqual(opened, ['bird_heist']);
  assert.equal(heist.state().phase, 'arrive');
});

test('the scheduled heist waits while the director refuses the beat or the beer is not on the table', () => {
  let allow = false;
  const { heist, opened, bottle } = setup({ openBeat: () => allow });
  run(heist, 1, viewAt(BIRD_HEIST_AT_SECONDS + 1));
  assert.equal(heist.state().phase, 'ambient');
  assert.ok(opened.length >= 1);
  const before = opened.length;
  bottle.owner = 'right'; // the player is holding the bottle
  allow = true;
  run(heist, 1, viewAt(BIRD_HEIST_AT_SECONDS + 2));
  assert.equal(opened.length, before, 'does not even ask while the bottle is in a hand');
  bottle.owner = null;
  heist.tick(DT, viewAt(BIRD_HEIST_AT_SECONDS + 3));
  assert.equal(heist.state().phase, 'arrive');
});

test('QA start() runs the heist from the ambient state immediately', () => {
  const { heist } = setup();
  assert.equal(heist.canStart(), false, 'nothing spawned yet');
  heist.tick(DT, viewAt(12));
  assert.equal(heist.canStart(), true);
  assert.equal(heist.begin(), true);
  assert.equal(heist.state().phase, 'arrive');
  assert.equal(heist.begin(), false, 'cannot start twice');
});

test('a full heist runs at the slow pace and fires exactly once', () => {
  const choices = [];
  const { heist, opened, bottle, world } = setup({ choose: id => { choices.push(id); return true; } });
  const t0 = BIRD_HEIST_AT_SECONDS;
  heist.tick(DT, viewAt(t0 - 1)); // spawns the ambient birds
  heist.tick(DT, viewAt(t0));
  assert.equal(heist.state().phase, 'arrive');
  const timeline = {};
  let elapsed = 0;
  let last = 'arrive';
  while (heist.state().phase !== 'done' && elapsed < 90) {
    heist.tick(DT, viewAt(t0 + elapsed + DT));
    elapsed += DT;
    const phase = heist.state().phase;
    if (phase !== last) { timeline[phase] = elapsed; last = phase; }
  }
  const { ARRIVE_SECONDS, PERCH_PAUSE_SECONDS, STEAL_SECONDS, FLEE_SECONDS } = HEIST_TIMING;
  const near = (a, b) => Math.abs(a - b) < 0.15;
  assert.ok(near(timeline.steal, ARRIVE_SECONDS + PERCH_PAUSE_SECONDS), JSON.stringify(timeline));
  assert.ok(near(timeline.flee, ARRIVE_SECONDS + PERCH_PAUSE_SECONDS + STEAL_SECONDS), JSON.stringify(timeline));
  assert.ok(near(timeline.leave, timeline.flee + HEIST_TIMING.WINDOW_SECONDS), 'the window lasts WINDOW_SECONDS');
  assert.ok(near(timeline.done, timeline.flee + FLEE_SECONDS), 'the flight lasts FLEE_SECONDS');
  assert.deepEqual(choices, ['escaped']);
  assert.equal(heist.state().outcome, 'escaped');
  assert.equal(heist.state().birds, 0);
  assert.equal(bottle.mesh.visible, false, 'the bottle left with the thief');
  assert.equal(world.bodies.includes(bottle.body), false);
  // Long after: nothing starts again.
  run(heist, 20, viewAt(t0 + 200));
  run(heist, 5, viewAt(t0 + 300));
  assert.deepEqual(opened, ['bird_heist']);
  assert.equal(heist.state().phase, 'done');
  assert.equal(heist.state().birds, 0);
});

test('the window is long enough to react and the bottle is only drawn out slowly', () => {
  const { heist, bottle } = setup();
  heist.tick(DT, viewAt(20));
  heist.begin();
  let flee = null;
  for (let t = 0; t < 30 && !flee; t += DT) {
    heist.tick(DT, viewAt(20 + t));
    if (heist.state().phase === 'flee') flee = true;
  }
  assert.ok(flee);
  assert.equal(heist.windowOpen(), true);
  const rest = bottle.body.position.y;
  run(heist, HEIST_TIMING.LIFT_SECONDS * 0.4, viewAt(40));
  const early = bottle.body.position.y - rest;
  run(heist, HEIST_TIMING.LIFT_SECONDS, viewAt(41));
  assert.ok(bottle.body.position.y - rest > early, 'still rising after the early part of the lift');
  run(heist, HEIST_TIMING.WINDOW_SECONDS - HEIST_TIMING.LIFT_SECONDS * 1.4 - 0.5, viewAt(42));
  assert.equal(heist.windowOpen(), true, 'still open just before WINDOW_SECONDS');
  run(heist, 1, viewAt(50));
  assert.equal(heist.windowOpen(), false);
});

test('hitting the thief in the window drops the bottle and lets the birds leave', () => {
  const choices = [];
  const { heist, bottle } = setup({ choose: id => { choices.push(id); return true; } });
  heist.tick(DT, viewAt(20));
  heist.begin();
  for (let t = 0; t < 30 && heist.state().phase !== 'flee'; t += DT) heist.tick(DT, viewAt(20 + t));
  assert.equal(heist.hit('recover', 'right'), true);
  assert.deepEqual(choices, ['recover']);
  assert.equal(heist.state().thief.ragdoll, true);
  assert.equal(heist.state().bottle.attached, false);
  assert.equal(bottle.body.type, CANNON.Body.DYNAMIC);
  for (let t = 0; t < 40 && heist.state().phase !== 'done'; t += DT) heist.tick(DT, viewAt(60 + t));
  assert.equal(heist.state().phase, 'done');
  assert.equal(heist.state().birds, 0);
  assert.equal(heist.hit('recover'), false);
});

test('a hit before the steal completes is refused', () => {
  const { heist } = setup();
  heist.tick(DT, viewAt(20));
  heist.begin();
  run(heist, 2, viewAt(21));
  assert.equal(heist.windowOpen(), false);
  assert.equal(heist.hit('punish'), false);
});

test('the date ending before the heist sends the ambient birds away and removes them', () => {
  const { heist, parent, opened } = setup();
  run(heist, 2, viewAt(30));
  assert.equal(heist.state().birds, 3);
  heist.tick(DT, viewAt(31, { phase: 'ending' }));
  assert.equal(heist.state().phase, 'depart');
  run(heist, HEIST_TIMING.DEPART_SECONDS + 1, viewAt(32, { phase: 'completed' }));
  assert.equal(heist.state().phase, 'done');
  assert.equal(heist.state().birds, 0);
  assert.equal(parent.children.length, 0);
  assert.deepEqual(opened, []);
});

test('leaving the dialogue mid-heist cancels it and puts the unstolen bottle back', () => {
  const { heist, parent, bottle, world } = setup();
  heist.tick(DT, viewAt(20));
  heist.begin();
  run(heist, HEIST_TIMING.ARRIVE_SECONDS + HEIST_TIMING.PERCH_PAUSE_SECONDS + HEIST_TIMING.ATTACH_AT + 0.2, viewAt(25));
  assert.equal(heist.state().bottle.attached, true, 'the thief already holds the bottle');
  heist.tick(DT, viewAt(40, { phase: 'ending' }));
  assert.equal(heist.state().phase, 'done');
  assert.equal(heist.state().birds, 0);
  assert.equal(parent.children.length, 0);
  assert.equal(bottle.mesh.visible, true);
  assert.equal(bottle.body.type, CANNON.Body.DYNAMIC);
  assert.ok(world.bodies.includes(bottle.body));
  assert.ok(Math.abs(bottle.body.position.y - bottle.position[1]) < 1e-6);
  assert.equal(heist.state().bottle.attached, false);
});

test('leaving the dialogue after the steal removes the bird and the stolen bottle', () => {
  const { heist, parent, bottle } = setup();
  heist.tick(DT, viewAt(20));
  heist.begin();
  for (let t = 0; t < 30 && heist.state().phase !== 'flee'; t += DT) heist.tick(DT, viewAt(20 + t));
  heist.tick(DT, viewAt(40, { phase: 'ending' }));
  assert.equal(heist.state().phase, 'done');
  assert.equal(parent.children.length, 0);
  assert.equal(bottle.mesh.visible, false);
});

test('dispose removes the birds and restores a bottle that was never given back', () => {
  const { heist, parent, bottle, world } = setup();
  heist.tick(DT, viewAt(20));
  heist.begin();
  run(heist, 8, viewAt(21));
  heist.dispose();
  assert.equal(parent.children.length, 0);
  assert.equal(bottle.mesh.visible, true);
  assert.ok(world.bodies.includes(bottle.body));
  heist.tick(DT, viewAt(30));
  assert.equal(parent.children.length, 0, 'a disposed heist never spawns again');
});

test('the random scheduler never picks the scripted bird_heist', () => {
  const event = catalog.find(item => item.id === 'bird_heist');
  assert.equal(event.scripted, true);
  const relationship = { interest: 50, awkwardness: 20, patience: 70, safety: 100 };
  for (let seed = 1; seed <= 300; seed++) {
    const pick = evaluateEventOpportunity({ catalog, venueId: 'bar', personaId: 'luiza', time: 200, talkTurns: 6,
      relationship, rand: seededRandom(seed), config: { opportunityChance: 1, minimumGapSeconds: 0, maximumEvents: 9 } });
    assert.notEqual(pick?.id, 'bird_heist');
    const any = chooseEligibleEvent({ catalog, venueId: 'bar', rand: seededRandom(seed) });
    assert.notEqual(any?.id, 'bird_heist');
  }
});
