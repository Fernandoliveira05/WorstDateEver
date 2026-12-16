#!/usr/bin/env node
// Fresh reference captures of the CURRENT Boteco da Esquina (?venue=bar) and
// Koi Torto / Isa's sushi (?venue=sushi) venues for the bedroom style pass.
//   npx vite build --outDir dist-style
//   node tools/bedroom-build/capture-venues.mjs dist-style
// Writes docs/pietra-bedroom/evidence/style/venues-current/*.png
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = resolve(root, process.argv[2] || 'dist-style');
const outDir = resolve(root, 'docs/pietra-bedroom/evidence/style/venues-current');
const server = await serveDist(dist, 0);
const CLEAN = `(()=>{
  try { window.__wde.menu.close(); } catch(e) {}
  const st = document.createElement('style');
  st.textContent = '#vr-entry,#open-game-menu,#readPhone,#changeTime,#menu-status,#narrator,#controls,.a-enter-vr,#opening-ui{display:none!important}';
  document.head.appendChild(st);
  const cam = document.getElementById('camera')?.object3D;
  if (cam) for (const ch of cam.children) ch.visible = false;
})()`;

const shots = {
  bar: [
    ['bar_01_seated_default', null, null],
    ['bar_02_wide_patio', [0.4, 1.55, 1.3], [-0.9, 1.25, -6.5]],
    ['bar_03_facade_counter', [-0.2, 1.55, -1.0], [-3.1, 1.5, -7.2]],
    ['bar_04_wall_trim_closeup', [-0.8, 1.45, -2.2], [-2.4, 1.45, -6.0]],
    ['bar_05_floor_pavement', [0.2, 1.55, 0.5], [0.1, 0.15, -3.2]],
    ['bar_06_ceiling_string_lights', [0.0, 1.55, -1.0], [0.0, 2.75, -5.5]],
    ['bar_07_street_buildings', [0.6, 1.55, 0.4], [4.5, 1.8, -3.0]],
    ['bar_08_facade_awning_lights', [1.3, 1.55, -0.6], [-2.6, 2.2, -5.8]]
  ],
  sushi: [
    ['sushi_01_seated_default', null, null],
    ['sushi_02_wide_from_entry', [2.2, 1.55, 1.4], [-0.3, 1.25, -6.5]],
    ['sushi_03_shoji_wall_closeup', [-1.2, 1.45, -2.2], [-4.9, 1.4, -4.5]],
    ['sushi_04_ceiling_lanterns', [0.0, 1.55, -1.2], [0.0, 2.5, -5.5]],
    ['sushi_05_counter_closeup', [0.0, 1.45, -4.8], [0.0, 1.35, -8.4]],
    ['sushi_06_floor_wood', [1.2, 1.55, -1.2], [0.8, 0.1, -4.6]],
    ['sushi_07_tables_woodwork', [2.4, 1.55, -2.2], [-1.5, 1.05, -3.8]],
    ['sushi_08_shoji_trim_corner', [1.8, 1.55, -5.6], [4.8, 1.5, -8.4]]
  ]
};
const summary = {};
for (const [venue, port] of [['bar', 9691], ['sushi', 9692]]) {
  const browser = await launchChromium(port, { gpu: 'gl' });
  const page = await openPage(port, server.url + `?perf&venue=${venue}`, {
    onLog(t) { if (/EXCEPTION/i.test(t)) console.log('LOG', venue, t.slice(0, 200)); }
  });
  try {
    await page.waitFor(`!!(window.__wde && window.__wde.date && window.__wde.date.active())`, 120000, venue);
    await sleep(5200);
    await page.evaluate(CLEAN);
    await sleep(500);
    summary[venue] = await page.evaluate(`(()=>{
      const w=window.__wde; const c=w.scene.camera; const p=new (window.AFRAME.THREE.Vector3)(); c.getWorldPosition(p);
      let lights=[]; w.scene.object3D.traverse(o=>{ if(o.isLight && o.intensity>0) lights.push({t:o.type,i:+o.intensity.toFixed(2),c:'#'+o.color.getHexString()}); });
      return { camera:p.toArray().map(v=>+v.toFixed(2)), lights:lights.slice(0,12) };
    })()`);
    for (const [name, pos, target] of shots[venue]) {
      if (pos && target) {
        await page.evaluate(`(()=>{ const THREE=window.AFRAME.THREE; const e=document.getElementById('camera'); const o=e.object3D; const l=e.components['look-controls']; const p=new THREE.Vector3(${pos.join(',')}); const t=new THREE.Vector3(${target.join(',')}); const d=t.clone().sub(p).normalize(); const yaw=Math.atan2(-d.x,-d.z); const pitch=Math.asin(Math.max(-1,Math.min(1,d.y))); o.position.copy(p); o.rotation.set(pitch,yaw,0,'YXZ'); if(l){ l.yawObject.rotation.y=yaw; l.pitchObject.rotation.x=pitch; } o.updateMatrixWorld(true); })()`);
        await sleep(700);
      }
      writeFileSync(`${outDir}/${name}.png`, await page.screenshot());
      console.log('shot', name);
    }
  } catch (e) { console.log('ERR', venue, e.message.slice(0, 400)); }
  await page.close().catch(() => {}); browser.close();
}
writeFileSync(`${outDir}/venues-capture.json`, JSON.stringify(summary, null, 2) + '\n');
server.close(); process.exit(0);
