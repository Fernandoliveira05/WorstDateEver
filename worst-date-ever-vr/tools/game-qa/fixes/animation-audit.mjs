#!/usr/bin/env node
// Animation audit probe (headless emulated Quest 3 via IWER).
//
// Captures every character x clip densely from two angles (the seated player's
// left VR eye and a close 3/4 side view), stepping the skeleton deterministically
// (the venue tick is frozen; the mixer is posed at explicit clip times).
//
//   npm run build
//   node tools/game-qa/fixes/animation-audit.mjs --phase before
//   node tools/game-qa/fixes/animation-audit.mjs --phase after --only bar
//     [--mode clips|scenarios|all] [--venues bar,sushi,bistro,picnic]
//     [--characters cowgirl,roxo] [--clips Idle,Walk] [--no-frames]
//
// Outputs under docs/fixes/animation-audit/frames/<character>/<clip>/:
//   <phase>-NN-eye.png      left VR eye frame (~0.2 s grid, >=10 per clip)
//   <phase>-NN-close.png    close 3/4 side frame
//   <phase>-sheet.jpg       one contact sheet per clip (eye rows + close rows)
// and docs/fixes/animation-audit/metrics-<phase>.json.
//
// Also supports cinematic/wedding/opening/hand scenario captures under
// docs/fixes/animation-audit/frames/<scenario>/ (mode scenarios/all).
//
// Machine limits: this script runs ONE headless Chromium at a time and refuses
// to start when two or more headless Chromium trees are already running.

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const flag = name => args.includes('--' + name);
const root = resolve(new URL('../../../', import.meta.url).pathname);
const out = resolve(root, option('out', 'docs/fixes/animation-audit'));
const framesRoot = join(out, 'frames');
const phase = option('phase', 'before');
if (!['before', 'after'].includes(phase)) { console.error('--phase must be before or after'); process.exit(2); }
const mode = option('mode', 'clips');
const venueFilter = (option('venues', '') || '').split(',').filter(Boolean);
const charFilter = (option('characters', '') || '').split(',').filter(Boolean);
const clipFilter = (option('clips', '') || '').split(',').filter(Boolean);
const noFrames = flag('no-frames');
const skipExisting = flag('skip-existing');
const only = option('only', '');
const scenarioFilter = (option('scenario', '') || '').split(',').filter(Boolean);
const DT = 1 / 30;
const EPS = 1e-4;

const VENUES = {
  bar: { venue: 'bar', keys: ['cowgirl', 'parkredhead', 'barguest', 'barblond', 'kenji', 'yuki', 'tiago'] },
  sushi: { venue: 'sushi', keys: ['topete'] },
  bistro: { venue: 'bistro', keys: ['bia'] },
  picnic: { venue: 'picnic', keys: ['roxo', 'parkcap', 'biawaitress'] }
};
const VENUE_BY_KEY = new Map();
for (const [v, def] of Object.entries(VENUES))
  for (const key of def.keys) VENUE_BY_KEY.set(key, v);
if (only) for (const key of VENUES[only]?.keys ?? []) VENUE_BY_KEY.set(key, only);

const metrics = {};
const manifestPath = join(out, `metrics-${phase}.json`);
if (existsSync(manifestPath)) {
  try { Object.assign(metrics, JSON.parse(await readFile(manifestPath, 'utf8'))); } catch { /* fresh */ }
}
const flushMetrics = () => writeFile(manifestPath, JSON.stringify(metrics, null, 2));

// Refuse to launch when other headless Chromium trees are already running.
function headlessTrees() {
  try {
    const rows = execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' }).split('\n');
    let n = 0;
    for (const row of rows) {
      if (!/--headless=new/.test(row) || !/chrom/i.test(row)) continue;
      if (/--type=/.test(row)) continue; // child process of a browser tree
      n++;
    }
    return n;
  } catch { return 0; }
}

// ---------------------------------------------------------------------------
// Page-side helpers (executed in the emulated Quest page)
// ---------------------------------------------------------------------------
const HIDE_HUD = `(() => {
  const w = window.__wde;
  if (window.__hudWrap) return true;
  const renderer = w.scene.renderer;
  const original = renderer.render.bind(renderer);
  renderer.render = (scene, camera) => {
    const hidden = [];
    const hide = node => { if (node && node.visible && !node.isCamera) { hidden.push(node); node.visible = false; } };
    w.scene.object3D.traverseVisible(node => {
      const cameraCaption = node.parent === w.scene.camera.parent && node.material?.depthTest === false;
      const flatUi = node.isMesh && node.material?.depthTest === false;
      if (node.name !== 'Menu 3D' && node.renderOrder < 10000 && !cameraCaption && !flatUi) return;
      hide(node);
    });
    const camRoot = w.camera.object3D;
    if (camRoot) for (const child of [...camRoot.children]) hide(child);
    const avatar = w.scene.object3D.getObjectByName('Avatar do jogador');
    if (avatar && !window.__keepAvatar) hide(avatar);
    const xr = w.scene.object3D.getObjectByName('XR articulated hands');
    if (xr) hide(xr);
    // Opening credits / cinematic overlays: hide DOM-less 3D text if any.
    try { return original(scene, camera); } finally { for (const node of hidden) node.visible = true; }
  };
  window.__hudWrap = true;
  return true;
})()`;

const INSTALL_AUDIT = `(() => {
  const T = AFRAME.THREE, w = window.__wde;
  const active = w.date.active();
  const qa = active.animationQA();
  const cam = w.camera.object3D.getWorldPosition(new T.Vector3());
  const camQ = w.camera.object3D.getWorldQuaternion(new T.Quaternion());
  const dev = __xrDevice.position;
  const rigQ = w.rig.object3D.getWorldQuaternion(new T.Quaternion());
  const rigQInv = rigQ.clone().invert();
  const audit = window.__audit = {
    qa, cam0: cam.toArray(), dev0: [dev.x, dev.y, dev.z], rigQ, rigQInv,
    eyeFwd: new T.Vector3(0, 0, -1).applyQuaternion(camQ).toArray(),
    eyeRight: new T.Vector3(1, 0, 0).applyQuaternion(camQ).toArray(),
    eyeUp: new T.Vector3(0, 1, 0).applyQuaternion(camQ).toArray(),
    staged: new Map(), occluders: null, hiddenSaved: new Map()
  };

  audit.aim = (camPos, target) => {
    const desired = new T.Vector3(camPos[0], camPos[1], camPos[2]);
    const delta = desired.clone().sub(new T.Vector3(audit.cam0[0], audit.cam0[1], audit.cam0[2]))
      .applyQuaternion(audit.rigQInv);
    __xrDevice.position.set(audit.dev0[0] + delta.x, audit.dev0[1] + delta.y, audit.dev0[2] + delta.z);
    const m = new T.Matrix4().lookAt(desired, new T.Vector3(target[0], target[1], target[2]), new T.Vector3(0, 1, 0));
    const qWorld = new T.Quaternion().setFromRotationMatrix(m);
    const qDev = audit.rigQInv.clone().multiply(qWorld);
    __xrDevice.quaternion.set(qDev.x, qDev.y, qDev.z, qDev.w);
  };

  // Describe each actor once (names, clip suffixes, index).
  audit.actors = qa.actors.map((character, index) => ({
    index, key: character.characterKey,
    name: character.actor.name,
    clips: (character.animations ?? []).map(c => c.name.split('|').at(-1)),
    durations: Object.fromEntries((character.animations ?? []).map(c => {
      const suffix = c.name.split('|').at(-1);
      let duration = c.duration;
      if (!(duration > 0)) {
        for (const track of c.tracks) {
          const values = track.times;
          if (values?.length) duration = Math.max(duration, values[values.length - 1]);
        }
      }
      return [suffix, duration];
    })),
    visible: character.actor.visible,
    activity: character.actor.userData?.activity ?? null,
    pos: character.actor.position.toArray(),
    yaw: character.actor.rotation.y
  }));

  // Stage a hidden actor (waiter/visitor) in a clear spot beside the table so
  // its clips can be judged from the player seat and close up.
  audit.stageActor = (index, stagePos, yaw) => {
    const rec = qa.actors[index];
    if (!audit.staged.has(index)) audit.staged.set(index, {
      visible: rec.actor.visible, pos: rec.actor.position.toArray(), yaw: rec.actor.rotation.y
    });
    rec.actor.visible = true;
    if (stagePos) { rec.actor.position.set(stagePos[0], 0, stagePos[2]); rec.actor.rotation.y = yaw; }
    rec.actor.updateWorldMatrix(true, true);
    return true;
  };
  audit.restoreStaged = () => {
    for (const [index, saved] of audit.staged) {
      const rec = qa.actors[index];
      rec.actor.visible = saved.visible;
      rec.actor.position.fromArray(saved.pos);
      rec.actor.rotation.y = saved.yaw;
    }
    audit.staged.clear();
  };
  // Keep only one hidden actor visible at a time.
  audit.soloActor = index => {
    qa.actors.forEach((rec, i) => {
      const saved = audit.staged.get(i);
      if (i === index) { rec.actor.visible = true; return; }
      if (saved) rec.actor.visible = false;
    });
    return true;
  };

  audit.resetPose = rec => {
    const { actor, mixer, seatPose, animation } = rec;
    mixer.stopAllAction();
    seatPose?.reset();
    animation?.reset();
    rec.scene.traverse(o => { if (o.isSkinnedMesh) o.skeleton.pose(); });
    actor.position.y = 0;
    actor.updateWorldMatrix(true, true);
  };

  audit.poseClip = (index, clipName, time, opts = {}) => {
    const T = AFRAME.THREE;
    const rec = qa.actors[index];
    audit.resetPose(rec);
    const clip = (rec.animations ?? []).find(c => c.name.split('|').at(-1) === clipName);
    if (!clip) return JSON.stringify({ error: 'missing clip ' + clipName });
    let duration = clip.duration;
    for (const track of clip.tracks) {
      const times = track.times;
      if (times?.length) duration = Math.max(duration, times[times.length - 1]);
    }
    const t = Math.max(0, Math.min(Math.max(0, duration - 1e-4), time));
    const base = rec.animations.find(c => c.name.split('|').at(-1) === (opts.baseClip ?? 'Idle'));
    let baseAction = null;
    if (opts.base) {
      baseAction = rec.mixer.clipAction(base);
      baseAction.reset(); baseAction.enabled = true; baseAction.setLoop(T.LoopRepeat, Infinity);
      baseAction.setEffectiveTimeScale(0); baseAction.setEffectiveWeight(1); baseAction.play();
      baseAction.time = opts.baseTime ?? 0;
    }
    let actionClip = clip;
    if (opts.maskUpper) {
      const root = rec.mixer.getRoot();
      let abdomen = null;
      root.traverse(o => { if (!abdomen && o.name === 'Abdomen') abdomen = o; });
      const names = new Set();
      abdomen?.traverse(o => names.add(o.name));
      const tracks = clip.tracks.filter(track => {
        const node = T.PropertyBinding.parseTrackName(track.name).nodeName;
        return names.has(node);
      });
      actionClip = new T.AnimationClip(clip.name + '_upper_audit', duration, tracks.map(track => track.clone()));
    }
    const action = rec.mixer.clipAction(actionClip);
    action.reset(); action.enabled = true; action.setLoop(T.LoopRepeat, Infinity);
    action.setEffectiveTimeScale(0); action.setEffectiveWeight(opts.base ? 100 : 1); action.play();
    action.time = t;
    rec.mixer.update(0);
    if (opts.seat) {
      rec.actor.position.y = 0;
      rec.seatPose?.apply(1);
      rec.actor.updateWorldMatrix(true, true);
    }
    if (opts.gesture) rec.animation?.gesture(opts.gesture, opts.age ?? .45, opts.amount ?? 1, opts.dir ?? 0);
    if (opts.lean) rec.animation?.lean(opts.lean);
    if (opts.reach) rec.animation?.reach(opts.reach.side, new T.Vector3(...opts.reach.point), opts.reach.blend ?? 1);
    if (opts.dance) rec.animation?.dance?.(opts.age ?? .25, opts.amount ?? .9, opts.stumble ?? 0);
    rec.actor.updateWorldMatrix(true, true);
    const head = rec.bones?.Head?.getWorldPosition(new T.Vector3()) ?? null;
    const hips = rec.bones?.Hips?.getWorldPosition(new T.Vector3()) ?? null;
    const chest = rec.bones?.Chest?.getWorldPosition(new T.Vector3()) ?? null;
    const center = chest && head ? chest.clone().lerp(head, .55) : (head ?? rec.actor.getWorldPosition(new T.Vector3()));
    const joints = {};
    for (const name of ['Head', 'Hips', 'Chest', 'WristL', 'WristR', 'FootL', 'FootR', 'ToeL', 'ToeR', 'UpperLegL', 'UpperLegR', 'LowerLegL', 'LowerLegR']) {
      const bone = rec.bones?.[name];
      if (bone) { const p = bone.getWorldPosition(new T.Vector3()); joints[name] = p.toArray().map(v => +v.toFixed(4)); }
    }
    const footYs = ['FootL', 'FootR', 'ToeL', 'ToeR'].map(n => joints[n]?.[1]).filter(Number.isFinite);
    const footMinY = footYs.length ? Math.min(...footYs) : 0;
    const quats = {};
    for (const name of ['Hips', 'Chest', 'Head', 'UpperArmL', 'UpperArmR', 'LowerArmL', 'LowerArmR', 'WristL', 'WristR', 'UpperLegL', 'UpperLegR', 'LowerLegL', 'LowerLegR', 'FootL', 'FootR']) {
      const bone = rec.bones?.[name];
      if (bone) { const q = bone.getWorldQuaternion(new T.Quaternion()); quats[name] = [q.x, q.y, q.z, q.w].map(v => +v.toFixed(4)); }
    }
    const ys = Object.values(joints).map(p => p[1]);
    return JSON.stringify({
      clip: clipName, time: +t.toFixed(3), duration: +duration.toFixed(3),
      head: head?.toArray(), chest: chest?.toArray(), hips: hips?.toArray(), center: center.toArray(),
      minY: +footMinY.toFixed(4), maxY: +Math.max(...ys).toFixed(4),
      width: 0, depth: 0,
      rootY: +rec.actor.position.y.toFixed(4), joints, quats
    });
  };

  // Build the mesh list used to reject obstructed close-up cameras.
  audit.collectOccluders = (excludeActor) => {
    const list = [];
    const root = w.scene.object3D;
    const excluded = new Set();
    excludeActor?.traverse(o => excluded.add(o));
    const avatar = root.getObjectByName('Avatar do jogador');
    avatar?.traverse(o => excluded.add(o));
    root.traverse(o => {
      if (!o.isMesh || !o.visible || excluded.has(o)) return;
      let p = o, hidden = false;
      while (p) { if (!p.visible) { hidden = true; break; } p = p.parent; }
      if (hidden) return;
      if (!o.geometry) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere?.();
      const bs = o.geometry.boundingSphere;
      if (bs && bs.radius > 25) return; // sky / huge ground shell
      if (/sky|Sky|fog|Fog|waterPuddle|puddle/i.test(o.name ?? '')) return;
      list.push(o);
    });
    return list;
  };

  audit.pickClose = (index, target, preferEye = true) => {
    const T = AFRAME.THREE;
    const rec = qa.actors[index];
    rec.actor.updateWorldMatrix(true, true);
    const occluders = audit.collectOccluders(rec.actor);
    const eye = audit.cam0;
    const baseAngle = Math.atan2(eye[0] - target[0], eye[2] - target[2]);
    const angles = [90, -90, 70, -70, 45, -45, 120, -120, 0, 180].map(d => baseAngle + d * Math.PI / 180);
    const radii = [1.1, 0.9, 1.35, 1.65];
    const ray = new T.Raycaster();
    const dir = new T.Vector3();
    const targetPoints = [
      new T.Vector3(target[0], target[1], target[2]),
      new T.Vector3(target[0], target[1] + .35, target[2]),
      new T.Vector3(target[0], target[1] - .30, target[2])
    ];
    let best = null;
    for (const radius of radii) {
      for (let ai = 0; ai < angles.length; ai++) {
        const a = angles[ai];
        const cam = [target[0] + Math.sin(a) * radius, Math.min(1.55, Math.max(.85, target[1] + .42)), target[2] + Math.cos(a) * radius];
        if (radius > 1.3) cam[1] = Math.min(1.7, cam[1] + .05);
        let blocked = 0, minHit = Infinity;
        for (const tp of targetPoints) {
          dir.copy(tp).sub(new T.Vector3(...cam));
          const dist = dir.length();
          if (dist < .1) continue;
          dir.normalize();
          ray.set(new T.Vector3(...cam), dir);
          ray.near = .02; ray.far = dist - .12;
          const hits = ray.intersectObjects(occluders, false);
          if (hits.length) { blocked++; minHit = Math.min(minHit, hits[0].distance); }
        }
        const score = blocked * 100 + (radius - 1.1) * 10 + ai * .01;
        if (!best || score < best.score) best = { score, cam, blocked, target: [target[0], target[1], target[2]] };
        if (blocked === 0 && radius === 1.1 && ai === 0) return best;
      }
      if (best && best.blocked === 0) return best;
    }
    return best ?? { cam: [target[0] + .8, target[1] + .4, target[2] + .8], target: [target[0], target[1], target[2]], blocked: 99, score: 999 };
  };

  audit.poseBird = (index, clipName, time) => {
    const T = AFRAME.THREE;
    const actor = audit.qa.birdActors?.[index];
    if (!actor) return JSON.stringify({ error: 'no bird ' + index });
    const controller = actor.controller;
    const animator = controller.animator;
    // Stop ambient plan updates by freezing the venue tick (already frozen).
    actor.object3D.visible = true;
    const duration = animator.duration(clipName);
    const t = Math.max(0, Math.min(Math.max(0, duration - 1e-4), time));
    animator.setPose([{ name: clipName, time: t, weight: 1 }]);
    if (index !== 0) audit.qa.birdActors.forEach((other, i) => { if (i !== index) other.object3D.visible = false; });
    else audit.qa.birdActors.forEach((other, i) => { if (i !== index) other.object3D.visible = false; });
    actor.object3D.updateWorldMatrix(true, true);
    const body = controller.model.getObjectByName('Body') ?? controller.model.getObjectByName('Head');
    const center = body ? body.getWorldPosition(new T.Vector3()) : actor.object3D.getWorldPosition(new T.Vector3());
    const feet = ['FootL', 'FootR'].map(n => controller.model.getObjectByName(n)?.getWorldPosition(new T.Vector3())).filter(Boolean);
    const root = actor.object3D.getWorldPosition(new T.Vector3());
    return JSON.stringify({
      clip: clipName, time: +t.toFixed(3), duration: +duration.toFixed(3),
      center: center.toArray(), minY: feet.length ? +Math.min(...feet.map(p => p.y)).toFixed(4) : +root.y.toFixed(4),
      maxY: +center.y.toFixed(4),
      root: actor.object3D.position.toArray(), worldRoot: root.toArray(), yaw: actor.object3D.rotation.y,
      min: center.toArray().map((v,i) => +(v - .1).toFixed(3)), max: center.toArray().map((v,i) => +(v + .1).toFixed(3))
    });
  };
  audit.showOnlyBird = index => {
    audit.qa.birdActors.forEach((other, i) => { other.object3D.visible = i === index; });
    return true;
  };

  audit.poseDog = (clipName, time) => {
    const T = AFRAME.THREE;
    const dog = audit.qa.dog;
    if (!dog) return JSON.stringify({ error: 'no dog' });
    const clip = dog.clips[clipName];
    if (!clip) return JSON.stringify({ error: 'no dog clip ' + clipName });
    dog.mixer.stopAllAction();
    dog.actor.visible = true;
    dog.actor.position.y = 0.012;
    dog.actor.rotation.set(0, 0, 0);
    const action = dog.mixer.clipAction(clip.getClip());
    action.reset(); action.enabled = true; action.setLoop(T.LoopRepeat, Infinity);
    action.setEffectiveTimeScale(0); action.setEffectiveWeight(1); action.play();
    action.time = Math.max(0, Math.min(clip.getClip().duration - 1e-4, time));
    dog.mixer.update(0);
    dog.actor.updateWorldMatrix(true, true);
    const bone = n => {
      let found = null; dog.actor.traverse(o => { if (!found && o.name.toLowerCase() === n.toLowerCase()) found = o; });
      return found?.getWorldPosition(new T.Vector3()) ?? null;
    };
    const peito = bone('peito'), quadril = bone('quadril'), cabeca = bone('cabeca');
    const center = (peito && quadril ? peito.clone().lerp(quadril, .5) : (peito ?? quadril ?? cabeca)) ?? dog.actor.getWorldPosition(new T.Vector3());
    if (cabeca) center.lerp(cabeca, .25);
    const paws = ['pataBL', 'pataBR', 'pataFL', 'pataFR'].map(n => bone(n)).filter(Boolean);
    return JSON.stringify({
      clip: clipName, time: +action.time.toFixed(3), duration: +clip.getClip().duration.toFixed(3),
      center: center.toArray(), minY: paws.length ? +Math.min(...paws.map(p => p.y)).toFixed(4) : +center.y.toFixed(4),
      maxY: cabeca ? +cabeca.y.toFixed(4) : +center.y.toFixed(4),
      root: dog.actor.position.toArray()
    });
  };

  audit.hideAllCharactersExcept = index => {
    qa.actors.forEach((rec, i) => {
      if (i !== index) rec.actor.visible = false;
      else rec.actor.visible = true;
    });
    return true;
  };
  return JSON.stringify({ cam: audit.cam0, dev: audit.dev0, actors: audit.actors, hasDog: Boolean(qa.dog), birds: qa.birdActors?.length ?? 0 });
})()`;

const OPEN_VENUE = async (page, server, venueKey) => {
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + `?xremu=1&opening=off&perf&venue=${venueKey}` });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('Boolean(window.__wde.date.active())', 240000, 'date active');
  await gesture(`document.getElementById('enter-vr')?.click(); true`);
  await page.waitFor('!!window.__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(800);
  await page.evaluate(`(async () => {
    const { date } = window.__wde;
    window.__wde.menu?.close?.();
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component) component.tick = function () {};
    for (let i = 0; date.starting() && i < 600; i++) { date.tick(${DT}); await new Promise(r => setTimeout(r, 30)); }
    for (let i = 0; i < 540; i++) date.tick(${DT});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 3000; i++) date.tick(${DT});
    if (date.getView().session.phase !== 'dialogue') throw new Error('never reached dialogue');
    for (let i = 0; i < 20; i++) date.tick(${DT});
    for (let a = 0; a < 3; a++) {
      date.recenter();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise(r => setTimeout(r, 100));
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    return true;
  })()`);
  const info = JSON.parse(await page.evaluate(INSTALL_AUDIT));
  await page.evaluate(HIDE_HUD);
  await sleep(100);
  return info;
};

const settle = page => page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');

// ---------------------------------------------------------------------------
// Image helpers
// ---------------------------------------------------------------------------
const FRAME_W = 360;
const TILE_W = 168;

async function cropEyePNG(data) {
  const meta = await sharp(data).metadata();
  const left = await sharp(data).extract({
    left: 0, top: 0, width: Math.floor(meta.width / 2), height: meta.height
  }).resize({ width: FRAME_W }).png({ compressionLevel: 9, palette: true, colours: 192, quality: 88 }).toBuffer();
  return left;
}

async function buildSheet({ frames, dir, phaseName }) {
  // frames: [{ time, eye: Buffer, close: Buffer }]
  const n = frames.length;
  const cols = n <= 12 ? Math.min(n, 6) : 6;
  const hasClose = frames.some(f => f.close);
  const eyeRows = Math.ceil(n / cols), totalRows = eyeRows * (hasClose ? 2 : 1);
  const sample = await sharp(frames[0].eye).metadata();
  const tileH = Math.round(TILE_W * sample.height / sample.width);
  const labelH = 15, gap = 4;
  const width = gap + cols * (TILE_W + gap);
  const height = gap + totalRows * (tileH + labelH + gap);
  const composite = [];
  async function addTile(buf, index, row, col, label) {
    const resized = await sharp(buf).resize({ width: TILE_W }).png({ compressionLevel: 9 }).toBuffer();
    const x = gap + col * (TILE_W + gap);
    const y = gap + row * (tileH + labelH + gap) + labelH;
    composite.push({ input: resized, left: x, top: y });
    const svg = Buffer.from(`<svg width="${TILE_W}" height="${labelH}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#14171b"/>
      <text x="4" y="11" font-family="DejaVu Sans, Arial, sans-serif" font-size="10" fill="#e8e2d8">${label}</text></svg>`);
    composite.push({ input: svg, left: x, top: y - labelH });
  }
  let i = 0;
  for (let idx = 0; idx < n; idx++) {
    const row = Math.floor(idx / cols), col = idx % cols;
    await addTile(frames[idx].eye, idx, row, col, `${phaseName} t=${frames[idx].time.toFixed(2)}s eye`);
  }
  if (hasClose) for (let idx = 0; idx < n; idx++) {
    const row = eyeRows + Math.floor(idx / cols), col = idx % cols;
    await addTile(frames[idx].close, idx, row, col, `${phaseName} t=${frames[idx].time.toFixed(2)}s close`);
  }
  const sheet = await sharp({ create: { width, height, channels: 3, background: '#14171b' } })
    .composite(composite).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  await writeFile(join(dir, `${phaseName}-sheet.jpg`), sheet);
  return sheet.length;
}

// ---------------------------------------------------------------------------
// Metrics helpers
// ---------------------------------------------------------------------------
const quatAngle = (a, b) => {
  if (!a || !b) return 0;
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, dot));
};
function jointJump(a, b) {
  let maxAngle = 0, maxPos = 0, jointQ = null, jointP = null;
  for (const [name, q] of Object.entries(a.quats ?? {})) {
    const angle = quatAngle(q, b.quats?.[name]);
    if (angle > maxAngle) { maxAngle = angle; jointQ = name; }
  }
  for (const [name, p] of Object.entries(a.joints ?? {})) {
    const q = b.joints?.[name];
    if (!q) continue;
    const dist = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (dist > maxPos) { maxPos = dist; jointP = name; }
  }
  return { maxAngle, jointQ, maxPos, jointP };
}

function frameTimes(duration) {
  const d = Math.max(0.05, duration);
  const minFrames = 10;
  const fps = 5; // ~0.2 s grid; min 10 frames means short clips sample ~10 fps
  const n = Math.max(minFrames, Math.ceil(d * fps) + 1);
  const times = [];
  for (let i = 0; i < n; i++) {
    const t = i === n - 1 ? Math.max(0, d - EPS) : Math.min(d - EPS, d * i / (n - 1));
    times.push(+t.toFixed(3));
  }
  return times;
}

async function captureClipFrames(page, { actorIndex, clip, opts = {}, times, closeCamera, eyeTargetMode = 'center' }) {
  const frames = [];
  const samples = [];
  for (let i = 0; i < times.length; i++) {
    const sample = JSON.parse(await page.evaluate(
      `window.__audit.poseClip(${actorIndex}, ${JSON.stringify(clip)}, ${times[i]}, ${JSON.stringify(opts)})`));
    if (sample.error) throw new Error(sample.error);
    samples.push(sample);
    const target = sample.center;
    await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(target)}); return true; })()`);
    await settle(page);
    const eyeRaw = await page.screenshot();
    const eye = await cropEyePNG(eyeRaw);
    // Close camera fixed across the clip; aim each frame at the posed center.
    const cc = closeCamera ?? { cam: [target[0] + .8, target[1] + .4, target[2] + .8], target };
    const closeTarget = [cc.target[0], cc.target[1], cc.target[2]];
    await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(cc.cam)}, ${JSON.stringify(closeTarget)}); return true; })()`);
    await settle(page);
    const closeRaw = await page.screenshot();
    const close = await cropEyePNG(closeRaw);
    frames.push({ time: times[i], eye, close });
  }
  return { frames, samples };
}

const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
function summarizeSamples(samples) {
  const minYs = samples.map(s => s.minY);
  const widths = samples.map(s => s.width);
  const heights = samples.map(s => s.maxY - s.minY);
  const first = samples[0], last = samples.at(-1);
  let maxStep = { angle: 0, pos: 0, at: 0, jointQ: null, jointP: null };
  for (let i = 1; i < samples.length; i++) {
    const j = jointJump(samples[i - 1], samples[i]);
    if (j.maxAngle > maxStep.angle || j.maxPos > maxStep.pos)
      maxStep = { angle: Math.max(maxStep.angle, j.maxAngle), pos: Math.max(maxStep.pos, j.maxPos),
        at: samples[i].time, jointQ: j.jointQ, jointP: j.jointP };
  }
  const seam = jointJump(first, last);
  return {
    frames: samples.length,
    minY: { min: round(Math.min(...minYs)), max: round(Math.max(...minYs)), first: round(first.minY), last: round(last.minY) },
    width: { min: round(Math.min(...widths)), max: round(Math.max(...widths)) },
    height: { min: round(Math.min(...heights)), max: round(Math.max(...heights)) },
    maxStep: { angle: round(maxStep.angle, 4), pos: round(maxStep.pos, 4), at: maxStep.at,
      jointQ: maxStep.jointQ, jointP: maxStep.jointP },
    seam: { angle: round(seam.maxAngle, 4), pos: round(seam.maxPos, 4), jointQ: seam.jointQ, jointP: seam.jointP },
    firstRootY: first.rootY, lastRootY: last.rootY
  };
}

// ---------------------------------------------------------------------------
// Venue clip capture
// ---------------------------------------------------------------------------
async function runVenueClips(page, server, venueKey) {
  const def = VENUES[venueKey];
  const keys = def.keys.filter(k => !charFilter.length || charFilter.includes(k));
  const wantBird = venueKey === 'bar' && (!charFilter.length || charFilter.includes('bird'));
  const wantDog = venueKey === 'picnic' && (!charFilter.length || charFilter.includes('dalmatian'));
  if (!keys.length && !wantBird && !wantDog) return;
  console.log(`[clips] venue ${venueKey}: opening…`);
  const info = await OPEN_VENUE(page, server, venueKey);
  const audit0 = info;
  console.log(`[clips] ${venueKey}: actors ${info.actors.map(a => a.key).join(', ')}`);
  // Choose the record for each unique model key (prefer visible, else first).
  const chosen = {};
  for (const key of keys) {
    const candidates = info.actors.filter(a => a.key === key);
    const pick = candidates.find(a => a.visible) ?? candidates[0];
    if (pick) chosen[key] = pick;
    else console.warn(`[clips] missing actor key ${key} in ${venueKey}`);
  }
  // Stage hidden actors (waiters/visitors) at a clear visible spot beside the table.
  const stageByVenue = {
    bar: { pos: [-0.86, 0, -0.22], yaw: 0.85 },
    sushi: { pos: [0.85, 0, -0.30], yaw: -0.85 },
    bistro: { pos: [-3.05, 0, 1.05], yaw: 2.5 },
    picnic: { pos: [-0.95, 0, -0.30], yaw: 0.9 }
  };
  for (const key of Object.keys(chosen)) {
    const a = chosen[key];
    if (!a.visible) {
      const st = stageByVenue[venueKey];
      await page.evaluate(`(() => { const a = window.__audit; a.stageActor(${a.index}, ${JSON.stringify(st.pos)}, ${st.yaw}); return true; })()`);
    }
  }

  for (const key of keys) {
    const a = chosen[key];
    if (!a) continue;
    if (!a.visible) {
      await page.evaluate(`window.__audit.soloActor(${a.index})`);
    }
    const charDir = join(framesRoot, key);
    const clips = a.clips.filter(c => !clipFilter.length || clipFilter.includes(c) || clipFilter.includes(`${key}:${c}`));
    for (const clip of clips) {
      const dirEarly = join(framesRoot, key, clip);
      if (skipExisting && existsSync(join(dirEarly, `${phase}-sheet.jpg`)) &&
        (!clipFilter.length || true)) { console.log(`[skip] ${key}/${clip}`); continue; }
      const duration = a.durations[clip] ?? 1;
      const times = frameTimes(duration);
      // Seated base Idle uses the runtime seat IK; other clips are raw standing clips.
      const seatedRuntime = clip === 'Idle' && (key === 'cowgirl' || key === 'topete' || key === 'bia' || key === 'roxo'
        ? true : (a.activity === 'seated' || a.activity === 'eating' || a.activity === 'talking' || a.activity === 'listening'));
      const opts = seatedRuntime ? { seat: true } : {};
      // Compute mid-pose for the fixed close camera.
      const mid = JSON.parse(await page.evaluate(
        `window.__audit.poseClip(${a.index}, ${JSON.stringify(clip)}, ${times[Math.floor(times.length / 2)]}, ${JSON.stringify(opts)})`));
      const close = await page.evaluate(
        `window.__audit.pickClose(${a.index}, ${JSON.stringify(mid.center)})`);
      const { frames, samples } = await captureClipFrames(page, {
        actorIndex: a.index, clip, opts, times, closeCamera: close
      });
      const dir = join(charDir, clip);
      await mkdir(dir, { recursive: true });
      if (!noFrames) {
        for (let i = 0; i < frames.length; i++) {
          await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-eye.png`), frames[i].eye);
          await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-close.png`), frames[i].close);
        }
      }
      const sheetBytes = await buildSheet({ frames, dir, phaseName: phase });
      const summary = summarizeSamples(samples);
      const mkey = `${key}/${clip}`;
      metrics[mkey] = { ...(metrics[mkey] ?? {}), character: key, clip, venue: venueKey, source: 'glb',
        phase, seatedRuntime, times, closeCamera: close, sheet: `${phase}-sheet.jpg`, frames: samples.length,
        metrics: summary };
      await flushMetrics();
      console.log(`[clip] ${key}/${clip} (${duration.toFixed(2)}s, ${frames.length}f) minY ${summary.minY.min}..${summary.minY.max} seam ${summary.seam.angle.toFixed(2)}rad/${summary.seam.pos.toFixed(2)}m sheet ${Math.round(sheetBytes / 1024)}KB`);
    }
  }

  // Extra seated runtime sheets: seated idle only for characters that really
  // sit in their venue role (dates, bar guests). Standing roles (waiters,
  // vendors, dog walker) have no chair and are skipped instead of posing them
  // seated in mid-air.
  const seatedRoles = new Set(['cowgirl', 'topete', 'bia', 'roxo', 'barguest', 'barblond', 'parkredhead']);
  const seatStage = { bar: { parkredhead: { pos: [-0.62, 0, -3.641], yaw: Math.PI / 2 } } };
  for (const key of keys) {
    const a = chosen[key];
    if (!a) continue;
    if (seatStage[venueKey]?.[key] && a.activity !== 'seated' && a.activity !== 'eating'
      && a.activity !== 'talking' && a.activity !== 'listening') {
      const st = seatStage[venueKey][key];
      await page.evaluate(`(() => { const a = window.__audit; a.stageActor(${a.index}, ${JSON.stringify(st.pos)}, ${st.yaw}); return true; })()`);
    }
    if (seatedRoles.has(key) && (!clipFilter.length || clipFilter.includes('seated-idle')) &&
        !(skipExisting && existsSync(join(framesRoot, key, 'seated-idle', `${phase}-sheet.jpg`)))) {
      const dir = join(framesRoot, key, 'seated-idle');
      await mkdir(dir, { recursive: true });
      const times = frameTimes(a.durations.Idle ?? 3);
      const mid = JSON.parse(await page.evaluate(
        `window.__audit.poseClip(${a.index}, 'Idle', ${times[2]}, {"seat":true})`));
      const close = await page.evaluate(`window.__audit.pickClose(${a.index}, ${JSON.stringify(mid.center)})`);
      const { frames, samples } = await captureClipFrames(page, {
        actorIndex: a.index, clip: 'Idle', opts: { seat: true }, times, closeCamera: close
      });
      if (!noFrames) for (let i = 0; i < frames.length; i++) {
        await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-eye.png`), frames[i].eye);
        await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-close.png`), frames[i].close);
      }
      const sheetBytes = await buildSheet({ frames, dir, phaseName: phase });
      const summary = summarizeSamples(samples);
      metrics[`${key}/seated-idle`] = { ...(metrics[`${key}/seated-idle`] ?? {}), character: key, clip: 'seated-idle',
        venue: venueKey, source: 'runtime', phase, times, sheet: `${phase}-sheet.jpg`, frames: samples.length,
        metrics: summary };
      await flushMetrics();
      console.log(`[clip] ${key}/seated-idle (${frames.length}f) minY ${summary.minY.min}..${summary.minY.max} sheet ${Math.round(sheetBytes / 1024)}KB`);
    }
  }

  // Roxo's authored seated catalog clips used through ActionController:
  // masked to the upper body and layered over the floor-seat Idle + IK.
  if (keys.includes('roxo')) {
    const a = chosen.roxo;
    const map = {
      Seated_Shrug: 'shrug', Seated_Laugh: 'laugh', Seated_LookAway: 'look_away', Seated_Wave: 'wave',
      Seated_CrossArms: 'cross_arms', Seated_Point: 'point', Seated_CheckPhone: 'phone',
      Seated_Disgust: 'disgust', Seated_Idle_Shift: 'idle_shift', Seated_Pain_Head: 'pain',
      Seated_Dizzy: 'dizzy', Seated_LeanBack: 'leanback'
    };
    for (const [clip, tag] of Object.entries(map)) {
      if (clipFilter.length && !clipFilter.includes(clip) && !clipFilter.includes('runtime-seated')) continue;
      if (!a.clips.includes(clip)) continue;
      const dir = join(framesRoot, 'roxo', 'runtime-' + tag);
      if (skipExisting && existsSync(join(dir, `${phase}-sheet.jpg`))) continue;
      await mkdir(dir, { recursive: true });
      const duration = a.durations[clip] ?? 2;
      const times = frameTimes(duration);
      const mid = JSON.parse(await page.evaluate(
        `window.__audit.poseClip(${a.index}, ${JSON.stringify(clip)}, ${times[2]}, {"seat":true,"base":true,"maskUpper":true})`));
      const close = await page.evaluate(`window.__audit.pickClose(${a.index}, ${JSON.stringify(mid.center)})`);
      const { frames, samples } = await captureClipFrames(page, {
        actorIndex: a.index, clip, opts: { seat: true, base: true, maskUpper: true }, times, closeCamera: close
      });
      if (!noFrames) for (let i = 0; i < frames.length; i++) {
        await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-eye.png`), frames[i].eye);
        await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-close.png`), frames[i].close);
      }
      const sheetBytes = await buildSheet({ frames, dir, phaseName: phase });
      const summary = summarizeSamples(samples);
      metrics[`roxo/runtime-${tag}`] = { ...(metrics[`roxo/runtime-${tag}`] ?? {}), character: 'roxo',
        clip: 'runtime-' + tag, source: clip, venue: venueKey, phase, times, sheet: `${phase}-sheet.jpg`,
        frames: samples.length, metrics: summary };
      await flushMetrics();
      console.log(`[clip] roxo/runtime-${tag} (${frames.length}f) sheet ${Math.round(sheetBytes / 1024)}KB`);
    }
  }

  // Dog clips (picnic).
  if (venueKey === 'picnic' && info.hasDog && (!charFilter.length || charFilter.includes('dalmatian'))) {
    for (const clip of ['Idle', 'Sit', 'Wag', 'Walk', 'Squat']) {
      if (clipFilter.length && !clipFilter.includes(clip) && !clipFilter.includes('dalmatian:' + clip)) continue;
      const dogDir = join(framesRoot, 'dalmatian', clip);
      if (skipExisting && existsSync(join(dogDir, `${phase}-sheet.jpg`))) continue;
      // Durations from the action's clip.
      const durVal = await page.evaluate(`window.__audit.qa.dog.clips[${JSON.stringify(clip)}].getClip().duration`);
      const times = frameTimes(durVal);
      const mid = JSON.parse(await page.evaluate(`window.__audit.poseDog(${JSON.stringify(clip)}, ${times[2]})`));
      // Small animal: closer camera ring
      const target = mid.center;
      const dxp = audit0.cam[0] - target[0], dzp = audit0.cam[2] - target[2];
      const Lp = Math.hypot(dxp, dzp) || 1;
      const sideX = -dzp / Lp, sideZ = dxp / Lp;
      const close = { cam: [target[0] + dxp / Lp * 1.45 + sideX * .45, target[1] + .42, target[2] + dzp / Lp * 1.45 + sideZ * .45], target };
      // Use pickClose on a raycast against scene? pickClose is actor-based; use eye target as dog center.
      const frames = [], samples = [];
      for (const t of times) {
        const sample = JSON.parse(await page.evaluate(`window.__audit.poseDog(${JSON.stringify(clip)}, ${t})`));
        samples.push(sample);
        await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(sample.center)}); return true; })()`);
        await settle(page);
        const eye = await cropEyePNG(await page.screenshot());
        await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(close.cam)}, ${JSON.stringify(target)}); return true; })()`);
        await settle(page);
        const closeBuf = await cropEyePNG(await page.screenshot());
        frames.push({ time: t, eye, close: closeBuf });
      }
      const dir = join(framesRoot, 'dalmatian', clip);
      await mkdir(dir, { recursive: true });
      if (!noFrames) for (let i = 0; i < frames.length; i++) {
        await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-eye.png`), frames[i].eye);
        await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-close.png`), frames[i].close);
      }
      const sheetBytes = await buildSheet({ frames, dir, phaseName: phase });
      const minYs = samples.map(s => s.minY);
      metrics[`dalmatian/${clip}`] = { ...(metrics[`dalmatian/${clip}`] ?? {}), character: 'dalmatian', clip,
        venue: 'picnic', source: 'glb', phase, times, frames: samples.length, sheet: `${phase}-sheet.jpg`,
        metrics: { minY: { min: round(Math.min(...minYs)), max: round(Math.max(...minYs)) },
          height: { min: round(Math.min(...samples.map(s => s.maxY - s.minY))), max: round(Math.max(...samples.map(s => s.maxY - s.minY))) } } };
      await flushMetrics();
      console.log(`[clip] dalmatian/${clip} (${frames.length}f) minY ${Math.min(...minYs)}..${Math.max(...minYs)} sheet ${Math.round(sheetBytes / 1024)}KB`);
    }
  }

  // Bird clips (bar; all 12 clips on the thief).
  if (venueKey === 'bar' && info.birds > 0 && (!charFilter.length || charFilter.includes('bird'))) {
    const birdClips = await page.evaluate(`(() => {
      const b = window.__audit.qa.birdActors[0];
      return JSON.stringify({ clips: [...b.animator.clips.keys()].map(name => ({ name, duration: b.animator.duration(name) })) });
    })()`).then(JSON.parse);
    await page.evaluate('window.__audit.showOnlyBird(0)');
    const actor = info.actors.find(a => a.key === 'cowgirl');
    if (actor) await page.evaluate('window.__audit.qa.actors.forEach((r,i)=>{ if(i!==0) r.actor.visible=false; }); true');
    for (const { name, duration } of birdClips.clips) {
      if (clipFilter.length && !clipFilter.includes(name) && !clipFilter.includes('bird:' + name)) continue;
      if (skipExisting && existsSync(join(framesRoot, 'bird', name, `${phase}-sheet.jpg`))) continue;
      const times = frameTimes(duration);
      const mid = JSON.parse(await page.evaluate(`window.__audit.poseBird(0, ${JSON.stringify(name)}, ${times[2]})`));
      const target = mid.center;
      const dxp = audit0.cam[0] - target[0], dzp = audit0.cam[2] - target[2];
      const Lp = Math.hypot(dxp, dzp) || 1;
      const close = { cam: [target[0] + dxp / Lp * .30, target[1] + .05, target[2] + dzp / Lp * .30], target };
      const frames = [], samples = [];
      for (const t of times) {
        const sample = JSON.parse(await page.evaluate(`window.__audit.poseBird(0, ${JSON.stringify(name)}, ${t})`));
        samples.push(sample);
        await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(sample.center)}); return true; })()`);
        await settle(page);
        const eye = await cropEyePNG(await page.screenshot());
        await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(close.cam)}, ${JSON.stringify(target)}); return true; })()`);
        await settle(page);
        const closeBuf = await cropEyePNG(await page.screenshot());
        frames.push({ time: t, eye, close: closeBuf });
      }
      const dir = join(framesRoot, 'bird', name);
      await mkdir(dir, { recursive: true });
      if (!noFrames) for (let i = 0; i < frames.length; i++) {
        await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-eye.png`), frames[i].eye);
        await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-close.png`), frames[i].close);
      }
      const sheetBytes = await buildSheet({ frames, dir, phaseName: phase });
      const minYs = samples.map(s => s.minY);
      metrics[`bird/${name}`] = { ...(metrics[`bird/${name}`] ?? {}), character: 'bird', clip: name,
        venue: 'bar', source: 'glb', phase, times, frames: samples.length, sheet: `${phase}-sheet.jpg`,
        metrics: { minY: { min: round(Math.min(...minYs)), max: round(Math.max(...minYs)) },
          height: { min: round(Math.min(...samples.map(s => s.maxY - s.minY))), max: round(Math.max(...samples.map(s => s.maxY - s.minY))) } } };
      await flushMetrics();
      console.log(`[clip] bird/${name} (${frames.length}f) sheet ${Math.round(sheetBytes / 1024)}KB`);
    }
  }

  await page.evaluate('window.__audit?.restoreStaged?.(); true');
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
await mkdir(out, { recursive: true });

async function withBrowser(fn) {
  const trees = headlessTrees();
  if (trees >= 2) {
    console.error(`Refusing to launch: ${trees} headless Chromium trees already running.`);
    process.exitCode = 3;
    return;
  }
  const server = await serveDist(join(root, 'dist'), 0);
  let browser, page;
  try {
    const port = 9600 + Math.floor(Math.random() * 300);
    browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
    page = await openPage(port, 'about:blank', {
      onLog: text => {
        if (/^EXCEPTION/.test(text)) console.log('[page]', text.slice(0, 500));
      }
    });
    await fn(page, server);
  } finally {
    await page?.close().catch(() => {});
    browser?.close();
    server.close();
  }
}

try {
  if (mode === 'clips' || mode === 'all') {
    const venueList = venueFilter.length ? venueFilter : only && VENUES[only] ? [only] : Object.keys(VENUES);
    const venues = venueList.filter(v => VENUES[v]);
    await withBrowser(async (page, server) => {
      for (const venueKey of venues) await runVenueClips(page, server, venueKey);
    });
  }
  if (mode === 'scenarios' || mode === 'all') {
    const scenarios = await import('./animation-audit-scenarios.mjs').catch(() => null);
    if (scenarios) {
      // scenarios are run by the companion path below in a browser session
      await withBrowser(async (page, server) => {
        await scenarios.runScenarios({ page, server, root, out, framesRoot, phase, option, flag, openVenue: OPEN_VENUE,
          withBrowser, cropEyePNG, buildSheet, settle, sleep, DT, venueFilter, charFilter, clipFilter,
          metrics, writeMetrics: async () => writeFile(manifestPath, JSON.stringify(metrics, null, 2)), scenarioFilter });
      });
    } else console.log('[scenarios] module not present yet');
  }
} finally {
  await mkdir(out, { recursive: true });
  await writeFile(manifestPath, JSON.stringify(metrics, null, 2));
  console.log(`[metrics] wrote ${Object.keys(metrics).length} entries to ${manifestPath}`);
}
