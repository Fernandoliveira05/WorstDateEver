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

test('a venue vessel hides its baked liquid and only its glass shell turns see-through', async () => {
  const THREE = await import('three');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const { createLiquidRuntime } = await import('../src/interaction/liquid-runtime.mjs');
  const { interactableProfile } = await import('../src/interaction/profiles.mjs');
  const object = new THREE.Group();
  const mesh = (name, material) => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(.05, .1, .05), material);
    part.name = name;
    object.add(part);
    return part;
  };
  const amber = new THREE.MeshStandardMaterial({ name: 'Boteco_Amber', vertexColors: true });
  const label = new THREE.MeshStandardMaterial({ name: 'Boteco_Flat' });
  const bottle = mesh('Garrafa', [amber, label]);
  const lid = mesh('Tampa', label);
  const baked = mesh('Cerveja', label);
  const profile = { modules: { LiquidContainer: {
    ...cup, center: [0, 0, 0], fillL: .2, shellOpacity: .55,
    shellMaterials: ['Boteco_Amber'], openingCover: ['Tampa', 'Cerveja'] } } };
  const prop = { def: { id: 'bottle' }, active: true, object, profile,
    body: { velocity: new THREE.Vector3(), material: { name: 'glass' } } };
  createLiquidRuntime(THREE, new THREE.Group(), new Map([['bottle', prop]]), createInteractionEvents());
  assert.equal(lid.visible, false);
  assert.equal(baked.visible, false);
  const [shell, opaque] = bottle.material;
  assert.equal(shell.opacity, .55);
  assert.equal(shell.transparent, true);
  assert.equal(shell.depthWrite, false);
  assert.equal(shell.vertexColors, false,
    'baked liquid vertex colours must not tint the whole glass shell');
  assert.equal(shell.color.getHexString(), 'ffffff', 'a clear shell defaults to white');
  assert.equal(amber.vertexColors, true, 'the original mesh material is untouched');
  assert.equal(shell.renderOrder, 2, 'the shell blends after the liquid');
  assert.equal(bottle.renderOrder, 2, 'the mesh, not only its material, draws last');
  assert.equal(opaque, label, 'the label keeps its shared opaque material');
  const surface = object.children.find(child => child.isGroup);
  assert.ok(surface, 'the liquid surface group was added');
  const hull = surface.children.find(child => child.isMesh && child.material.depthWrite);
  assert.equal(hull.renderOrder, 1, 'the liquid is drawn before the shell');

  // Every see-through venue vessel names a shell opacity in the expected range.
  for (const id of ['boteco-tulipa', 'boteco-caipirinha', 'boteco-beer-bottle', 'sushi-sake-bottle',
    'cantina-lemonade-jug', 'cantina-lemonade-glass-1', 'cantina-wine-glass', 'cantina-wine-bottle']) {
    const liquid = interactableProfile(id).modules.LiquidContainer;
    assert.ok(liquid.shellOpacity >= .22 && liquid.shellOpacity <= .6, id);
    assert.ok(liquid.interior.length >= 2 && liquid.fillL < liquid.capacityL, id);
  }
});

test('every glass-material LiquidContainer names a see-through shell', async () => {
  const { INTERACTABLE_IDS, interactableProfile } = await import('../src/interaction/profiles.mjs');
  for (const id of INTERACTABLE_IDS) {
    const modules = interactableProfile(id).modules;
    const liquid = modules.LiquidContainer;
    if (!liquid || modules.MaterialProfile.material !== 'glass') continue;
    assert.ok(Number.isFinite(liquid.shellOpacity) && liquid.shellOpacity >= .22 && liquid.shellOpacity <= .6,
      `${id} needs shellOpacity in .22-.6`);
    if (liquid.shellMaterials !== undefined) {
      assert.ok(Array.isArray(liquid.shellMaterials) && liquid.shellMaterials.length > 0,
        `${id} shellMaterials must name at least one material`);
    }
  }
  // Clear plastic/glass bedroom vessels are not material "glass" in the catalog.
  for (const id of ['desk-water-bottle', 'flower-vase', 'Luminária de lava']) {
    const liquid = interactableProfile(id).modules.LiquidContainer;
    assert.ok(Number.isFinite(liquid.shellOpacity) && liquid.shellOpacity >= .22 && liquid.shellOpacity <= .6, id);
  }
});

test('a coloured shell keeps only its authored pale glass tint', async () => {
  const THREE = await import('three');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const { createLiquidRuntime } = await import('../src/interaction/liquid-runtime.mjs');
  const object = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ name: 'glass', vertexColors: true });
  object.add(new THREE.Mesh(new THREE.BoxGeometry(.05, .1, .05), material));
  const profile = { modules: { LiquidContainer: {
    ...cup, center: [0, 0, 0], fillL: .2, shellOpacity: .3,
    shellMaterials: ['glass'], shellColor: '#f4fafb' } } };
  createLiquidRuntime(THREE, new THREE.Group(), new Map([['bottle', {
    def: { id: 'bottle' }, active: true, object, profile,
    body: { velocity: new THREE.Vector3(), material: { name: 'glass' } } }]]),
  createInteractionEvents());
  const shell = object.children[0].material;
  assert.equal(shell.vertexColors, false);
  assert.equal(shell.color.getHexString(), 'f4fafb');
  assert.equal(shell.opacity, .3);
});

test('the liquid surface keeps the drink colour instead of a near-white cap', async () => {
  const THREE = await import('three');
  const { createLiquidSurface } = await import('../src/interaction/liquid-shader.mjs');
  const colour = 0x560d1f;
  const surface = createLiquidSurface(THREE, { ...cup, color: colour, center: [0, 0, 0] });
  const normal = new THREE.Vector3(0, 1, 0);
  surface.update(new THREE.Vector3(), normal, normal, .05, 0);
  const cap = surface.group.children[1];
  const base = new THREE.Color(colour);
  const white = new THREE.Color(0xffffff);
  const distance = target => Math.hypot(
    cap.material.color.r - target.r,
    cap.material.color.g - target.g,
    cap.material.color.b - target.b);
  assert.ok(distance(base) < distance(white),
    `cap ${cap.material.color.getHexString()} should read as wine, not white`);
});

test('a bottle with a baked body gets a clear inner wall above the fill', async () => {
  const THREE = await import('three');
  const { createLiquidSurface } = await import('../src/interaction/liquid-shader.mjs');
  const surface = createLiquidSurface(THREE, {
    ...cup, center: [0, 0, 0], innerGlass: true
  });
  const normal = new THREE.Vector3(0, 1, 0);
  surface.update(new THREE.Vector3(), normal, normal, .05, 0);
  assert.equal(surface.group.children.length, 3, 'hull + cap + inner glass');
  const air = surface.group.children[2];
  assert.equal(air.material.transparent, true);
  assert.equal(air.material.depthWrite, false);
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>',
    fragmentShader: '#include <color_fragment>' };
  air.material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /edge < -0\.00006/,
    'the inner wall only covers the empty part of the vessel');
  assert.equal(shader.uniforms.liquidOffset.value, .05);
});

test('a leaning vessel keeps the liquid rings in its own frame', async () => {
  const THREE = await import('three');
  const { createLiquidSurface } = await import('../src/interaction/liquid-shader.mjs');
  const rotation = [0, 0, .0998334, .9950042]; // 11.5° about Z
  const surface = createLiquidSurface(THREE, {
    interior: [[-.1, .03], [.1, .03]], center: [.02, 0, -.01], rotation
  });
  assert.deepEqual(surface.group.position.toArray(), [.02, 0, -.01]);
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(surface.group.quaternion.toArray()[i] - rotation[i]) < 1e-6);
});

test('the rendered cap stays below the low rim of a tilted, scaled cup while it pours', async () => {
  const THREE = await import('three');
  const { createLiquidRuntime } = await import('../src/interaction/liquid-runtime.mjs');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const root = new THREE.Group();
  root.scale.set(2, .75, 1.5);
  const object = new THREE.Group();
  object.position.y = 1;
  object.rotation.z = Math.PI / 3;
  root.add(object);
  const prop = { def: { id: 'scaled-cup' }, active: true, object,
    body: { velocity: new THREE.Vector3(), material: { name: 'glass' } },
    profile: { modules: { LiquidContainer: { ...cup, fillL: .49, center: [0, 0, 0] } } } };
  const events = createInteractionEvents();
  let lip;
  events.on('liquid', ({ kind, point }) => { if (kind === 'pour') lip = point; });
  const liquid = createLiquidRuntime(THREE, root, new Map([['scaled-cup', prop]]), events);
  liquid.tick(1 / 72);

  assert.ok(lip);
  assert.ok(prop.liquid.fillL < .49 && prop.liquid.fillL > .4, 'overflow still drains over time');
  const [hull, cap] = object.children[0].children;
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
  hull.material.onBeforeCompile(shader);
  const renderedHeight = shader.uniforms.liquidCenter.value.y + shader.uniforms.liquidOffset.value;
  assert.ok(renderedHeight < lip.y && lip.y - renderedHeight < .001);
  assert.ok(cap.geometry.drawRange.count > 0);
  const point = new THREE.Vector3();
  for (let i = 0; i < cap.geometry.drawRange.count; i++) {
    cap.localToWorld(point.fromBufferAttribute(cap.geometry.attributes.position, i));
    assert.ok(Math.abs(point.y - renderedHeight) < 1e-7);
  }
});

test('the teapot stream leaves from the fixed spout when it is tipped toward the spout', async () => {
  const THREE = await import('three');
  const { createLiquidRuntime } = await import('../src/interaction/liquid-runtime.mjs');
  const { createInteractionEvents } = await import('../src/interaction/events.mjs');
  const { interactableProfile } = await import('../src/interaction/profiles.mjs');
  const root = new THREE.Group();
  const object = new THREE.Group();
  object.position.y = 1;
  root.add(object);
  const profile = interactableProfile('sushi-teapot');
  const prop = { def: { id: 'teapot' }, active: true, object,
    body: { velocity: new THREE.Vector3(), material: { name: 'metal' } }, profile };
  const events = createInteractionEvents();
  const pours = [];
  events.on('liquid', ({ kind, point }) => { if (kind === 'pour') pours.push(point); });
  const liquid = createLiquidRuntime(THREE, root, new Map([['teapot', prop]]), events);
  object.rotation.z = -Math.PI / 3;
  liquid.tick(1 / 72);
  assert.equal(pours.length, 0, 'raising the spout holds the tea');
  object.rotation.z = Math.PI / 3;
  liquid.tick(1 / 72);
  assert.equal(pours.length, 1);
  const { center, outlet } = profile.modules.LiquidContainer;
  const spout = object.localToWorld(new THREE.Vector3(...center).add(new THREE.Vector3(...outlet)));
  assert.ok(pours[0].distanceTo(spout) < 1e-8);
});
