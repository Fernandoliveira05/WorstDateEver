#!/usr/bin/env node
/**
 * Headless contact sheet for src/date/hit-vfx.js on the real park date.
 *
 * Prerequisites:
 *   npm run dev -- --port 5173
 *   chromium --headless=new --no-sandbox --disable-dev-shm-usage \
 *     --remote-debugging-port=9222 --user-data-dir=/tmp/wde-vfx about:blank
 *
 *   node tools/vfx-qa/capture.mjs --url http://127.0.0.1:5173 \
 *     --out docs/evidence/park-slice/vfx
 *
 * The harness loads ?venue=picnic, waits for the venue warm-up to release the
 * camera layers, seats Roxo, freezes the game and injects the VFX module
 * through a dynamic import. Every frame is rendered to a WebGLRenderTarget
 * (read back and encoded as PNG) from the player's eye height at the audited
 * 1.38 m distance, so the result does not depend on the compositor or on a
 * debug camera far from the date. No gameplay file is edited.
 */
import WebSocket from 'ws';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const baseUrl = option('url', process.env.WDE_QA_GAME_URL ?? 'http://127.0.0.1:5173').replace(/\/$/, '');
const cdp = option('cdp', process.env.WDE_CDP_URL ?? 'http://127.0.0.1:9222').replace(/\/$/, '');
const out = option('out', 'docs/evidence/park-slice/vfx');
const [width, height] = option('size', '960x540').split('x').map(Number);
mkdirSync(out, { recursive: true });

async function open(url) {
  const response = await fetch(`${cdp}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const tab = await response.json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
  });
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    pending.set(requestId, { resolve, reject });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false
  });
  return { socket, send, targetId: tab.id };
}

const evaluate = async (page, expression) => {
  const result = await page.send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, userGesture: true
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text + ' ' +
      JSON.stringify(result.exceptionDetails).slice(0, 1200));
  }
  return result.result?.value;
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const page = await open(`${baseUrl}/?venue=picnic`);
for (let i = 0; i < 160; i++) {
  if (await evaluate(page, '!!window.__wde')) break;
  await wait(250);
}
for (let i = 0; i < 160; i++) {
  if (await evaluate(page, '!!window.__wde?.date?.active()')) break;
  await wait(250);
}
// The venue warm-up owns the camera layer mask until its async compile slices
// finish. Until then the whole park renders on HOLD_LAYER only and every
// screenshot would be the fade colour.
let warmed = false;
for (let i = 0; i < 80; i++) {
  warmed = await evaluate(page, 'window.__wde.scene.camera.layers.mask !== (1 << 31)');
  if (warmed) break;
  await wait(500);
}
if (!warmed) throw new Error('venue warm-up never released the camera layer mask');

const setup = await evaluate(page, `(async () => {
  const { date, scene } = window.__wde;
  const THREE = AFRAME.THREE;
  for (let i = 0; i < 540; i++) date.tick(1 / 30);
  const active = date.active();
  scene.pause();
  scene.renderer.setAnimationLoop(null);
  window.__wde.menu?.close?.();
  const menu = scene.object3D.getObjectByName('Menu 3D');
  if (menu) menu.visible = false;
  const venue = active.group;
  for (let i = 1; i <= 5; i++) {
    const other = venue.getObjectByName('Venue actor ' + i);
    if (other) other.visible = false;
  }
  for (const name of ['Event visitor', 'Conversation and feedback',
    'User avatar', 'Avatar do jogador']) {
    const node = venue.getObjectByName(name);
    if (node) node.visible = false;
  }
  // Camera-space HUD (timer, captions) is parented to the eye; hide it so the
  // screenshot is only the world + the VFX under test.
  for (const cameraEntity of [window.__wde.camera.object3D, scene.camera]) {
    for (const child of cameraEntity.children) child.visible = false;
  }
  const actor = venue.getObjectByName('Venue actor 0');
  const bones = {};
  actor.traverse(node => {
    if (node.isBone) bones[node.name.replace(/[^a-zA-Z0-9]/g, '')] = node;
  });
  scene.object3D.updateMatrixWorld(true);
  const head = bones.Head;
  const headWorld = head.getWorldPosition(new THREE.Vector3());
  const headHomeQuat = head.quaternion.clone();
  const playerEye = window.__wde.camera.object3D.getWorldPosition(new THREE.Vector3());
  // Audited audition distance: 1.38 m from the date at the player's eye height.
  const camera = new THREE.PerspectiveCamera(scene.camera.fov ?? 80, ${width} / ${height}, .02, 80);
  camera.position.set(headWorld.x, playerEye.y, headWorld.z + 1.38);
  camera.lookAt(headWorld.x, headWorld.y - .035, headWorld.z);
  camera.updateMatrixWorld(true);
  const target = new THREE.WebGLRenderTarget(${width}, ${height}, {
    format: THREE.RGBAFormat, type: THREE.UnsignedByteType, samples: 4
  });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const pixels = new Uint8Array(${width} * ${height} * 4);
  const canvas = document.createElement('canvas');
  canvas.width = ${width};
  canvas.height = ${height};
  const context = canvas.getContext('2d');
  const image = context.createImageData(${width}, ${height});
  const module = await import('/src/date/hit-vfx.js');
  window.__vfxQA = {
    THREE, scene, actor, bones, head, headWorld, headHomeQuat, camera, playerEye, target,
    pixels, canvas, context, image, module, vfx: null
  };
  return {
    phase: date.getView().session.phase,
    head: headWorld.toArray().map(value => +value.toFixed(3)),
    eye: playerEye.toArray().map(value => +value.toFixed(3)),
    camera: camera.position.toArray().map(value => +value.toFixed(3)),
    mask: scene.camera.layers.mask
  };
})()`);
console.log('setup', setup);

const reset = async () => evaluate(page, `(() => {
  const qa = window.__vfxQA;
  qa.vfx?.dispose?.();
  qa.vfx = qa.module.createHitVfx(qa.THREE, {
    scene: qa.scene.object3D, actor: qa.actor, bones: qa.bones, camera: qa.camera
  });
  qa.scene.object3D.updateMatrixWorld(true);
  return true;
})()`);

const tick = async (seconds, steps = 30) => evaluate(page, `(() => {
  const qa = window.__vfxQA;
  const dt = ${seconds} / ${steps};
  for (let i = 0; i < ${steps}; i++) {
    qa.vfx.update(dt, qa.camera);
    qa.scene.object3D.updateMatrixWorld(true);
  }
  return true;
})()`);

const shoot = async name => {
  const dataUrl = await evaluate(page, `(() => {
    const qa = window.__vfxQA;
    const { scene, camera, target, pixels, canvas, context, image } = qa;
    const width = canvas.width;
    const height = canvas.height;
    scene.renderer.setRenderTarget(target);
    scene.renderer.render(scene.object3D, camera);
    scene.renderer.setRenderTarget(null);
    scene.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    for (let y = 0; y < height; y++) {
      const source = (height - 1 - y) * width * 4;
      image.data.set(pixels.subarray(source, source + width * 4), y * width * 4);
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  })()`);
  const file = join(out, name + '.png');
  writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log(file);
};

// Head yaw used to prove the X decals are parented to (and follow) the Head.
const turnHead = async yaw => evaluate(page, `(() => {
  const qa = window.__vfxQA;
  const quaternion = new qa.THREE.Quaternion().setFromAxisAngle(new qa.THREE.Vector3(0, 1, 0), ${yaw});
  qa.head.quaternion.copy(qa.headHomeQuat).multiply(quaternion);
  qa.head.updateMatrixWorld(true);
  qa.scene.object3D.updateMatrixWorld(true);
  return true;
})()`);
const resetHead = async () => evaluate(page, `(() => {
  const qa = window.__vfxQA;
  qa.head.quaternion.copy(qa.headHomeQuat);
  qa.head.updateMatrixWorld(true);
  qa.scene.object3D.updateMatrixWorld(true);
  return true;
})()`);

// Neutral frame for comparison / evidence.
await reset();
await tick(.05, 3);
await shoot('baseline');

// 1. Dizzy ring: onset and full severity.
await reset();
await evaluate(page, 'window.__vfxQA.vfx.dizzy(true, .55); true');
await tick(.09, 4);
await shoot('dizzy-start');
await tick(.45, 16);
await shoot('dizzy-full');
await evaluate(page, 'window.__vfxQA.vfx.dizzy(false); true');

// 2. X eyes: neutral and with the Head turned, to check anchoring.
await reset();
await evaluate(page, 'window.__vfxQA.vfx.xEyes(true); true');
await tick(.12, 4);
await shoot('x-eyes-start');
await turnHead(.55);
await tick(.12, 4);
await shoot('x-eyes-turned');
await resetHead();
await evaluate(page, 'window.__vfxQA.vfx.xEyes(false); true');

// 3. Localised redness: head, torso and arm, each at onset and full strength.
for (const [region, label] of [['head', 'head'], ['chest', 'torso'], ['armL', 'arm']]) {
  await reset();
  await evaluate(page, `window.__vfxQA.vfx.redness('${region}', .9, 12); true`);
  await tick(.05, 3);
  await shoot(`redness-${label}-start`);
  await tick(.30, 10);
  await shoot(`redness-${label}-full`);
}

// 4. Landing puff: onset and fully expanded.
await reset();
await evaluate(page, `(() => {
  const qa = window.__vfxQA;
  const point = qa.headWorld.clone().add(new qa.THREE.Vector3(.85, -.55, .0));
  qa.vfx.puff(point);
  return true;
})()`);
await tick(.03, 2);
await shoot('puff-start');
await tick(.18, 8);
await shoot('puff-full');

// 5. Everything at once, for the reaction-state contact sheet.
await reset();
await evaluate(page, `(() => {
  const qa = window.__vfxQA;
  qa.vfx.dizzy(true, 1);
  qa.vfx.xEyes(true);
  qa.vfx.redness('chest', .85, 12);
  qa.vfx.puff(qa.headWorld.clone().add(new qa.THREE.Vector3(.85, -.55, .0)));
  return true;
})()`);
await tick(.06, 3);
await shoot('all-on-start');
await tick(.36, 12);
await shoot('all-on-full');

await evaluate(page, `(() => {
  const qa = window.__vfxQA;
  qa.vfx?.dispose?.();
  qa.target?.dispose?.();
  return true;
})()`);
await fetch(`${cdp}/json/close/${page.targetId}`, { method: 'GET' }).catch(() => {});
page.socket.close();
