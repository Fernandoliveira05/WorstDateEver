import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import {
  REDUCED_TIMELINE, TRIP_ASSETS, TRIP_PHASES, TRIP_TIMELINE, glassReady, mentionedObjects, returnSteps, scareAmount, scareLunge, tripStage
} from '../src/date/pitizinha-trip.js';
import { candies, candyAtmosphere, candyById, secretCandies } from '../src/candies.mjs';
import { initialState, transition } from '../src/game-machine.mjs';
import { SECRET_STASH } from '../src/bedroom-secret-stash.js';
import { contract } from '../server/src/contracts.mjs';

const mountainAt = TRIP_TIMELINE.sober + TRIP_TIMELINE.onset + TRIP_TIMELINE.table + TRIP_TIMELINE.melt;

test('pitizinha is a hidden easter egg: never sold, eaten from the drawer, date starts sober', () => {
  assert.deepEqual(Object.keys(candies), ['pacoca', 'tamarindo', 'morango', 'hortela'], 'the machine candies are unchanged');
  assert.deepEqual(Object.keys(secretCandies), ['pitizinha']);
  assert.equal(candyById('pitizinha').secret, true);
  assert.equal(SECRET_STASH.candy, 'pitizinha');
  assert.equal(SECRET_STASH.id, 'candy-pitizinha');
  const hub = { ...initialState(), phase: 'prep', matchId: 'bia' };
  assert.equal(transition(hub, { type: 'EAT_CANDY', value: 'pitizinha' }).candy, 'pitizinha');
  assert.ok(Object.values(candyAtmosphere('pitizinha')).every(value => value === 0));
  for (const t of [0, 10, TRIP_TIMELINE.sober - .01]) assert.equal(tripStage(t).phase, 'sober');
  assert.ok(TRIP_TIMELINE.sober <= 30, 'a short sober start before the trip');
  const T = TRIP_TIMELINE;
  assert.ok(T.sober + T.onset + T.table <= 50, 'mushrooms on the table within the first minute');
  assert.ok(T.sober + T.onset + T.table + T.melt <= 60, 'on the mountain by one minute');
});

test('30 s of a normal date, a 10 s intro, 30 s of mushrooms, then a slow way back', () => {
  const T = TRIP_TIMELINE;
  assert.equal(T.sober, 30);
  assert.ok(T.onset + T.table + T.melt <= 10, 'the intro lasts at most 10 s');
  assert.equal(T.mountain, 30);
  const phases = [];
  for (let t = 0; t < mountainAt + T.mountain + T.returning + 5; t += .25) {
    const { phase } = tripStage(t);
    if (phases.at(-1) !== phase) phases.push(phase);
  }
  assert.deepEqual(phases, ['sober', 'onset', 'table', 'melting', 'mountain', 'returning', 'back']);
  assert.equal(tripStage(29.9).phase, 'sober');
  assert.equal(tripStage(40).phase, 'mountain');
  assert.equal(tripStage(69.9).phase, 'mountain');
  assert.equal(tripStage(mountainAt + 20).mountain, 20);
  // The way back is gradual: the date first, the room last.
  const half = tripStage(mountainAt + T.mountain + T.returning / 2);
  assert.equal(half.phase, 'returning');
  const [date, floor, room] = returnSteps(half.returning);
  assert.ok(date > floor && floor > room && room > 0 && date <= 1);
  assert.deepEqual(returnSteps(1), [1, 1, 1]);
  for (const phase of ['sober', 'onset', 'table', 'melting', 'mountain', 'scare', 'returning', 'back'])
    assert.ok(TRIP_PHASES.includes(phase));
});

test('the nightmare blacks out the screen for 5 s while the face lunges, then snaps back', () => {
  const { scareAfter, scareLength } = TRIP_TIMELINE;
  assert.equal(scareLength, 5);
  assert.ok(scareAfter > 0 && scareAfter + scareLength < TRIP_TIMELINE.mountain, 'inside the mushroom world');
  assert.equal(scareAmount(scareAfter - .1), 0);
  assert.equal(scareAmount(scareAfter + .5), 1, 'black almost at once');
  assert.equal(scareAmount(scareAfter + 4), 1);
  assert.equal(scareAmount(scareAfter + scareLength + .01), 0);
  assert.equal(scareAmount(scareAfter + 2, { allowed: false }), 0, 'never during a minigame');
  assert.ok(scareLunge(scareAfter + 1) < scareLunge(scareAfter + 3));
  assert.ok(scareLunge(scareAfter + 3) < .4, 'a slow creep first');
  assert.ok(scareLunge(scareAfter + scareLength - .05) > .95, 'then right in the face');
  assert.equal(glassReady(), false, 'no glass: the return is automatic');
  assert.equal(REDUCED_TIMELINE.scareLength, 5);
});

test('what the date mentions pops into the sky', () => {
  assert.deepEqual(mentionedObjects('Eu tava te contando do Paçoca, meu cachorro. Ele é enorme.'), ['dog']);
  assert.deepEqual(mentionedObjects('A pizza daqui é a melhor da cidade'), ['pizza']);
  assert.deepEqual(mentionedObjects('Tenho dois gatos em casa'), ['cat']);
  assert.deepEqual(mentionedObjects('Que noite agradável'), []);
});

test('trip assets ship with the build and the voice contract accepts the trip state', () => {
  assert.ok(statSync(new URL('../public/' + TRIP_ASSETS.model, import.meta.url)).size > 100000);
  for (const [key, source] of Object.entries(TRIP_ASSETS)) {
    if (key === 'model') continue;
    assert.ok(existsSync(new URL('../public/' + source.slice('file:'.length), import.meta.url)), source);
  }
  const world = { event: null, actors: [], held: [], trip: { phase: 'mountain', sips: 0 } };
  const packet = { type: 'date.context', sessionId: 's', turnId: 1, actions: [], world };
  const valid = contract('date-context');
  assert.ok(valid(packet), JSON.stringify(valid.errors));
  assert.equal(valid({ ...packet, world: { ...world, trip: { phase: 'dancing' } } }), false);
});

test('the Pitizinha sachet rests inside the nightstand drawer, on the floor and against the back', async () => {
  const { readFileSync } = await import('node:fs');
  const { stashSpot } = await import('../src/bedroom-secret-stash.js');
  const scene = JSON.parse(readFileSync(new URL('../public/assets/bedroom/scene.json', import.meta.url)));
  const drawer = scene.drawers.find(item => item.id === SECRET_STASH.drawer);
  assert.ok(drawer, 'the nightstand drawer exists');
  assert.equal(scene.pulls.find(pull => pull.drawer === SECRET_STASH.drawer)?.name, 'Gaveta do criado-mudo');
  const [x, y, z] = stashSpot(scene);
  const [w, h, d] = SECRET_STASH.size;
  const floor = drawer.shapes.filter(shape => shape.size[1] < .03)
    .sort((a, b) => b.size[0] * b.size[2] - a.size[0] * a.size[2])[0];
  const top = floor.position[1] + floor.size[1] / 2;
  assert.ok(y - h / 2 >= top && y - h / 2 < top + .01, 'sits on the tray floor');
  assert.ok(Math.abs(x - floor.position[0]) + w / 2 < floor.size[0] / 2, 'between the side walls');
  assert.ok(Math.abs(z - floor.position[2]) + d / 2 < floor.size[2] / 2, 'inside the tray depth');
});
