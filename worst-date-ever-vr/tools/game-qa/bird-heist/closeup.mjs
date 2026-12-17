#!/usr/bin/env node
// Close-up evidence stills for the bird-heist event ("Pássaros Safados").
// Loads Luiza's boteco date in headless Chromium, drives the event
// deterministically through the birdHeistQA hook, and renders four close-up
// frames (~0.8 m from the thief) through a standalone PerspectiveCamera so no
// DOM/HUD is included:
//   closeup-birds-landed.png   birds perched on/next to the bar table
//   closeup-thief-flying.png   thief carrying the bottle in flight over the street
//   closeup-thief-ragdoll.png  thief ragdolled next to the shards
//   closeup-empty-table.png    table after the event (no bottle)
//
// Usage (from the project root):
//   node tools/game-qa/bird-heist/closeup.mjs --dist dist
//     [--evidence docs/bird-heist/evidence] [--query perf&venue=bar]

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchChromium, openPage, openDate, serveDist } from './browser.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const dist = resolve(option('dist', 'dist'));
const evidence = resolve(option('evidence', 'docs/bird-heist/evidence'));
const query = option('query', 'perf&venue=bar');
const DT = 1 / 30;
const ignore = ['favicon\\.ico', '\\[vite\\]', 'AudioContext was not allowed to start', 'WebXR',
  'THREE.WebGLRenderer: .*extension'];

const add = (a, b) => a.map((value, index) => value + b[index]);
const scale = (v, length) => v.map(value => value * length);
const midpoint = (a, b) => a.map((value, index) => (value + b[index]) / 2);
const unit = v => {
  const length = Math.hypot(...v) || 1;
  return v.map(value => value / length);
};
const eyeAt = (pivot, direction, distance = 0.8) => add(pivot, scale(unit(direction), distance));

await mkdir(evidence, { recursive: true });
const server = await serveDist(dist);
const browser = await launchChromium();
const page = await openPage(browser.cdp, server.url + (query ? '?' + query : ''), { ignore });
const saved = [];

const until = (predicate, seconds) => page.evaluate(`(() => {
  const { date } = window.__wde;
  const qa = date.active().birdHeistQA();
  const test = ${predicate};
  for (let elapsed = 0; elapsed <= ${seconds}; elapsed += ${DT}) {
    const state = qa.state();
    if (test(state, date.getView())) return { ok: true, elapsed, state };
    date.tick(${DT});
  }
  return { ok: false, elapsed: ${seconds}, state: qa.state() };
})()`);

const capture = async (name, eye, target, fov = 50) => {
  const data = await page.evaluate(`(() => {
    const wde = window.__wde;
    const THREE = window.AFRAME.THREE;
    const renderer = wde.scene.renderer;
    const canvas = renderer.domElement;
    const camera = new THREE.PerspectiveCamera(${fov},
      canvas.width / Math.max(1, canvas.height), .01, 100);
    camera.position.set(${eye[0]}, ${eye[1]}, ${eye[2]});
    camera.lookAt(new THREE.Vector3(${target[0]}, ${target[1]}, ${target[2]}));
    camera.updateMatrixWorld(true);
    // Hide the HUD, captions, cards and menu: evidence stills show the world only.
    const hidden = [];
    wde.scene.object3D.traverseVisible(node => {
      if (node.name === 'Menu 3D' || node.renderOrder >= 2000) {
        hidden.push(node);
        node.visible = false;
      }
    });
    try { renderer.render(wde.scene.object3D, camera); }
    finally { for (const node of hidden) node.visible = true; }
    return canvas.toDataURL('image/png').split(',')[1];
  })()`);
  if (!data || data.length < 1000) throw new Error('empty render for ' + name);
  const file = join(evidence, name);
  await writeFile(file, Buffer.from(data, 'base64'));
  saved.push(file);
  return file;
};

try {
  await openDate(page);
  await page.evaluate(`(() => {
    // Freeze the real-time clock; every step below advances the date manually.
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom'];
    if (component) component.tick = function () {};
    const { date } = window.__wde;
    for (let i = 0; i < 540; i++) date.tick(${DT});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 900; i++) date.tick(${DT});
    if (date.getView().session.phase !== 'dialogue') throw new Error('the date never reached dialogue');
    return true;
  })()`);

  const before = await page.evaluate(`(() => {
    const { date } = window.__wde;
    const qa = date.active().birdHeistQA();
    const state = qa.state();
    return { state, started: qa.start() };
  })()`);
  if (!before.started) throw new Error('birdHeistQA().start() returned false');
  const bottleHome = before.state.bottle?.position ?? [0.16, 0.91, -0.47];

  // 1. Birds landed on/near the bar table (thief just hopped to the steal perch).
  const landed = await until('s => s.phase === "steal"', 12);
  if (!landed.ok) throw new Error('the birds never landed: ' + JSON.stringify(landed.state));
  const landedThief = landed.state.thief.position;
  await capture('closeup-birds-landed.png',
    eyeAt(landedThief, [0.30, 0.82, 0.48]),
    [-0.03, 0.76, -0.38], 65);

  // 2. The thief carries the bottle away in flight.
  const fleeing = await until('s => s.phase === "flee" && s.windowOpen', 4);
  if (!fleeing.ok) throw new Error('the thief never started fleeing: ' + JSON.stringify(fleeing.state));
  const lifted = await until(`s => s.bottle.position[1] > ${bottleHome[1] + .4}`, 2);
  if (!lifted.ok) throw new Error('the carried bottle never rose: ' + JSON.stringify(lifted.state));
  const clearSky = await until('s => s.thief.position[0] > 0.62', 3);
  if (!clearSky.ok) throw new Error('the thief never left the table: ' + JSON.stringify(clearSky.state));
  const flyingThief = clearSky.state.thief.position;
  await capture('closeup-thief-flying.png',
    eyeAt(flyingThief, [0.85, 0.38, 0.22]),
    midpoint(flyingThief, clearSky.state.bottle.position), 45);

  // 3. Hit it over the open sidewalk so the thief ragdolls next to the shards.
  const overSidewalk = await until('s => s.thief.position[0] > 0.55', 3);
  if (!overSidewalk.ok) throw new Error('the thief never reached the sidewalk: ' + JSON.stringify(overSidewalk.state));
  const hit = await page.evaluate('window.__wde.date.active().birdHeistQA().hit("recover")');
  if (hit === false) throw new Error('birdHeistQA().hit("recover") was refused');
  const ragdoll = await until('s => s.thief && s.thief.ragdoll && !s.bottle.attached', 1);
  if (!ragdoll.ok) throw new Error('the thief never went ragdoll: ' + JSON.stringify(ragdoll.state));
  const broken = await until('s => s.bottle.broken', 4);
  if (!broken.ok) throw new Error('the bottle never shattered: ' + JSON.stringify(broken.state));
  await page.evaluate(`(() => {
    const { date } = window.__wde;
    for (let i = 0; i < 45; i++) date.tick(${DT});
    return true;
  })()`);
  const settled = await page.evaluate('window.__wde.date.active().birdHeistQA().state()');
  const ragdollThief = settled.thief.position;
  await capture('closeup-thief-ragdoll.png',
    eyeAt(ragdollThief, [-0.25, 0.45, 0.85]),
    midpoint(ragdollThief, settled.bottle.position), 35);

  // 4. After the event: the table has no bottle left on it.
  const done = await until('s => s.phase === "done" && s.birds === 0', 30);
  if (!done.ok) throw new Error('the event never finished: ' + JSON.stringify(done.state));
  await capture('closeup-empty-table.png',
    eyeAt(bottleHome, [0.25, 0.85, 0.52]),
    [0.08, 0.86, -0.45], 55);
} finally {
  await page.close().catch(() => {});
  await browser.close();
  await server.close();
}
console.log(JSON.stringify({ saved, problems: page.problems.slice(0, 10) }));
