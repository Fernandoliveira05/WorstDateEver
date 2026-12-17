#!/usr/bin/env node
// Regression probe for the park dog-poop reach fix.
//
// Opens the picnic date in headless Chromium, drives the venue's own
// dogEventQA sequence, and asserts that the dropped poop lands on the grass
// within 0.6 m horizontally of the seated player's head. It also checks that
// the dog's body stays clear of the blanket footprint and verifies the grab
// through the same grab/press path a hand uses.
//
// Saves after-player-eye.png and after-topdown.png under
// docs/fixes/dog-poop-reach/ and prints a JSON result.
//
//   npm run build && node tools/game-qa/fixes/dog-poop-reach.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchChromium, openPage, openDate, serveDist, sleep } from '../bird-heist/browser.mjs';

const dist = resolve(process.env.WDE_FIX_DIST || new URL('../../../dist', import.meta.url).pathname);
const out = resolve(process.env.WDE_FIX_OUT || new URL('../../../docs/fixes/dog-poop-reach/', import.meta.url).pathname);
const MAX_REACH = 0.6;
const ignore = ['favicon\\.ico', '\\[vite\\]', 'AudioContext was not allowed to start', 'WebXR',
  'THREE.WebGLRenderer: .*extension'];

await mkdir(out, { recursive: true });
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
    // The dog's skinned body is ~0.88 x 0.49 m in its gait; treat it as an OBB
    // (half extents 0.44 x 0.245) and use SAT against the blanket footprint.
    const DOG_HL = 0.44, DOG_HW = 0.245;
    function dogBlanketGap(x, z, yaw) {
      const fwd = [Math.sin(yaw), Math.cos(yaw)];
      const right = [Math.cos(yaw), -Math.sin(yaw)];
      const axes = [[1, 0], [0, 1], fwd, right];
      let best = -Infinity;
      for (const [ax, az] of axes) {
        const dc = Math.abs((bcx - x) * ax + (bcz - z) * az);
        const dogR = DOG_HL * Math.abs(fwd[0] * ax + fwd[1] * az) +
          DOG_HW * Math.abs(right[0] * ax + right[1] * az);
        const blanketR = bhx * Math.abs(ax) + bhz * Math.abs(az);
        best = Math.max(best, dc - (dogR + blanketR));
      }
      return best;
    }
    let minDogBlanketGap = Infinity;
    let dogPathFrames = 0;
    let overlappedFrames = 0;
    let squatAt = null;
    let poopVisibleAt = null;
    const trace = [];
    for (let age = 0; age <= 4.5; age += 1 / 60) {
      dogQA.force(age);
      date.tick(1 / 60);
      const dog = dogQA.dog();
      if (dog.mode !== 'walkWithOwner') {
        const p = dog.actor.position;
        const gap = dogBlanketGap(p.x, p.z, dog.actor.rotation.y);
        if (gap < minDogBlanketGap) minDogBlanketGap = gap;
        if (gap <= 0) overlappedFrames++;
        dogPathFrames++;
        if (squatAt == null && dog.state.clip === 'Squat') squatAt = +age.toFixed(2);
        if (poopVisibleAt == null && dogQA.poop().mesh.visible) poopVisibleAt = +age.toFixed(2);
        trace.push([+age.toFixed(2), +p.x.toFixed(2), +p.z.toFixed(2), +gap.toFixed(3)]);
      }
    }
    const dog = dogQA.dog();
    const poop = dogQA.poop();
    const p = poop.body.position;
    const head = { x: eye.x, z: eye.z };
    const dx = p.x - head.x, dz = p.z - head.z;
    const horizontal = Math.hypot(dx, dz);
    const onGrass = p.x > blanketBox.max.x || p.x < blanketBox.min.x ||
      p.z > blanketBox.max.z || p.z < blanketBox.min.z;
    // Fully clear of the blanket sheet, not just its centre.
    const poopMargin = Math.max(blanketBox.min.x - p.x, p.x - blanketBox.max.x,
      blanketBox.min.z - p.z, p.z - blanketBox.max.z);
    const datePos = qa.date.actor.position;
    const dateSeparation = Math.hypot(p.x - datePos.x, p.z - datePos.z);
    const props = [...new Set(physics.world.bodies.map(b => b.userData?.prop)
      .filter(prop => prop?.body && prop.id && prop.id !== 'poop'))];
    let nearestProp = Infinity, nearestPropId = null;
    for (const prop of props) {
      const d = Math.hypot(prop.body.position.x - p.x, prop.body.position.z - p.z);
      if (d < nearestProp) { nearestProp = d; nearestPropId = prop.id; }
    }
    // Grab through the venue's real hand/press path, from the seat.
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
    // Also exercise the palm grabNear path with the hand at blanket height.
    const grabbed = active.grabNear('right', center.clone(), rotation, shoulder, wrist, 0.10);
    const holdingAfterGrab = active.holding('right');
    if (holdingAfterGrab) active.release('right', false);
    date.tick(1 / 60);
    // Screenshot cameras.
    const eyeCam = new THREE.PerspectiveCamera(62, 1280 / 720, 0.02, 80);
    eyeCam.position.copy(eye);
    eyeCam.lookAt(p.x, 0.14, p.z);
    eyeCam.updateMatrixWorld(true);
    const topCam = new THREE.PerspectiveCamera(55, 1280 / 720, 0.02, 60);
    topCam.position.set(1.2, 5.4, -0.1);
    topCam.lookAt(1.2, 0, -0.1);
    topCam.updateMatrixWorld(true);
    return {
      eye: eye.toArray().map(v => +v.toFixed(3)),
      head: [eye.x, eye.z].map(v => +v.toFixed(3)),
      poop: [p.x, p.y, p.z].map(v => +v.toFixed(4)),
      horizontalFromHead: +horizontal.toFixed(4),
      dx: +dx.toFixed(4), dz: +dz.toFixed(4),
      onGrass, poopMargin: +poopMargin.toFixed(4),
      blanketBox: { min: blanketBox.min.toArray().map(v => +v.toFixed(3)),
        max: blanketBox.max.toArray().map(v => +v.toFixed(3)) },
      dateSeparation: +dateSeparation.toFixed(3),
      nearestProp: { id: nearestPropId, distance: +nearestProp.toFixed(3) },
      dog: { pos: dog.actor.position.toArray().map(v => +v.toFixed(3)),
        clip: dog.state.clip, mode: dog.mode, squatAt, poopVisibleAt },
      dogPath: { minBlanketGap: +minDogBlanketGap.toFixed(4), overlappedFrames, frames: dogPathFrames },
      grab: { pressed, holdingAfterPress, grabbed, holdingAfterGrab },
      cameras: { eye: eye.toArray(), top: topCam.position.toArray() }
    };
  })()`);

  // Render annotated screenshots from the seated eye and the fixed top-down
  // viewpoint. The top-down image projects a head-to-poop line and distance.
  const shots = await page.evaluate(`(async () => {
    const { date, scene } = window.__wde;
    const THREE = AFRAME.THREE;
    const active = date.active();
    const dogQA = active.dogEventQA();
    const poop = dogQA.poop().body.position;
    const camEye = window.__wde.camera.object3D.getWorldPosition(new THREE.Vector3());
    const eye = new THREE.Vector3(camEye.x, camEye.y, camEye.z);
    const head = new THREE.Vector3(eye.x, 0.03, eye.z);
    const target = new THREE.Vector3(poop.x, poop.y, poop.z);
    const dist = Math.hypot(poop.x - eye.x, poop.z - eye.z);
    const eyeCam = new THREE.PerspectiveCamera(62, 1280 / 720, 0.02, 80);
    eyeCam.position.copy(eye);
    eyeCam.lookAt(poop.x, 0.14, poop.z);
    eyeCam.updateMatrixWorld(true);
    const topCam = new THREE.PerspectiveCamera(55, 1280 / 720, 0.02, 60);
    topCam.position.set(1.2, 5.4, -0.1);
    topCam.lookAt(1.2, 0, -0.1);
    topCam.updateMatrixWorld(true);
    const hidden = [];
    scene.object3D.traverseVisible(node => {
      const cameraCaption = node.parent === scene.camera.parent && node.material?.depthTest === false;
      if (node.name !== 'Menu 3D' && node.renderOrder < 10000 && !cameraCaption) return;
      hidden.push(node); node.visible = false;
    });
    function draw(camera, annotate) {
      scene.object3D.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      scene.renderer.render(scene.object3D, camera);
      const canvas = document.createElement('canvas');
      canvas.width = 1280; canvas.height = 720;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(scene.renderer.domElement, 0, 0, 1280, 720);
      if (annotate) {
        const a = head.clone().project(camera);
        const b = target.clone().project(camera);
        const ax = (a.x * 0.5 + 0.5) * 1280, ay = (-a.y * 0.5 + 0.5) * 720;
        const bx = (b.x * 0.5 + 0.5) * 1280, by = (-b.y * 0.5 + 0.5) * 720;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(255,45,60,0.95)';
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        for (const [x, y, label] of [[ax, ay, 'seated head'], [bx, by, 'poop']]) {
          ctx.fillStyle = 'rgba(255,45,60,0.95)';
          ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
          ctx.font = 'bold 22px sans-serif';
          ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
          ctx.strokeText(label, x + 12, y - 10);
          ctx.fillStyle = '#fff'; ctx.fillText(label, x + 12, y - 10);
        }
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        const text = dist.toFixed(2) + ' m horizontal';
        ctx.font = 'bold 30px sans-serif';
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText(text, mx - 105, my - 16);
        ctx.fillStyle = '#ffe14a'; ctx.fillText(text, mx - 105, my - 16);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    }
    try {
      return {
        eye: draw(eyeCam, false),
        top: draw(topCam, true)
      };
    } finally {
      for (const node of hidden) node.visible = true;
    }
  })()`);

  const files = {
    eye: join(out, 'after-player-eye.png'),
    top: join(out, 'after-topdown.png')
  };
  await writeFile(files.eye, Buffer.from(shots.eye, 'base64'));
  await writeFile(files.top, Buffer.from(shots.top, 'base64'));

  const checks = {
    reach: result.horizontalFromHead <= MAX_REACH,
    onGrass: result.onGrass && result.poopMargin >= 0,
    awayFromDate: result.dateSeparation > 1.0,
    clearOfProps: result.nearestProp.distance > 0.25,
    dogPathClearOfBlanket: result.dogPath.overlappedFrames === 0 && result.dogPath.minBlanketGap > 0,
    poopDropped: result.dog.poopVisibleAt != null && result.dog.clip === 'Squat',
    grabPath: result.grab.pressed && result.grab.holdingAfterPress &&
      result.grab.grabbed && result.grab.holdingAfterGrab
  };
  const pass = Object.values(checks).every(Boolean);
  const report = { pass, checks, maxReach: MAX_REACH, result,
    screenshots: files, problems: page.problems };
  console.log(JSON.stringify(report, null, 2));
  if (!pass) process.exitCode = 1;
} finally {
  try { await page?.close(); } catch {}
  await browser.close();
  await server.close();
  await sleep(80);
}
