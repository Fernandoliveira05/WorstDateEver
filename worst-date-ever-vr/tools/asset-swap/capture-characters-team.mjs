#!/usr/bin/env node
// Team-characters evidence: 4-view close-ups of each date + a player-view shot
// of each venue, after the date has settled into the seated dialogue.
//
//   node tools/asset-swap/capture-characters-team.mjs --dist <dir> --out <dir>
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
const out = resolve(option('--out', 'docs/evidence/asset-swap/characters-team'));
const waitSeconds = Number(option('--wait', 20));
const gpu = option('--gpu', 'gl');
const [width, height] = [1600, 900];

const HANDOFF = matchId => JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male', preference: 'all', matchId, substance: 'none' });

// Hide the DOM/HUD and expose a 4-view closeup camera around the date (index 0).
const SETUP = `(() => {
  const sceneEl = document.querySelector('a-scene');
  const THREE = window.AFRAME.THREE;
  const renderer = sceneEl.renderer;
  const style = document.createElement('style');
  style.textContent = 'body > *:not(a-scene), .a-enter-vr, .a-orientation-modal, #loading { display: none !important; }';
  document.head.appendChild(style);
  const camera = new THREE.PerspectiveCamera(60, ${width} / ${height}, .03, 600);
  camera.rotation.order = 'YXZ';
  const render = renderer.render.bind(renderer);
  const hudRoots = () => {
    const date = sceneEl.components['wde-bedroom'].bedroom.date.active();
    return [sceneEl.object3D.getObjectByName('Menu 3D'), sceneEl.object3D.getObjectByName('Avatar do jogador'),
      date?.group.getObjectByName('Conversation and feedback'),
      ...sceneEl.camera.parent.children.filter(child => child !== sceneEl.camera)].filter(Boolean);
  };
  renderer.render = (scene, view) => {
    if (!window.__shot.active) return render(scene, view);
    const roots = hudRoots();
    const visible = roots.map(r => r.visible);
    roots.forEach(r => { r.visible = false; });
    render(scene, camera);
    roots.forEach((r, i) => { r.visible = visible[i]; });
  };
  window.__shot = { active: false, camera,
    closeup(view = 0) {
      const date = sceneEl.components['wde-bedroom'].bedroom.date.active();
      const nodes = [];
      date.group.traverse(node => { if (/^Venue actor \\d+$/.test(node.name)) nodes.push(node); });
      const node = nodes[0];
      if (!node) return null;
      node.updateWorldMatrix(true, true);
      let head = null;
      node.traverse(child => { if (!head && child.isBone && /^head$/i.test(child.name.replace(/[^a-z]/gi, ''))) head = child; });
      const box = new THREE.Box3().setFromObject(node);
      const focus = head ? head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, .06, 0)) :
        box.getCenter(new THREE.Vector3());
      const yaw = new THREE.Euler().setFromQuaternion(node.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
      const angle = yaw + view * Math.PI / 2;
      const distance = head ? .95 : 1.6;
      camera.position.set(focus.x + Math.sin(angle) * distance, focus.y + .08, focus.z + Math.cos(angle) * distance);
      camera.fov = head ? 38 : 45;
      camera.aspect = ${width} / ${height};
      camera.updateProjectionMatrix();
      camera.lookAt(focus.x, focus.y - (head ? .18 : 0), focus.z);
      camera.updateMatrixWorld(true);
      this.active = true;
      return node.name;
    }
  };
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
const save = async name => {
  await sleep(600);
  const file = resolve(out, name + '.png');
  writeFileSync(file, await page.screenshot());
  console.log(file);
};
try {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'the bedroom');
  await page.evaluate(SETUP);
  for (const venue of venues) {
    await page.evaluate(`(${B}).date.start(${HANDOFF(venue)}), true`);
    await page.waitFor(`!!(${B}).date.active() && !(${B}).date.starting()`, 180000, `the ${venue} date`);
    await page.waitFor(`(${B}).date.getView()?.session?.phase === 'dialogue'`, 120000, `${venue} dialogue`);
    await sleep(waitSeconds * 1000);
    // Player view (the real game camera).
    await page.evaluate('window.__shot.active = false, true');
    await save(`${venue}-player`);
    // Four-view close-ups of the date (index 0).
    for (const view of [0, 1, 2, 3]) {
      await page.evaluate(`window.__shot.closeup(${view})`);
      await save(`${venue}-date-v${view}`);
    }
    await page.evaluate('window.__shot.active = false, true');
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
