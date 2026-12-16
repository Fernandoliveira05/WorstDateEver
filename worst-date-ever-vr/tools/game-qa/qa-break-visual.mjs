#!/usr/bin/env node
// Visual break QA: drop each bedroom breakable onto the floor in front of the
// spawn camera with the live game loop running, and screenshot the intact
// object, the moment after the break and the settled debris.
//   npx vite build --outDir dist-fix
//   node tools/game-qa/qa-break-visual.mjs dist-fix out-dir [ids...]
import { resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = resolve(process.cwd(), process.argv[2] || 'dist-fix');
const outDir = resolve(process.cwd(), process.argv[3] || 'docs/pietra-bedroom/evidence/breaks');
const ids = process.argv.slice(4).length ? process.argv.slice(4) : ['wde_78', 'wde_106', 'wde_132', 'wde_137', 'bedside-clock',
  'Luminária de lava', 'shelf-plant', 'Vasinho_Cacto', 'desk-lamp', 'desk-pen-cup'];
mkdirSync(outDir, { recursive: true });
const B = `document.querySelector('a-scene').components['wde-bedroom'].bedroom`;
const server = await serveDist(dist, 0);
const browser = await launchChromium(9688, { gpu: 'gl' });
const page = await openPage(9688, server.url + '?perf', {});
const report = {};
try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 150000, 'bedroom');
  await sleep(2500);
  await page.evaluate(`(()=>{ try{window.__wde.menu.close()}catch(e){}
    const s=document.createElement('style');s.textContent='#narrator,#controls,#vr-entry,#menu,#open-game-menu,#readPhone,#changeTime,#menu-status,.a-enter-vr,#opening-black,.opening-bar,.choices,#opening-begin{display:none!important}';document.head.appendChild(s);
    try { window.__wde.scene.object3D.getObjectByName('Menu 3D').visible=false; } catch(e){} })()`);
  for (const id of ids) {
    const setup = await page.evaluate(`(()=>{
      const THREE=window.AFRAME.THREE; const sp=${B}.scenePhysics; const prop=sp.props.get(${JSON.stringify(id)});
      if(!prop) return { missing:true };
      const e=document.getElementById('camera'); const o=e.object3D; const l=e.components['look-controls'];
      if(!window.__qaSpot){ const p=o.getWorldPosition(new THREE.Vector3()); const f=new THREE.Vector3(0,0,-1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion())); f.y=0; f.normalize();
        window.__qaSpot={ eye:p.clone(), floor:p.clone().add(f.multiplyScalar(1.05)).setY(0) }; }
      const {eye,floor}=window.__qaSpot;
      const cam=floor.clone().add(new THREE.Vector3(0,0,0)).lerp(eye,.42); cam.y=.85;
      const d=floor.clone().add(new THREE.Vector3(0,.12,0)).sub(cam).normalize();
      const yaw=Math.atan2(-d.x,-d.z), pitch=Math.asin(d.y);
      o.position.copy(o.parent.worldToLocal(cam.clone())); o.rotation.set(pitch,yaw,0,'YXZ'); if(l){l.yawObject.rotation.y=yaw;l.pitchObject.rotation.x=pitch;}
      const b=prop.body; if(!prop.active) return { inactive:true };
      b.type=1; b.mass=b.mass||.2; b.updateMassProperties?.();
      b.position.set(floor.x, .55, floor.z); b.velocity.set(0,0,0); b.angularVelocity.set(.6,.2,.4); b.wakeUp();
      b.allowSleep=false; window.__qaHold=()=>{ b.position.set(floor.x,.55,floor.z); b.velocity.set(0,0,0); };
      return { ok:true, mass:b.mass, type:b.type };
    })()`);
    if (!setup?.ok) { report[id] = setup; console.log(id, setup); continue; }
    // Hold it in the air one frame-ish so the intact shot shows the object.
    await page.evaluate(`(()=>{ const sp=${B}.scenePhysics; const b=sp.props.get(${JSON.stringify(id)}).body; b.type=4; b.velocity.set(0,0,0); })()`);
    await sleep(500);
    const safe = id.replace(/[^a-z0-9_-]+/gi, '_');
    writeFileSync(`${outDir}/${safe}_0_intact.png`, await page.screenshot());
    await page.evaluate(`(()=>{ const sp=${B}.scenePhysics; const prop=sp.props.get(${JSON.stringify(id)}); const b=prop.body; b.type=1; b.velocity.set(0,-6.5,0); b.wakeUp(); window.__qaT0=performance.now(); })()`);
    await sleep(260);
    writeFileSync(`${outDir}/${safe}_1_impact.png`, await page.screenshot());
    await sleep(900);
    writeFileSync(`${outDir}/${safe}_2_settled.png`, await page.screenshot());
    report[id] = await page.evaluate(`(()=>{ const sp=${B}.scenePhysics; const prop=sp.props.get(${JSON.stringify(id)});
      return { active: prop.active, visible: prop.object.visible, fragments: sp.fragments?.length ?? null }; })()`);
    console.log(id, JSON.stringify(report[id]));
    // Clean the floor for the next drop.
    await page.evaluate(`(()=>{ const sp=${B}.scenePhysics; for(const f of sp.fragments??[]) f.life=0; })()`);
    await sleep(900);
  }
  writeFileSync(`${outDir}/report.json`, JSON.stringify(report, null, 2));
} finally {
  await page.close().catch(() => {});
  browser.close();
  server.close?.();
  process.exit(0);
}
