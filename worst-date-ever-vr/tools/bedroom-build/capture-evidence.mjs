#!/usr/bin/env node
// Reproduce docs/pietra-bedroom/evidence/game/: daytime + night screenshots,
// drawer/wardrobe/break interactions, the phone and three new-model props
// held in the avatar's hand, plus evidence.json.
//   npx vite build --outDir dist-bedroom && node tools/bedroom-build/capture-evidence.mjs dist-bedroom
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = resolve(root, process.argv[2] || 'dist-bedroom');
const outDir = resolve(root, 'docs/pietra-bedroom/evidence/game');
const B = `document.querySelector('a-scene').components['wde-bedroom'].bedroom`;
const server = await serveDist(dist, 0);
const summaries = {};
const HIDE_UI = `(()=>{ const style=document.createElement('style'); style.id='evidence-ui'; style.textContent='#narrator,#controls,#vr-entry,#menu{display:none!important}'; document.head.appendChild(style); })()`;

async function withPage(port, fn) {
  const browser = await launchChromium(port, { gpu: 'gl' });
  const page = await openPage(port, server.url + '?perf', { onLog(t) { if (/EXCEPTION|error/i.test(t) && !/mic|auto/i.test(t)) console.log('LOG', t.slice(0, 300)); } });
  try {
    await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 120000, 'bedroom');
    await sleep(2200);
    await page.evaluate(`(()=>{ window.__wde.menu.close(); })()`);
    await page.evaluate(HIDE_UI);
    await fn(page);
  } finally {
    await page.close().catch(() => {});
    browser.close();
  }
}

async function shot(page, name, pos = null, target = null, wait = 550) {
  if (pos && target) {
    await page.evaluate(`(()=>{ const THREE=window.AFRAME.THREE; const e=document.getElementById('camera'); const o=e.object3D; const l=e.components['look-controls']; const p=new THREE.Vector3(${pos.join(',')}); const t=new THREE.Vector3(${target.join(',')}); const d=t.clone().sub(p).normalize(); const yaw=Math.atan2(-d.x,-d.z); const pitch=Math.asin(Math.max(-1,Math.min(1,d.y))); o.position.copy(p); o.rotation.set(pitch,yaw,0,'YXZ'); if(l){ l.yawObject.rotation.y=yaw; l.pitchObject.rotation.x=pitch; } o.updateMatrixWorld(true); })()`);
  }
  await sleep(wait);
  writeFileSync(`${outDir}/${name}.png`, await page.screenshot());
  console.log('shot', name);
}

async function clickWorld(page, expr) {
  const pt = await page.evaluate(`(()=>{ const THREE=window.AFRAME.THREE; const cam=window.__wde.scene.camera; cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const p=(()=>{ ${expr} })().clone(); p.project(cam);
    const r=document.querySelector('canvas').getBoundingClientRect();
    return { x:r.left+(p.x+1)/2*r.width, y:r.top+(1-p.y)/2*r.height }; })()`);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
  await sleep(100);
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await sleep(70);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await sleep(450);
  return pt;
}

const clickPull = (page, id) => page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; return sp.click(sp.props.get('${id}')); })()`);

// --- Day / intro (fresh save): bright furniture, drawers, wardrobe, decor ---
await withPage(9670, async page => {
  await shot(page, '01_spawn_day');

  await shot(page, '02_room_north_desk_window_day', [0.1, 1.55, 0.9], [-0.6, 1.15, -2.1]);
  await shot(page, '03_room_east_bed_mirror_day', [-0.5, 1.55, -1.0], [1.5, 1.0, 1.25]);
  await shot(page, '04_room_south_wardrobe_bed_day', [0.2, 1.55, -0.8], [0.1, 1.0, 2.25]);
  await shot(page, '04b_bed_closeup_day', [0.1, 1.55, 0.9], [1.2, 0.7, 1.9]);
  await shot(page, '05_room_west_desk_door_day', [1.1, 1.55, 0.45], [-1.35, 1.15, -1.7]);
  await shot(page, '06_window_city_day', [-1.0, 1.55, -1.0], [-1.0, 1.5, -2.55]);
  await shot(page, '07_curtains_lava_sill_day', [-0.55, 1.55, -1.3], [-1.2, 1.45, -2.42]);

  // Nightstand drawer (Criado Mudo): closed -> open
  await shot(page, '08_drawer_nightstand_closed_day', [0.3, 1.55, 0.95], [0.3, 0.44, 1.96]);
  await clickPull(page, 'wde_46');
  await sleep(1600);
  await shot(page, '09_drawer_nightstand_open_day', [0.3, 1.55, 0.95], [0.3, 0.44, 1.96]);
  summaries.nightstandDrawer = await page.evaluate(`(()=>{ const b=${B}; const t=b.scenePhysics.trays.get('wde_181'); return { val:+t.mechanism.value.toFixed(3), target:t.target }; })()`);
  await clickPull(page, 'wde_46'); await sleep(1400);

  // Desk drawers (Escrivaninha): closed -> each drawer open -> all three open
  await shot(page, '10_drawer_desk_closed_day', [-1.45, 1.53, -0.85], [-1.51, 0.56, -1.62]);
  await clickPull(page, 'wde_52'); await sleep(1500);
  await shot(page, '10b_drawer_desk_bottom_open_day', [-1.45, 1.53, -0.85], [-1.51, 0.2, -1.62]);
  await clickPull(page, 'wde_52'); await sleep(1400);
  await clickPull(page, 'wde_54'); await sleep(1500);
  await shot(page, '10c_drawer_desk_middle_open_day', [-1.45, 1.53, -0.85], [-1.51, 0.34, -1.62]);
  await clickPull(page, 'wde_54'); await sleep(1400);
  for (const id of ['wde_52', 'wde_54', 'wde_56']) await clickPull(page, id);
  await sleep(1900);
  await shot(page, '11_drawer_desk_open_day', [-1.45, 1.53, -0.85], [-1.51, 0.42, -1.62]);
  summaries.deskDrawers = await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; return Object.fromEntries(['wde_182','wde_183','wde_184'].map(id=>[id, +sp.trays.get(id).mechanism.value.toFixed(3)])); })()`);
  for (const id of ['wde_52', 'wde_54', 'wde_56']) await clickPull(page, id); await sleep(1600);

  // Dresser drawers (Comoda): closed -> bottom open -> both open
  await shot(page, '12_drawer_dresser_closed_day', [0.55, 1.55, -1.0], [0.55, 0.5, -1.82]);
  await clickPull(page, 'wde_139'); await sleep(1500);
  await shot(page, '12b_drawer_dresser_bottom_open_day', [0.55, 1.53, -1.35], [0.55, 0.24, -1.82]);
  await clickPull(page, 'wde_139'); await sleep(1400);
  for (const id of ['wde_139', 'wde_149']) await clickPull(page, id);
  await sleep(1900);
  await shot(page, '13_drawer_dresser_open_day', [0.55, 1.53, -1.35], [0.55, 0.4, -1.82]);
  summaries.dresserDrawers = await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; return Object.fromEntries(['wde_185','wde_186'].map(id=>[id, +sp.trays.get(id).mechanism.value.toFixed(3)])); })()`);
  for (const id of ['wde_139', 'wde_149']) await clickPull(page, id); await sleep(1600);

  // Wardrobe: closed -> doors + bottom drawer open
  await shot(page, '14_wardrobe_closed_day', [-0.85, 1.45, 0.2], [-0.85, 1.05, 2.05]);
  await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; for (const m of sp.wardrobeMechanisms) m.target = m.kind === 'hinge' ? (m.id.includes('right') ? Math.PI*95/180 : -Math.PI*95/180) : .52; })()`);
  await sleep(2200);
  await shot(page, '15_wardrobe_open_day', [-0.85, 1.45, 0.2], [-0.85, 1.05, 2.05]);
  await shot(page, '15b_wardrobe_open_shelf_day', [-0.85, 1.5, 1.0], [-1.1, 1.3, 2.2]);
  summaries.wardrobe = await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; return sp.wardrobeMechanisms.map(m=>({ id:m.id, kind:m.kind, value:+m.mech.value.toFixed(3) })); })()`);
  await page.evaluate(`(()=>{ const b=${B}; for (const m of b.scenePhysics.wardrobeMechanisms) m.target = 0; })()`);
  await sleep(1200);

  // Nightstand accessories, desk, dresser laptop/prep, fan, mirror, frames
  await shot(page, '16_nightstand_phone_lamp_clock_day', [0.95, 1.42, 1.35], [0.25, 0.82, 2.3]);
  await shot(page, '17_desk_keyboard_monitor_mug_day', [-0.25, 1.4, -0.95], [-1.0, 1.0, -2.2]);
  await shot(page, '18_dresser_laptop_prep_day', [0.55, 1.35, -1.05], [0.55, 0.92, -2.2]);
  await shot(page, '19_fan_cord_day', [0.4, 1.53, 0.95], [0.3, 2.1, 0.1]);
  await shot(page, '20_mirror_reflection_day', [0.6, 1.5, -0.35], [2.23, 1.2, -0.35], 800);
  await shot(page, '21_frames_bed_shelf_day', [-0.35, 1.55, -0.25], [1.2, 1.3, 1.85]);
  await shot(page, '22_phone_on_nightstand_closeup_day', [0.42, 1.53, 1.78], [0.3, 0.72, 2.21]);

  // Breakables: mug and plate fragments
  await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; const events=[]; window.__ev=events; sp.events.on('break', e=>events.push(e.objectId)); const p=sp.props.get('wde_78'); p.body.wakeUp(); p.body.position.y += .55; p.body.velocity.set(0,-10,0); })()`);
  await sleep(1500);
  summaries.mugBreak = await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; let visible=0; for (let id=79; id<=105; id++) if (window.__wde.node('wde_'+id)?.visible) visible++; return { events:window.__ev, active:sp.props.get('wde_78').active, visibleFragments:visible }; })()`);
  await shot(page, '23_break_mug_fragments_day', [-0.35, 1.53, -1.15], [-0.45, 0.78, -2.25], 300);

  await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; const p=sp.props.get('wde_106'); p.body.wakeUp(); p.body.position.y += .45; p.body.velocity.set(0,-10,0); })()`);
  await sleep(1500);
  summaries.plateBreak = await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; let visible=0; for (let id=107; id<=127; id++) if (window.__wde.node('wde_'+id)?.visible) visible++; return { events:window.__ev, active:sp.props.get('wde_106').active, visibleFragments:visible }; })()`);
  await shot(page, '24_break_plate_fragments_day', [-1.55, 1.53, -1.05], [-1.55, 0.73, -2.0], 300);

  // Live interactions summary
  summaries.day = await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; const w=window.__wde; return {
    props: sp.props.size, trays: sp.trays.size,
    keyboardKeys: sp.props.get('wde_132')?.keyboard?.length ?? 0,
    laptop: sp.props.get('Notebook dobrável')?.active ?? false,
    frames: [1,2,3,4,5].map(i=>{ let ok=false; w.node('picture-'+i)?.traverse(o=>{ if(o.userData?.frame) ok=true; }); return ok; }),
    curtains: ['wde_34','wde_35'].map(id=>{ let n=0; w.node(id)?.traverse(o=>{ if(o.isMesh) n++; }); return n; }),
    phone: !!w.node('wde_51'), clock: !!w.node('bedside-clock'),
    phoneMeshNames: (()=>{ const out=[]; w.node('wde_51')?.traverse(o=>{ if(o.isMesh && o.name) out.push(o.name); }); return out; })()
  }; })()`);
});

// --- Phone held in the avatar's right hand (frozen pose for the evidence shot)
await withPage(9672, async page => {
  summaries.phoneHeld = await page.evaluate(`(()=>{
    const THREE=window.AFRAME.THREE; const b=${B}; const w=window.__wde;
    b.tick = () => {};
    const avatar=b.avatar; avatar.object.visible=true;
    for (const ch of avatar.object.children) if (ch !== avatar.handRig) ch.visible=false;
    const p=new THREE.Vector3(0.45,1.44,0.74); const t=new THREE.Vector3(0.05,1.33,0.5);
    const e=document.getElementById('camera'); const o=e.object3D; const l=e.components['look-controls'];
    const d=t.clone().sub(p).normalize(); const yaw=Math.atan2(-d.x,-d.z), pitch=Math.asin(Math.max(-1,Math.min(1,d.y)));
    o.position.copy(p); o.rotation.set(pitch,yaw,0,'YXZ'); if(l){ l.yawObject.rotation.y=yaw; l.pitchObject.rotation.x=pitch; } o.updateMatrixWorld(true);
    const cam=w.scene.camera; cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const phonePos=new THREE.Vector3(0.04,1.33,0.52);
    const phoneQuat=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(phonePos, p, new THREE.Vector3(0,1,0)));
    const prop=b.scenePhysics.props.get('wde_51');
    prop.body.position.set(phonePos.x,phonePos.y,phonePos.z); prop.body.quaternion.set(phoneQuat.x,phoneQuat.y,phoneQuat.z,phoneQuat.w);
    const par=prop.object.parent; const lp=par.worldToLocal(phonePos.clone()); const pq=par.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(phoneQuat);
    prop.object.matrixAutoUpdate=true; prop.object.position.copy(lp); prop.object.quaternion.copy(pq); prop.object.updateMatrix();
    prop.object.updateMatrixWorld(true);
    prop.object.traverse(m=>{ if(m.isMesh){ m.visible=true; m.layers.set(0); if(m.material) m.material.visible=true; } });
    const s=Math.sin(.12), c=Math.cos(.12);
    const holdPos=new THREE.Vector3(-.068,-.030,.057);
    const holdQuat=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-s,c,0), new THREE.Vector3(0,0,-1), new THREE.Vector3(-c,-s,0)));
    const wrist=holdPos.clone().applyQuaternion(phoneQuat).add(phonePos);
    const orientation=phoneQuat.clone().multiply(holdQuat);
    avatar.poseHands({ right: { position: wrist, orientation, preset: 'phone', heldBody: prop.body } }, true);
    return { phoneId: prop.def.id, heldVisible: prop.object.visible, wrist: wrist.toArray().map(x=>+x.toFixed(2)) };
  })()`);
  await sleep(700);
  writeFileSync(`${outDir}/25_phone_held_in_hand_day.png`, await page.screenshot());
  console.log('shot 25_phone_held_in_hand_day');
});

// --- Three new-model props held in the avatar's right hand ---
// Each capture gets a fresh page so previously moved props never overlap.
summaries.heldProps = [];
const heldTargets = [
  { port: 9673, id: 'wde_78', file: '26_caneca_held_in_hand_day', zone: 'side-0',
    euler: [0, 37, 0], at: [0.30, 1.33, 0.57], cam: [0.52, 1.41, 0.78] },
  { port: 9674, id: 'shelf-book-2', file: '27_livro_held_in_hand_day', zone: 'edge-0',
    euler: [0, -40, 8], at: [0.29, 1.34, 0.56], cam: [0.64, 1.46, 0.94], fittedPinch: true },
  { port: 9675, id: 'Vasinho_Cacto', file: '28_vasinho_cacto_held_in_hand_day', zone: 'side-0',
    euler: [0, 37, 0], at: [0.30, 1.29, 0.56], cam: [0.52, 1.41, 0.78] }
];
for (const target of heldTargets) {
  await withPage(target.port, async page => {
    const result = await page.evaluate(`(() => {
      const THREE = window.AFRAME.THREE; const b = ${B}; const w = window.__wde;
      b.tick = () => {};
      const avatar = b.avatar; avatar.object.visible = true;
      for (const ch of avatar.object.children) if (ch !== avatar.handRig) ch.visible = false;
      const prop = b.scenePhysics.props.get('${target.id}');
      if (!prop) return { error: 'missing prop' };
      const zone = prop.def.gripZones?.find(z => z.zone_id === '${target.zone}') ?? prop.def.gripZones?.[0];
      if (!zone) return { error: 'missing zone' };
      const bodyQ = new THREE.Quaternion().copy(prop.body.quaternion);
      const bodyPos = new THREE.Vector3().copy(prop.body.position);
      const normalLocal = new THREE.Vector3(...zone.local_normal).normalize();
      const tangentLocal = new THREE.Vector3(...zone.local_tangent).projectOnPlane(normalLocal).normalize();
      const contact = new THREE.Vector3(...zone.local_position_m).applyQuaternion(bodyQ).add(bodyPos);
      const normal = normalLocal.clone().applyQuaternion(bodyQ).normalize();
      const from = contact.clone().addScaledVector(normal, .05);
      let backward = tangentLocal.clone();
      if (zone.finger_pose === 'handle_hook') backward.crossVectors(normalLocal, tangentLocal).normalize();
      const outward = normalLocal.clone();
      backward.projectOnPlane(outward).normalize();
      const palm = outward.clone().multiplyScalar(-1);
      let thumb = palm.clone().cross(backward);
      if (zone.thumb_up && thumb.y < 0) { thumb.negate(); backward.negate(); }
      const basis = bodyQ.clone().multiply(new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(thumb, palm, backward)));
      if (!b.scenePhysics.grab('right', contact, basis, prop, { contact, from })) return { error: 'grab failed' };
      const hold = b.scenePhysics.hand.get('right');
      const camP = new THREE.Vector3(...${JSON.stringify(target.cam)});
      const camT = new THREE.Vector3(...${JSON.stringify(target.at)});
      const e = document.getElementById('camera'); const o = e.object3D; const l = e.components['look-controls'];
      const d = camT.clone().sub(camP).normalize();
      const yaw = Math.atan2(-d.x, -d.z), pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
      o.position.copy(camP); o.rotation.set(pitch, yaw, 0, 'YXZ');
      if (l) { l.yawObject.rotation.y = yaw; l.pitchObject.rotation.x = pitch; }
      o.updateMatrixWorld(true);
      const cam = w.scene.camera; cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      const displayPos = new THREE.Vector3(...${JSON.stringify(target.at)});
      const displayQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(
        ${target.euler[0]} * Math.PI / 180, ${target.euler[1]} * Math.PI / 180, ${target.euler[2]} * Math.PI / 180, 'XYZ'));
      prop.body.position.set(displayPos.x, displayPos.y, displayPos.z);
      prop.body.quaternion.set(displayQuat.x, displayQuat.y, displayQuat.z, displayQuat.w);
      prop.body.velocity.setZero(); prop.body.angularVelocity.setZero(); prop.body.aabbNeedsUpdate = true;
      const parent = prop.object.parent;
      const localPos = parent.worldToLocal(displayPos.clone());
      const localQuat = parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(displayQuat);
      prop.object.matrixAutoUpdate = true;
      prop.object.position.copy(localPos); prop.object.quaternion.copy(localQuat);
      prop.object.updateMatrix(); prop.object.updateMatrixWorld(true);
      prop.object.traverse(mesh => { if (mesh.isMesh) { mesh.visible = true; mesh.layers.set(0); if (mesh.material) mesh.material.visible = true; } });
      b.propBatches?.syncObjects?.(new Set([prop.object]));
      let posed;
      if (${Boolean(target.fittedPinch)}) {
        // The book's gameplay edge zones use the generic flat-edge profile
        // (straight fingers, rim/support). For this evidence still use the
        // actual grab above, then pose the real hand with the runtime contact
        // fit solver as a top-edge pinch so the held pose is readable.
        const half = prop.def.shapes[0].size.map(v => v / 2);
        const centerLocal = new THREE.Vector3(...prop.def.shapes[0].position);
        const edgeLocal = new THREE.Vector3(centerLocal.x, centerLocal.y + half[1], centerLocal.z);
        const outwardLocal = new THREE.Vector3(0, 1, 0);
        const backwardLocal = new THREE.Vector3(1, 0, 0);
        const palmLocal = outwardLocal.clone().multiplyScalar(-1);
        const thumbLocal = palmLocal.clone().cross(backwardLocal);
        const localBasis = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(thumbLocal, palmLocal, backwardLocal));
        const orientation = displayQuat.clone().multiply(localBasis);
        const anchorWorld = edgeLocal.clone().applyQuaternion(displayQuat).add(displayPos);
        const position = anchorWorld.clone()
          .addScaledVector(backwardLocal.clone().applyQuaternion(displayQuat), .075)
          .addScaledVector(outwardLocal.clone().applyQuaternion(displayQuat), .055);
        posed = { heldBody: prop.body, preset: 'pinch', position, orientation,
          contactGrip: { center: centerLocal, axis: new THREE.Vector3(0, 0, 1),
            thumbDirection: new THREE.Vector3(half[0], half[1] - .014, 0).normalize(),
            thumbSearch: true, thumbRadius: .008, fingerRadius: .007, fit: true, seedCurl: .30, pinchLike: true } };
      } else {
        const wrist = hold.grip.position.clone().applyQuaternion(displayQuat).add(displayPos);
        const orientation = displayQuat.clone().multiply(hold.grip.orientation);
        posed = b.scenePhysics.handOnObject('right', { position: wrist, orientation, squeeze: 1 });
      }
      if (posed?.heldBody && posed.tracked && posed.preset) posed.tracked = null;
      avatar.poseHands({ right: posed }, true);
      avatar.object.updateMatrixWorld(true);
      const world = prop.object.getWorldPosition(new THREE.Vector3());
      const ndc = world.clone().project(cam);
      return { id: '${target.id}', zone: hold.grip.zone, profile: hold.grip.profile, hand: 'right',
        ${target.fittedPinch ? "inputPose: 'fitted top-edge pinch (evidence pose; actual grab zone edge-0)'," : ''}
        world: world.toArray().map(v => +v.toFixed(3)), ndc: ndc.toArray().map(v => +v.toFixed(2)),
        wrist: posed.position.toArray().map(v => +v.toFixed(3)) };
    })()`);
    summaries.heldProps.push(result);
    await sleep(450);
    writeFileSync(`${outDir}/${target.file}.png`, await page.screenshot());
    console.log('shot', target.file, JSON.stringify(result));
  });
}

// --- Night / prep save: hub lighting, lamp/lava switches, door + corridor ---
await withPage(9671, async page => {
  await page.evaluate(`(()=>{ localStorage.setItem('worst-date-ever-vr-bedroom-v1', JSON.stringify({schemaVersion:1,phase:'prep',avatarGender:'male',preference:'all',profileIndex:0,matchId:'rafa',substance:null,candy:null,prep:0,appearance:0,windowTime:2})); })()`);
  await page.send('Page.reload');
  await sleep(1000);
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 120000, 'bedroom-night');
  await sleep(2600);
  await page.evaluate(`(()=>{ window.__wde.menu.close(); })()`);
  await page.evaluate(HIDE_UI);

  await shot(page, '30_night_spawn');
  await shot(page, '31_night_room_desk_window', [0.1, 1.55, 0.9], [-0.6, 1.15, -2.1]);
  await shot(page, '32_night_room_bed_mirror', [-0.5, 1.55, -1.0], [1.5, 1.0, 1.25]);
  await shot(page, '33_night_room_south_wardrobe', [0.2, 1.55, -0.8], [0.1, 1.0, 2.25]);
  await shot(page, '34_night_window_city', [-1.0, 1.55, -1.0], [-1.0, 1.5, -2.55]);

  // Desktop reflector + Quest/XR stereo cubemap path and its frame cost
  await shot(page, '41_night_mirror_desktop', [0.6, 1.53, -0.35], [2.23, 1.2, -0.35], 500);
  await page.evaluate(`(()=>{ const b=${B}; b.scenery.setImmersive(true); })()`);
  await sleep(500);
  writeFileSync(`${outDir}/41_night_mirror_vr_cubemap.png`, await page.screenshot());
  console.log('shot 41_night_mirror_vr_cubemap');
  summaries.vrMirror = await page.evaluate(`(()=>{ const b=${B}; const w=window.__wde; const mir=w.node('wde_32'); const stereo=mir.children.find(c=>c.material?.name==='Mirror cube reflection'); const r=document.querySelector('a-scene').renderer; r.info.autoReset=false; const sceneEl=document.querySelector('a-scene'); let maxCalls=0, maxTris=0; for(let i=0;i<8;i++){ r.info.reset(); sceneEl.render(performance.now()+i*16, performance.now()+i*16); maxCalls=Math.max(maxCalls,r.info.render.calls); maxTris=Math.max(maxTris,r.info.render.triangles); } b.scenery.setImmersive(false); return { material: stereo?.material?.type, envMap: !!stereo?.material?.envMap, maxCalls, maxTris }; })()`);

  // Bedside lamp switch via real pointer click
  await page.evaluate(`(()=>{ const THREE=window.AFRAME.THREE; const e=document.getElementById('camera'); const o=e.object3D; const l=e.components['look-controls']; const p=new THREE.Vector3(0.17,1.2,1.55), t=new THREE.Vector3(0.17,0.72,2.35); const d=t.clone().sub(p).normalize(); const yaw=Math.atan2(-d.x,-d.z), pitch=Math.asin(Math.max(-1,Math.min(1,d.y))); o.position.copy(p); o.rotation.set(pitch,yaw,0,'YXZ'); if(l){ l.yawObject.rotation.y=yaw; l.pitchObject.rotation.x=pitch; } o.updateMatrixWorld(true); })()`);
  await sleep(300);
  await clickWorld(page, `const lamp=window.__wde.node('Abajur'); let sw=null; lamp.traverse(o=>{ if(o.userData?.lampSwitch) sw=o; }); return sw.getWorldPosition(new THREE.Vector3());`);
  summaries.bedsideLamp = await page.evaluate(`(()=>{ const lamp=window.__wde.node('Abajur'); let light=null; lamp.traverse(o=>{ if(o.isLight) light=o; }); return { on: light.visible }; })()`);
  await shot(page, '35_night_lamp_on_phone_clock', [0.95, 1.42, 1.35], [0.25, 0.82, 2.3], 450);

  // Lava lamp switch via real pointer click (camera pinned for the close-up)
  await page.evaluate(`(()=>{ const b=${B}; window.__btick = b.tick; b.tick = () => {}; const THREE=window.AFRAME.THREE; const e=document.getElementById('camera'); const o=e.object3D; const l=e.components['look-controls']; const p=new THREE.Vector3(-1.28,1.53,-1.55), t=new THREE.Vector3(-1.28,1.04,-2.34); const d=t.clone().sub(p).normalize(); const yaw=Math.atan2(-d.x,-d.z), pitch=Math.asin(Math.max(-1,Math.min(1,d.y))); o.position.copy(p); o.rotation.set(pitch,yaw,0,'YXZ'); if(l){ l.yawObject.rotation.y=yaw; l.pitchObject.rotation.x=pitch; } o.updateMatrixWorld(true); })()`);
  await sleep(120);
  await clickWorld(page, `const l=window.__wde.node('Luminária de lava'); let btn=null; l.traverse(o=>{ if(o.userData?.roomAction) btn=o; }); return btn.getWorldPosition(new THREE.Vector3());`);
  summaries.lavaLamp = await page.evaluate(`(()=>{ const l=window.__wde.node('Luminária de lava'); let light=null, em=0; l.traverse(o=>{ if(o.isLight) light=o; if(o.material?.emissive && o.material.emissiveIntensity>0) em++; }); return { on: light.visible, emissiveMeshes: em }; })()`);
  await sleep(250);
  writeFileSync(`${outDir}/36_night_lava_lamp_on.png`, await page.screenshot());
  console.log('shot 36_night_lava_lamp_on');
  await page.evaluate(`(()=>{ const b=${B}; if (window.__btick) b.tick = window.__btick; })()`);

  // Entrance door: latch + click opens, then corridor views
  await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; sp.doorMechanism.unlatch(); sp.click(sp.props.get('wde_36')); })()`);
  await sleep(2400);
  summaries.door = await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; return { fraction:+sp.doorOpenFraction().toFixed(3), latched:sp.doorMechanism.latched }; })()`);
  await shot(page, '37_night_door_open_from_room', [1.6, 1.55, -0.65], [1.6, 1.2, -4.8]);
  await shot(page, '38_night_corridor_hall', [1.85, 1.55, -4.2], [9.2, 1.3, -4.2]);
  await shot(page, '39_night_candy_machine', [10.35, 1.55, -4.2], [11.45, 1.35, -4.2]);
  await shot(page, '40_night_door_inside_vestibule', [1.6, 1.55, -3.0], [2.9, 1.35, -4.35]);

  summaries.corridor = await page.evaluate(`(()=>{ const b=${B}; const sp=b.scenePhysics; const w=window.__wde; const THREE=window.AFRAME.THREE; let corr=null; w.scene.object3D.traverse(o=>{ if(o.name==='Corredor') corr=o; });
    const doors=[]; corr?.children.forEach(ch=>{ if(ch.name==='Porta de cela'||ch.name==='Porta do corredor') doors.push(ch.getWorldPosition(new THREE.Vector3()).toArray().map(x=>+x.toFixed(2))); });
    const candies=[...sp.props].filter(([id])=>id.startsWith('candy-')).map(([id,p])=>({id,pos:p.body.position.toArray().map(x=>+x.toFixed(2)),active:p.active}));
    return { corridorVisible: corr?.visible, lockedDoors: doors, candies, props: sp.props.size };
  })()`);
});

writeFileSync(`${outDir}/evidence.json`, JSON.stringify(summaries, null, 2) + '\n');
console.log('SUMMARY', JSON.stringify(summaries, null, 1));
server.close();
process.exit(0);
