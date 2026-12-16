#!/usr/bin/env node
// Round-4/5 style evidence: day + night eye-height screenshots from the shipped
// build into docs/pietra-bedroom/evidence/style/round2/.
//   npx vite build --outDir dist-style
//   node tools/bedroom-build/capture-style.mjs dist-style
import { resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = resolve(root, process.argv[2] || 'dist-style');
const outDir = resolve(root, process.argv[3] || 'docs/pietra-bedroom/evidence/style/round2');
mkdirSync(outDir, { recursive: true });
const B = `document.querySelector('a-scene').components['wde-bedroom'].bedroom`;
const server = await serveDist(dist, 0);
const summaries = {};
const HIDE_UI = `(()=>{ const style=document.createElement('style'); style.id='evidence-ui';
  style.textContent='#narrator,#controls,#vr-entry,#menu,#open-game-menu,#readPhone,#changeTime,#menu-status,.a-enter-vr,#opening-black,.opening-bar,.choices,#opening-begin{display:none!important}';
  document.head.appendChild(style);
  try { window.__wde.scene.object3D.getObjectByName('Menu 3D').visible=false; } catch(e){} })()`;

async function withPage(port, fn) {
  const browser = await launchChromium(port, { gpu: 'gl' });
  const page = await openPage(port, server.url + '?perf', { onLog(t) { if (/EXCEPTION|error/i.test(t) && !/mic|auto/i.test(t)) console.log('LOG', t.slice(0, 300)); } });
  try {
    await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 120000, 'bedroom');
    await sleep(2400);
    await page.evaluate(`(()=>{ window.__wde.menu.close(); })()`);
    await page.evaluate(HIDE_UI);
    await fn(page);
  } finally {
    await page.close().catch(() => {});
    browser.close();
  }
}

async function shot(page, name, pos = null, target = null, wait = 650) {
  if (pos && target) {
    await page.evaluate(`(()=>{ const THREE=window.AFRAME.THREE; const e=document.getElementById('camera'); const o=e.object3D; const l=e.components['look-controls']; const p=new THREE.Vector3(${pos.join(',')}); const t=new THREE.Vector3(${target.join(',')}); const d=t.clone().sub(p).normalize(); const yaw=Math.atan2(-d.x,-d.z); const pitch=Math.asin(Math.max(-1,Math.min(1,d.y))); o.position.copy(p); o.rotation.set(pitch,yaw,0,'YXZ'); if(l){ l.yawObject.rotation.y=yaw; l.pitchObject.rotation.x=pitch; } o.updateMatrixWorld(true); })()`);
  }
  await sleep(wait);
  writeFileSync(`${outDir}/${name}.png`, await page.screenshot());
  console.log('shot', name);
}

const SHOTS = [
  ['01_day_spawn', null, null],
  ['02_day_room_north_desk_window', [0.1, 1.55, 0.9], [-0.6, 1.15, -2.1]],
  ['03_day_room_east_bed_mirror', [-0.5, 1.55, -1.0], [1.5, 1.0, 1.25]],
  ['04_day_room_south_wardrobe_bed', [0.2, 1.55, -0.8], [0.1, 1.0, 2.25]],
  ['05_day_room_west_decor_wall', [0.95, 1.55, 0.35], [-2.2, 1.45, -0.65]],
  ['06_day_door_closeup', [0.95, 1.42, -1.15], [1.62, 1.22, -2.47]],
  ['07_day_ceiling_crown', [0.45, 1.5, 0.95], [-1.35, 2.6, -2.3]],
  ['08_day_baseboards', [0.6, 1.05, 0.35], [1.9, 0.28, 2.3]],
  ['09_day_shelves_memo_posters', [0.15, 1.62, 0.15], [-2.24, 1.62, -0.9]],
  ['10_day_shelves_closeup', [-0.55, 1.72, -0.35], [-2.22, 1.75, -1.35]],
  ['11_day_desk', [-0.3, 1.42, -0.95], [-1.1, 1.0, -2.2]],
  ['12_day_dresser_stickers', [0.55, 1.25, -0.95], [0.55, 0.78, -2.03]],
  ['13_day_window', [-1.0, 1.55, -1.0], [-1.0, 1.5, -2.55]],
  ['14_day_floor_rug', [0.8, 1.5, 0.1], [-0.05, 0.2, 0.45]],
  ['15_day_hooks_bag_cap', [0.55, 1.55, -0.65], [0.47, 2.0, -2.48]],
  ['16_day_south_wall_art', [0.1, 1.55, -0.55], [0.95, 1.45, 2.4]],
  // Round-2 extras: east wall decor, string lights, desk lamp, laundry basket.
  ['17_day_east_wall_frames_mirror', [0.1, 1.55, -0.55], [2.25, 1.58, -1.35]],
  ['18_day_string_lights_east', [-0.2, 1.62, 0.2], [2.24, 2.25, 0.0]],
  ['19_day_desk_lamp_basket', [-0.85, 1.45, -1.15], [-0.5, 0.95, -2.2]],
  ['25_day_overbed_shelf_wardrobe_pothos', [0.0, 1.75, -0.25], [0.9, 2.08, 2.28]],
  ['26_day_laundry_basket', [-0.9, 1.15, -0.2], [-1.85, 0.18, 1.45]]
];

await withPage(9674, async page => {
  for (const [name, pos, target] of SHOTS) await shot(page, name, pos, target);
  summaries.day = await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics;
    const ids=['desk-pen-cup','desk-sticky-notes','desk-spiral-notebook','shelf-book-stack','desk-storage-basket','floor-wastepaper-bin','shelf-lucky-cat','shelf-pothos','desk-lamp','wardrobe-pothos','shelf-trailing-plant'];
    return { props: sp.props.size, trays: sp.trays.size,
      styleProps: Object.fromEntries(ids.map(id=>[id, sp.props.has(id)])) }; })()`);
});

// Night variant (prep save with windowTime 2)
await withPage(9678, async page => {
  await page.evaluate(`(()=>{ localStorage.setItem('worst-date-ever-vr-bedroom-v1', JSON.stringify({schemaVersion:1,phase:'prep',avatarGender:'male',preference:'all',profileIndex:0,matchId:'rafa',substance:null,candy:null,prep:0,appearance:0,windowTime:2})); })()`);
  await page.send('Page.reload');
  await sleep(1200);
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 120000, 'bedroom-night');
  await sleep(2600);
  await page.evaluate(`(()=>{ window.__wde.menu.close(); })()`);
  await page.evaluate(HIDE_UI);
  await shot(page, '20_night_spawn');
  await shot(page, '21_night_room_north_desk_window', [0.1, 1.55, 0.9], [-0.6, 1.15, -2.1]);
  await shot(page, '22_night_room_west_decor_wall', [0.95, 1.55, 0.35], [-2.2, 1.45, -0.65]);
  await shot(page, '23_night_room_south_wardrobe_bed', [0.2, 1.55, -0.8], [0.1, 1.0, 2.25]);
  await shot(page, '24_night_door_window', [0.2, 1.55, 0.2], [1.1, 1.35, -2.45]);
  await shot(page, '27_night_east_bed_lamps', [-0.5, 1.55, -0.7], [1.2, 1.05, 1.8]);
  await shot(page, '28_night_desk_lamp_window', [-0.75, 1.45, -0.95], [-0.45, 1.02, -2.15]);
  await shot(page, '29_night_east_wall_frames_string', [0.1, 1.55, -0.55], [2.24, 1.85, -0.9]);
});

writeFileSync(`${outDir}/style-captures.json`, JSON.stringify(summaries, null, 2) + '\n');
console.log('SUMMARY', JSON.stringify(summaries));
server.close();
process.exit(0);
