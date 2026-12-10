// Structural Quest 2 performance rules for the date transition and the night
// bedroom. The timing side lives in `npm run perf` (tools/perf/run.mjs); these
// tests pin the rules that make those timings possible.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  HOLD_LAYER, MAX_TEXTURE_SIZE, cappedSize, collectTextures, lightFreeChunks, textureSize, warmVenue
} from '../src/date/venue-warmup.mjs';
import { BEDROOM_LIGHT_CAPS, MIRROR_LAYER, REALTIME_LIGHT_CAPS, createLightBudget, lightKind, planLightBudget, venueLightCaps } from '../src/light-budget.mjs';
import { VERTEX_LIGHT_SLOTS, writeVertexLights } from '../src/vertex-lights.mjs';
import { shareSkeletons } from '../src/date/skeleton-share.mjs';
import { BUDGETS, checkBudget } from '../tools/perf/budgets.mjs';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

// --- date mount ---------------------------------------------------------------

test('mounting a venue detaches the bedroom graph and its lights', () => {
  const main = source('src/main.js');
  const change = main.slice(main.indexOf('    change(controller) {'), main.indexOf('    seat(position, height) {'));
  assert.ok(change.length > 0, 'the coordinator change() hook exists');
  const mount = change.slice(change.indexOf('if (stage) {'), change.indexOf('} else {'));
  assert.match(mount, /root\.removeFromParent\(\)/, 'the bedroom root (and every bedroom light) leaves the scene');
  assert.match(mount, /scene\.object3D\.add\(stage\)/);
  assert.match(change.slice(change.indexOf('} else {')), /room\.object3D\.add\(root\)/, 'returning re-attaches the bedroom');
  assert.doesNotMatch(change, /const previous = /, 'no shadowing of the controller-button Map (it threw on the first date)');
});

test('the bedroom physics world does not step while a date is mounted', () => {
  const main = source('src/main.js');
  const tick = main.slice(main.indexOf('  function tick(delta) {'));
  const dateBranch = tick.indexOf('if (date.active()) {');
  const early = tick.indexOf('return;', dateBranch);
  const step = tick.indexOf('scenePhysics.tick(delta');
  assert.ok(dateBranch > 0 && early > dateBranch && step > early,
    'the date branch returns before scenePhysics.tick');
});

test('a date renders without the real-time shadow pass unless asked for', () => {
  const main = source('src/main.js');
  assert.match(main, /const DATE_SHADOWS = startupOptions\.has\('dateShadows'\)/);
  assert.doesNotMatch(main, /shadowMap\.enabled = true;/);
});

test('the coordinator holds the fade at black until the warm-up resolves', () => {
  const coordinator = source('src/date/coordinator.js');
  assert.match(coordinator, /holdForWarmup\(stage\.group\)/);
  assert.match(coordinator, /if \(!cut\.hold\) cut\.time \+= dt;/);
});

// --- venue warm-up ------------------------------------------------------------

function fakeRenderer({ readyAfter = 2 } = {}) {
  const programs = [];
  const calls = { compile: [], init: [], firstUse: 0 };
  const renderer = {
    calls,
    debug: { checkShaderErrors: true },
    shaderChecks: [],
    capabilities: { getMaxAnisotropy: () => 8 },
    info: { programs },
    initTexture(texture) { calls.init.push(texture); },
    compile(chunk, camera, scene) {
      calls.compile.push({ chunk, mask: camera.layers.mask, scene });
      let polls = 0;
      programs.push({
        isReady: () => ++polls >= readyAfter,
        getUniforms() { calls.firstUse++; renderer.shaderChecks.push(renderer.debug.checkShaderErrors); },
        getAttributes() {}
      });
    }
  };
  return renderer;
}

test('warmVenue compiles with the real layers, renders only the fade meanwhile, then restores the camera', async () => {
  const scene = new THREE.Scene();
  const venue = new THREE.Group();
  const texture = new THREE.Texture();
  venue.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: texture })));
  venue.add(new THREE.PointLight());
  const props = new THREE.Group();
  props.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  venue.add(props);
  scene.add(venue);
  const camera = new THREE.PerspectiveCamera();
  const fade = new THREE.Mesh();
  const renderer = fakeRenderer();
  const masks = [];
  const result = await warmVenue({ renderer, scene, camera, fade, stage: venue,
    nextSlice: async () => { masks.push(camera.layers.mask); } });
  assert.equal(camera.layers.mask, 1, 'camera layers restored');
  assert.ok(fade.layers.isEnabled(HOLD_LAYER), 'the fade stays visible during the hold');
  assert.ok(masks.length > 0 && masks.every(mask => mask === 1 << HOLD_LAYER), 'frames in between only see the fade');
  assert.ok(renderer.calls.compile.every(call => call.mask === 1 && call.scene === scene), 'compiled against the whole scene with real layers');
  assert.ok(renderer.calls.compile.every(({ chunk }) => !chunk.isLight && lightFreeChunks(chunk).includes(chunk)), 'no chunk carries a light');
  assert.deepEqual(renderer.calls.init, [texture]);
  assert.equal(result.compiled, true);
  assert.equal(renderer.calls.firstUse, renderer.info.programs.length, 'every program ran its first use during the hold');
  assert.ok(renderer.shaderChecks.length > 0 && renderer.shaderChecks.every(value => value === false),
    'first use does not fetch driver info logs on the transition frame');
  assert.equal(renderer.debug.checkShaderErrors, true, 'debug logging is restored afterwards');
});

test('warmVenue gives up after its timeout and still restores the camera', async () => {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  const camera = new THREE.PerspectiveCamera();
  let clock = 0;
  const result = await warmVenue({ renderer: fakeRenderer({ readyAfter: Infinity }), scene, camera,
    timeoutMs: 50, now: () => clock, nextSlice: async () => { clock += 10; } });
  assert.equal(result.timedOut, true);
  assert.equal(result.compiled, false);
  assert.equal(camera.layers.mask, 1);
});

test('a background precompile never writes the camera mask (VR loading switches it meanwhile)', async () => {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  const camera = new THREE.PerspectiveCamera();
  let slices = 0;
  await warmVenue({ renderer: fakeRenderer({ readyAfter: 2 }), scene, camera, hold: false, sliceMs: 0,
    nextSlice: async () => { slices++; camera.layers.set(3); } });   // the VR loading screen takes the camera
  assert.ok(slices > 0);
  assert.equal(camera.layers.mask, 1 << 3, 'the loading layer is left alone');
});

test('lightFreeChunks never splits a light into a compiled chunk', () => {
  const root = new THREE.Group();
  const lit = new THREE.Group();
  lit.add(new THREE.PointLight(), new THREE.Mesh());
  const plain = new THREE.Group();
  plain.add(new THREE.Mesh(), new THREE.Mesh());
  root.add(lit, plain);
  const chunks = lightFreeChunks(root);
  assert.ok(chunks.includes(plain));
  assert.ok(!chunks.includes(root) && !chunks.includes(lit));
  for (const chunk of chunks) chunk.traverse(object => assert.ok(!object.isLight));
});

test('venue textures are capped for the Quest and keep their aspect ratio', () => {
  assert.deepEqual(cappedSize({ width: 2048, height: 2048 }), { width: MAX_TEXTURE_SIZE, height: MAX_TEXTURE_SIZE });
  assert.deepEqual(cappedSize({ width: 2048, height: 512 }), { width: 1024, height: 256 });
  assert.deepEqual(cappedSize({ width: 512, height: 300 }), { width: 512, height: 300 });
  assert.equal(textureSize(new THREE.DataTexture(new Uint8Array(4), 1, 1)), null, 'data textures are left alone');
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture(), normalMap: new THREE.Texture() }));
  assert.equal(collectTextures(mesh).length, 2);
});

// --- night lights -------------------------------------------------------------

const bedroomScene = JSON.parse(source('public/assets/bedroom/scene.json'));

// The authored bedroom lights as three would see them (bedroom-scenery.js),
// plus the corridor lamps, the candy-shop light, the phone glow, A-Frame's
// default fill, and the bedside/lava lamps when switched on.
function bedroomLights(night, lampsOn = false) {
  const lights = [];
  for (const def of bedroomScene.lights) {
    const light = def.type === 'Directional' ? new THREE.DirectionalLight() : def.type === 'Spot' ? new THREE.SpotLight() : new THREE.PointLight();
    light.position.fromArray(def.position);
    light.castShadow = Boolean(def.shadow && !def.night);
    light.intensity = def.intensity;
    const nearRoom = light.position.distanceTo(new THREE.Vector3(0, 1.4, 0)) < 8;
    if ((def.night && !night) || (light.isPointLight && !nearRoom)) continue;
    lights.push(light);
  }
  const phoneGlow = new THREE.PointLight(0xffffff, .06);
  phoneGlow.position.set(.2, 1, -.4);
  // A-Frame's injected default fill: a directional light without shadows.
  const fill = new THREE.DirectionalLight(0xffffff, night ? 0 : 1.88);
  lights.push(phoneGlow, fill);
  if (night) for (const [x, z, intensity] of [[-1.5, 3, 6.1], [-1.5, 6, 3.1], [-2.5, 7, .75]]) {
    const corridor = new THREE.PointLight(0xffffff, intensity);
    corridor.position.set(x, 2.2, z);
    lights.push(corridor);
  }
  if (lampsOn) for (const [x, z] of [[0, -1.7], [1.5, -1.9]]) {
    const lamp = new THREE.PointLight(0xffbc84, .56);
    lamp.position.set(x, 1.4, z);
    lights.push(lamp);
  }
  return lights;
}

const kinds = plan => Object.fromEntries(Object.entries(plan.counts).filter(([, count]) => count > 0).sort());

test('night keeps the same per-kind light counts as day, so no program recompiles', () => {
  const anchor = { x: 0, y: 1.6, z: 0 };
  const day = planLightBudget(bedroomLights(false), anchor);
  const night = planLightBudget(bedroomLights(true), anchor);
  const nightLamps = planLightBudget(bedroomLights(true, true), anchor);
  assert.deepEqual(kinds(night), kinds(day));
  assert.deepEqual(kinds(nightLamps), kinds(day));
  for (const corridor of [{ x: -1.5, y: 1.6, z: 4 }, { x: -2.4, y: 1.6, z: 6.8 }]) {
    assert.deepEqual(kinds(planLightBudget(bedroomLights(true), corridor)), kinds(day), 'walking the corridor swaps lights, not counts');
  }
});

test('night renders at most 5 per-fragment lights and no unshadowed spot', () => {
  const night = planLightBudget(bedroomLights(true, true), { x: 0, y: 1.6, z: 0 });
  const total = Object.values(night.counts).reduce((sum, count) => sum + count, 0);
  assert.ok(total <= 5, `night keeps ${total} lights`);
  assert.equal(night.counts.SpotLight ?? 0, 0, 'street lamps are emissive only');
  assert.equal(night.counts.PointLight, BEDROOM_LIGHT_CAPS.PointLight);
  assert.ok(BUDGETS.night.lights <= 5);
});

test('of the lit lights only the shadowed window sun is per fragment, day and night', () => {
  const anchor = { x: 0, y: 1.6, z: 0 };
  for (const [night, lamps] of [[false, false], [true, false], [true, true]]) {
    const lit = planLightBudget(bedroomLights(night, lamps), anchor);
    const realtime = planLightBudget([...lit.keep], anchor, REALTIME_LIGHT_CAPS, null, { maxRealtime: 1 });
    const kept = [...realtime.keep];
    assert.equal(kept.length, 1, `night=${night} lamps=${lamps}: ${kept.length} per-fragment lights`);
    assert.ok(kept[0].isSpotLight && kept[0].castShadow, 'the window sun stays per fragment');
    assert.equal(realtime.drop.length, lit.keep.size - 1, 'every other lit light moves to the vertex slots');
    assert.ok(realtime.drop.length <= VERTEX_LIGHT_SLOTS, 'and they all fit');
  }
  assert.ok(BUDGETS.night.lights <= 1);
});

test('two shadow casters still leave one per-fragment light', () => {
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.castShadow = true;
  const second = new THREE.SpotLight(0xffffff, .1); second.castShadow = true;
  const plan = planLightBudget([key, second, new THREE.PointLight()], { x: 0, y: 0, z: 0 }, REALTIME_LIGHT_CAPS, null, { maxRealtime: 1 });
  assert.deepEqual([...plan.keep], [key]);
  assert.equal(plan.drop.length, 2);
});

test('the warm-up can compile every kind the real-time slot takes (day sun, night moon spot)', () => {
  const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.castShadow = true;
  const moon = new THREE.SpotLight(0xffffff, 2.5); moon.castShadow = true; moon.position.set(0, 3, 4);
  const scene = new THREE.Scene(); scene.add(sun, moon, new THREE.PointLight());
  scene.updateMatrixWorld(true);
  const budget = createLightBudget({ caps: {}, vertexLights: new Float32Array(VERTEX_LIGHT_SLOTS * 16) });
  assert.deepEqual(budget.realtimeVariants(scene).sort(), ['DirectionalLight+shadow', 'SpotLight+shadow']);
  for (const kind of budget.realtimeVariants(scene)) {
    budget.around(scene, null, () => {
      assert.equal(budget.stats.counts[kind], 1, kind + ' holds the slot while warming');
      assert.equal(Object.values(budget.stats.counts).reduce((a, b) => a + b, 0), 1);
    }, kind);
  }
  // Back to the normal choice afterwards.
  budget.around(scene, null, () => assert.equal(budget.stats.counts['DirectionalLight+shadow'], 1));
});

test('vertex light slots carry the same terms three uses per fragment', () => {
  const buffer = new Float32Array(VERTEX_LIGHT_SLOTS * 16);
  const point = new THREE.PointLight(0xff8000, 2, 3, 2);
  point.position.set(1, 2, 3);
  point.updateMatrixWorld();
  const spot = new THREE.SpotLight(0xffffff, 4, 8, Math.PI / 4, .5, 2);
  spot.position.set(0, 3, 0);
  spot.updateMatrixWorld(); spot.target.updateMatrixWorld();
  const sun = new THREE.DirectionalLight(0xffffff, .5);
  sun.position.set(0, 10, 0);
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  assert.equal(writeVertexLights(buffer, [point, spot, sun]), 3);
  assert.deepEqual([...buffer.slice(0, 4)], [1, 2, 3, 1]);
  assert.ok(Math.abs(buffer[4] - 2) < 1e-6 && Math.abs(buffer[5] - new THREE.Color(0xff8000).g * 2) < 1e-6 && buffer[6] === 0);
  assert.deepEqual([...buffer.slice(8, 10)], [3, 2]);
  assert.equal(buffer[16 + 3], 2, 'spot kind');
  assert.ok(Math.abs(buffer[16 + 10] - Math.cos(Math.PI / 4)) < 1e-6);
  assert.ok(Math.abs(buffer[16 + 11] - Math.cos(Math.PI / 8)) < 1e-6);
  assert.deepEqual([...buffer.slice(16 + 12, 16 + 15)], [0, 1, 0], 'spot axis points at the light');
  assert.deepEqual([...buffer.slice(32, 36)], [0, 1, 0, 3], 'directional: unit vector towards the light');
  assert.equal(writeVertexLights(buffer, []), 0);
  assert.ok(buffer.every(value => value === 0), 'unused slots are off');
});

test('a date renders at most two local lights on top of the two directional fills', () => {
  // Every venue is baked now (lightmap or vertex light); the neon, lanterns
  // and festoons are emissive, so no venue keeps a spot light.
  for (const id of ['sushi', 'bistro', 'bar', 'picnic']) {
    const caps = venueLightCaps(id);
    const total = Object.values(caps).reduce((sum, count) => sum + count, 0);
    assert.equal(total, 2, `${id}: ${total} local lights`);
    assert.equal(caps.SpotLight, 0, `${id}: no spot light survives the budget`);
  }
  const points = [0, 1, 2, 3].map(z => {
    const light = new THREE.PointLight(0xffffff, 1);
    light.position.set(0, 1, z);
    return light;
  });
  const plan = planLightBudget(points, { x: 0, y: 1, z: 0 }, venueLightCaps('bar'));
  assert.equal([...plan.keep].filter(light => light.isPointLight).length, 2);
  assert.ok(plan.keep.has(points[0]) && plan.keep.has(points[1]), 'the two nearest points survive');
  assert.equal(plan.drop.length, points.length - 2);
});

test('the light budget prefers influential lights with hysteresis', () => {
  const near = new THREE.PointLight(0xffffff, 1); near.position.set(0, 0, 1);
  const far = new THREE.PointLight(0xffffff, 1); far.position.set(0, 0, 5);
  const strongFar = new THREE.PointLight(0xffffff, 30); strongFar.position.set(0, 0, 4);
  const plan = planLightBudget([near, far, strongFar], { x: 0, y: 0, z: 0 }, { PointLight: 2 });
  assert.ok(plan.keep.has(near) && plan.keep.has(strongFar) && !plan.keep.has(far));
  const rival = new THREE.PointLight(0xffffff, 1.1); rival.position.set(0, 0, 1);
  const sticky = planLightBudget([near, rival], { x: 0, y: 0, z: 0 }, { PointLight: 1 }, new Set([near]));
  assert.ok(sticky.keep.has(near), 'a 10% stronger rival does not steal the slot');
  assert.equal(lightKind(Object.assign(new THREE.SpotLight(), { castShadow: true })), 'SpotLight+shadow');
});

test('the runtime light budget hides extras only during the render and shares the mirror layer', () => {
  const scene = new THREE.Scene();
  const lights = [0, 1, 2, 3].map(z => { const light = new THREE.PointLight(0xffffff, 1); light.position.set(0, 0, z); scene.add(light); return light; });
  const spot = new THREE.SpotLight(); scene.add(spot);
  scene.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera();
  camera.updateMatrixWorld(true);
  const budget = createLightBudget();
  budget.apply(scene, camera);
  budget.apply(scene, camera); // nested pass (the mirror) reuses the selection
  assert.equal(lights.filter(light => light.visible).length, BEDROOM_LIGHT_CAPS.PointLight);
  assert.equal(spot.visible, false);
  budget.restore();
  assert.equal(spot.visible, false, 'still inside the outer pass');
  budget.restore();
  assert.ok(lights.every(light => light.visible) && spot.visible, 'game-visible state is untouched after the frame');
  assert.ok(lights.every(light => light.layers.isEnabled(MIRROR_LAYER)), 'mirror and main pass see the same kept lights');
  const off = createLightBudget({ enabled: () => false });
  off.apply(scene, camera);
  assert.ok(lights.every(light => light.visible), 'a mounted venue keeps its own lights');
  off.restore();

  // With vertex lights: the same lit set, none of it per fragment (no shadow caster here).
  const slots = new Float32Array(VERTEX_LIGHT_SLOTS * 16);
  const vertex = createLightBudget({ vertexLights: slots });
  vertex.apply(scene, camera);
  assert.equal(lights.filter(light => light.visible).length, 0, 'unshadowed points leave the fragment loop');
  assert.equal(vertex.stats.vertexLights, BEDROOM_LIGHT_CAPS.PointLight, 'the two lit points light per vertex; the capped ones stay off');
  vertex.restore();
  assert.ok(lights.every(light => light.visible) && spot.visible, 'game-visible state is untouched after the frame');
  const disabled = createLightBudget({ enabled: () => false, vertexLights: slots });
  disabled.apply(scene, camera);
  assert.ok(slots.every(value => value === 0), 'a disabled budget adds nothing per vertex on top of three');
  disabled.restore();
});

// --- characters -----------------------------------------------------------------

test('character pieces bound to the same bones share one skeleton', () => {
  const root = new THREE.Bone();
  const child = new THREE.Bone();
  root.add(child);
  const group = new THREE.Group();
  group.add(root);
  const make = () => {
    const geometry = new THREE.BoxGeometry();
    const count = geometry.attributes.position.count;
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(count * 4).fill(0), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Array(count * 4).fill(0).map((_, i) => (i % 4 ? 0 : 1)), 4));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    group.add(mesh);
    mesh.bind(new THREE.Skeleton([root, child]));
    return mesh;
  };
  const [a, b, c] = [make(), make(), make()];
  const other = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  group.add(other);
  other.bind(new THREE.Skeleton([child]));
  group.updateMatrixWorld(true);
  assert.equal(shareSkeletons(group), 2);
  assert.ok(a.skeleton === b.skeleton && b.skeleton === c.skeleton);
  assert.notEqual(other.skeleton, a.skeleton, 'a different bone set keeps its own skeleton');
});

// --- harness budgets ------------------------------------------------------------

test('perf budgets flag violations and ignore metrics a scenario does not budget', () => {
  assert.deepEqual(checkBudget('date-entry', { maxLongTaskMs: 40, totalBlockingMs: 0, drawCalls: 9999 }), []);
  assert.deepEqual(checkBudget('date-entry', { maxLongTaskMs: 1600, totalBlockingMs: 0 }), ['date-entry: maxLongTaskMs 1600 > 50']);
  assert.deepEqual(checkBudget('date-running', { bedroomPhysicsSteps: 0, bedroomMounted: 1 }), ['date-running: bedroomMounted 1 > 0']);
  assert.deepEqual(checkBudget('unknown', { maxLongTaskMs: 1e6 }), []);
});
