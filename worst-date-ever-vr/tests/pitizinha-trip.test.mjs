import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import {
  REDUCED_TIMELINE, TRIP_ASSETS, TRIP_PHASES, TRIP_TIMELINE, glassReady, mentionedObjects, scareAmount, tripStage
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
  assert.ok(TRIP_TIMELINE.sober >= 15 && TRIP_TIMELINE.sober <= 30, 'a short sober start before the trip');
  const T = TRIP_TIMELINE;
  assert.ok(T.sober + T.onset + T.table <= 50, 'mushrooms on the table within the first minute');
  assert.ok(T.sober + T.onset + T.table + T.melt <= 60, 'on the mountain by one minute');
});

test('the trip creeps in: onset, table, melting, then the mountain', () => {
  const phases = [];
  for (let t = 0; t < mountainAt + 5; t += .5) {
    const { phase } = tripStage(t);
    if (phases.at(-1) !== phase) phases.push(phase);
  }
  assert.deepEqual(phases, ['sober', 'onset', 'table', 'melting', 'mountain']);
  const melt = tripStage(mountainAt - TRIP_TIMELINE.melt / 2);
  assert.equal(melt.table, 1);
  assert.ok(melt.melt > .4 && melt.melt < .6);
  assert.equal(tripStage(mountainAt + 20).mountain, 20);
  for (const phase of ['sober', 'onset', 'table', 'melting', 'mountain', 'returning', 'back'])
    assert.ok(TRIP_PHASES.includes(phase));
});

test('the nightmare creeps in, holds and snaps back in a blink, twice', () => {
  const { scareAfter, scareLength, secondScareAfter } = TRIP_TIMELINE;
  assert.equal(scareAmount(scareAfter - 1), 0);
  assert.ok(scareAmount(scareAfter + 1) > 0 && scareAmount(scareAfter + 1) < 1);
  assert.equal(scareAmount(scareAfter + 5), 1);
  assert.ok(scareAmount(scareAfter + scareLength - .06) < 1);
  assert.equal(scareAmount(scareAfter + scareLength + .01), 0);
  assert.equal(scareAmount(secondScareAfter + 5), 1);
  assert.equal(scareAmount(scareAfter + 5, { allowed: false }), 0, 'never during a minigame');
  // Reduced effects: one short scare only.
  assert.equal(scareAmount(TRIP_TIMELINE.secondScareAfter + 2, { reduced: true }), 0);
  assert.ok(REDUCED_TIMELINE.scareLength < TRIP_TIMELINE.scareLength);
});

test('the glass only glows on the mountain, never mid-scare, and three sips bring the venue back', () => {
  assert.equal(glassReady(TRIP_TIMELINE.glassAfter - 1, 0), false);
  assert.equal(glassReady(TRIP_TIMELINE.glassAfter + 1, 0), true);
  assert.equal(glassReady(TRIP_TIMELINE.secondScareAfter + 5, 0), false);
  assert.equal(glassReady(TRIP_TIMELINE.glassAfter + 1, 3), false);
  assert.equal(tripStage(mountainAt + 60, { sips: 1 }).phase, 'returning');
  assert.equal(tripStage(mountainAt + 60, { sips: 3 }).phase, 'back');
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
