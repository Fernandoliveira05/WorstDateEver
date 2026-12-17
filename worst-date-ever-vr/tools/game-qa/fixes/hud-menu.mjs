#!/usr/bin/env node
// Headless check for the date HUD vs menu layout and the "no event titles"
// rule, on desktop and in emulated VR (IWER Quest 3 via ?xremu=1).
//
//   npm run build
//   node tools/game-qa/fixes/hud-menu.mjs --dist dist
//     [--out docs/fixes/hud-menu] [--prefix after] [--report-only]
//     [--venues picnic,bar,sushi,bistro] [--modes desktop,vr]
//
// For each mode and venue it opens the date, steps to dialogue and captures
// the player's-eye view for:
//   hud-menu     captions + action cards + relationship/timer HUD (+ VR hint)
//   objectives   the objectives panel held open alongside the same HUD
//   pause-menu   the 3D pause menu open
//   event-*      an event in progress (dog poop, bird heist, choice window, QTE)
//
// Every scenario computes the screen-space rectangles (NDC) of every visible
// HUD panel and every visible menu surface, asserts no HUD/menu rectangle
// intersects in either stereo eye (or the desktop camera), asserts all visible
// UI stays inside the view, and asserts no event title, notice, countdown or
// flash is visible during events. `--report-only` reports failures without a
// non-zero exit (used to capture the "before" evidence).

import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';
import { DATE_HUD } from '../../../src/date/hud-layout.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const flag = name => args.includes('--' + name);

const here = new URL('.', import.meta.url).pathname;
const projectRoot = resolve(here, '../../..');
const dist = resolve(projectRoot, option('dist', 'dist'));
const out = resolve(projectRoot, option('out', 'docs/fixes/hud-menu'));
const prefix = option('prefix', 'after');
const reportOnly = flag('report-only');
const venues = (option('venues', 'picnic,bar,sushi,bistro') || '').split(',').filter(Boolean);
const modes = (option('modes', 'desktop,vr') || '').split(',').filter(Boolean);
const xrInput = option('xrinput', '');

const DT = 1 / 30;

// Titles/announcements from the old event presentation. None of these may be
// visible as text while an event is on screen. Also catches the generic event
// notice, QTE heading, cue sub-label and countdown phrasing.
const FORBIDDEN_EVENT_TEXT =
  /PÁSSARO\s+SAFADO|CACHORRO\s+FEZ\s+COCÔ|ÁGUA\s+DERRAMADA|PEDIDO\s+ERRADO|GARGALHADA\s+NA\s+MESA\s+AO\s+LADO|PORTA\s+EMPERRADA|CARDÁPIO\s+CAIU|VISITA\s+INESPERADA|EVENTO\s*·|MOMENTO\s+CRÍTICO|ALGO\s+ACONTECEU/;
const FORBIDDEN_EVENT_TEXT_INSENSITIVE =
  /Pássaro(?:s)?\s+Safado(?:s)?|escolha uma reação|\b\d+\s*s\s+para decidir/i;
const forbiddenEventText = text =>
  FORBIDDEN_EVENT_TEXT.test(text) || FORBIDDEN_EVENT_TEXT_INSENSITIVE.test(text);

const INSPECT = `(() => {
  const w = window.__wde;
  const scene = w.scene.object3D;
  const THREE = window.AFRAME.THREE;
  scene.updateMatrixWorld(true);
  const xr = w.scene.renderer?.xr;
  const xrCam = xr?.isPresenting ? xr.getCamera() : null;
  const cams = xrCam?.cameras?.length ? xrCam.cameras : [w.scene.camera];
  for (const cam of cams) cam.updateMatrixWorld(true);

  function rectOf(mesh, cam) {
    mesh.updateWorldMatrix(true, false);
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    let l = Infinity, r = -Infinity, t = -Infinity, b = Infinity;
    for (const x of [bb.min.x, bb.max.x])
      for (const y of [bb.min.y, bb.max.y])
        for (const z of [bb.min.z, bb.max.z]) {
          const p = new THREE.Vector3(x, y, z).applyMatrix4(mesh.matrixWorld).project(cam);
          l = Math.min(l, p.x); r = Math.max(r, p.x);
          b = Math.min(b, p.y); t = Math.max(t, p.y);
        }
    return { l, r, t, b };
  }
  function anglesOf(mesh, cam) {
    mesh.updateWorldMatrix(true, false);
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    const inv = new THREE.Matrix4().copy(cam.matrixWorld).invert();
    let azMin = Infinity, azMax = -Infinity, elMin = Infinity, elMax = -Infinity;
    for (const x of [bb.min.x, bb.max.x])
      for (const y of [bb.min.y, bb.max.y])
        for (const z of [bb.min.z, bb.max.z]) {
          const p = new THREE.Vector3(x, y, z).applyMatrix4(mesh.matrixWorld).applyMatrix4(inv);
          if (-p.z <= .01) continue;
          const az = Math.atan2(p.x, -p.z) * 180 / Math.PI;
          const el = Math.atan2(p.y, Math.hypot(p.x, p.z)) * 180 / Math.PI;
          azMin = Math.min(azMin, az); azMax = Math.max(azMax, az);
          elMin = Math.min(elMin, el); elMax = Math.max(elMax, el);
        }
    return Number.isFinite(azMin) ? { azMin, azMax, elMin, elMax } : null;
  }
  const union = (a, b) => !a ? b : !b ? a : {
    l: Math.min(a.l, b.l), r: Math.max(a.r, b.r),
    t: Math.max(a.t, b.t), b: Math.min(a.b, b.b)
  };
  const unionAngles = (a, b) => !a ? b : !b ? a : {
    azMin: Math.min(a.azMin, b.azMin), azMax: Math.max(a.azMax, b.azMax),
    elMin: Math.min(a.elMin, b.elMin), elMax: Math.max(a.elMax, b.elMax)
  };
  const roundAngles = a => a && Object.fromEntries(Object.entries(a)
    .map(([k, v]) => [k, +v.toFixed(2)]));
  const round = rect => Object.fromEntries(Object.entries(rect)
    .map(([k, v]) => [k, +v.toFixed(3)]));
  function isShown(node) {
    for (let p = node; p; p = p.parent) if (!p.visible) return false;
    const op = node.material?.opacity;
    return !(op !== undefined && op <= .01);
  }
  function meshes(root) {
    const list = [];
    root.traverseVisible(n => {
      if (!n.isMesh) return;
      if (n.material?.opacity <= .01) return;
      list.push(n);
    });
    return list;
  }
  function worldSize(mesh) {
    const p = mesh.geometry?.parameters;
    const scale = mesh.getWorldScale(new THREE.Vector3());
    if (p?.width !== undefined && p?.height !== undefined)
      return { w: +(p.width * scale.x).toFixed(3), h: +(p.height * scale.y).toFixed(3) };
    const box = new THREE.Box3().setFromObject(mesh);
    const size = box.getSize(new THREE.Vector3());
    return { w: +size.x.toFixed(3), h: +size.y.toFixed(3) };
  }
  function worldPos(mesh) {
    return mesh.getWorldPosition(new THREE.Vector3()).toArray().map(v => +v.toFixed(3));
  }

  const hud = [];
  const menu = [];
  const eventUi = [];
  const hudByLabel = new Map();
  const pushHud = (label, rects, angles, node) => {
    if (!rects?.length) return;
    const prior = hudByLabel.get(label);
    if (prior) {
      prior.rects = prior.rects.map((rect, eye) => round(union(rect, rects[eye])));
      prior.angles = prior.angles.map((angle, eye) => roundAngles(unionAngles(angle, angles?.[eye])));
      Object.assign(prior, prior.rects[0]);
      return;
    }
    const entry = { label, ...round(rects[0]), rects: rects.map(round),
      angles: (angles ?? []).map(roundAngles),
      pos: worldPos(node), size: worldSize(node) };
    hudByLabel.set(label, entry);
    hud.push(entry);
  };
  const addHud = (label, root) => {
    if (!isShown(root)) return;
    const rootMeshes = meshes(root);
    const rects = rootMeshes.length ? cams.map(cam => {
      let rect = null;
      for (const mesh of rootMeshes) rect = union(rect, rectOf(mesh, cam));
      return rect;
    }) : [];
    const angles = rootMeshes.length ? cams.map(cam => {
      let angle = null;
      for (const mesh of rootMeshes) angle = unionAngles(angle, anglesOf(mesh, cam));
      return angle;
    }) : [];
    const node = rootMeshes[0] ?? root;
    pushHud(label, rects, angles, node);
  };

  const classifyPlane = node => {
    if (node.name) return node.name;
    const p = node.geometry?.parameters;
    if (!p) return 'HUD panel';
    if (Math.abs(p.width - 1.30) < .01) return 'Captions panel';
    if (Math.abs(p.width - 1.23) < .01) return 'Caption';
    if (Math.abs(p.width - 1.02) < .01) return 'VR pause hint';
    if (Math.abs(p.width - .40) < .01) return 'Speaker tab';
    if (Math.abs(p.width - 1.18) < .01) return 'Player caption';
    if (Math.abs(p.width - 1.05) < .01) return 'Status';
    if (Math.abs(p.width - 1.03) < .01) return 'Order status';
    if (Math.abs(p.width - .62) < .01) return 'Mic meter';
    if (Math.abs(p.width - .29333) < .005) return 'Timer';
    if (Math.abs(p.width - .38) < .005) return 'Notebook hint';
    if (Math.abs(p.width - .69333) < .005) return 'Objectives';
    if (Math.abs(p.width - .62667) < .005) return 'Objective toast';
    if (Math.abs(p.width - .66667) < .005) return 'Requirement notice';
    if (Math.abs(p.width - .22) < .005) return 'Relationship toast';
    return node.name || ('HUD plane ' + p.width);
  };

  // Camera-attached date HUD and VR hints.
  const cameraEntity = w.camera.object3D;
  const cameraHudChildren = [];
  for (const child of cameraEntity.children) {
    if (child.name === 'Date HUD anchor') cameraHudChildren.push(...child.children);
    else cameraHudChildren.push(child);
  }
  for (const child of cameraHudChildren) {
    if (!isShown(child)) continue;
    if (child.name === 'venue-cinematic-caption') {
      for (const node of child.children) {
        if (!isShown(node) || !node.isMesh) continue;
        let label = classifyPlane(node);
        if (['Captions panel', 'Caption'].includes(label)) label = 'Captions panel';
        pushHud(label, cams.map(cam => rectOf(node, cam)),
          cams.map(cam => anglesOf(node, cam)), node);
      }
      continue;
    }
    if (child.name === 'Venue microphone status') continue;
    if (child.parent?.name === 'Date microphone status') continue;
    if (!child.isMesh) continue;
    const plane = child.geometry?.parameters;
    // Full-screen tint/fade planes (QTE shade, scene fade) are world overlays,
    // not readable HUD panels.
    if (plane && (plane.width > 1.3 || plane.height > .5)) continue;
    const label = classifyPlane(child);
    const eventName = ['Venue event marker', 'Venue event notice', 'Venue qte timer', 'Venue event flash'].includes(child.name);
    if (eventName) {
      eventUi.push({ name: child.name, visible: true, opacity: child.material?.opacity ?? null,
        text: child.userData?.lastText ?? null, eyebrow: child.userData?.lastEyebrow ?? null });
    }
    pushHud(label, cams.map(cam => rectOf(child, cam)),
      cams.map(cam => anglesOf(child, cam)), child);
  }

  // World-anchored extras on the stage (skill tutorial if open, or the old
  // world-anchored relationship bars before the HUD layout fix).
  const activeGroup = w.date.active().group;
  for (const name of ['Skill tutorial', 'Date feelings']) {
    const node = activeGroup.getObjectByName(name);
    if (node && isShown(node) && !cameraEntity.children.includes(node)) addHud(name, node);
  }

  // Visible action menu cards around the date.
  const choices = activeGroup.getObjectByName('venue-event-choices');
  for (const card of choices?.children ?? []) {
    if (!isShown(card)) continue;
    if ((card.userData.background?.material?.opacity ?? 0) <= .02) continue;
    const cardMeshes = meshes(card).filter(m => (m.material?.opacity ?? 1) > .02);
    if (!cardMeshes.length) continue;
    const rects = cams.map(cam => {
      let rect = null;
      for (const mesh of cardMeshes) rect = union(rect, rectOf(mesh, cam));
      return rect;
    });
    const angles = cams.map(cam => {
      let angle = null;
      for (const mesh of cardMeshes) angle = unionAngles(angle, anglesOf(mesh, cam));
      return angle;
    });
    const text = card.userData.label?.userData?.lastText ?? card.userData.text ?? card.userData.key;
    const scale = card.getWorldScale(new THREE.Vector3());
    menu.push({ kind: 'action-card', label: String(text || card.userData.key), key: card.userData.key,
      ...round(rects[0]), rects: rects.map(round), angles: angles.map(roundAngles),
      pos: worldPos(card),
      size: { w: +((card.userData.width ?? 0) * scale.x).toFixed(3),
        h: +(.18 * scale.y).toFixed(3) } });
  }

  // 3D pause menu: union of its visible surfaces.
  const menu3d = scene.getObjectByName('Menu 3D');
  if (menu3d?.visible) {
    const menuMeshes = meshes(menu3d);
    if (menuMeshes.length) {
      const rects = cams.map(cam => {
        let rect = null;
        for (const mesh of menuMeshes) rect = union(rect, rectOf(mesh, cam));
        return rect;
      });
      const angles = cams.map(cam => {
        let angle = null;
        for (const mesh of menuMeshes) angle = unionAngles(angle, anglesOf(mesh, cam));
        return angle;
      });
      const box = new THREE.Box3().setFromObject(menu3d);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      menu.push({ kind: 'pause-menu', label: 'Menu 3D', ...round(rects[0]), rects: rects.map(round),
        angles: angles.map(roundAngles), pos: center.toArray().map(v => +v.toFixed(3)),
        size: { w: +size.x.toFixed(3), h: +size.y.toFixed(3) } });
    }
  }

  // Every visible text mesh in the scene (for the no-event-title rule).
  const visibleTexts = [];
  scene.traverseVisible(node => {
    if (!node.isMesh || !isShown(node)) return;
    const text = node.userData?.lastText;
    const eyebrow = node.userData?.lastEyebrow;
    if (text === undefined && eyebrow === undefined) return;
    visibleTexts.push({ name: node.name || '', parent: node.parent?.name || '',
      text: typeof text === 'string' ? text : String(text ?? ''),
      eyebrow: eyebrow === null || eyebrow === undefined ? null : String(eyebrow) });
  });

  // Rect intersection between every pair of visible UI panels (HUD-HUD,
  // HUD-menu and menu-menu) in every rendered eye, and viewport containment.
  const allItems = [
    ...hud.map(item => ({ ...item, kind: 'hud' })),
    ...menu.map(item => ({ ...item, kind: item.kind || 'menu' }))
  ];
  const overlaps = [];
  const seen = new Set();
  for (let i = 0; i < allItems.length; i++) for (let j = i + 1; j < allItems.length; j++) {
    const first = allItems[i], second = allItems[j];
    for (let eye = 0; eye < cams.length; eye++) {
      const a = first.rects[eye], b = second.rects[eye];
      if (!a || !b) continue;
      const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
      const oy = Math.min(a.t, b.t) - Math.max(a.b, b.b);
      if (ox > .002 && oy > .002) {
        const key = first.label + '|' + second.label + '|' + eye;
        if (seen.has(key)) continue;
        seen.add(key);
        overlaps.push({ a: first.label, b: second.label,
          aKind: first.kind, bKind: second.kind, eye,
          overlapX: +ox.toFixed(3), overlapY: +oy.toFixed(3) });
      }
    }
  }
  const outOfView = [];
  const outSeen = new Set();
  for (const item of [...hud.map(h => ({ kind: 'hud', ...h })), ...menu]) {
    item.rects?.forEach((rect, eye) => {
      if (rect.l < -1.002 || rect.r > 1.002 || rect.b < -1.002 || rect.t > 1.002) {
        const key = item.kind + '|' + item.label + '|' + eye;
        if (outSeen.has(key)) return;
        outSeen.add(key);
        outOfView.push({ kind: item.kind, label: item.label, eye, rect });
      }
    });
  }

  const view = w.date.getView();
  return {
    hud, menu, overlaps, outOfView, visibleTexts, eventUi,
    eyes: cams.length,
    phase: view?.session?.phase ?? null,
    beat: view?.beat ? { id: view.beat.definition.id, phase: view.beat.phase } : null,
    choices: view?.choices?.map(choice => choice.id) ?? [],
    caption: view?.caption ?? null
  };
})()`;

async function evaluateGesture(page, expression) {
  const result = await page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  if (result.exceptionDetails) {
    const d = result.exceptionDetails;
    throw new Error((d.exception?.description || d.text || 'gesture evaluate failed').slice(0, 2000));
  }
  return result.result?.value;
}

async function capture(page, name, outDir) {
  await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const file = join(outDir, name + '.png');
  await writeFile(file, await page.screenshot());
  return file;
}

async function inspect(page) {
  await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  return page.evaluate(INSPECT);
}

function forbiddenVisible(result) {
  const hits = [];
  for (const item of result.eventUi ?? []) hits.push({ object: item.name, ...item });
  for (const item of result.visibleTexts ?? []) {
    const haystack = [item.text, item.eyebrow].filter(Boolean).join(' ');
    if (!haystack) continue;
    if (forbiddenEventText(haystack))
      hits.push({ object: item.name || item.parent, text: item.text, eyebrow: item.eyebrow });
  }
  return hits;
}

const checks = [];
const artefactFiles = [];
const observations = {};
const check = (name, pass, detail) => {
  checks.push({ name, pass: Boolean(pass), detail });
  return Boolean(pass);
};

async function settleVR(page) {
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('Boolean(window.__wde.date.active())', 180000, 'date active');
  await evaluateGesture(page, `document.getElementById('enter-vr')?.click()`);
  await page.waitFor('!!window.__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(700);
  // Freeze the real-time main tick after entering so the VR pause hint stays
  // visible and every scenario is deterministic.
  await page.evaluate(`(() => { const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component) component.tick = function () {};
    return true; })()`);
  await page.evaluate(`(async () => {
    const { date } = window.__wde;
    window.__wde.menu?.close?.();
    for (let i = 0; date.starting() && i < 600; i++) {
      date.tick(${DT});
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    for (let i = 0; i < 540; i++) date.tick(${DT});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 1500; i++) date.tick(${DT});
    if (date.getView().session.phase !== 'dialogue')
      throw new Error('the date never reached dialogue: ' + date.getView().session.phase);
    for (let i = 0; i < 6; i++) date.tick(${DT});
    return true;
  })()`);
}

async function settleDesktop(page) {
  await page.waitFor('!!window.__wde?.scene', 180000, 'window.__wde');
  await page.evaluate(`(() => {
    window.__wde.menu?.close?.();
    const g = window.__wde.scene.object3D.getObjectByName('Menu 3D'); if (g) g.visible = false;
    return true;
  })()`);
  const started = Date.now();
  for (let i = 0; !(await page.evaluate('!!window.__wde?.date?.active?.()')); i++) {
    if (Date.now() - started > 180000) throw new Error('the date never became active');
    if (i % 8 === 0) {
      for (const type of ['mousePressed', 'mouseReleased'])
        await page.send('Input.dispatchMouseEvent', { type, x: 640, y: 420, button: 'left', clickCount: 1 });
    }
    await sleep(250);
  }
  await page.evaluate(`(async () => {
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom'];
    if (component) component.tick = function () {};
    const { date } = window.__wde;
    for (let i = 0; date.starting() && i < 600; i++) {
      date.tick(${DT});
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    for (let i = 0; i < 540; i++) date.tick(${DT});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 1500; i++) date.tick(${DT});
    if (date.getView().session.phase !== 'dialogue')
      throw new Error('the date never reached dialogue: ' + date.getView().session.phase);
    for (let i = 0; i < 6; i++) date.tick(${DT});
    return true;
  })()`);
}

async function runScenario(page, context, mode, venue, name) {
  const data = await inspect(page);
  const shot = await capture(page, `${prefix}-${mode}-${venue}-${name}`, context.out);
  artefactFiles.push(shot);
  const peripheralState = { 'hud-menu': 'hud', objectives: 'objectives', 'event-choice': 'event-choice' }[name];
  if (prefix === 'after' && peripheralState) {
    const peripheralFile = join(context.out, `peripheral-${mode}-${venue}-${peripheralState}.png`);
    await copyFile(shot, peripheralFile);
    artefactFiles.push(peripheralFile);
  }
  const badText = forbiddenVisible(data);
  const cone = DATE_HUD.centralCone;
  const isObjectives = item => ['Objectives HUD', 'Objectives'].includes(item.label);
  const centralIntrusions = [];
  const intrusionsSeen = new Set();
  for (const item of [
    ...data.hud.map(h => ({ ...h, kind: 'hud' })),
    ...data.menu
  ]) {
    if (isObjectives(item) || item.kind === 'pause-menu') continue;
    (item.angles ?? []).forEach((angles, eye) => {
      if (!angles) return;
      if (angles.azMax > -cone.halfAzimuthDeg && angles.azMin < cone.halfAzimuthDeg &&
          angles.elMax > cone.bottomElevationDeg && angles.elMin < cone.topElevationDeg) {
        const key = item.label + '|' + eye;
        if (intrusionsSeen.has(key)) return;
        intrusionsSeen.add(key);
        centralIntrusions.push({ label: item.label, kind: item.kind, eye, angles });
      }
    });
  }
  const objectivesItem = data.hud.find(isObjectives);
  const objectivesCenter = objectivesItem?.angles?.map((angles, eye) => angles ? {
    eye, az: +((angles.azMin + angles.azMax) / 2).toFixed(2),
    el: +((angles.elMin + angles.elMax) / 2).toFixed(2)
  } : null).filter(Boolean) ?? null;
  observations[mode][venue][name] = {
    shot, hud: data.hud, menu: data.menu, overlaps: data.overlaps,
    outOfView: data.outOfView, centralIntrusions, objectivesCenter,
    eventAnnouncements: badText, beat: data.beat,
    visibleHud: data.hud.map(item => item.label),
    visibleMenu: data.menu.map(item => item.label),
    visibleTexts: data.visibleTexts.filter(item =>
      forbiddenEventText([item.text, item.eyebrow].filter(Boolean).join(' ')))
  };
  check(`${mode}/${venue}/${name}: no visible HUD, menu, hint or subtitle panels overlap`,
    data.overlaps.length === 0, data.overlaps);
  check(`${mode}/${venue}/${name}: visible HUD panels and menu stay inside the view`,
    data.outOfView.length === 0, data.outOfView);
  check(`${mode}/${venue}/${name}: peripheral HUD stays out of the central gaze cone`,
    centralIntrusions.length === 0, { cone, centralIntrusions });
  if (name === 'objectives') {
    check(`${mode}/${venue}/objectives: objectives panel is present and centred in front`,
      Boolean(objectivesCenter) && objectivesCenter.length > 0 &&
      objectivesCenter.every(center => Math.abs(center.az) <= 4 && Math.abs(center.el) <= 4),
      objectivesCenter);
  }
  if (name.startsWith('event-')) {
    check(`${mode}/${venue}/${name}: no event title, notice, countdown or flash is visible`,
      badText.length === 0, badText);
    if (name === 'event-dog' || name === 'event-bird') {
      const expected = name === 'event-dog' ? 'dog_poop' : 'bird_heist';
      check(`${mode}/${venue}/${name}: the event beat is active`,
        data.beat?.id === expected, data.beat);
      const caption = data.hud.find(item => ['Caption', 'Captions panel'].includes(item.label));
      check(`${mode}/${venue}/${name}: the date's normal speech subtitle stays visible`,
        Boolean(caption) && Boolean(data.caption), { caption: data.caption, hud: caption });
    }
    if (name === 'event-choice') {
      const cards = data.menu.filter(item => item.kind === 'action-card');
      check(`${mode}/${venue}/${name}: event choices are still offered through the menu`,
        cards.length >= 2 && data.choices.length >= 2, { cards: cards.map(c => c.label), choices: data.choices });
    }
  }
  if (mode === 'vr' && name !== 'pause-menu') {
    check(`${mode}/${venue}/${name}: the VR pause hint is visible and clear of the HUD`,
      data.hud.some(item => item.label === 'VR pause hint'), data.hud.map(item => item.label));
  }
  return data;
}

async function runVenue(page, context, mode, venue) {
  const zone = observations[mode][venue] = {};
  const started = Date.now();
  try {
    await runScenario(page, context, mode, venue, 'hud-menu');

    await page.evaluate(`(() => {
      const { date } = window.__wde;
      date.active().setObjectivesHeld('qa', true);
      for (let i = 0; i < 3; i++) date.tick(${DT});
      return true;
    })()`);
    await runScenario(page, context, mode, venue, 'objectives');

    await page.evaluate(`(() => {
      const w = window.__wde;
      w.date.active().setObjectivesHeld('qa', false);
      for (let i = 0; i < 2; i++) w.date.tick(${DT});
      w.menu.show();
      const xrCam = w.scene.renderer?.xr?.isPresenting ? w.scene.renderer.xr.getCamera()?.cameras?.[0] : null;
      w.menu.follow(xrCam ?? w.scene.camera, Boolean(w.scene.xrSession));
      return true;
    })()`);
    await runScenario(page, context, mode, venue, 'pause-menu');

    await page.evaluate(`(() => {
      const w = window.__wde;
      w.menu.close();
      for (let i = 0; i < 3; i++) w.date.tick(${DT});
      return true;
    })()`);

    if (venue === 'picnic') {
      // Park dates have QTE disabled, so water_spill resolves to the normal
      // choice window with event choices in the peripheral menu.
      await page.evaluate(`(() => {
        const { date } = window.__wde;
        if (!date.voice().openBeat('water_spill')) throw new Error('could not open water_spill');
        for (let i = 0; i < 172; i++) date.tick(${DT});
        if (date.getView().beat?.phase !== 'choice_window')
          throw new Error('water_spill never reached the choice window');
        return true;
      })()`);
      await runScenario(page, context, mode, venue, 'event-choice');

      await page.evaluate(`(() => {
        const { date } = window.__wde;
        date.voice().choose('help');
        for (let i = 0; i < 210; i++) date.tick(${DT});
        if (!date.voice().openBeat('dog_poop')) throw new Error('could not open dog_poop');
        date.active().dogEventQA().force(3);
        for (let i = 0; i < 82; i++) date.tick(${DT});
        if (date.getView().beat?.definition?.id !== 'dog_poop')
          throw new Error('dog_poop beat is not active');
        return true;
      })()`);
      await runScenario(page, context, mode, venue, 'event-dog');
      await page.evaluate('window.__wde.date.active().dogEventQA().force(null)');
    } else if (venue === 'bar') {
      await page.evaluate(`(() => {
        const { date } = window.__wde;
        if (!date.voice().openBeat('loud_guest')) throw new Error('could not open loud_guest');
        for (let i = 0; i < 172; i++) date.tick(${DT});
        if (date.getView().beat?.phase !== 'choice_window')
          throw new Error('loud_guest never reached the choice window');
        return true;
      })()`);
      await runScenario(page, context, mode, venue, 'event-choice');

      await page.evaluate(`(() => {
        const { date } = window.__wde;
        date.voice().choose('ignore');
        for (let i = 0; i < 210; i++) date.tick(${DT});
        const qa = date.active().birdHeistQA();
        if (!qa.start()) throw new Error('birdHeistQA().start() returned false');
        let reached = false;
        for (let i = 0; i < 900; i++) {
          date.tick(${DT});
          const state = qa.state();
          if (state.phase === 'flee' && state.windowOpen) { reached = true; break; }
        }
        if (!reached) throw new Error('bird heist never opened its reaction window');
        for (let i = 0; i < 24; i++) date.tick(${DT});
        return true;
      })()`);
      await runScenario(page, context, mode, venue, 'event-bird');
    } else {
      await page.evaluate(`(() => {
        const { date } = window.__wde;
        if (!date.voice().openBeat('wrong_order')) throw new Error('could not open wrong_order');
        for (let i = 0; i < 172; i++) date.tick(${DT});
        if (date.getView().beat?.phase !== 'choice_window')
          throw new Error('wrong_order never reached the choice window');
        return true;
      })()`);
      await runScenario(page, context, mode, venue, 'event-choice');

      if (venue === 'sushi') {
        await page.evaluate(`(() => {
          const { date } = window.__wde;
          date.voice().choose('clarify');
          for (let i = 0; i < 210; i++) date.tick(${DT});
          date.active().setObjectivesHeld('qa', true);
          if (!date.voice().openBeat('water_spill')) throw new Error('could not open water_spill');
          // QTEs now open at cause contact (EVENT_QTE_LEAD_IN = 3.5 s of world
          // time). Step through the lead-in until the slow window opens, then
          // advance the QTE itself so its choice cards settle into the periphery.
          for (let i = 0; i < 120 && !date.getView().qte; i++) date.tick(${DT});
          if (!date.getView().qte) throw new Error('water_spill QTE did not start');
          for (let i = 0; i < 32; i++) date.tick(${DT});
          return true;
        })()`);
        await runScenario(page, context, mode, venue, 'event-qte');
      }
    }
  } catch (error) {
    check(`${mode}/${venue}: scenario ran to completion`, false,
      String(error?.stack || error).slice(0, 2500));
    await Promise.race([
      capture(page, `${prefix}-${mode}-${venue}-error`, context.out).catch(() => {}),
      sleep(5000)
    ]);
  } finally {
    zone.seconds = +((Date.now() - started) / 1000).toFixed(1);
  }
}

await mkdir(out, { recursive: true });
const server = await serveDist(dist, await freePort());
const context = { out, dist };
try {
  for (const mode of modes) {
    observations[mode] = {};
    for (const venue of venues) {
      // Fresh browser per venue: avoids GPU/context accumulation across the
      // heavy WebGL scenes and always closes the browser in `finally`.
      const browser = await launchChromium(await freePort(), {
        gpu: process.env.GPU ?? 'gl', width: 1280, height: 720
      });
      let page;
      try {
        page = await openPage(browser.cdpPort, 'about:blank', {
          onLog: text => { if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log('[page]', text.slice(0, 500)); }
        });
        if (mode === 'vr') {
          const inputQuery = xrInput ? `&xrinput=${encodeURIComponent(xrInput)}` : '';
          await page.send('Page.navigate', { url: server.url + `?xremu=1${inputQuery}&opening=off&perf&venue=${venue}` });
          await settleVR(page);
        } else {
          await page.send('Page.navigate', { url: server.url + `?perf&venue=${venue}` });
          await settleDesktop(page);
        }
        await runVenue(page, context, mode, venue);
        const errors = page.logs.filter(line => /^EXCEPTION/.test(line));
        check(`${mode}/${venue}: no uncaught page exceptions`, errors.length === 0, errors.slice(0, 10));
      } catch (error) {
        check(`${mode}/${venue}: scenario ran to completion`, false,
          String(error?.stack || error).slice(0, 2500));
      } finally {
        if (page) await Promise.race([page.close().catch(() => {}), sleep(3000)]);
        browser.close();
        await sleep(120);
      }
    }
  }
} finally {
  server.close?.();
  await sleep(100);
}

const modeTag = modes.join('-');
const observationsFile = join(out, `${prefix}-${modeTag}-observations.json`);
await writeFile(observationsFile, JSON.stringify({ generatedAt: new Date().toISOString(),
  dist, modes, screenshots: artefactFiles, checks, observations }, null, 2));

for (const entry of checks) {
  if (!entry.pass) process.stdout.write(`FAIL ${entry.name}: ${JSON.stringify(entry.detail)}\n`);
}
const pass = checks.every(entry => entry.pass);
process.stdout.write(JSON.stringify({
  pass,
  reportOnly,
  modes,
  checks: checks.length,
  failed: checks.filter(entry => !entry.pass).length,
  screenshots: artefactFiles,
  observations: observationsFile
}, null, 2) + '\n');
process.exit(reportOnly || pass ? 0 : 1);
