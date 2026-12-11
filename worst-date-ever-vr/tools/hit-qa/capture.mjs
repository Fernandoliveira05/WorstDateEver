#!/usr/bin/env node
/**
 * Headless evidence capture for the T5 reaction state machine on the park date.
 *
 * Prerequisites (same as tools/vfx-qa/capture.mjs):
 *   npm run dev -- --port 5173
 *   chromium --headless=new --no-sandbox --disable-dev-shm-usage \
 *     --remote-debugging-port=9222 --user-data-dir=/tmp/wde-hit about:blank
 *
 *   node tools/hit-qa/capture.mjs --url http://127.0.0.1:5173 \
 *     --out docs/evidence/park-slice/reactions
 *
 * The harness loads ?venue=picnic, seats Roxo, freezes the game and drives the
 * REAL reaction machine wiring: a fresh machine (controllable clock) wired to
 * the venue's live hit-vfx module and ActionController, applying the additive
 * flinch to the real skeleton and the get-up clip through the real mixer. Every
 * frame renders to a WebGLRenderTarget from the player's eye height at 1.38 m.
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
const out = option('out', 'docs/evidence/park-slice/reactions');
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
  const playerEye = window.__wde.camera.object3D.getWorldPosition(new THREE.Vector3());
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
  canvas.width = ${width}; canvas.height = ${height};
  const context = canvas.getContext('2d');
  const image = context.createImageData(${width}, ${height});

  const qa = active.reactionQA();
  const { hitVfx, dateActions, date: dateCharacter } = qa;
  const module = await import('/src/date/hit-reactions.mjs');
  const clock = { t: 0, rig: null, frontUp: 1 };
  const reactions = module.createHitReactions({
    now: () => clock.t,
    ragdollState: () => clock.rig,
    torsoFrontUp: () => clock.frontUp,
    onRagdoll: () => {},
    onPain: () => dateActions.play('pain', { source: 'reaction', at: clock.t }),
    onDizzy: level => { hitVfx.dizzy(true, level); dateActions.play('dizzy', { source: 'reaction', at: clock.t }); },
    onStandDizzy: level => { hitVfx.dizzy(true, level); dateActions.play('dizzy', { source: 'reaction', at: clock.t, clip: 'Stand_Dizzy' }); },
    onX: on => hitVfx.xEyes(on),
    onRedness: (region, s) => hitVfx.redness(region, s, 2.6),
    onPuff: p => hitVfx.puff(p),
    onGetUp: clip => dateActions.play('get_up', { source: 'reaction', at: clock.t, clip })
  });

  window.__hitQA = { THREE, scene, actor, bones, head, headWorld, camera, playerEye, target,
    pixels, canvas, context, image, module, reactions, clock, hitVfx, dateActions,
    dateCharacter, mixer: dateCharacter.mixer };
  return { phase: date.getView().session.phase,
    head: headWorld.toArray().map(v => +v.toFixed(3)) };
})()`);
console.log('setup', setup);

const reset = async () => evaluate(page, `(() => {
  const qa = window.__hitQA;
  qa.reactions.stop();
  qa.hitVfx.dizzy(false);
  qa.hitVfx.xEyes(false);
  qa.clock.t = 0; qa.clock.rig = null; qa.clock.frontUp = 1;
  qa.dateActions.play('none', { source: 'llm', at: 0 });
  qa.dateActions.update(0, 1 / 30);
  qa.scene.object3D.updateMatrixWorld(true);
  return true;
})()`);

const shoot = async name => {
  const dataUrl = await evaluate(page, `(() => {
    const qa = window.__hitQA;
    const { scene, camera, target, pixels, canvas, context, image } = qa;
    const width = canvas.width, height = canvas.height;
    scene.object3D.updateMatrixWorld(true);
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

const tickVfx = async (seconds, steps = 20) => evaluate(page, `(() => {
  const qa = window.__hitQA;
  const dt = ${seconds} / ${steps};
  for (let i = 0; i < ${steps}; i++) {
    qa.hitVfx.update(dt, qa.camera);
    qa.scene.object3D.updateMatrixWorld(true);
  }
  return true;
})()`);

const headPoint = () => `window.__hitQA.headWorld.clone().add(new window.__hitQA.THREE.Vector3(.4, -.4, 0)).toArray()`;

await reset();
await shoot('baseline');

// 1. Head hit, low severity → pain face + redness on the head, no ragdoll cues.
await reset();
await evaluate(page, `(() => {
  const qa = window.__hitQA;
  qa.reactions.impact({ region: 'head', severity: .1, source: 'thrown', mass: .3,
    point: ${headPoint()}, localVector: [0, 0, -1] });
  return qa.reactions.state;
})()`);
await evaluate(page, `(() => {
  const qa = window.__hitQA;
  // Draw the pain clip through the real controller + mixer (the base layer is
  // frozen, so this is the date's own Seated_Pain_Head pose).
  qa.dateActions.update(.8, 1 / 30);
  qa.mixer.update(1 / 30);
  qa.scene.object3D.updateMatrixWorld(true);
  return true;
})()`);
await tickVfx(.20, 8);
await shoot('head-low');

// 2. Head hit, high severity → ragdoll cue: X eyes + dizzy + redness + puff.
await reset();
await evaluate(page, `(() => {
  const qa = window.__hitQA;
  qa.reactions.impact({ region: 'head', severity: .9, source: 'thrown', mass: .3,
    point: ${headPoint()}, localVector: [0, 0, -1] });
  return qa.reactions.state;
})()`);
await tickVfx(.25, 10);
await shoot('head-high');

// 3. Torso flinch: additive lean of the struck region + redness. Two frames.
await reset();
await evaluate(page, `(() => {
  const qa = window.__hitQA;
  qa.reactions.impact({ region: 'torso', severity: .7, source: 'thrown', mass: .3,
    point: ${headPoint()}, localVector: [0, 0, -1] });
  return qa.reactions.state;
})()`);
await evaluate(page, `(() => {
  const qa = window.__hitQA;
  qa.reactions.hitLayer({ t: .12, bones: qa.bones });
  qa.scene.object3D.updateMatrixWorld(true);
  return true;
})()`);
await tickVfx(.05, 2);
await shoot('torso-flinch');

// 4. Downed + re-hit before the deadline: the deadline never moves, feedback only.
await reset();
const downedResult = await evaluate(page, `(() => {
  const qa = window.__hitQA;
  qa.reactions.impact({ region: 'head', severity: .9, source: 'thrown', mass: .3,
    point: ${headPoint()}, localVector: [0, 0, -1] });
  qa.clock.rig = 'downed';
  qa.reactions.update();
  const before = qa.reactions.snapshot().getUpAt;
  qa.clock.t = before - .1; // just before the deadline
  qa.reactions.impact({ region: 'torso', severity: .6, source: 'thrown', mass: .3,
    point: ${headPoint()}, localVector: [1, 0, 0] });
  qa.reactions.impact({ region: 'head', severity: .99, source: 'thrown', mass: .3,
    point: ${headPoint()}, localVector: [0, 0, -1] });
  const after = qa.reactions.snapshot().getUpAt;
  return { state: qa.reactions.state, deadlineLocked: before === after, before, after };
})()`);
console.log('downed deadline:', JSON.stringify(downedResult));
await tickVfx(.3, 10);
await shoot('downed-rehit');

// 5. Get-up clip (lying on the back), driven through the real ActionController.
await reset();
const getup = await evaluate(page, `(() => {
  const qa = window.__hitQA;
  const clip = 'GetUp_From_Back';
  qa.dateActions.play('get_up', { source: 'reaction', at: 0, clip });
  return qa.dateActions.hasClip('get_up', 'seated');
})()`);
console.log('get-up clip present:', getup);
for (const [name, age] of [['getup-0', .05], ['getup-1', 1.1], ['getup-2', 2.1]]) {
  await evaluate(page, `(() => {
    const qa = window.__hitQA;
    qa.dateActions.update(${age}, 1 / 30);
    qa.mixer.update(1 / 30);
    qa.scene.object3D.updateMatrixWorld(true);
    return true;
  })()`);
  await shoot(name);
}

await evaluate(page, `(() => {
  const qa = window.__hitQA;
  qa.reactions?.stop?.();
  qa.target?.dispose?.();
  return true;
})()`);
await fetch(`${cdp}/json/close/${page.targetId}`, { method: 'GET' }).catch(() => {});
page.socket.close();
