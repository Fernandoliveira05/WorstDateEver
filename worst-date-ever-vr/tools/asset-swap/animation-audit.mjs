#!/usr/bin/env node
// Headless animation audit for every character of every date (and the
// bedroom street pedestrians), against the production build.
//
//   node tools/asset-swap/animation-audit.mjs --dist /tmp/wde-dist \
//     --out docs/evidence/asset-swap/animation [--venue rafa,bia,luiza,caio]
//
// Per character it checks, in the running game (?perf, window/scene access):
//  - pose: bone positions relative to the actor change between two samples
//    0.5 s apart (mixer ticking, clip assigned, not frozen) and the arms are
//    not both horizontal (no T-pose);
//  - seated characters keep their hips at seat height; walkers move;
//  - face: the rig blinks on its own within 6 s, and opens the mouth when the
//    lip-sync parameters are written (the same path voice/lip sync uses).
// Writes audit.json, audit.md (the PASS/FAIL table) and one two-frame
// screenshot pair per venue (<venue>-frame-a.png / -frame-b.png).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const dist = resolve(root, option('--dist', 'dist'));
const out = resolve(option('--out', 'docs/evidence/asset-swap/animation'));
const venues = option('--venue', 'rafa,bia,luiza,caio').split(',').filter(Boolean);
const VENUE_NAMES = { rafa: 'sushi', bia: 'bistro', luiza: 'bar', caio: 'picnic' };
const [width, height] = [1280, 720];

const PAGE = `(() => {
  const sceneEl = document.querySelector('a-scene');
  const THREE = window.AFRAME.THREE;
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  const bedroom = () => sceneEl.components['wde-bedroom'].bedroom;
  const clean = name => name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  // Screenshots: hide the DOM overlays and, around each render, the HUD
  // roots the game re-shows every frame (same approach as capture.mjs).
  const style = document.createElement('style');
  style.textContent = 'body > *:not(a-scene), .a-enter-vr, .a-orientation-modal, #loading { display: none !important; }';
  const renderer = sceneEl.renderer;
  const render = renderer.render.bind(renderer);
  let shooting = false;
  renderer.render = (scene, view) => {
    if (!shooting) return render(scene, view);
    const date = bedroom().date.active();
    const roots = [sceneEl.object3D.getObjectByName('Menu 3D'), sceneEl.object3D.getObjectByName('Avatar do jogador'),
      date?.group.getObjectByName('Conversation and feedback'),
      ...sceneEl.camera.parent.children.filter(child => child !== sceneEl.camera)].filter(Boolean);
    const visible = roots.map(root => root.visible);
    roots.forEach(root => { root.visible = false; });
    render(scene, view);
    roots.forEach((root, index) => { root.visible = visible[index]; });
  };
  function skinOf(node) { let found = null; node.traverse(child => { if (!found && child.isSkinnedMesh) found = child; }); return found; }
  function bonesOf(node) { const list = []; node.traverse(child => { if (child.isBone) list.push(child); }); return list; }
  function sample(node) {
    node.updateWorldMatrix(true, true);
    const origin = node.getWorldPosition(new THREE.Vector3());
    const bones = bonesOf(node).filter(bone => !/^face/i.test(bone.name));
    return { origin: origin.toArray(), bones: bones.map(bone => bone.getWorldPosition(v).sub(origin).toArray()) };
  }
  function tpose(node) {
    const arms = bonesOf(node).filter(bone => /^upperarm/.test(clean(bone.name)));
    if (arms.length < 2) return null;
    return arms.every(arm => {
      const child = arm.children.find(item => item.isBone);
      if (!child) return false;
      arm.getWorldPosition(v); child.getWorldPosition(w);
      const dir = w.sub(v).normalize();
      return Math.abs(dir.y) < .35;
    });
  }
  // Seated test that works on every skeleton: the steeper thigh's vertical
  // component (|y| of UpperLeg -> LowerLeg). Standing ~1, chair ~0-.4,
  // cross-legged on the ground ~.3-.7.
  function thigh(node) {
    const legs = bonesOf(node).filter(bone => /^(upperleg|thigh|upleg|leftupleg|rightupleg)/.test(clean(bone.name).replace(/^mixamorig/, '')));
    const values = legs.map(leg => {
      const child = leg.children.find(item => item.isBone);
      if (!child) return null;
      leg.getWorldPosition(v); child.getWorldPosition(w);
      return Math.abs(w.sub(v).normalize().y);
    }).filter(value => value !== null);
    return values.length ? Math.min(...values) : null;
  }
  function hips(node) {
    const bone = bonesOf(node).find(item => /^(hips|pelvis|mixamorighips)$/.test(clean(item.name)));
    if (!bone) return null;
    const floor = node.getWorldPosition(new THREE.Vector3()).y;
    return bone.getWorldPosition(v).y - floor;
  }
  window.__audit = {
    shoot(on) {
      shooting = on;
      if (on) document.head.appendChild(style); else style.remove();
      return true;
    },
    actors() {
      const date = bedroom().date.active();
      const list = [];
      date.group.traverse(node => {
        if (/^Venue actor \\d+$/.test(node.name) || node.name === 'Park Dalmatian') list.push(node);
      });
      date.group.traverse(node => { if (node !== date.group && /visitor/i.test(node.name) && skinOf(node) && !list.includes(node)) list.push(node); });
      return list;
    },
    pedestrians() {
      const group = sceneEl.object3D.getObjectByName('Street pedestrians');
      return group ? group.children.filter(child => skinOf(child)) : [];
    },
    describe(list) {
      return list.map((node, index) => ({ index, name: node.name, character: (skinOf(node)?.name ?? '').replace(/ merged$/, ''),
        visible: (() => { for (let n = node; n; n = n.parent) if (!n.visible) return false; return true; })(),
        activity: node.userData.activity ?? null }));
    },
    sample(kind) {
      const list = kind === 'street' ? this.pedestrians() : this.actors();
      return list.map(node => ({ ...sample(node), tpose: tpose(node), hips: hips(node), thigh: thigh(node), activity: node.userData.activity ?? null,
        height: new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()).y }));
    },
    faces() {
      const date = bedroom().date.active();
      return [...date.faces.entries()].map(([key, face]) => ({ key, kind: face.parts?.mouth?.isBone ? 'authored' : face.kind === 'modelled' ? 'modelled' : face.mesh ? 'procedural' : 'none' }));
    },
    faceState() {
      const date = bedroom().date.active();
      return Object.fromEntries([...date.faces.entries()].map(([key, face]) => {
        if (face.parts?.mouth?.isBone) return [key, { eye: face.parts.eyes[0].scale.y, mouth: face.parts.mouth.scale.y }];
        const m = face.metrics?.() ?? {};
        return [key, { eye: m.lidCoverageL ?? null, mouth: m.open ?? m.mouthGap ?? null }];
      }));
    },
    // Drive one rig directly, synchronously (no game tick in between): idle
    // blink over ~7 s of rig time, then the lip-sync parameters.
    direct(key) {
      const face = bedroom().date.active().faces.get(key);
      const read = () => face.parts?.mouth?.isBone ? { eye: face.parts.eyes[0].scale.y, mouth: face.parts.mouth.scale.y } :
        { eye: face.metrics().lidCoverageL, mouth: face.metrics().open ?? face.metrics().mouthGap };
      const wasVisible = face.visible;
      face.setVisible?.(true);
      const eyes = [];
      for (let i = 0; i < 220; i++) { face.update(1 / 30, {}); eyes.push(read().eye); }
      face.set({ jaw: 0, lipOpen: 0 }); face.update(1 / 30, {});
      const quiet = read().mouth;
      face.set({ jaw: .8, lipOpen: .8 }); face.update(1 / 30, {});
      const open = read().mouth;
      face.set({ jaw: 0, lipOpen: 0 }); face.update(1 / 30, {});
      face.setVisible?.(wasVisible);
      const numeric = eyes.filter(Number.isFinite);
      return { blink: numeric.length ? Math.max(...numeric) - Math.min(...numeric) : -1,
        talk: Number.isFinite(open - quiet) ? open - quiet : -1,
        metrics: Object.keys(face.metrics?.() ?? {}).join(',') };
    },
    speak(open) {
      const date = bedroom().date.active();
      for (const face of date.faces.values()) face.set({ jaw: open, lipOpen: open });
    }
  };
  return true;
})()`;

const HANDOFF = matchId => JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male',
  preference: 'all', matchId, substance: 'none' });

function motion(a, b) {
  let max = 0;
  for (let i = 0; i < Math.min(a.bones.length, b.bones.length); i++) {
    const d = Math.hypot(...a.bones[i].map((value, k) => value - b.bones[i][k]));
    if (d > max) max = d;
  }
  return max;
}

mkdirSync(out, { recursive: true });
const server = await serveDist(dist, 0);
const cdpPort = 9400 + Math.floor(Math.random() * 400);
const browser = await launchChromium(cdpPort, { width, height });
const page = await openPage(cdpPort, server.url + '?perf');
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;
const rows = [];
const report = { venues: {} };
try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'the bedroom');
  await page.evaluate(PAGE);
  await sleep(3000);
  // Bedroom street pedestrians.
  {
    const a = await page.evaluate(`window.__audit.sample('street')`);
    await sleep(500);
    const b = await page.evaluate(`window.__audit.sample('street')`);
    a.forEach((first, index) => {
      const moved = Math.hypot(...first.origin.map((value, k) => value - b[index].origin[k]));
      const pose = motion(first, b[index]);
      const pass = pose > .002 && moved > .05 && !first.tpose;
      rows.push({ venue: 'quarto (rua)', character: `pedestre ${index + 1}`, role: 'pedestre', activity: 'andando',
        pose: pose.toFixed(3), moved: moved.toFixed(2), hips: '—', tpose: String(first.tpose), blink: '—', talk: '—',
        result: pass ? 'PASS' : 'FAIL' });
    });
  }
  for (const venue of venues) {
    await page.evaluate(`(${B}).date.start(${HANDOFF(venue)}), true`);
    await page.waitFor(`!!(${B}).date.active() && !(${B}).date.starting()`, 180000, `the ${venue} date`);
    await sleep(9000);
    const actors = await page.evaluate('window.__audit.describe(window.__audit.actors())');
    const faces = await page.evaluate('window.__audit.faces()');
    // Blink: sample the faces for 6 s at ~12 Hz, before writing speech params.
    const blink = {};
    const states = [];
    for (let i = 0; i < 72; i++) {
      states.push(await page.evaluate('window.__audit.faceState()'));
      await sleep(80);
    }
    for (const { key, kind } of faces) {
      const series = states.map(state => state[key]?.eye).filter(value => typeof value === 'number');
      if (!series.length) { blink[key] = null; continue; }
      const range = Math.max(...series) - Math.min(...series);
      blink[key] = { kind, range: +range.toFixed(3) };
    }
    const live = {};
    for (const { key } of faces) {
      const eyes = states.map(state => state[key]?.eye).filter(value => typeof value === 'number');
      const mouths = states.map(state => state[key]?.mouth).filter(value => typeof value === 'number');
      live[key] = { blink: eyes.length ? Math.max(...eyes) - Math.min(...eyes) : 0,
        mouth: mouths.length ? Math.max(...mouths) - Math.min(...mouths) : 0 };
    }
    const direct = {};
    for (const { key } of faces) direct[key] = await page.evaluate(`window.__audit.direct(${JSON.stringify(key)})`);
    const a = await page.evaluate('window.__audit.sample()');
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await page.evaluate('window.__audit.shoot(true)');
    await sleep(200);
    const frameA = await page.screenshot();
    // A mid sample too: a clip whose cycle divides 0.5 s (the dog's Wag is
    // exactly 0.5 s) would otherwise read as frozen.
    const mid = await page.evaluate('window.__audit.sample()');
    await sleep(500);
    const b = await page.evaluate('window.__audit.sample()');
    const frameB = await page.screenshot();
    await page.evaluate('window.__audit.shoot(false)');
    writeFileSync(join(out, `${VENUE_NAMES[venue]}-frame-a.png`), frameA);
    writeFileSync(join(out, `${VENUE_NAMES[venue]}-frame-b.png`), frameB);
    await sleep(1500);
    const c = await page.evaluate('window.__audit.sample()');
    const faceKeys = faces.map(face => face.key);
    report.venues[venue] = { actors, faces, live, direct };
    actors.forEach((actor, index) => {
      const first = a[index], second = b[index], later = c[index];
      if (!first || !second) return;
      const pose = Math.max(motion(first, second), mid[index] ? motion(first, mid[index]) : 0);
      const moved = Math.hypot(...first.origin.map((value, k) => value - later.origin[k]));
      const isDog = actor.name === 'Park Dalmatian';
      const key = isDog ? null : actor.name.startsWith('Venue actor') ? faceKeys[Number(actor.name.split(' ').at(-1))] : 'visitor';
      const rig = key ? direct[key] : null;
      const liveFace = key ? live[key] : null;
      const kind = key ? faces.find(face => face.key === key)?.kind : null;
      const seated = first.activity === 'seated' || first.activity === 'eating' || first.activity === 'talking';
      const seatOk = !seated || first.thigh === null || first.thigh < .8;
      const walking = first.activity === 'walking' || first.activity === 'leaving';
      const walkOk = !walking || moved > .05;
      const blinkOk = isDog || !actor.visible || (rig && rig.blink > .05);
      const talkOk = isDog || !actor.visible || (rig && rig.talk > .02);
      const poseOk = !actor.visible || (pose > .002 && !first.tpose);
      const pass = poseOk && seatOk && walkOk && blinkOk && talkOk;
      rows.push({ venue: VENUE_NAMES[venue], character: actor.character || actor.name,
        role: isDog ? 'cachorro' : index === 0 ? 'date' : key ?? '', activity: actor.visible ? (first.activity ?? (isDog ? 'roteiro' : '—')) : 'fora de cena',
        pose: pose.toFixed(3), moved: moved.toFixed(2), hips: first.thigh === null ? '—' : first.thigh.toFixed(2),
        tpose: String(first.tpose),
        blink: rig ? `${kind}: rig ${rig.blink.toFixed(2)} / ao vivo ${liveFace.blink.toFixed(2)}` : '—',
        talk: rig ? `rig ${rig.talk.toFixed(2)} / ao vivo ${liveFace.mouth.toFixed(2)}` : '—', result: !actor.visible ? 'n/a (oculto)' : pass ? 'PASS' : 'FAIL' });
    });
    await page.evaluate(`(${B}).date.restart(), true`);
    await page.waitFor(`!(${B}).date.active() && !(${B}).date.starting()`, 60000, 'the bedroom');
    await sleep(1000);
  }
} finally {
  const exceptions = page.logs.filter(line => line.startsWith('EXCEPTION'));
  report.exceptions = exceptions;
  await page.close();
  browser.close();
  server.close();
}
report.rows = rows;
writeFileSync(join(out, 'audit.json'), JSON.stringify(report, null, 2));
const table = ['| cenário | personagem | papel | atividade | Δpose ≤0,5 s (m) | deslocamento 2 s (m) | coxa vertical (0 = sentado, 1 = em pé) | T-pose | piscada (rig / ao vivo) | boca (rig / ao vivo) | resultado |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map(r => `| ${r.venue} | ${r.character} | ${r.role} | ${r.activity} | ${r.pose} | ${r.moved} | ${r.hips} | ${r.tpose} | ${r.blink} | ${r.talk} | ${r.result} |`)].join('\n');
writeFileSync(join(out, 'audit.md'), table + '\n');
console.log(table);
if (report.exceptions.length) console.log('page exceptions:', report.exceptions.length, report.exceptions.slice(0, 3));
