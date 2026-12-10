#!/usr/bin/env node
// Horizon QA: look in every direction from points along the opening flight
// (and out of the bedroom window) to check that the city's edge never shows.
//
//   npx vite --port 5199 --strictPort
//   node tools/opening-qa/horizon-shots.mjs <outDir> [flight|window|both]
//
// A probe camera replaces the game camera in the render call (the cinematic
// keeps running underneath, which keeps the outdoor setup: full city detail).
// Prints draw calls / triangles per view and writes stats.json.
// Env: OPENING_QA_BASE (default http://localhost:5199/), GPU=gl|swiftshader.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const [outArg = 'docs/opening-cinematic/evidence/horizon/after', mode = 'both'] = process.argv.slice(2);
const OUT = resolve(outArg);
mkdirSync(OUT, { recursive: true });
const BASE = process.env.OPENING_QA_BASE ?? 'http://localhost:5199/';
const stats = {};

// Flight points: an explicit pose or a route arc length (s), heading = tangent.
const FLIGHT_POINTS = {
  'a-follow-start': { position: [68.394, 30.226, 124.497], heading: [-0.313, -0.851] },
  'b-high-start': { s: 2 },
  'c-rooftops': { s: 55 },
  'd-mid-descent': { s: 95 },
  'e-low-street': { s: 128 },
  'f-house-approach': { s: 146 }
};
// [yaw offset from heading (deg, + = left), pitch (deg)]
const LOOKS = {
  fwd: [0, -8], left: [90, 0], right: [-90, 0], back: [180, 0], up: [0, 55],
  'down-left': [90, -45], 'down-right': [-90, -45]
};
// Bedroom window (opening x 0.42–2.05, y 1.02–2.19, wall at z 3.33–3.48,
// facing +z). Standing in the room, then leaning into the opening to look
// down the street both ways (the street runs along x to the map edge).
const WINDOW_VIEWS = {
  'window-out': { position: [1.235, 1.6, 2.1], target: [1.235, 2.4, 30] },
  'window-lean-left': { position: [1.235, 1.6, 3.35], target: [30, 3, 26] },
  'window-lean-right': { position: [1.235, 1.6, 3.35], target: [-30, 3, 26] },
  'window-lean-up': { position: [1.235, 1.45, 3.2], target: [1.235, 14, 14] }
};

async function session(url) {
  const port = 9700 + Math.floor(Math.random() * 200);
  const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
  const page = await openPage(port, url, { onLog: t => { if (/EXCEPTION/.test(t)) console.log(t.slice(0, 300)); } });
  return { browser, page };
}

const PROBE = far => `(() => {
  const scene = document.querySelector('a-scene'); const T = AFRAME.THREE; const r = scene.renderer;
  if (!window.__probe) {
    const probe = window.__probe = new T.PerspectiveCamera(90, innerWidth / innerHeight, .05, ${far});
    const render = r.render.bind(r);
    r.render = (o, c) => render(o, c === scene.camera ? probe : c);
    for (const el of document.body.children) if (el !== scene && !el.contains(scene)) el.style.visibility = 'hidden';
    for (const el of scene.querySelectorAll('.a-enter-vr, .a-orientation-modal')) el.style.display = 'none';
  }
  return true; })()`;

async function frame(page, name, setup) {
  const info = await page.evaluate(`(async () => {
    const T = AFRAME.THREE; const scene = document.querySelector('a-scene'); const r = scene.renderer; const p = window.__probe;
    ${setup}
    p.updateMatrixWorld(true);
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    return JSON.stringify({ calls: r.info.render.calls, tris: r.info.render.triangles });
  })()`);
  writeFileSync(join(OUT, name + '.png'), await page.screenshot());
  stats[name] = JSON.parse(info);
  console.log(name, info);
}

if (mode !== 'window') {
  const { browser, page } = await session(BASE + '?opening=city');
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.openingShots`, 240000, 'opening');
  await sleep(1500);
  // Hold the film in the flight (outdoor setup on, full detail), hide the bird.
  await page.evaluate(`(async () => { const o = window.__wde.opening; o.jump('CITY_DESCENT', 1);
    for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
    o.tick = () => {}; return true; })()`);
  await page.evaluate(PROBE(420));
  await sleep(2500);
  for (const [point, def] of Object.entries(FLIGHT_POINTS)) {
    for (const [look, [yaw, pitch]] of Object.entries(LOOKS)) {
      await frame(page, `${point}-${look}`, `
        const route = window.__wde.openingShots.city.anchors['opening.flight_route'];
        const def = ${JSON.stringify(def)};
        let pos, hx, hz;
        if (def.position) { pos = def.position; [hx, hz] = def.heading; }
        else { const i = Math.min(route.samples.length - 1, Math.round(def.s / route.length * (route.samples.length - 1)));
          pos = route.samples[i]; hx = route.tangents[i][0]; hz = route.tangents[i][2]; }
        const yaw0 = Math.atan2(-hx, -hz) + ${yaw} * Math.PI / 180;
        p.position.fromArray(pos);
        p.rotation.set(${pitch} * Math.PI / 180, yaw0, 0, 'YXZ');
        window.__wde.scene.object3D.getObjectByName('Opening bird')?.traverse(o => { if (o.isMesh) o.visible = false; });`);
    }
  }
  await page.close();
  browser.close();
}

if (mode !== 'flight') {
  const { browser, page } = await session(BASE + '?opening=off');
  const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(2500);
  await page.evaluate(PROBE(170));
  for (const time of [0, 1, 2]) {
    await page.evaluate(`(() => { const phone = (${B}).phone;
      for (let i = 0; i < 3 && phone.windowTime() !== ${time}; i++) phone.cycleWindow(); return phone.windowTime(); })()`);
    await sleep(1500);
    for (const [name, { position, target }] of Object.entries(WINDOW_VIEWS)) {
      if (time !== 0 && name === 'window-lean-up') continue;
      await frame(page, `w${time}-${name}`, `p.fov = 72; p.updateProjectionMatrix(); p.position.set(${position}); p.lookAt(new T.Vector3(${target}));`);
    }
  }
  await page.close();
  browser.close();
}
writeFileSync(join(OUT, 'stats.json'), JSON.stringify(stats, null, 1));
process.exit(0);
