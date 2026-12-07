#!/usr/bin/env node
// Visual regression guard for performance work: render the same fixed cameras
// from two production builds and diff them pixel by pixel.
//
//   node tools/perf/visual-ab.mjs capture --dist <dir> --out <dir> [--venue rafa,luiza,bia,caio]
//   node tools/perf/visual-ab.mjs diff <dirA> <dirB> [--out <heatmaps dir>] [--json <file>]
//
// capture: bedroom (day, night) and every date venue from fixed cameras, with
// the A-Frame scene paused (no ticks: walkers, cars, NPC clips and physics
// hold still) and the HUD hidden, so two builds differ only by rendering.
// diff: per image mean absolute error, PSNR, share of pixels off by more than
// 2/255 and 8/255, plus an amplified heatmap for eyeballing.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { serveDist, launchChromium, openPage, sleep } from './cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const [width, height] = [1280, 720];

// Bedroom cameras in scene coordinates (the bedside lamp is at z -1.74, the
// window wall at z ~4.5); venue cameras are venue-local like
// tools/asset-swap/capture.mjs.
const BEDROOM = [
  { name: 'bedroom-lamp', position: [.9, 1.55, .9], target: [-.1, .9, -1.8], fov: 70 },
  { name: 'bedroom-window', position: [-.2, 1.6, -.8], target: [.6, 1.3, 4.4], fov: 70 },
  { name: 'bedroom-wide', position: [1.6, 1.7, 2.6], target: [-.6, .8, -1.2], fov: 80 },
  { name: 'bedroom-floor', position: [0, 1.65, 1.2], target: [0, 0, -.6], fov: 75 }
];
const VENUES = {
  rafa: [
    { name: 'sushi-seat', position: [0, 1.2, .48], yaw: 0, pitch: -.1745, hfov: 90 },
    { name: 'sushi-wide', position: [3.9, 2.2, 1.4], yaw: .55, pitch: -.32, hfov: 90 }
  ],
  luiza: [
    { name: 'bar-street', position: [.6, 1.6, -11.0], yaw: 2.79, pitch: -.1, hfov: 90 },
    { name: 'bar-seat', position: [0, 1.15, .48], yaw: -.175, pitch: -.14, hfov: 90 }
  ],
  bia: [{ name: 'bistro-seat', position: [-4.0, 1.24, 2.4], yaw: 0, pitch: -.12, hfov: 90 }],
  caio: [{ name: 'park-seat', position: [0, .96, 1.2], yaw: 0, pitch: -.12, hfov: 90 }]
};
const HANDOFF = matchId => JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male',
  preference: 'all', matchId, substance: 'none' });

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
  const bedroom = () => sceneEl.components['wde-bedroom'].bedroom;
  const hudRoots = () => {
    const date = bedroom().date.active();
    return [sceneEl.object3D.getObjectByName('Menu 3D'), sceneEl.object3D.getObjectByName('Avatar do jogador'),
      date?.group.getObjectByName('Conversation and feedback'),
      ...sceneEl.camera.parent.children.filter(child => child !== sceneEl.camera)].filter(Boolean);
  };
  renderer.render = (scene, view) => {
    if (!window.__ab.active) return render(scene, view);
    const roots = hudRoots();
    const visible = roots.map(node => node.visible);
    roots.forEach(node => { node.visible = false; });
    render(scene, camera);
    roots.forEach((node, index) => { node.visible = visible[index]; });
  };
  window.__ab = { active: false,
    freeze(on) {
      const scenery = bedroom().scenery;
      for (const car of scenery?.cars ?? []) car.object.visible = !on;
      for (const walker of scenery?.walkers ?? []) walker.object.visible = !on;
      // Animated actors freeze at a different clip phase in every run; the
      // venue comparison is about the rooms and their lighting.
      bedroom().date.active()?.group.traverse(node => {
        if (/^Venue actor \\d+$/.test(node.name) || node.name === 'Park Dalmatian' || node.isSkinnedMesh) node.visible = !on;
      });
      if (on) sceneEl.pause(); else sceneEl.play();
      // A paused scene still renders (A-Frame keeps the animation loop).
      return true;
    },
    // Let ticks run briefly (cars/walkers/actors stay hidden) so time-sliced
    // views such as the bedroom mirror refresh for the shot camera.
    step(on) { if (on) sceneEl.play(); else sceneEl.pause(); return true; },
    bedroomView(spec) {
      camera.position.fromArray(spec.position);
      camera.fov = spec.fov; camera.aspect = ${width} / ${height};
      camera.updateProjectionMatrix();
      camera.lookAt(new THREE.Vector3().fromArray(spec.target));
      camera.updateMatrixWorld(true);
      this.active = true;
    },
    venueView(spec) {
      const group = bedroom().date.active().group;
      group.updateWorldMatrix(true, true);
      camera.position.fromArray(spec.position).applyMatrix4(group.matrixWorld);
      const yaw = new THREE.Euler().setFromRotationMatrix(group.matrixWorld, 'YXZ').y;
      camera.rotation.set(spec.pitch, yaw + spec.yaw, 0, 'YXZ');
      camera.fov = 2 * Math.atan(Math.tan(spec.hfov * Math.PI / 360) * ${height} / ${width}) * 180 / Math.PI;
      camera.aspect = ${width} / ${height};
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      this.active = true;
    }
  };
  return true;
})()`;

async function capture() {
  const dist = resolve(root, option('--dist', 'dist'));
  const out = resolve(option('--out', 'visual-ab'));
  const venues = option('--venue', 'rafa,luiza,bia,caio').split(',').filter(Boolean);
  mkdirSync(out, { recursive: true });
  const server = await serveDist(dist, 0);
  const cdpPort = 9400 + Math.floor(Math.random() * 400);
  const browser = await launchChromium(cdpPort, { width, height, gpu: option('--gpu', 'gl') });
  const page = await openPage(cdpPort, server.url + '?perf', {
    onLog: text => { if (/EXCEPTION|Uncaught|ERROR|Shader Error|WebGLProgram/.test(text)) console.log('  page:', text.slice(0, 600)); }
  });
  const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;
  const save = async name => {
    await sleep(700);
    const file = join(out, name + '.png');
    writeFileSync(file, await page.screenshot());
    console.log(file);
  };
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'the bedroom');
    await page.evaluate(SETUP);
    await sleep(4000);
    for (const [label, hour] of [['day', 1], ['night', 2]]) {
      await page.evaluate(`(() => { const phone = (${B}).phone; for (let i = 0; i < 4 && phone.windowTime() !== ${hour}; i++) phone.cycleWindow(); return phone.windowTime(); })()`);
      await sleep(2500);
      await page.evaluate('window.__ab.freeze(true)');
      for (const spec of BEDROOM) {
        await page.evaluate(`window.__ab.bedroomView(${JSON.stringify(spec)})`);
        await page.evaluate('window.__ab.step(true)');
        await sleep(600);
        await page.evaluate('window.__ab.step(false)');
        await save(`${spec.name}-${label}`);
      }
      await page.evaluate('window.__ab.active = false, window.__ab.freeze(false)');
    }
    for (const venue of venues) {
      await page.evaluate(`(${B}).date.start(${HANDOFF(venue)}), true`);
      await page.waitFor(`!!(${B}).date.active() && !(${B}).date.starting()`, 180000, `the ${venue} date`);
      await sleep(6000);
      await page.evaluate('window.__ab.freeze(true)');
      for (const spec of VENUES[venue] ?? []) {
        await page.evaluate(`window.__ab.venueView(${JSON.stringify(spec)})`);
        await save(spec.name);
      }
      await page.evaluate('window.__ab.active = false, window.__ab.freeze(false)');
      await page.evaluate(`(${B}).date.restart(), true`);
      await page.waitFor(`!(${B}).date.active() && !(${B}).date.starting()`, 60000, 'the bedroom');
      await sleep(1000);
    }
  } finally {
    await page.close();
    browser.close();
    server.close();
  }
}

async function diff() {
  const [a, b] = args.slice(1, 3).map(path => resolve(path));
  const heatDir = option('--out', null);
  if (heatDir) mkdirSync(resolve(heatDir), { recursive: true });
  const rows = [];
  for (const file of readdirSync(a).filter(name => name.endsWith('.png')).sort()) {
    let left, right;
    try {
      [left, right] = await Promise.all([join(a, file), join(b, file)].map(path =>
        sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
    } catch { rows.push({ file, missing: true }); continue; }
    const n = left.data.length;
    let sum = 0, sq = 0, over2 = 0, over8 = 0, max = 0;
    const heat = Buffer.alloc(n);
    for (let i = 0; i < n; i += 3) {
      const d = Math.max(Math.abs(left.data[i] - right.data[i]), Math.abs(left.data[i + 1] - right.data[i + 1]),
        Math.abs(left.data[i + 2] - right.data[i + 2]));
      for (let c = 0; c < 3; c++) {
        const e = left.data[i + c] - right.data[i + c];
        sum += Math.abs(e); sq += e * e;
      }
      if (d > 2) over2++;
      if (d > 8) over8++;
      if (d > max) max = d;
      const v = Math.min(255, d * 8);
      heat[i] = v; heat[i + 1] = v >> 2; heat[i + 2] = 0;
    }
    const pixels = n / 3;
    const mse = sq / n;
    const row = { file, mae: +(sum / n).toFixed(3), psnr: mse ? +(10 * Math.log10(255 * 255 / mse)).toFixed(2) : Infinity,
      over2: +(100 * over2 / pixels).toFixed(2), over8: +(100 * over8 / pixels).toFixed(2), max };
    rows.push(row);
    if (heatDir) await sharp(heat, { raw: { width: left.info.width, height: left.info.height, channels: 3 } })
      .png().toFile(join(resolve(heatDir), file));
  }
  console.log('image'.padEnd(28), 'MAE'.padStart(7), 'PSNR'.padStart(7), '>2/255%'.padStart(9), '>8/255%'.padStart(9), 'max'.padStart(5));
  for (const r of rows) {
    if (r.missing) { console.log(r.file.padEnd(28), 'missing in B'); continue; }
    console.log(r.file.padEnd(28), String(r.mae).padStart(7), String(r.psnr).padStart(7), String(r.over2).padStart(9), String(r.over8).padStart(9), String(r.max).padStart(5));
  }
  const json = option('--json', null);
  if (json) writeFileSync(resolve(json), JSON.stringify(rows, null, 2));
}

if (args[0] === 'capture') await capture();
else if (args[0] === 'diff') await diff();
else { console.error('usage: visual-ab.mjs capture|diff ...'); process.exit(2); }
