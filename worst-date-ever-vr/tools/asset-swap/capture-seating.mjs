#!/usr/bin/env node
// Seating evidence: one player-view screenshot per venue, date seated (~20 s).
//
//   node tools/asset-swap/capture-seating.mjs --dist <dir> --out <dir>
//
// Boots the production build headless (real GPU), opens each date, waits for the
// date to reach the seated dialogue phase and settle, then captures the player
// camera with the HUD/DOM overlays hidden.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const dist = resolve(root, option('--dist', 'dist'));
const venues = option('--venue', 'rafa,bia,luiza,caio').split(',').filter(Boolean);
const out = resolve(option('--out', 'docs/evidence/asset-swap/seating'));
const waitSeconds = Number(option('--wait', 20));
const gpu = option('--gpu', 'gl');
const [width, height] = [1600, 900];

const HANDOFF = matchId => JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male', preference: 'all', matchId, substance: 'none' });

const HIDE_HUD = `(() => {
  const style = document.createElement('style');
  style.textContent = 'body > *:not(a-scene), .a-enter-vr, .a-orientation-modal, #loading { display: none !important; }';
  document.head.appendChild(style);
  // Hide the 3D HUD roots around each frame (the game re-shows them every tick).
  const renderer = document.querySelector('a-scene').renderer;
  const render = renderer.render.bind(renderer);
  const roots = () => {
    const sceneEl = document.querySelector('a-scene');
    const date = sceneEl.components['wde-bedroom'].bedroom.date.active();
    return [sceneEl.object3D.getObjectByName('Menu 3D'), sceneEl.object3D.getObjectByName('Avatar do jogador'),
      date?.group.getObjectByName('Conversation and feedback'),
      ...sceneEl.camera.parent.children.filter(child => child !== sceneEl.camera)].filter(Boolean);
  };
  renderer.render = (scene, view) => {
    if (!window.__hideHud) return render(scene, view);
    const rs = roots();
    const vis = rs.map(r => r.visible);
    rs.forEach(r => { r.visible = false; });
    render(scene, view);
    rs.forEach((r, i) => { r.visible = vis[i]; });
  };
  window.__hideHud = true;
  return true;
})()`;

mkdirSync(out, { recursive: true });
const server = await serveDist(dist, 0);
const cdpPort = 9400 + Math.floor(Math.random() * 400);
const browser = await launchChromium(cdpPort, { gpu, width, height });
const page = await openPage(cdpPort, server.url + '?perf', {
  onLog: text => { if (/EXCEPTION|Uncaught/.test(text)) console.log('  page:', text.slice(0, 300)); }
});
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;
try {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'the bedroom');
  await page.evaluate(HIDE_HUD);
  for (const venue of venues) {
    await page.evaluate(`(${B}).date.start(${HANDOFF(venue)}), true`);
    await page.waitFor(`!!(${B}).date.active() && !(${B}).date.starting()`, 180000, `the ${venue} date`);
    await page.waitFor(`(${B}).date.getView()?.session?.phase === 'dialogue'`, 120000, `${venue} to reach dialogue`);
    await sleep(waitSeconds * 1000);
    await sleep(600);
    const file = resolve(out, `${venue}-seated.png`);
    writeFileSync(file, await page.screenshot());
    console.log(file);
    await page.evaluate(`(${B}).date.restart(), true`);
    await page.waitFor(`!(${B}).date.active() && !(${B}).date.starting()`, 60000, 'the bedroom to come back');
    await sleep(1000);
  }
} finally {
  const exceptions = page.logs.filter(line => line.startsWith('EXCEPTION'));
  if (exceptions.length) console.log(`page exceptions: ${exceptions.length}\n` + exceptions.slice(0, 5).join('\n'));
  await page.close();
  browser.close();
  server.close();
}
