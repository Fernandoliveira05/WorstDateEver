#!/usr/bin/env node
// Which double-sided opaque materials can be back-face culled without any
// visible change?
//
//   node tools/perf/backface-audit.mjs --dist <dir> [--venue rafa,luiza,bia,caio] [--write]
//
// For the bedroom and every date venue it renders the loaded scene from a grid
// of player-reachable eye positions, six 90-degree cube faces each, with every
// double-sided opaque material replaced by an ID shader that also records
// gl_FrontFacing, and every other opaque mesh as a depth-only occluder. A
// material whose back faces never reach a pixel from any sample can switch to
// FrontSide: its back faces are always hidden behind front faces, so culling
// them changes nothing on screen and saves the rasterisation.
//
// Skinned (animated) meshes and unnamed materials are never candidates.
//
// --write stores the safe list in content/shared/backface-culling.json, which
// src/backface-culling.mjs applies at load. Re-run after rebuilding a venue.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from './cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const dist = resolve(root, option('--dist', 'dist'));
const venues = option('--venue', 'rafa,luiza,bia,caio').split(',').filter(Boolean);
const MANIFEST = resolve(root, 'content/shared/backface-culling.json');
const SCENE_KEY = { rafa: 'sushi', luiza: 'bar', bia: 'bistro', caio: 'picnic' };

// Eye positions: the room the player walks (bedroom, scene coordinates) or a
// box around each venue seat (venue-local), at seated and standing heights.
const grid = (xs, ys, zs) => xs.flatMap(x => ys.flatMap(y => zs.map(z => [x, y, z])));
const range = (from, to, n) => Array.from({ length: n }, (_, i) => from + (to - from) * i / (n - 1));
const SAMPLES = {
  bedroom: grid(range(-1.6, 1.6, 5), [.6, 1.1, 1.7], range(-1.6, 3.6, 6)),
  rafa: grid(range(-1.2, 1.2, 4), [.9, 1.3, 1.75], range(-.6, 1.6, 4)),
  luiza: grid(range(-1.2, 1.2, 4), [.9, 1.3, 1.75], range(-.6, 1.6, 4)),
  bia: grid(range(-5.2, -2.8, 4), [.9, 1.3, 1.75], range(1.2, 3.4, 4)),
  caio: grid(range(-1.4, 1.4, 4), [.7, 1.1, 1.75], range(-1.2, 2.2, 4))
};
const HANDOFF = matchId => JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male',
  preference: 'all', matchId, substance: 'none' });

const AUDIT = (scope, samples) => `(() => {
  const sceneEl = document.querySelector('a-scene');
  const THREE = window.AFRAME.THREE;
  const renderer = sceneEl.renderer;
  const bedroom = sceneEl.components['wde-bedroom'].bedroom;
  const date = bedroom.date.active();
  const graph = sceneEl.object3D;
  const local = ${scope === 'bedroom' ? 'null' : 'date.group'};
  if (local) local.updateWorldMatrix(true, true);
  const ids = new Map();            // material -> id (1-based)
  const byId = [null];
  const swaps = [];
  const hidden = [];
  const occluder = new THREE.MeshBasicMaterial({ colorWrite: true, color: 0x000000, side: THREE.FrontSide, toneMapped: false });
  const invisible = new THREE.MeshBasicMaterial({ visible: false });
  const occluderDouble = occluder.clone(); occluderDouble.side = THREE.DoubleSide;
  const idMaterial = id => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>',
        '#include <dithering_fragment>\\n gl_FragColor = vec4(' + (id >> 8) + '.0 / 255.0, ' + (id & 255) + '.0 / 255.0, gl_FrontFacing ? 1.0 : 0.5, 1.0);');
    };
    material.customProgramCacheKey = () => 'backface-id-' + id;
    return material;
  };
  const skip = node => /^(Menu 3D|Avatar do jogador|Conversation and feedback)$/.test(node.name);
  const stack = [graph];
  while (stack.length) {
    const node = stack.pop();
    if (!node.visible || skip(node)) continue;
    if (node === sceneEl.camera.parent) continue;
    stack.push(...node.children);
    if (!node.isMesh) continue;
    const list = Array.isArray(node.material) ? node.material : [node.material];
    const replaced = list.map(material => {
      if (!material || material.visible === false) return occluder;
      if (material.transparent || material.alphaTest > 0 || material.alphaHash || material.depthWrite === false) return null;
      if (material.side !== THREE.DoubleSide) return material.side === THREE.BackSide ? null : occluder;
      // Animated (skinned) surfaces can show back faces in poses the audit
      // never sees, and unnamed materials cannot be matched at load: keep both
      // double-sided (drawn as double-sided occluders).
      if (node.isSkinnedMesh || !material.name) return occluderDouble;
      if (!ids.has(material)) { ids.set(material, byId.length); byId.push(material); }
      return idMaterial(ids.get(material));
    });
    if (replaced.every(material => material === null)) { hidden.push(node); node.visible = false; continue; }
    // Mesh hooks (the bedroom mirror renders the scene from onBeforeRender)
    // must not run with the ID materials.
    swaps.push([node, node.material, node.onBeforeRender]);
    node.onBeforeRender = () => {};
    const filled = replaced.map(material => material ?? invisible);
    node.material = Array.isArray(node.material) ? filled : filled[0];
  }
  const size = 192;
  const target = new THREE.WebGLRenderTarget(size, size);
  const camera = new THREE.PerspectiveCamera(90, 1, .03, 400);
  const front = new Uint32Array(byId.length);
  const back = new Uint32Array(byId.length);
  const pixels = new Uint8Array(size * size * 4);
  const directions = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  const ups = [[0,1,0],[0,1,0],[0,0,-1],[0,0,1],[0,1,0],[0,1,0]];
  const savedTarget = renderer.getRenderTarget();
  const savedXr = renderer.xr.enabled;
  const savedBefore = graph.onBeforeRender, savedAfter = graph.onAfterRender;
  const savedBackground = graph.background;
  renderer.xr.enabled = false;
  graph.onBeforeRender = () => {}; graph.onAfterRender = () => {};
  graph.background = new THREE.Color(0, 0, 0);
  try {
    for (const sample of ${JSON.stringify(samples)}) {
      const eye = new THREE.Vector3().fromArray(sample);
      if (local) eye.applyMatrix4(local.matrixWorld);
      for (let face = 0; face < 6; face++) {
        camera.position.copy(eye);
        camera.up.fromArray(ups[face]);
        camera.lookAt(eye.clone().add(new THREE.Vector3().fromArray(directions[face])));
        camera.updateMatrixWorld(true);
        renderer.setRenderTarget(target);
        renderer.setClearColor(0x000000, 1);
        renderer.clear();
        renderer.render(graph, camera);
        renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
        for (let i = 0; i < pixels.length; i += 4) {
          const id = pixels[i] * 256 + pixels[i + 1];
          if (!id || id >= byId.length) continue;
          if (pixels[i + 2] > 191) front[id]++; else if (pixels[i + 2] > 64) back[id]++;
        }
      }
    }
  } finally {
    renderer.setRenderTarget(savedTarget);
    renderer.xr.enabled = savedXr;
    graph.onBeforeRender = savedBefore; graph.onAfterRender = savedAfter;
    graph.background = savedBackground;
    for (const [node, material, hook] of swaps) { node.material = material; node.onBeforeRender = hook; }
    for (const node of hidden) node.visible = true;
    target.dispose();
  }
  const out = {};
  for (let id = 1; id < byId.length; id++) {
    const name = byId[id].name || '(unnamed ' + byId[id].type + ')';
    const entry = out[name] ??= { front: 0, back: 0, materials: 0 };
    entry.front += front[id]; entry.back += back[id]; entry.materials++;
  }
  return out;
})()`;

const server = await serveDist(dist, 0);
const cdpPort = 9400 + Math.floor(Math.random() * 400);
const browser = await launchChromium(cdpPort, { gpu: option('--gpu', 'gl') });
const page = await openPage(cdpPort, server.url + '?perf', {
  onLog: text => { if (/EXCEPTION|Uncaught/.test(text)) console.log('  page:', text.slice(0, 600)); }
});
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;
const report = {};
try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'the bedroom');
  await sleep(3000);
  await page.evaluate(`document.querySelector('a-scene').pause(), true`);
  report.bedroom = await page.evaluate(AUDIT('bedroom', SAMPLES.bedroom));
  await page.evaluate(`document.querySelector('a-scene').play(), true`);
  for (const venue of venues) {
    await page.evaluate(`(${B}).date.start(${HANDOFF(venue)}), true`);
    await page.waitFor(`!!(${B}).date.active() && !(${B}).date.starting()`, 180000, `the ${venue} date`);
    await sleep(3000);
    await page.evaluate(`document.querySelector('a-scene').pause(), true`);
    report[SCENE_KEY[venue]] = await page.evaluate(AUDIT(venue, SAMPLES[venue]));
    await page.evaluate(`document.querySelector('a-scene').play(), true`);
    await page.evaluate(`(${B}).date.restart(), true`);
    await page.waitFor(`!(${B}).date.active() && !(${B}).date.starting()`, 60000, 'the bedroom');
    await sleep(1000);
  }
} finally {
  await page.close();
  browser.close();
  server.close();
}

const manifest = {};
for (const [scene, materials] of Object.entries(report)) {
  const safe = [], keep = [];
  for (const [name, { front, back }] of Object.entries(materials)) {
    // Only cull what was seen (front > 0) and never from behind.
    if (front > 0 && back === 0) safe.push(name); else keep.push(`${name} (front ${front}, back ${back})`);
  }
  manifest[scene] = safe.sort();
  console.log(`${scene}: ${safe.length} of ${Object.keys(materials).length} double-sided materials can cull back faces`);
  for (const line of keep) console.log('   keep double-sided:', line);
}
if (args.includes('--write')) {
  let previous = {};
  try { previous = JSON.parse(readFileSync(MANIFEST, 'utf8')); } catch {}
  // Evidence accumulates across runs: a material seen from behind in ANY run
  // (kept in _keep) stays double-sided; one proven safe earlier is FrontSide
  // now and no longer a candidate, so earlier safe lists are carried over.
  const keepLog = previous._keep ?? {};
  for (const [scene, safe] of Object.entries(manifest)) {
    const keep = new Set([...(keepLog[scene] ?? []),
      ...Object.entries(report[scene]).filter(([, c]) => c.back > 0).map(([name]) => name)]);
    keepLog[scene] = [...keep].sort();
    manifest[scene] = [...new Set([...(previous[scene] ?? []), ...safe])].filter(name => !keep.has(name)).sort();
  }
  manifest._keep = keepLog;
  const merged = { ...previous, ...manifest, _doc: 'Generated by tools/perf/backface-audit.mjs: double-sided opaque materials whose back faces were never visible from any player-reachable eye position. Applied by src/backface-culling.mjs.' };
  writeFileSync(MANIFEST, JSON.stringify(merged, null, 2) + '\n');
  console.log('wrote', MANIFEST);
}
