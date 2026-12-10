#!/usr/bin/env node
// Close-up evidence for the "bottle tinted by its liquid" regression.
//
// For each liquid vessel it refills the live liquid state to a chosen fraction
// (50% by default), then renders two frames through a standalone camera:
//   - side:        eye level with the waterline, 0.24-0.38 m away
//   - above-60:    eye 60 degrees above the waterline
// No grabbing is needed, so the vessel stays on its authored spot and the
// simulation state is untouched. PNGs and a measurements.json land in
// WDE_QA_OUT; the frames are what docs/evidence/liquid-tint compares.
//
// Usage (from worst-date-ever-vr/):
//   npx vite build --outDir dist-liquid
//   WDE_QA_DIST=dist-liquid WDE_QA_TAG=before node tools/game-qa/liquid-tint.mjs
//   WDE_QA_OUT=/tmp/liquid-tint-after WDE_QA_TAG=after node tools/game-qa/liquid-tint.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { freePort } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../perf/cdp-session.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const DIST = process.env.WDE_QA_DIST || join(ROOT, 'dist-liquid');
const OUT = process.env.WDE_QA_OUT || join(ROOT, 'docs/evidence/liquid-tint');
const TAG = process.env.WDE_QA_TAG || 'capture';
const FILL = Number(process.env.WDE_QA_FILL || 0.5);
const FOV = 30;

// `distance` is the camera-to-waterline distance in metres.
const TARGETS = {
  bar: [
    { name: 'bar-bottle', label: 'bar-beer-bottle', distance: 0.74, fill: FILL,
      azimuth: 25, occluders: ['beer-bucket'] }
  ],
  bistro: [
    { name: 'cantina-wine-bottle', label: 'bistro-wine-bottle', distance: 0.76, fill: FILL, azimuth: 20 },
    { name: 'cantina-olive-oil', label: 'bistro-olive-oil', distance: 0.50, fill: FILL, azimuth: 20 },
    { name: 'cantina-wine-glass', label: 'bistro-wine-glass', distance: 0.46, fill: FILL, azimuth: 20 }
  ],
  sushi: [
    { name: 'bar-bottle', label: 'sushi-sake-bottle', distance: 0.80, fill: FILL, azimuth: 20 }
  ]
};
const BEDROOM = [
  { name: 'desk-water-bottle', label: 'bedroom-water-bottle', distance: 0.56, fill: FILL, azimuth: 90 },
  { name: 'wde_137', label: 'bedroom-alcohol-bottle', distance: 0.44, fill: FILL, azimuth: 90 },
  { name: 'wde_78', label: 'bedroom-mug', distance: 0.34, fill: FILL, azimuth: 90 }
];

const ONLY = process.env.WDE_QA_ONLY
  ? new Set(process.env.WDE_QA_ONLY.split(',').map(name => name.trim()))
  : null;
const wanted = label => !ONLY || ONLY.has(label);
const measurements = [];

const venueApi = String.raw`
(() => {
  if (window.__LT) return true;
  const THREE = window.AFRAME.THREE;
  const wde = window.__wde;
  const stage = wde.date.active();
  const table = stage.group.getObjectByName('Table props');
  const vessels = table?.userData.liquidVessels ?? null;
  const state = { object: null, surfaceMesh: null, surfaceMaterial: null, water: null, fillL: 0 };
  const api = {
    hideHud() {
      const roots = new Set();
      wde.scene.object3D.traverse(object => {
        if (/Dance rhythm lanes|Juggle catch field|venue-cinematic-caption/i.test(object.name)) {
          roots.add(object);
        }
      });
      for (const object of roots) {
        const target = /venue-cinematic-caption/i.test(object.name) && object.parent
          ? object.parent : object;
        target.visible = false;
      }
    },
    hide(name) {
      const object = table.children.find(child => child.name === name);
      if (object) object.visible = false;
      return Boolean(object);
    },
    setup(name, fraction) {
      this.hideHud();
      for (const child of table.children) child.visible = true;
      const object = table.children.find(child => child.name === name);
      if (!object) return { error: 'object ' + name + ' not found' };
      let surfaceMesh = null, surfaceMaterial = null;
      object.traverse(mesh => {
        if (surfaceMesh || !mesh.isMesh) return;
        const material = mesh.material;
        const source = material && material.onBeforeCompile && material.onBeforeCompile.toString();
        if (source && source.includes('liquidCenter')) { surfaceMesh = mesh; surfaceMaterial = material; }
      });
      if (!surfaceMesh) return { error: 'no liquid surface under ' + name };
      const entry = vessels?.get(name);
      if (!entry || !entry.liquid) return { error: 'no liquid state for ' + name };
      const capacityL = entry.profile.modules.LiquidContainer.capacityL;
      // Lift the vessel out of whatever it is resting in (the beer bottle sits
      // in an ice bucket) and hold it in front of the camera. Fill afterwards:
      // the acceleration of the lift would otherwise slosh the liquid out.
      const centre = object.getWorldPosition(new THREE.Vector3());
      const stagePoint = centre.clone().add(new THREE.Vector3(0, .32, 0));
      const ray = new THREE.Raycaster(centre.clone().add(new THREE.Vector3(0, 0, .4)),
        new THREE.Vector3(0, 0, -1));
      const grabbed = stage.grabNear('mouse', centre.clone(), new THREE.Quaternion(),
        ray.ray.origin.clone(), undefined, .07);
      const view = { ...wde.date.getView(), worldDelta: 1 / 72, time: 2 };
      const identity = new THREE.Quaternion();
      for (let i = 0; i < 120; i++) {
        stage.move('mouse', ray, identity, stagePoint.clone());
        stage.tick(1 / 72, view);
        view.time += 1 / 72;
      }
      entry.liquid.fillL = capacityL * fraction;
      entry.liquid.nonDrinkableL = 0;
      stage.tick(1 / 72, view);
      // A date table is crowded; keep only the target in the prop group so the
      // close-up has an unobstructed line of sight.
      for (const child of table.children) if (child !== object) child.visible = false;
      Object.assign(state, { object, surfaceMesh, surfaceMaterial, stage, ray, grabbed,
        entry, fillL: entry.liquid.fillL });
      return { found: true, grabbed, fillL: entry.liquid.fillL, capacityL };
    },
    isolate() {
      const keep = new Set();
      state.object.traverse(node => keep.add(node));
      wde.scene.object3D.traverse(node => {
        if (node.isMesh && !keep.has(node)) node.visible = false;
      });
      wde.scene.object3D.background = new THREE.Color(0x59606b);
    },
    glassOnly() {
      state.object.traverse(node => {
        if (!node.isMesh) return;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        if (!mats.some(material => material.transparent)) node.visible = false;
      });
    },
    describe() {
      const out = [];
      state.object.traverse(node => {
        if (!node.isMesh) return;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        out.push({ name: node.name, visible: node.visible,
          materials: mats.map(material => ({ name: material.name, visible: material.visible,
            opacity: material.opacity, transparent: material.transparent,
            vertexColors: material.vertexColors, color: material.color?.getHexString(),
            depthWrite: material.depthWrite, depthTest: material.depthTest,
            side: material.side, renderOrder: node.renderOrder,
            liquidShader: Boolean(material.onBeforeCompile &&
              material.onBeforeCompile.toString().includes('liquidCenter')),
            bounds: node.geometry.boundingBox ? {
              min: node.geometry.boundingBox.min.toArray(),
              max: node.geometry.boundingBox.max.toArray() } : null })) });
      });
      return out;
    },
    water() {
      const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>',
        fragmentShader: '#include <color_fragment>' };
      state.surfaceMaterial.onBeforeCompile(shader);
      return shader.uniforms.liquidCenter.value.clone()
        .addScaledVector(shader.uniforms.liquidNormal.value, shader.uniforms.liquidOffset.value);
    },
    capture(distance, elevationDeg, azimuthDeg = 0) {
      const renderer = wde.scene.renderer;
      const canvas = renderer.domElement;
      const target = this.water();
      const elevation = elevationDeg * Math.PI / 180;
      const azimuth = azimuthDeg * Math.PI / 180;
      const eye = target.clone().add(new THREE.Vector3(
        Math.sin(azimuth) * Math.cos(elevation) * distance,
        Math.sin(elevation) * distance,
        Math.cos(azimuth) * Math.cos(elevation) * distance));
      const camera = new THREE.PerspectiveCamera(${FOV},
        canvas.width / Math.max(1, canvas.height), .01, 100);
      camera.position.copy(eye);
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      renderer.render(wde.scene.object3D, camera);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    release() {
      state.stage?.release('mouse', false);
      const body = state.entry?.body;
      if (body) {
        body.collisionResponse = false;
        body.position.set(0, 8, 0);
        body.velocity.setZero();
        body.angularVelocity.setZero();
        body.sleep();
      }
      if (state.object) state.object.visible = false;
    }
  };
  window.__LT = api;
  return true;
})()
`;

const bedroomApi = String.raw`
(() => {
  if (window.__LT) return true;
  const THREE = window.AFRAME.THREE;
  const q = window.__qa;
  const state = { prop: null, object: null, surfaceMesh: null, surfaceMaterial: null };
  const api = {
    hideHud() {
      const roots = new Set();
      q.scene.object3D.traverse(object => {
        if (/Dance rhythm lanes|Juggle catch field|venue-cinematic-caption/i.test(object.name)) {
          roots.add(object);
        }
      });
      for (const object of roots) {
        const target = /venue-cinematic-caption/i.test(object.name) && object.parent
          ? object.parent : object;
        target.visible = false;
      }
    },
    hide() {},
    setup(name, fraction) {
      this.hideHud();
      const prop = q.prop(name);
      if (!prop) return { error: 'unknown prop ' + name };
      if (!prop.liquid) return { error: 'no liquid state for ' + name };
      let surfaceMesh = null, surfaceMaterial = null;
      prop.object.traverse(mesh => {
        if (surfaceMesh || !mesh.isMesh) return;
        const material = mesh.material;
        const source = material && material.onBeforeCompile && material.onBeforeCompile.toString();
        if (source && source.includes('liquidCenter')) { surfaceMesh = mesh; surfaceMaterial = material; }
      });
      if (!surfaceMesh) return { error: 'no liquid surface under ' + name };
      const capacityL = prop.profile.modules.LiquidContainer.capacityL;
      prop.object.visible = true;
      const stage = new THREE.Vector3(.15, 1.25, .55);
      if (q.physics.hand.has('mouse')) q.physics.release('mouse', false, 'input');
      q.place(prop, stage.clone(), q.cq(0, 0, 0, 1));
      q.tick(2);
      const grabbed = q.grabMouse('mouse', prop);
      q.tick(2);
      // Fill only once the vessel is seated: the placement impulse would slosh
      // a pre-filled surface over the rim.
      prop.liquid.fillL = capacityL * fraction;
      prop.liquid.nonDrinkableL = 0;
      q.tick(1);
      Object.assign(state, { prop, object: prop.object, surfaceMesh, surfaceMaterial, grabbed });
      return { found: true, grabbed, fillL: prop.liquid.fillL, capacityL };
    },
    isolate() {
      const keep = new Set();
      state.object.traverse(node => keep.add(node));
      q.scene.object3D.traverse(node => {
        if (node.isMesh && !keep.has(node)) node.visible = false;
      });
      q.scene.object3D.background = new THREE.Color(0x59606b);
    },
    glassOnly() {
      state.object.traverse(node => {
        if (!node.isMesh) return;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        if (!mats.some(material => material.transparent)) node.visible = false;
      });
    },
    describe() {
      const out = [];
      state.object.traverse(node => {
        if (!node.isMesh) return;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        out.push({ name: node.name, visible: node.visible,
          materials: mats.map(material => ({ name: material.name, visible: material.visible,
            opacity: material.opacity, transparent: material.transparent,
            vertexColors: material.vertexColors, color: material.color?.getHexString(),
            depthWrite: material.depthWrite, depthTest: material.depthTest,
            side: material.side, renderOrder: node.renderOrder,
            liquidShader: Boolean(material.onBeforeCompile &&
              material.onBeforeCompile.toString().includes('liquidCenter')),
            bounds: node.geometry.boundingBox ? {
              min: node.geometry.boundingBox.min.toArray(),
              max: node.geometry.boundingBox.max.toArray() } : null })) });
      });
      return out;
    },
    water() {
      const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>',
        fragmentShader: '#include <color_fragment>' };
      state.surfaceMaterial.onBeforeCompile(shader);
      return shader.uniforms.liquidCenter.value.clone()
        .addScaledVector(shader.uniforms.liquidNormal.value, shader.uniforms.liquidOffset.value);
    },
    capture(distance, elevationDeg, azimuthDeg = 0) {
      const renderer = q.scene.renderer;
      const canvas = renderer.domElement;
      const target = this.water();
      const elevation = elevationDeg * Math.PI / 180;
      const azimuth = azimuthDeg * Math.PI / 180;
      const eye = target.clone().add(new THREE.Vector3(
        Math.sin(azimuth) * Math.cos(elevation) * distance,
        Math.sin(elevation) * distance,
        Math.cos(azimuth) * Math.cos(elevation) * distance));
      const camera = new THREE.PerspectiveCamera(${FOV},
        canvas.width / Math.max(1, canvas.height), .01, 100);
      camera.position.copy(eye);
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      renderer.render(q.scene.object3D, camera);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    release() {
      q.physics.release('mouse', false, 'cancel');
      const body = state.prop?.body;
      if (body) {
        body.collisionResponse = false;
        body.position.set(0, 8, 0);
        body.velocity.setZero();
        body.angularVelocity.setZero();
        body.sleep();
      }
      if (state.object) state.object.visible = false;
    }
  };
  window.__LT = api;
  return true;
})()
`;

async function savePng(base64, file) {
  await mkdir(OUT, { recursive: true });
  await writeFile(file, Buffer.from(base64, 'base64'));
}

async function flush() {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, `measurements-${TAG}.json`), JSON.stringify(measurements, null, 2) + '\n');
}

async function runSession({ venue, api, run }) {
  const httpPort = await freePort();
  const cdpPort = await freePort();
  const server = await serveDist(DIST, httpPort);
  const browser = await launchChromium(cdpPort, { gpu: 'swiftshader', width: 1280, height: 720 });
  let page;
  try {
    const suffix = venue ? `?perf&venue=${venue}` : '?perf';
    page = await openPage(cdpPort, `${server.url}${suffix}`, {
      onLog: text => { if (/^EXCEPTION /.test(text)) console.error(text.slice(0, 600)); }
    });
    await page.waitFor('document.readyState !== "loading"', 30000, 'page load');
    if (venue) {
      await page.waitFor('Boolean(window.__wde?.date?.active?.())', 180000, 'venue active');
      await page.waitFor('!window.__wde.date.starting()', 60000, 'date entry fade');
      await sleep(200);
      await page.evaluate('window.__wde.menu.close()');
      await page.evaluate('window.__wde.scene.pause()');
      await page.evaluate('window.__wde.scene.camera.layers.mask = 1');
    } else {
      await page.waitFor(`(() => {
        const scene = document.querySelector('a-scene');
        const component = scene && scene.components && scene.components['wde-bedroom'];
        const bedroom = component && component.bedroom;
        return Boolean(bedroom && bedroom.scenePhysics && bedroom.scenePhysics.props &&
          bedroom.scenePhysics.props.size);
      })()`, 180000, 'the bedroom controller');
      await page.waitFor('document.querySelector("#loading")?.hidden && ' +
        'document.querySelector("a-scene").components["wde-bedroom"].bedroom.avatar.object.children.length > 1',
        180000, 'the first frame and avatar');
      await page.evaluate(`(() => {
        const scene = document.querySelector('a-scene');
        scene.components['wde-bedroom'].tick = function () {};
        return true;
      })()`);
      await page.evaluate(installPageApi);
    }
    await page.evaluate(api);
    return await run({ evaluate: page.evaluate.bind(page) });
  } finally {
    try { await page?.close(); } catch { /* already gone */ }
    browser.close();
    server.close();
    await sleep(120);
  }
}

async function captureTarget({ evaluate }, target) {
  const { name, label, distance, fill, azimuth = 0, occluders = [] } = target;
  const setup = await evaluate(`window.__LT.setup(${JSON.stringify(name)}, ${fill})`);
  console.log(JSON.stringify({ label, setup }));
  if (setup?.error) {
    measurements.push({ label, name, tag: TAG, error: setup.error });
    await flush();
    return;
  }
  if (process.env.WDE_QA_GLASS) await evaluate('window.__LT.glassOnly?.()');
  await evaluate('window.__LT.isolate?.()');
  for (const occluder of occluders) {
    console.log(JSON.stringify({ label, hide: occluder,
      hidden: await evaluate(`window.__LT.hide(${JSON.stringify(occluder)})`) }));
  }
  for (const [view, elevation] of [['side', 10], ['above-60', 60]]) {
    const base64 = await evaluate(`window.__LT.capture(${distance}, ${elevation}, ${azimuth})`);
    const file = `${label}-${view}-${TAG}.png`;
    await savePng(base64, join(OUT, file));
    measurements.push({ label, name, tag: TAG, view, elevation, azimuth, distance, fillL: setup.fillL,
      capacityL: setup.capacityL, file });
    console.log(JSON.stringify({ capture: file, fillL: setup.fillL }));
  }
  await evaluate('window.__LT.release()');
  await flush();
}

await mkdir(OUT, { recursive: true });
// One browser per vessel: parking a held body and reusing the same venue
// session made later captures look at a stale water point.
for (const [venue, targets] of Object.entries(TARGETS)) {
  for (const target of targets.filter(entry => wanted(entry.label))) {
    try {
      await runSession({ venue, api: venueApi, run: async context => captureTarget(context, target) });
    } catch (error) {
      console.error(JSON.stringify({ venue, label: target.label, error: error.message }));
      measurements.push({ tag: TAG, venue, label: target.label, error: error.message });
      await flush();
    }
  }
}
for (const target of BEDROOM.filter(entry => wanted(entry.label))) {
  try {
    await runSession({ venue: null, api: bedroomApi, run: async context => captureTarget(context, target) });
  } catch (error) {
    console.error(JSON.stringify({ venue: 'bedroom', label: target.label, error: error.message }));
    measurements.push({ tag: TAG, venue: 'bedroom', label: target.label, error: error.message });
    await flush();
  }
}

await flush();
console.log(JSON.stringify({
  output: OUT, tag: TAG,
  written: measurements.filter(entry => entry.file).map(entry => entry.file),
  failed: measurements.filter(entry => entry.error)
}, null, 2));
if (measurements.some(entry => entry.error)) process.exitCode = 1;
