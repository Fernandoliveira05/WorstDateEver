#!/usr/bin/env node
// Image gallery for the bird-heist event: every phase of each outcome
// (recover, punish, escape), from a close chase camera and from the player's
// eye. HUD hidden. Writes docs/bird-heist/evidence/gallery/<outcome>-NN-<phase>-<view>.png
//   npm run build && node tools/game-qa/bird-heist/gallery.mjs --dist dist [--outcomes recover,punish,escape] [--only ambient]
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchChromium, openPage, openDate, serveDist } from './browser.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const dist = resolve(option('dist', 'dist'));
const out = resolve(option('evidence', 'docs/fixes/bird-heist-ambient/gallery'));
const outcomes = option('outcomes', 'recover,punish,escape').split(',');
const ambientOnly = option('only') === 'ambient';
const DT = 1 / 30;
const ignore = ['favicon\\.ico', '\\[vite\\]', 'AudioContext was not allowed to start', 'WebXR', 'THREE.WebGLRenderer: .*extension'];
await mkdir(out, { recursive: true });
const server = await serveDist(dist);
const browser = await launchChromium();
const saved = [];

async function run(outcome) {
  const page = await openPage(browser.cdp, server.url + '?perf&venue=bar', { ignore });
  let n = 0;
  const tick = seconds => page.evaluate(`(() => { const d = window.__wde.date; for (let t = 0; t < ${seconds}; t += ${DT}) d.tick(${DT}); return window.__wde.date.active().birdHeistQA().state(); })()`);
  const until = (predicate, seconds) => page.evaluate(`(() => {
    const d = window.__wde.date, qa = d.active().birdHeistQA(), test = ${predicate};
    for (let t = 0; t <= ${seconds}; t += ${DT}) { const s = qa.state(); if (test(s)) return s; d.tick(${DT}); }
    throw new Error('timeout waiting for ${predicate.replace(/'/g, '')}: ' + JSON.stringify(qa.state()));
  })()`);
  // view: 'close' = chase cam ~0.9 m from the subject; 'player' = the player's own eye.
  const shoot = async (phase, subject, { offset = [0.5, 0.35, 0.65], fov = 50, views = ['close', 'player'] } = {}) => {
    n++;
    for (const view of views) {
      const data = await page.evaluate(`(() => {
        const wde = window.__wde, THREE = window.AFRAME.THREE, renderer = wde.scene.renderer, canvas = renderer.domElement;
        const target = new THREE.Vector3(${subject.join(',')});
        const camera = new THREE.PerspectiveCamera(${view === 'player' ? 70 : fov}, canvas.width / Math.max(1, canvas.height), .01, 120);
        if (${JSON.stringify(view)} === 'player') wde.scene.camera.getWorldPosition(camera.position);
        else { const o = new THREE.Vector3(${offset.join(',')}).normalize().multiplyScalar(.9); camera.position.copy(target).add(o); }
        camera.lookAt(target); camera.updateMatrixWorld(true);
        const hidden = [];
        wde.scene.object3D.traverseVisible(node => { if (node.name === 'Menu 3D' || node.renderOrder >= 2000) { hidden.push(node); node.visible = false; } });
        try { renderer.render(wde.scene.object3D, camera); } finally { for (const node of hidden) node.visible = true; }
        return canvas.toDataURL('image/png').split(',')[1];
      })()`);
      const file = join(out, `${outcome}-${String(n).padStart(2, '0')}-${phase}-${view}.png`);
      await writeFile(file, Buffer.from(data, 'base64'));
      saved.push(file);
    }
  };
  try {
    await openDate(page);
    await page.evaluate(`(() => {
      const c = document.querySelector('a-scene').components['wde-bedroom']; if (c) c.tick = function () {};
      const d = window.__wde.date;
      for (let i = 0; i < 540; i++) d.tick(${DT});
      for (let i = 0; d.getView().session.phase !== 'dialogue' && i < 900; i++) d.tick(${DT});
      return true;
    })()`);
    const home = (await page.evaluate('window.__wde.date.active().birdHeistQA().state()')).bottle.position;
    const thief = s => s.thief?.position ?? home;

    // The birds are already resting beside the table before anything starts.
    const ambient = await page.evaluate('window.__wde.date.active().birdHeistQA().state()');
    // Several angles per bird (from the table side and from the street side) to check clipping.
    for (const bird of ambient.flock) {
      const id = bird.name.replace(/\W+/g, '_');
      await shoot('ambient-' + id + '-table-side', bird.position, { offset: [-0.5, 0.3, 0.8], fov: 40, views: ['close'] });
      await shoot('ambient-' + id + '-front', bird.position, { offset: [-0.9, 0.25, -0.2], fov: 40, views: ['close'] });
      await shoot('ambient-' + id + '-street-side', bird.position, { offset: [0.7, 0.3, 0.2], fov: 40, views: ['close'] });
    }
    await shoot('ambient-table', [0.4, 0.8, -0.4], { offset: [0.2, 0.5, 1.0], fov: 85, views: ['player'] });
    if (ambientOnly) return;
    if (!(await page.evaluate('window.__wde.date.active().birdHeistQA().start()'))) throw new Error('start() refused');
    let s = await tick(0.6);
    await shoot('arrive', thief(s), { offset: [0.6, 0.2, 0.8], fov: 60 });
    s = await until('s => s.phase === "steal"', 12);
    await shoot('landed', home, { offset: [0.3, 0.8, 0.5], fov: 70 });
    s = await tick(0.3);
    await shoot('grab', thief(s), { offset: [0.7, 0.3, 0.6], fov: 40, views: ['close'] });
    s = await until('s => s.phase === "flee"', 4);
    await shoot('liftoff', thief(s), { offset: [0.8, 0.2, 0.5], fov: 45 });
    s = await until(`s => s.bottle.position[1] > ${home[1] + .4}`, 6);
    await shoot('carrying', thief(s), { offset: [0.85, 0.35, 0.2], fov: 45 });
    if (outcome === 'escape') {
      s = await tick(1.5);
      await shoot('flying-off', thief(s), { offset: [0.6, 0.3, 0.7], fov: 55 });
      s = await until('s => s.phase === "done"', 30);
      await shoot('after-table', home, { offset: [0.25, 0.85, 0.52], fov: 60 });
      return;
    }
    s = await until('s => s.thief.position[0] > 0.55', 8);
    await page.evaluate(`window.__wde.date.active().birdHeistQA().hit(${JSON.stringify(outcome)})`);
    s = await tick(0.1);
    await shoot('hit', thief(s), { offset: [0.7, 0.3, 0.6], fov: 50 });
    s = await tick(0.35);
    await shoot('falling', midpointOf(thief(s), s.bottle.position), { offset: [0.5, 0.5, 0.7], fov: 55 });
    s = await until('s => s.bottle.broken', 4);
    await shoot('shatter', s.bottle.position, { offset: [-0.3, 0.6, 0.8], fov: 50 });
    s = await tick(1.5);
    await shoot('ragdoll', midpointOf(thief(s), s.bottle.position), { offset: [-0.25, 0.55, 0.85], fov: 40 });
    s = await until('s => s.phase === "recover" || s.phase === "leave"', 15);
    await shoot('recover', thief(s), { offset: [0.4, 0.4, 0.8], fov: 45 });
    s = await until('s => s.phase === "leave"', 15);
    s = await tick(0.8);
    await shoot('leave', thief(s), { offset: [0.6, 0.2, 0.8], fov: 55 });
    s = await until('s => s.phase === "done"', 30);
    await shoot('after-floor', s.bottle.position, { offset: [-0.2, 0.9, 0.6], fov: 60 });
    await shoot('after-table', home, { offset: [0.25, 0.85, 0.52], fov: 60, views: ['close'] });
  } finally {
    if (page.problems.length) console.error(outcome, 'page problems', page.problems.slice(0, 5));
    await page.close().catch(() => {});
  }
}
function midpointOf(a, b) { return a.map((v, i) => (v + b[i]) / 2); }

try { for (const outcome of outcomes) await run(outcome); }
finally { await browser.close(); await server.close(); }
console.log(JSON.stringify({ count: saved.length, dir: out }));
