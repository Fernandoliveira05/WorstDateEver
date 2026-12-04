import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiquidVolume, createSlosh, liquidFlow, rimOutlet } from '../src/interaction/liquid.mjs';

const cup = { interior: [[0, .04], [.1, .04]], capacityL: .5, pourable: true, drinkable: true };

test('bisection conserves the liquid volume as the vessel rotates', () => {
  const model = createLiquidVolume(cup);
  for (const angle of [0, .1, .6, 1.2, Math.PI / 2, 2, Math.PI]) {
    const section = model.section([Math.sin(angle), Math.cos(angle), 0]);
    for (const fraction of [.08, .25, .5, .9]) {
      const volume = cup.capacityL * fraction;
      assert.ok(Math.abs(section.volumeAt(section.offsetFor(volume)) - volume) < 1e-6);
    }
  }
  assert.ok(Math.abs(model.section([0, 1, 0]).offsetFor(.25) - .05) < 1e-6);
});

test('flow begins at the lowest rim point; tilted flow near the mouth is a drink', () => {
  const normal = [.8, .6, 0];
  const rim = rimOutlet([.1, .04], normal);
  const level = rim[0] * normal[0] + rim[1] * normal[1];
  const options = { delta: .05, up: .6, mouthDistance: .04 };
  assert.deepEqual(rim, [-.04, .1, -0]);
  assert.equal(liquidFlow(cup, .2, level - .005, normal, rim, options), null);
  assert.equal(liquidFlow(cup, .2, level + .01, normal, rim, { ...options, mouthDistance: .1 }).kind, 'pour');
  assert.equal(liquidFlow(cup, .2, level + .01, normal, rim, options).kind, 'drink');
  assert.equal(liquidFlow({ ...cup, drinkable: false }, .2, level + .01, normal, rim, options).kind, 'pour');
  assert.equal(liquidFlow(cup, .001, level + .01, normal, rim, options).amount, .001);
});

test('slosh remains bounded and settles after an acceleration spike', () => {
  const slosh = createSlosh();
  let excursion = 0;
  for (let i = 0; i < 12; i++) {
    assert.ok(Number.isFinite(slosh.step([22, -13, 12], .025)));
    excursion = Math.max(excursion, Math.abs(slosh.slope[0]));
  }
  assert.ok(excursion > .2 && excursion <= .65);
  for (let i = 0; i < 120; i++) slosh.step([0, 0, 0], 1 / 60);
  assert.ok(Math.hypot(...slosh.slope) < .005);
});

test('the bedroom liquid runtime moves poured volume to an opening below the stream', async () => {
  const THREE = await import('three');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const { createLiquidRuntime } = await import('../src/interaction/liquid-runtime.mjs');
  const root = new THREE.Group();
  function vessel(id, y, fillL) {
    const object = new THREE.Group();
    object.position.y = y;
    root.add(object);
    return { def: { id }, active: true, object,
      body: { velocity: new THREE.Vector3(), material: { name: 'glass' } },
      profile: { modules: { LiquidContainer: { ...cup, center: [0, 0, 0], fillL } } } };
  }
  const bottle = vessel('bottle', .32, .17);
  const mug = vessel('mug', 0, 0);
  bottle.object.rotation.x = Math.PI;
  const events = createInteractionEvents();
  const kinds = [];
  events.on('liquid', ({ objectId, kind }) => { if (objectId === 'bottle') kinds.push(kind); });
  const liquid = createLiquidRuntime(THREE, root, new Map([['bottle', bottle], ['mug', mug]]), events);
  for (let i = 0; i < 160; i++) liquid.tick(1 / 120);
  assert.ok(kinds.includes('pour') && kinds.includes('empty'));
  assert.equal(bottle.liquid.fillL, 0);
  assert.ok(Math.abs(mug.liquid.fillL - .17) < 1e-6, mug.liquid.fillL);
});

test('the liquid shader cap spans the full horizontal cross section', async () => {
  const THREE = await import('three');
  const { createLiquidSurface } = await import('../src/interaction/liquid-shader.mjs');
  const surface = createLiquidSurface(THREE, { ...cup, center: [0, 0, 0] });
  const normal = new THREE.Vector3(0, 1, 0);
  surface.update(new THREE.Vector3(), normal, normal, .05, 0);
  const cap = surface.group.children[1].geometry;
  assert.equal(cap.drawRange.count, (24 - 2) * 3);
  assert.ok(cap.attributes.position.count >= cap.drawRange.count);
  for (let i = 0; i < cap.drawRange.count; i++) {
    assert.ok(Math.abs(cap.attributes.position.getY(i) - .05) < 1e-7);
  }
});

test('pouring conserves volume beyond the particle budget, including receiver overflow', async () => {
  const THREE = await import('three');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const { createLiquidRuntime } = await import('../src/interaction/liquid-runtime.mjs');
  const root = new THREE.Group();
  const props = new Map();
  function vessel(id, x, y, fillL, drinkable) {
    const object = new THREE.Group();
    object.position.set(x, y, 0);
    root.add(object);
    const prop = { def: { id }, active: true, object,
      body: { velocity: new THREE.Vector3(), material: { name: 'glass' } },
      profile: { modules: { LiquidContainer: { ...cup, center: [0, 0, 0], fillL, drinkable } } } };
    props.set(id, prop);
    return prop;
  }
  const receivers = [vessel('full', 0, .01, .5, true), vessel('partial', 1, .01, .48, true),
    vessel('empty', 49, .01, 0, true)];
  const sources = Array.from({ length: 50 }, (_, i) => {
    const source = vessel('source-' + i, i, .38, .17, false);
    source.object.rotation.x = Math.PI;
    return source;
  });
  const events = createInteractionEvents();
  let spilled = 0;
  events.on('liquid', event => { if (event.kind === 'spill') spilled += event.amount; });
  const runtime = createLiquidRuntime(THREE, root, props, events);
  for (let i = 0; i < 160; i++) runtime.tick(1 / 120);
  assert.ok(sources.every(source => source.liquid.fillL === 0));
  assert.equal(receivers[0].liquid.drinkable ?? true, true);
  assert.equal(receivers[1].liquid.fillL, .5);
  assert.equal(receivers[1].liquid.drinkable, false);
  assert.ok(Math.abs(receivers[2].liquid.fillL - .17) < 1e-6);
  assert.ok(Math.abs(receivers.reduce((sum, prop) => sum + prop.liquid.fillL, spilled) - (50 * .17 + .98)) < 1e-6);
});
