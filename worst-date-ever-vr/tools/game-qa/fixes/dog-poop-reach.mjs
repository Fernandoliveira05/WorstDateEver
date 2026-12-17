#!/usr/bin/env node
// Regression probe for the park dog-poop reach / visibility fix.
//
// Phase 1 (emulated Quest via IWER, ?xremu=1&perf&venue=picnic):
//   - enters the immersive session, measures the VR seated head position;
//   - drives the venue's own dogEventQA sequence and captures the stereo
//     player's-eye mirror every 0.5 s from the seated head facing forward
//     (pitched down to the blanket, yaw not turned);
//   - asserts reach <= 0.6 m from the VR head, poop not behind the head
//     plane, and the dog's squat point inside the forward ±60° cone;
//   - composes docs/fixes/dog-poop-reach/after-vr-sequence.png.
//
// Phase 2 (desktop build):
//   - checks the dog's path/squat body never clips the props or the date;
//   - checks the poop rests on the sheet/grass surface, clear of props/date;
//   - verifies the press + grabNear hand paths can pick it up from the seat;
//   - saves after-player-eye.png and after-topdown.png (forward view cone).
//
//   npm run build && node tools/game-qa/fixes/dog-poop-reach.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { freePort } from '../lib/harness.mjs';
import { launchChromium as launchXr, openPage as openXrPage, serveDist as serveXr, sleep } from '../../perf/cdp-session.mjs';
import { launchChromium, openPage, openDate, serveDist } from '../bird-heist/browser.mjs';

const dist = resolve(process.env.WDE_FIX_DIST || new URL('../../../dist', import.meta.url).pathname);
const out = resolve(process.env.WDE_FIX_OUT || new URL('../../../docs/fixes/dog-poop-reach/', import.meta.url).pathname);
const MAX_REACH = 0.6;
const CONE_DEG = 60;
const HEAD_PITCH_DEG = 35;
const SEQUENCE_TIMES = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];
const ignore = ['favicon\\.ico', '\\[vite\\]', 'AudioContext was not allowed to start', 'WebXR',
  'THREE.WebGLRenderer: .*extension', 'pcfsoft', 'xremu'];

await mkdir(out, { recursive: true });

// ---------------------------------------------------------------------------
// Phase 1: emulated VR session (stereo player's-eye mirror + sequence sheet).
// ---------------------------------------------------------------------------
async function runVrPhase() {
  const server = await serveXr(dist, 0);
  const browser = await launchXr(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
  let page;
  try {
    page = await openXrPage(browser.cdpPort, 'about:blank', { onLog: text => {
      if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log('[vr page]', text.slice(0, 700));
    } });
    const gesture = expression => page.send('Runtime.evaluate', {
      expression, userGesture: true, awaitPromise: true, returnByValue: true
    });
    await page.send('Page.navigate', { url: server.url + '?xremu=1&perf&venue=picnic' });
    await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
    await page.waitFor('Boolean(__wde.date.active())', 240000, 'date active');
    await gesture(`document.getElementById('enter-vr')?.click(); true`);
    await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
    await sleep(1500);
    await page.evaluate('__wde.menu?.close?.(); true');
    await page.waitFor(`__wde.date.getView()?.session?.phase === 'dialogue'`, 45000, 'seated dialogue');

    // Hide the 3D HUD only during each render so the evidence frames read cleanly
    // without disturbing the live game state.
    await page.evaluate(`(() => {
      const renderer = __wde.scene.renderer;
      if (window.__hudWrap) return true;
      const original = renderer.render.bind(renderer);
      renderer.render = (scene, camera) => {
        const hidden = [];
        const hide = node => { if (node && node.visible && !node.isCamera) { hidden.push(node); node.visible = false; } };
        __wde.scene.object3D.traverseVisible(node => {
          const cameraCaption = node.parent === __wde.scene.camera.parent && node.material?.depthTest === false;
          const flatUi = node.isMesh && node.material?.depthTest === false;
          if (node.name !== 'Menu 3D' && node.renderOrder < 10000 && !cameraCaption && !flatUi) return;
          hide(node);
        });
        const camRoot = __wde.camera.object3D;
        if (camRoot) for (const child of [...camRoot.children]) hide(child);
        try { return original(scene, camera); }
        finally { for (const node of hidden) node.visible = true; }
      };
      window.__hudWrap = true;
      return true;
    })()`);

    // Pitch the head down to the blanket (yaw stays 0, facing forward -z).
    const pitch = HEAD_PITCH_DEG * Math.PI / 180;
    await page.evaluate(`(() => {
      const qx = Math.sin(-${pitch / 2}), qw = Math.cos(${pitch / 2});
      __xrDevice.quaternion.set(qx, 0, 0, qw);
      return true;
    })()`);
    await sleep(400);
    const head = JSON.parse(await page.evaluate(`(() => {
      const T = AFRAME.THREE;
      const pos = __wde.camera.object3D.getWorldPosition(new T.Vector3());
      const dir = new T.Vector3(0, 0, -1).applyQuaternion(
        __wde.scene.camera.getWorldQuaternion(new T.Quaternion()));
      return JSON.stringify({ pos: pos.toArray().map(v => +v.toFixed(4)),
        dir: dir.toArray().map(v => +v.toFixed(4)) });
    })()`));
    if (head.dir[1] > -0.1) throw new Error('VR head did not pitch down: ' + JSON.stringify(head));

    await page.evaluate(`(() => {
      window.__seq = { start: performance.now(), age: 0, frames: 0, stop: false };
      const loop = () => {
        if (window.__seq.stop) return;
        const age = (performance.now() - window.__seq.start) / 1000;
        window.__seq.age = age;
        window.__seq.frames++;
        const active = __wde.date.active();
        active?.dogEventQA?.().force(age);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      return true;
    })()`);

    const shots = [];
    for (const target of SEQUENCE_TIMES) {
      let age = 0;
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        age = await page.evaluate('window.__seq.age');
        if (age >= target) break;
        await sleep(20);
      }
      await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
      age = await page.evaluate('window.__seq.age');
      const data = await page.screenshot();
      shots.push({ target, age: +age.toFixed(2), data });
    }
    await page.evaluate('window.__seq.stop = true; true');
    await sleep(120);

    const end = JSON.parse(await page.evaluate(`(() => {
      const T = AFRAME.THREE;
      const active = __wde.date.active();
      const dogQA = active.dogEventQA();
      const dog = dogQA.dog();
      const poop = dogQA.poop();
      const p = poop.body.position;
      const head = __wde.camera.object3D.getWorldPosition(new T.Vector3());
      const blanket = active.group.getObjectByName('picnic_blanket');
      const blanketBox = new T.Box3().setFromObject(blanket);
      const sx = dog.actor.position.x, sz = dog.actor.position.z;
      const forward = head.z - sz;
      const dogAngle = Math.atan2(sx - head.x, forward) * 180 / Math.PI;
      const dx = p.x - head.x, dz = p.z - head.z;
      const horizontal = Math.hypot(dx, dz);
      const poopYaw = Math.atan2(p.x - head.x, head.z - p.z) * 180 / Math.PI;
      // Grab through the real hand/press path from the VR seat.
      const center = new T.Vector3(p.x, p.y, p.z);
      const rotation = new T.Quaternion();
      const toPoop = new T.Vector3(dx, 0, dz).normalize();
      const wrist = new T.Vector3(p.x, 0.18, p.z).addScaledVector(toPoop, 0.05);
      const ray = new T.Raycaster(wrist.clone(), center.clone().sub(wrist).normalize());
      const pressed = active.press('right', ray, rotation, center.clone(), true, wrist);
      const holdingAfterPress = active.holding('right');
      if (holdingAfterPress) active.release('right', false);
      const grabbed = active.grabNear('right', center.clone(), rotation,
        new T.Vector3(head.x, 0.88, head.z), wrist, 0.10);
      const holdingAfterGrab = active.holding('right');
      if (holdingAfterGrab) active.release('right', false);
      return JSON.stringify({
        head: head.toArray().map(v => +v.toFixed(4)),
        direction: new T.Vector3(0, 0, -1).applyQuaternion(
          __wde.scene.camera.getWorldQuaternion(new T.Quaternion())).toArray().map(v => +v.toFixed(3)),
        dog: { pos: [sx, sz].map(v => +v.toFixed(4)), yaw: +dog.actor.rotation.y.toFixed(3),
          clip: dog.state.clip, mode: dog.mode, angleFromHeadDeg: +dogAngle.toFixed(2) },
        poop: { pos: p.toArray().map(v => +v.toFixed(4)), visible: poop.mesh.visible,
          horizontalFromHead: +horizontal.toFixed(4), dx: +dx.toFixed(4), dz: +dz.toFixed(4),
          angleFromHeadDeg: +poopYaw.toFixed(2),
          behindHeadPlane: p.z > head.z + 0.05 },
        blanket: { min: blanketBox.min.toArray().map(v => +v.toFixed(3)),
          max: blanketBox.max.toArray().map(v => +v.toFixed(3)) },
        grab: { pressed, holdingAfterPress, grabbed, holdingAfterGrab },
        facePitchDeg: ${HEAD_PITCH_DEG}
      });
    })()`));

    // Side view: turn the VR head about 60° to the right toward the poop and
    // pitch down so the poop, dog and player's side fill the stereo mirror.
    await page.evaluate(`(() => {
      const T = AFRAME.THREE;
      const q = new T.Quaternion().setFromEuler(new T.Euler(-42 * Math.PI / 180, -60 * Math.PI / 180, 0, 'YXZ'));
      __xrDevice.quaternion.set(q.x, q.y, q.z, q.w);
      return true;
    })()`);
    await sleep(500);
    const sideData = await page.screenshot();
    const sidePath = join(out, 'after-vr-side.png');
    await writeFile(sidePath, sideData);

    // Contact sheet: 3 x 3 stereo frames, every 0.5 s.
    const tileW = 640, cols = 3, rows = 3, gap = 6;
    const tileH = Math.round(shots[0].data.dimensions?.height ?? 633 * tileW / 1280);
    const resized = [];
    for (const shot of shots) {
      const meta = await sharp(shot.data).metadata();
      const h = Math.round(tileW * meta.height / meta.width);
      resized.push({ ...shot, height: h, buffer: await sharp(shot.data).resize(tileW, h).png().toBuffer() });
    }
    const tileHfinal = resized[0].height;
    const sheetW = cols * tileW + (cols - 1) * gap;
    const sheetH = rows * tileHfinal + (rows - 1) * gap;
    const composite = [];
    resized.forEach((shot, index) => {
      composite.push({ input: shot.buffer, left: (index % cols) * (tileW + gap), top: Math.floor(index / cols) * (tileHfinal + gap) });
    });
    const labels = resized.map((shot, index) => {
      const x = (index % cols) * (tileW + gap) + 12;
      const y = Math.floor(index / cols) * (tileHfinal + gap) + 26;
      const text = `t = ${shot.age.toFixed(1)} s`;
      return `<rect x="${x - 6}" y="${y - 22}" width="118" height="30" rx="5" fill="rgba(12,8,14,0.72)"/>` +
        `<text x="${x}" y="${y}" font-family="sans-serif" font-size="20" font-weight="700" fill="#ffffff">${text}</text>`;
    }).join('');
    const svg = `<svg width="${sheetW}" height="${sheetH}" xmlns="http://www.w3.org/2000/svg">${labels}</svg>`;
    composite.push({ input: Buffer.from(svg), left: 0, top: 0 });
    const sequencePath = join(out, 'after-vr-sequence.png');
    await sharp({ create: { width: sheetW, height: sheetH, channels: 3, background: '#141016' } })
      .composite(composite).png().toFile(sequencePath);
    return { head, end, sequencePath, sidePath, shots: shots.map(shot => ({ target: shot.target, age: shot.age })) };
  } finally {
    try { await page?.close(); } catch {}
    browser.close();
    server.close();
    await sleep(100);
  }
}

// ---------------------------------------------------------------------------
// Phase 2: desktop deterministic path/grab checks + eye/top-down screenshots.
// ---------------------------------------------------------------------------
async function runDesktopPhase(vrHead) {
  const server = await serveDist(dist);
  const browser = await launchChromium();
  let page;
  try {
    page = await openPage(browser.cdp, server.url + '?perf&venue=picnic', { ignore });
    await openDate(page);
    const result = await page.evaluate(`(async () => {
      const { date, scene } = window.__wde;
      const THREE = AFRAME.THREE;
      for (let i = 0; i < 540; i++) date.tick(1 / 30);
      scene.pause();
      scene.renderer.setAnimationLoop(null);
      const active = date.active();
      const qa = active.reactionQA();
      const dogQA = active.dogEventQA();
      const physics = active.npcPhysics;
      scene.object3D.updateMatrixWorld(true);
      const eye = window.__wde.camera.object3D.getWorldPosition(new THREE.Vector3());
      const blanket = active.group.getObjectByName('picnic_blanket');
      const blanketBox = new THREE.Box3().setFromObject(blanket);
      const bcx = (blanketBox.min.x + blanketBox.max.x) / 2;
      const bcz = (blanketBox.min.z + blanketBox.max.z) / 2;
      const bhx = (blanketBox.max.x - blanketBox.min.x) / 2;
      const bhz = (blanketBox.max.z - blanketBox.min.z) / 2;
      const dateBox = new THREE.Box3().setFromObject(qa.date.actor);
      const dater = {
        cx: (dateBox.min.x + dateBox.max.x) / 2, cz: (dateBox.min.z + dateBox.max.z) / 2,
        hx: (dateBox.max.x - dateBox.min.x) / 2, hz: (dateBox.max.z - dateBox.min.z) / 2
      };
      const DOG_HL = 0.44, DOG_HW = 0.245;
      function obbGap(x, z, yaw, box) {
        const fwd = [Math.sin(yaw), Math.cos(yaw)];
        const right = [Math.cos(yaw), -Math.sin(yaw)];
        const axes = [[1, 0], [0, 1], fwd, right];
        let best = -Infinity;
        for (const [ax, az] of axes) {
          const dc = Math.abs((box.cx - x) * ax + (box.cz - z) * az);
          const dogR = DOG_HL * Math.abs(fwd[0] * ax + fwd[1] * az) +
            DOG_HW * Math.abs(right[0] * ax + right[1] * az);
          const boxR = box.hx * Math.abs(ax) + box.hz * Math.abs(az);
          best = Math.max(best, dc - (dogR + boxR));
        }
        return best;
      }
      const props = [...new Set(physics.world.bodies.map(b => b.userData?.prop)
        .filter(prop => prop?.body && prop.id && prop.id !== 'poop'))];
      const propBoxes = [];
      for (const prop of props) {
        if (prop.cloth) continue;
        const pb = new THREE.Box3().setFromObject(prop.mesh);
        if (!Number.isFinite(pb.min.x)) continue;
        propBoxes.push({ id: prop.id, cx: (pb.min.x + pb.max.x) / 2, cz: (pb.min.z + pb.max.z) / 2,
          hx: (pb.max.x - pb.min.x) / 2, hz: (pb.max.z - pb.min.z) / 2 });
      }
      let minPropGap = Infinity, minPropId = null, minDateGap = Infinity;
      let propOverlapFrames = 0, dateOverlapFrames = 0;
      let squatAt = null, poopVisibleAt = null, pathFrames = 0;
      const trace = [];
      for (let age = 0; age <= 4.5; age += 1 / 60) {
        dogQA.force(age);
        date.tick(1 / 60);
        const dog = dogQA.dog();
        if (dog.mode !== 'walkWithOwner') {
          const p = dog.actor.position;
          const dgap = obbGap(p.x, p.z, dog.actor.rotation.y, dater);
          if (dgap < minDateGap) minDateGap = dgap;
          if (dgap <= 0) dateOverlapFrames++;
          let frameOverlap = false;
          for (const box of propBoxes) {
            const gap = obbGap(p.x, p.z, dog.actor.rotation.y, box);
            if (gap < minPropGap) { minPropGap = gap; minPropId = box.id; }
            if (gap <= 0) frameOverlap = true;
          }
          if (frameOverlap) propOverlapFrames++;
          pathFrames++;
          if (squatAt == null && dog.state.clip === 'Squat') squatAt = +age.toFixed(2);
          if (poopVisibleAt == null && dogQA.poop().mesh.visible) poopVisibleAt = +age.toFixed(2);
          trace.push({ age: +age.toFixed(2), x: +p.x.toFixed(3), z: +p.z.toFixed(3),
            yaw: +dog.actor.rotation.y.toFixed(2) });
        }
      }
      const dog = dogQA.dog();
      const poop = dogQA.poop();
      const p = poop.body.position;
      const dx = p.x - eye.x, dz = p.z - eye.z;
      const horizontal = Math.hypot(dx, dz);
      const onGrass = p.x > blanketBox.max.x || p.x < blanketBox.min.x ||
        p.z > blanketBox.max.z || p.z < blanketBox.min.z;
      const poopMargin = Math.max(blanketBox.min.x - p.x, p.x - blanketBox.max.x,
        blanketBox.min.z - p.z, p.z - blanketBox.max.z);
      const datePos = qa.date.actor.position;
      const dateSeparation = Math.hypot(p.x - datePos.x, p.z - datePos.z);
      const onSheet = p.x >= blanketBox.min.x && p.x <= blanketBox.max.x &&
        p.z >= blanketBox.min.z && p.z <= blanketBox.max.z;
      const downRay = new THREE.Raycaster(new THREE.Vector3(p.x, 2, p.z), new THREE.Vector3(0, -1, 0));
      const sheetHit = downRay.intersectObject(blanket, true)[0];
      const surfaceY = onSheet ? (sheetHit ? sheetHit.point.y : null) : 0;
      const poopBottom = p.y - poop.size[1] / 2;
      const restError = surfaceY == null ? null : +Math.abs(poopBottom - surfaceY).toFixed(4);
      let nearestProp = Infinity, nearestPropId = null;
      for (const prop of props) {
        const d = Math.hypot(prop.body.position.x - p.x, prop.body.position.z - p.z);
        if (d < nearestProp) { nearestProp = d; nearestPropId = prop.id; }
      }
      // Actual edge clearance from the poop footprint to every prop AABB.
      let poopPropClearance = Infinity, nearestClearanceId = null;
      const pr = poop.size[0] / 2;
      for (const box of propBoxes) {
        const dx = Math.max((box.cx - box.hx) - (p.x + pr), (p.x - pr) - (box.cx + box.hx));
        const dz = Math.max((box.cz - box.hz) - (p.z + pr), (p.z - pr) - (box.cz + box.hz));
        const gap = Math.max(dx, dz);
        if (gap < poopPropClearance) { poopPropClearance = gap; nearestClearanceId = box.id; }
      }
      // Hand grab from the seat.
      const center = new THREE.Vector3(p.x, p.y, p.z);
      const rotation = new THREE.Quaternion();
      const toPoop = new THREE.Vector3(dx, 0, dz).normalize();
      const shoulder = new THREE.Vector3(eye.x, 0.88, eye.z);
      const wrist = new THREE.Vector3(p.x, 0.18, p.z).addScaledVector(toPoop, 0.05);
      const ray = new THREE.Raycaster(wrist.clone(), center.clone().sub(wrist).normalize());
      const pressed = active.press('right', ray, rotation, center.clone(), true, wrist);
      const holdingAfterPress = active.holding('right');
      if (holdingAfterPress) active.release('right', false);
      date.tick(1 / 60);
      const grabbed = active.grabNear('right', center.clone(), rotation, shoulder, wrist, 0.10);
      const holdingAfterGrab = active.holding('right');
      if (holdingAfterGrab) active.release('right', false);
      date.tick(1 / 60);
      // Render desktop eye + top-down screenshots. The top-down image draws the
      // forward ±60° view cone and the VR-head-to-poop distance.
      const vr = ${JSON.stringify(vrHead)};
      const eyeCam = new THREE.PerspectiveCamera(62, 1280 / 720, 0.02, 80);
      eyeCam.position.copy(eye);
      const dogPos = dog.actor.position;
      eyeCam.lookAt((p.x + dogPos.x) / 2, 0.16, (p.z + dogPos.z) / 2);
      eyeCam.updateMatrixWorld(true);
      const topCam = new THREE.PerspectiveCamera(55, 1280 / 720, 0.02, 60);
      topCam.position.set(1.2, 5.4, -0.1);
      topCam.lookAt(1.2, 0, -0.1);
      topCam.updateMatrixWorld(true);
      function draw(camera, mode) {
        scene.object3D.updateMatrixWorld(true); camera.updateMatrixWorld(true);
        scene.renderer.render(scene.object3D, camera);
        const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720;
        const ctx = canvas.getContext('2d'); ctx.drawImage(scene.renderer.domElement, 0, 0, 1280, 720);
        const project = v => { const q = v.clone().project(camera); return [(q.x * 0.5 + 0.5) * 1280, (-q.y * 0.5 + 0.5) * 720]; };
        if (mode === 'top') {
          const hx = vr.x, hz = vr.z;
          const head = new THREE.Vector3(hx, 0.03, hz);
          const coneR = 1.55;
          const half = ${CONE_DEG} * Math.PI / 180;
          const left = new THREE.Vector3(hx - Math.sin(half) * coneR, 0.03, hz - Math.cos(half) * coneR);
          const right = new THREE.Vector3(hx + Math.sin(half) * coneR, 0.03, hz - Math.cos(half) * coneR);
          const [ax, ay] = project(head), [lx, ly] = project(left), [rx, ry] = project(right);
          ctx.fillStyle = 'rgba(80,220,255,0.16)'; ctx.strokeStyle = 'rgba(80,220,255,0.95)'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(lx, ly); ctx.lineTo(rx, ry); ctx.closePath(); ctx.fill(); ctx.stroke();
          const [bx, by] = project(new THREE.Vector3(p.x, 0.03, p.z));
          const [dxp, dyp] = project(new THREE.Vector3(dogPos.x, 0.03, dogPos.z));
          const vrDist = Math.hypot(p.x - hx, p.z - hz);
          ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,45,60,0.95)';
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(dxp, dyp); ctx.stroke();
          for (const [x, y, label, color] of [[ax, ay, 'seated head (VR)', '#fff'], [bx, by, 'poop', '#fff'], [dxp, dyp, 'dog squat', '#fff']]) {
            ctx.fillStyle = 'rgba(255,45,60,0.95)'; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
            ctx.font = 'bold 20px sans-serif'; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
            ctx.strokeText(label, x + 10, y - 8); ctx.fillStyle = color; ctx.fillText(label, x + 10, y - 8);
          }
          const text = vrDist.toFixed(2) + ' m from VR head · ±60° view cone';
          ctx.font = 'bold 25px sans-serif'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          ctx.strokeText(text, 28, 42); ctx.fillStyle = '#ffe14a'; ctx.fillText(text, 28, 42);
        }
        return canvas.toDataURL('image/png').split(',')[1];
      }
      const hidden = [];
      const hide = node => { if (node && node.visible && !node.isCamera) { hidden.push(node); node.visible = false; } };
      scene.object3D.traverseVisible(node => {
        const cameraCaption = node.parent === scene.camera.parent && node.material?.depthTest === false;
        const flatUi = node.isMesh && node.material?.depthTest === false;
        if (node.name !== 'Menu 3D' && node.renderOrder < 10000 && !cameraCaption && !flatUi) return;
        hide(node);
      });
      const camRoot = window.__wde.camera.object3D;
      if (camRoot) for (const child of [...camRoot.children]) hide(child);
      let shots;
      try { shots = { eye: draw(eyeCam, 'eye'), top: draw(topCam, 'top') }; }
      finally { for (const node of hidden) node.visible = true; }
      return {
        eye: eye.toArray().map(v => +v.toFixed(3)),
        poop: p.toArray().map(v => +v.toFixed(4)),
        horizontalFromDesktopHead: +horizontal.toFixed(4),
        dx: +dx.toFixed(4), dz: +dz.toFixed(4),
        onGrass, poopMargin: +poopMargin.toFixed(4), onSheet,
        poopBottom: +poopBottom.toFixed(4), surfaceY: surfaceY == null ? null : +surfaceY.toFixed(4),
        restError,
        blanketBox: { min: blanketBox.min.toArray().map(v => +v.toFixed(3)),
          max: blanketBox.max.toArray().map(v => +v.toFixed(3)) },
        dateBox: { min: dateBox.min.toArray().map(v => +v.toFixed(3)),
          max: dateBox.max.toArray().map(v => +v.toFixed(3)) },
        dateSeparation: +dateSeparation.toFixed(3),
        nearestProp: { id: nearestPropId, distance: +nearestProp.toFixed(3) },
        poopPropClearance: +poopPropClearance.toFixed(4),
        nearestClearanceId,
        dog: { pos: dog.actor.position.toArray().map(v => +v.toFixed(3)), yaw: +dog.actor.rotation.y.toFixed(3),
          clip: dog.state.clip, mode: dog.mode, squatAt, poopVisibleAt },
        dogPath: { minPropGap: +minPropGap.toFixed(4), minPropId, propOverlapFrames,
          minDateGap: +minDateGap.toFixed(4), dateOverlapFrames, frames: pathFrames },
        grab: { pressed, holdingAfterPress, grabbed, holdingAfterGrab },
        shots, trace
      };
    })()`);
    const afterEye = join(out, 'after-player-eye.png');
    const afterTop = join(out, 'after-topdown.png');
    await writeFile(afterEye, Buffer.from(result.shots.eye, 'base64'));
    await writeFile(afterTop, Buffer.from(result.shots.top, 'base64'));
    delete result.shots;
    return { result, afterEye, afterTop };
  } finally {
    try { await page?.close(); } catch {}
    await browser.close();
    await server.close();
    await sleep(100);
  }
}

const vr = await runVrPhase();
const desktop = await runDesktopPhase({ x: vr.head.pos[0], z: vr.head.pos[2] });
const d = desktop.result;
const vrCheck = vr.end;
const vrHeadZ = vrCheck.head[2];
const dogConeDeg = Math.abs(vrCheck.dog.angleFromHeadDeg);
const pathConeDeg = Math.max(...d.trace.map(sample =>
  Math.abs(Math.atan2(sample.x - vr.head.pos[0], vr.head.pos[2] - sample.z) * 180 / Math.PI)));

const checks = {
  vrReach: vrCheck.poop.horizontalFromHead <= MAX_REACH,
  desktopReach: d.horizontalFromDesktopHead <= MAX_REACH,
  poopNotBehindHeadPlane: !vrCheck.poop.behindHeadPlane,
  dogSquatInForwardCone: dogConeDeg <= CONE_DEG,
  dogWalkPathInForwardCone: pathConeDeg <= CONE_DEG,
  onSheetOrGrass: (d.onSheet || d.onGrass) && d.restError != null && d.restError <= 0.02,
  clearOfDate: d.dateSeparation > 0.7,
  clearOfProps: d.poopPropClearance > 0.01,
  dogPathClearOfProps: d.dogPath.propOverlapFrames === 0 && d.dogPath.minPropGap > 0,
  dogPathClearOfDate: d.dogPath.dateOverlapFrames === 0 && d.dogPath.minDateGap > 0,
  poopDropped: vrCheck.poop.visible && vrCheck.dog.clip === 'Squat' && d.dog.clip === 'Squat',
  grabPath: vrCheck.grab.pressed && vrCheck.grab.holdingAfterPress &&
    vrCheck.grab.grabbed && vrCheck.grab.holdingAfterGrab &&
    d.grab.pressed && d.grab.holdingAfterPress && d.grab.grabbed && d.grab.holdingAfterGrab,
  vrSequenceCaptured: vr.shots.length === SEQUENCE_TIMES.length
};
const pass = Object.values(checks).every(Boolean);
const report = {
  pass, checks, maxReach: MAX_REACH, coneDeg: CONE_DEG,
  vr: {
    head: vr.head, headZ: vrHeadZ, end: vrCheck, shots: vr.shots,
    sequencePath: vr.sequencePath, sidePath: vr.sidePath
  },
  desktop: {
    ...d,
    traceAngles: { maxAbsDeg: +pathConeDeg.toFixed(2) },
    screenshots: { eye: desktop.afterEye, top: desktop.afterTop }
  }
};
process.stdout.write(JSON.stringify(report, null, 2) + '\n', () => process.exit(pass ? 0 : 1));
