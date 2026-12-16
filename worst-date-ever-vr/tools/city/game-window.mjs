#!/usr/bin/env node
// Load the real game (vite dev server) and look out of the bedroom window:
// screenshots plus draw calls / triangles with the city in place.
//   node tools/city/game-window.mjs <outDir>      (GAME_URL, default http://localhost:5181/)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const [outDir = 'docs/opening-cinematic/evidence/city'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const url = process.env.GAME_URL ?? 'http://localhost:5181/?perf';
const browser = await launchChromium(9650 + Math.floor(Math.random() * 100), { width: 1280, height: 720, gpu: process.env.GPU ?? 'gl' });
const errors = [];
try {
  const page = await openPage(browser.cdpPort, url, {
    onLog: text => {
      if (/\[vite\]|deprecated/.test(text)) return;
      if (/error|city|street LOD|static batching/i.test(text)) console.log('[page]', text.slice(0, 240));
      if (/error/i.test(text)) errors.push(text);
    }
  });
  const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 300000, 'the bedroom to load');
  await sleep(2500);
  await page.evaluate(`window.__wde?.menu?.close?.();`);
  // Pietra bedroom: the window is on the north wall (z = -2.55); look out -Z.
  const views = {
    'game-window-view': { position: [-1.0, 1.55, -1.0], target: [-1.0, 1.35, -8] },
    'game-window-wide': { position: [-.15, 1.55, .8], target: [-1.0, 1.3, -8] },
    'game-window-down': { position: [-1.0, 1.65, -1.8], target: [-1.0, .5, -9] }
  };
  for (const time of [0, 2]) {
    await page.evaluate(`(() => {
      const bedroom = ${B};
      const phone = bedroom.phone;
      for (let i = 0; i < 3 && phone.windowTime() !== ${time}; i++) phone.cycleWindow();
      return phone.windowTime();
    })()`);
    await sleep(1500);
    for (const [name, { position, target }] of Object.entries(views)) {
      if (time === 2 && name !== 'game-window-view') continue;
      const info = await page.evaluate(`(async () => {
        const scene = document.querySelector('a-scene');
        const THREE = window.AFRAME.THREE;
        // The game owns its camera (menus, opening): render through a probe
        // camera instead, and hide the DOM overlays.
        const renderer = scene.renderer;
        if (!window.__cityProbe) {
          const probe = window.__cityProbe = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, .025, 170);
          const render = renderer.render.bind(renderer);
          renderer.render = (object, camera) => render(object, camera === scene.camera ? probe : camera);
          for (const element of document.body.children) if (element !== scene && !element.contains(scene)) element.style.visibility = 'hidden';
          for (const element of scene.querySelectorAll('.a-enter-vr, .a-orientation-modal')) element.style.display = 'none';
        }
        const probe = window.__cityProbe;
        probe.position.set(${position});
        probe.lookAt(new THREE.Vector3(${target}));
        probe.updateMatrixWorld(true);
        await new Promise(resolve => setTimeout(resolve, 900));
        renderer.info.autoReset = true;
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const city = scene.object3D.getObjectByName('City');
        return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, city: !!city,
          cityVisible: !!city && city.parent.visible };
      })()`);
      const file = join(outDir, `${name}${time === 2 ? '-night' : ''}.png`);
      writeFileSync(file, await page.screenshot());
      console.log(file, JSON.stringify(info));
    }
  }
} finally {
  browser.close();
}
if (errors.length) { console.log(`${errors.length} page errors`); process.exitCode = 1; }
