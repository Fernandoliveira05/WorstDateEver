#!/usr/bin/env node
// Bird-heist probe (emulated Quest 3 via IWER, ?xremu=1&perf&venue=bar).
//
// The three birds are part of the bar from the moment the date loads; the
// thief takes the beer at one fixed point of the date (BIRD_HEIST_AT_SECONDS)
// and the whole heist plays slowly enough to see and react to.
//
//   scenario "natural": nothing is forced. The date runs on its own clock; the
//     heist must start by itself at BIRD_HEIST_AT_SECONDS, exactly once, the
//     thief escapes with the beer (no reaction) and nothing happens again.
//   scenario "hit": the QA hook start() runs the heist from the ambient state
//     and the player recovers the bottle in the reaction window.
//
// For each scenario this probe
//   1. enters immersive VR, waits for the seated dialogue and captures the
//      player's left-eye view of the ambient birds (neutral seat pose and a
//      glance toward the street side);
//   2. steps the date deterministically and samples the birds, the beer and the
//      date's joints every tick;
//   3. asserts: birds present at dialogue start, resting spots visible and clear of
//      the table props / date / player / furniture, the heist starts once at the
//      scheduled time (natural) or on start() (hit), the slow durations, no
//      bird ever inside furniture or the people, and no event title / notice /
//      countdown on screen;
//   4. writes the VR-eye frames and a contact sheet to docs/fixes/bird-heist-ambient/.
//
//   npm run build && node tools/game-qa/fixes/bird-heist-ambient.mjs --dist dist
//     [--out docs/fixes/bird-heist-ambient] [--scenarios natural,hit] [--no-sheet]
//
// One headless Chromium at a time; it is always closed in `finally`.

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';
import { BIRD_HEIST_AT_SECONDS, HEIST_TIMING } from '../../../src/date/bird-heist.mjs';
import { SEAT_HEAD } from '../../../src/date/event-causes.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const flag = name => args.includes('--' + name);
const root = resolve(new URL('../../../', import.meta.url).pathname);
const dist = resolve(root, option('dist', 'dist'));
const out = resolve(root, option('out', 'docs/fixes/bird-heist-ambient'));
const scenarioFilter = (option('scenarios', 'natural,hit') || '').split(',').filter(Boolean);
const noSheet = flag('no-sheet');
const DT = 1 / 30;

const checks = [];
const check = (name, pass, detail) => {
  checks.push({ name, pass: Boolean(pass), detail });
  return Boolean(pass);
};
const frames = [];   // { scenario, name, label, data }
const round = v => Array.isArray(v) ? v.map(x => +(+x).toFixed(3)) : v;

// ---------------------------------------------------------------------------
// In-page helpers
// ---------------------------------------------------------------------------
const HIDE_HUD = `(() => {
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
})()`;

const FORBIDDEN = /PÁSSARO\s+SAFADO|EVENTO\s*·|MOMENTO\s+CRÍTICO|ALGO\s+ACONTECEU/;
const FORBIDDEN_LOOSE = /Pássaro(?:s)?\s+Safado(?:s)?|escolha uma reação|\b\d+\s*s\s*para decidir/i;
const VISIBLE_TEXT = `(() => {
  const scene = __wde.scene.object3D;
  const isShown = node => { for (let p = node; p; p = p.parent) if (!p.visible) return false;
    const op = node.material?.opacity; return !(op !== undefined && op <= .01); };
  const texts = [], ui = [];
  scene.traverseVisible(node => {
    if (!node.isMesh || !isShown(node)) return;
    if (['Venue event marker', 'Venue event notice', 'Venue qte timer', 'Venue event flash'].includes(node.name))
      ui.push(node.name);
    const text = node.userData?.lastText, eyebrow = node.userData?.lastEyebrow;
    if (text === undefined && eyebrow === undefined) return;
    texts.push([text, eyebrow].filter(Boolean).join(' '));
  });
  return { texts, ui };
})()`;

// Step the date `steps` ticks; sample every tick. Stops early when `stopWhen`
// (a function of the sample) is true. The heist state, the bottle and the
// date's / player's joints are recorded for the clearance checks.
const TICK_AND_SAMPLE = (steps, stopWhen = 'null') => `(() => {
  const w = window.__wde, active = w.date.active(), qa = active.birdHeistQA(), eq = active.eventQA();
  const stop = ${stopWhen};
  const out = [];
  for (let i = 0; i < ${steps}; i++) {
    w.date.tick(${DT});
    const s = qa.state();
    const e = eq.state();
    const date = e.actors.find(a => a.name === 'date');
    const view = w.date.getView();
    const sample = { time: view.time, beat: view.beat?.definition?.id ?? null, beatPhase: view.beat?.phase ?? null,
      phase: s.phase, birds: s.birds, flock: s.flock, thief: s.thief, bottle: s.bottle, windowOpen: s.windowOpen,
      outcome: s.outcome, player: e.player, date: date && { joints: date.joints } };
    out.push(sample);
    if (stop && stop(sample)) break;
  }
  return JSON.stringify(out);
})()`;

const settle = page => page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');

async function look(page, pitch, yaw) {
  await page.evaluate(`(() => { const T = AFRAME.THREE;
    const q = new T.Quaternion().setFromEuler(new T.Euler(${-pitch * Math.PI / 180}, ${-yaw * Math.PI / 180}, 0, 'YXZ'));
    __xrDevice.quaternion.set(q.x, q.y, q.z, q.w); return true; })()`);
  await sleep(120);
  await settle(page);
}

async function shoot(page, scenario, name, label, pose) {
  if (pose) await look(page, pose[0], pose[1]);
  else await settle(page);
  const data = await page.screenshot();
  const eye = await sharp(data).metadata().then(meta => sharp(data)
    .extract({ left: 0, top: 0, width: Math.floor(meta.width / 2), height: meta.height }).png().toBuffer());
  frames.push({ scenario, name, label, data: eye });
  return eye;
}

// Aim the head at a world point (the seat does not move): positive yaw turns right.
const aimAt = (head, target) => {
  const dx = target[0] - head[0], dy = target[1] - head[1], dz = target[2] - head[2];
  const yaw = Math.atan2(dx, -dz) * 180 / Math.PI;
  const pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI;
  return [Math.max(-45, Math.min(55, pitch)), Math.max(-80, Math.min(80, yaw))];
};
const thiefOf = sample => sample.thief?.position ?? sample.flock?.[0]?.position ?? [0.1, 0.9, -0.4];
const birdsMid = sample => {
  const list = sample.flock.length ? sample.flock.map(b => b.position) : [thiefOf(sample)];
  return [0, 1, 2].map(i => list.reduce((sum, p) => sum + p[i], 0) / list.length);
};

async function eyeMatrices(page) {
  return page.evaluate(`(() => { const c = __wde.scene.renderer.xr.getCamera().cameras?.[0];
    return c && { view: [...c.matrixWorldInverse.elements], projection: [...c.projectionMatrix.elements] }; })()`);
}

function project(eye, [x, y, z]) {
  const v = eye.view, q = eye.projection;
  const vx = v[0] * x + v[4] * y + v[8] * z + v[12], vy = v[1] * x + v[5] * y + v[9] * z + v[13],
    vz = v[2] * x + v[6] * y + v[10] * z + v[14];
  const cx = q[0] * vx + q[4] * vy + q[8] * vz + q[12], cy = q[1] * vx + q[5] * vy + q[9] * vz + q[13],
    cw = q[3] * vx + q[7] * vy + q[11] * vz + q[15];
  return cw > 0 ? { x: cx / cw, y: cy / cw, depth: cw } : null;
}
const inFrame = p => Boolean(p) && Math.abs(p.x) <= 0.95 && Math.abs(p.y) <= 0.95;

async function openVrDate(page, server) {
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + '?xremu=1&opening=off&perf&venue=bar' });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('Boolean(window.__wde.date.active())', 240000, 'date active');
  await gesture(`document.getElementById('enter-vr')?.click(); true`);
  await page.waitFor('!!window.__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(900);
  // Freeze the real-time main tick so every step below is deterministic; the
  // birds must already be there when the dialogue starts.
  const entry = await page.evaluate(`(async () => {
    const { date } = window.__wde;
    window.__wde.menu?.close?.();
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component) component.tick = function () {};
    const qa = date.active().birdHeistQA();
    for (let i = 0; date.starting() && i < 600; i++) { date.tick(${DT * 2}); await new Promise(r => setTimeout(r, 30)); }
    const early = { phase: date.getView().session.phase, state: qa.state() };
    for (let i = 0; i < 540; i++) date.tick(${DT});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 3000; i++) date.tick(${DT});
    if (date.getView().session.phase !== 'dialogue') throw new Error('never reached dialogue');
    for (let i = 0; i < 20; i++) date.tick(${DT});
    return { early, time: date.getView().time };
  })()`);
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.evaluate(`window.__wde.date.recenter()`);
    await settle(page);
    await sleep(250);
  }
  const head = await page.evaluate(`(() => { const T = AFRAME.THREE;
    const p = __wde.camera.object3D.getWorldPosition(new T.Vector3()); return [p.x, p.y, p.z]; })()`);
  const seat = SEAT_HEAD.bar;
  if (Math.hypot(head[0] - seat[0], head[2] - seat[1]) > .35)
    throw new Error(`VR head ${head.map(v => v.toFixed(2))} is not at the seat ${seat}`);
  await page.evaluate(HIDE_HUD);
  const layout = await page.evaluate(`(() => { const l = window.__wde.date.active().eventQA().layout();
    return { mainTable: l.mainTable, solids: l.solids, seats: l.seats }; })()`);
  return { head, layout, entry };
}

// ---------------------------------------------------------------------------
// Clearance of the birds against the people, the table and the furniture
// ---------------------------------------------------------------------------
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const DATE_JOINTS = ['Head', 'Neck', 'Chest', 'Torso', 'Abdomen', 'Hips'];
const MIN_DATE = 0.28;     // a bird stays this far from the date's head and torso
const MIN_PLAYER = 0.35;   // ... and from the player's head
const BIRD_RADIUS = 0.08;

function clearance(samples, head, layout) {
  const m = { date: Infinity, player: Infinity, solid: -Infinity, samples: 0 };
  const where = {};
  const note = (key, value, sample, lower = true) => {
    if (lower ? value < m[key] : value > m[key]) { m[key] = value; where[key] = +sample.time.toFixed(2); }
  };
  for (const sample of samples) {
    const birds = sample.flock.map(bird => bird.position);
    if (sample.thief) birds.push(sample.thief.position);
    for (const position of birds) {
      m.samples++;
      for (const name of DATE_JOINTS) {
        const joint = sample.date?.joints?.[name];
        if (joint) note('date', dist3(position, joint), sample);
      }
      note('player', dist3(position, head), sample);
      // The tabletop slab, chairs and every other solid: the bird root (feet)
      // may stand on top (+1 cm) but never sink into them.
      for (const solid of layout.solids) {
        if (solid.size[1] > 3 || solid.size[0] > 4 || solid.size[2] > 4) continue; // room shell
        const inside = Math.min(
          solid.size[0] / 2 - Math.abs(position[0] - solid.position[0]),
          solid.position[1] + solid.size[1] / 2 - 0.015 - position[1],
          position[1] - (solid.position[1] - solid.size[1] / 2),
          solid.size[2] / 2 - Math.abs(position[2] - solid.position[2]));
        note('solid', inside, sample, false);
      }
    }
  }
  return { ...m, where };
}

function timeline(samples) {
  const at = {};
  let last = null;
  for (const sample of samples) {
    if (sample.phase !== last) { at[sample.phase] = +sample.time.toFixed(2); last = sample.phase; }
  }
  return at;
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------
async function ambientShots(page, scenario, vr) {
  const state = await page.evaluate('window.__wde.date.active().birdHeistQA().state()');
  check(`${scenario}: the three birds are already there when the dialogue starts (phase ${state.phase}, ${state.birds} birds)`,
    state.phase === 'ambient' && state.birds === 3, { phase: state.phase, birds: state.birds });
  check(`${scenario}: the birds were there before the dialogue (during the arrival of the date)`,
    vr.entry.early.state.phase === 'ambient' && vr.entry.early.state.birds === 3,
    { phase: vr.entry.early.state.phase, session: vr.entry.early.phase });
  check(`${scenario}: the thief does not sit on the table (it rests on the planter ledge at ${round(state.flock[0].position)})`,
    state.flock[0].position[0] > 0.9 && state.flock[0].position[1] < 0.7, state.flock[0]);
  // Neutral seat pose (looking down at the table) and a glance to the street side.
  await shoot(page, scenario, 'ambient-1-seat', 'dialogue start, seat pose', [24, 0]);
  const neutralEye = await eyeMatrices(page);
  await shoot(page, scenario, 'ambient-2-glance', 'dialogue start, glance right', [26, 40]);
  const glanceEye = await eyeMatrices(page);
  const neutral = state.flock.map(bird => ({ name: bird.name, p: project(neutralEye, bird.position) }));
  const glance = state.flock.map(bird => ({ name: bird.name, p: project(glanceEye, bird.position) }));
  check(`${scenario}: at least the thief is in the player's view from the seat pose`,
    inFrame(neutral[0].p), neutral);
  check(`${scenario}: every bird is in the player's view after a glance toward the street`,
    glance.every(item => inFrame(item.p)), glance);
  await shoot(page, scenario, 'ambient-3-right', 'dialogue start, looking at the birds', [38, 62]);
  await shoot(page, scenario, 'ambient-5-thief', 'the thief on the planter ledge beside the table',
    aimAt(vr.head, state.flock[0].position));
  await shoot(page, scenario, 'ambient-6-flock', 'all three birds in view',
    aimAt(vr.head, birdsMid({ flock: state.flock })));
  return state;
}

async function runSamples(page, steps, stopWhen) {
  return JSON.parse(await page.evaluate(TICK_AND_SAMPLE(steps, stopWhen)));
}

async function scenarioNatural(page, server) {
  const scenario = 'natural';
  const vr = await openVrDate(page, server);
  const all = [];
  await ambientShots(page, scenario, vr);
  // Ambient time passes: the birds look around without moving away.
  const ambientStart = await page.evaluate('window.__wde.date.active().birdHeistQA().state()');
  const calm = await runSamples(page, Math.round(6 / DT));
  all.push(...calm);
  const calmState = calm.at(-1);
  check(`${scenario}: the ambient birds stay at their spots, all three still present after 6 s`,
    calmState.phase === 'ambient' && calmState.birds === 3 &&
      calmState.flock.every((bird, i) => dist3(bird.position, ambientStart.flock[i].position) < 0.01),
    { start: ambientStart.flock.map(b => b.position), end: calmState.flock.map(b => b.position) });
  const clips = new Set(calm.flatMap(sample => sample.flock.map(bird => bird.clip)));
  check(`${scenario}: they animate (idle / head turn / perch) while resting`, clips.size >= 2, [...clips]);
  await shoot(page, scenario, 'ambient-4-later', 'ambient, 6 s later', [24, 25]);

  // Run up to the scheduled time without forcing anything.
  const now = calmState.time;
  const toSchedule = await runSamples(page, Math.round((BIRD_HEIST_AT_SECONDS - 0.3 - now) / DT) + 2);
  all.push(...toSchedule);
  const before = toSchedule.at(-1);
  check(`${scenario}: before ${BIRD_HEIST_AT_SECONDS} s (now ${before.time.toFixed(1)} s) the heist has not started`,
    before.phase === 'ambient' && toSchedule.every(sample => sample.beat !== 'bird_heist'), { phase: before.phase });

  // The date's own clock starts it, once.
  const startRun = await runSamples(page, Math.round(2 / DT), `s => s.phase !== 'ambient'`);
  all.push(...startRun);
  const started = startRun.at(-1);
  check(`${scenario}: the heist starts by itself at the scheduled time (phase ${started.phase} at ${started.time.toFixed(2)} s, due ${BIRD_HEIST_AT_SECONDS})`,
    started.phase === 'arrive' && started.time >= BIRD_HEIST_AT_SECONDS && started.time < BIRD_HEIST_AT_SECONDS + 0.5,
    { phase: started.phase, time: started.time });
  check(`${scenario}: the director beat is bird_heist`, started.beat === 'bird_heist', started.beat);
  const t0 = started.time;
  await shoot(page, scenario, 'heist-0-start', 'heist starts (t=0): the thief is still on the ledge',
    aimAt(vr.head, birdsMid(started)));

  // Thief moves from its spot to the table: capture while it flies, lands, waits, hops, grabs.
  const { ARRIVE_SECONDS: A, PERCH_PAUSE_SECONDS: P, HOP_TOUCHDOWN: H, ATTACH_AT: G } = HEIST_TIMING;
  const marks = [['heist-1-takeoff', 'thief takes off from the ledge', 0.8],
    ['heist-2-over-table', 'flying over the table', 2.2],
    ['heist-3-landing', 'about to land on the table edge', A - 0.3],
    ['heist-4-perch', 'perched on the table, looking at the beer', A + P - 0.2],
    ['heist-5-hop', 'hopping toward the ice bucket', A + P + 0.85],
    ['heist-6-rim', 'standing on the bucket rim', A + P + H + 0.3],
    ['heist-7-grab', 'bottle in the talons', A + P + G + 0.3]];
  for (const [name, label, offset] of marks) {
    const need = t0 + offset - all.at(-1).time;
    if (need > 0) all.push(...await runSamples(page, Math.max(1, Math.round(need / DT))));
    await shoot(page, scenario, name, label, aimAt(vr.head, [...thiefOf(all.at(-1))].map((v, i) => i === 1 ? v - 0.1 : v)));
  }
  const steal = timeline(all);
  const flee0 = steal.flee;
  const fleeMarks = [['heist-8-liftoff', 'taking off with the bottle (+0.5 s)', 0.5],
    ['heist-9-flee-low', 'flying away with the bottle (+3 s)', 3],
    ['heist-10-flee-high', 'flying away over the street (+6 s)', 6]];
  const fleeSamples = [];
  // Advance to flee start first.
  if (all.at(-1).phase !== 'flee') {
    const toFlee = await runSamples(page, Math.round(8 / DT), `s => s.phase === 'flee'`);
    all.push(...toFlee);
  }
  const fleeAt = all.findLast(sample => sample.phase === 'flee') ?? all.at(-1);
  const fleeStart = timeline(all).flee ?? fleeAt.time;
  for (const [name, label, offset] of fleeMarks) {
    const need = fleeStart + offset - all.at(-1).time;
    if (need > 0) fleeSamples.push(...await runSamples(page, Math.max(1, Math.round(need / DT))));
    all.push(...fleeSamples.splice(0));
    await shoot(page, scenario, name, label, aimAt(vr.head, thiefOf(all.at(-1))));
  }
  // Nobody reacts: the window closes, the thief and beer fly off; wait for the end.
  const rest = await runSamples(page, Math.round(30 / DT), `s => s.phase === 'done'`);
  all.push(...rest);
  const end = rest.at(-1);
  await shoot(page, scenario, 'heist-11-after', 'after the heist: empty table, birds gone', [26, 10]);
  const tl = timeline(all);
  const rel = key => tl[key] == null ? null : +(tl[key] - tl.arrive).toFixed(2);
  const { ARRIVE_SECONDS, PERCH_PAUSE_SECONDS, STEAL_SECONDS, WINDOW_SECONDS, FLEE_SECONDS } = HEIST_TIMING;
  const near = (a, b, tol = 0.2) => a != null && Math.abs(a - b) <= tol;
  check(`${scenario}: the thief reaches the table in ~${ARRIVE_SECONDS + PERCH_PAUSE_SECONDS} s (steal phase at +${rel('steal')} s)`,
    near(rel('steal'), ARRIVE_SECONDS + PERCH_PAUSE_SECONDS), tl);
  check(`${scenario}: hop + grab take ${STEAL_SECONDS} s, then it flies (flee at +${rel('flee')} s)`,
    near(rel('flee'), ARRIVE_SECONDS + PERCH_PAUSE_SECONDS + STEAL_SECONDS), tl);
  check(`${scenario}: the reaction window lasts ${WINDOW_SECONDS} s (leave at +${rel('leave')} s)`,
    near(tl.leave - tl.flee, WINDOW_SECONDS), tl);
  check(`${scenario}: the flight over the street lasts ${FLEE_SECONDS} s (done at +${rel('done')} s)`,
    near(tl.done - tl.flee, FLEE_SECONDS, 0.3), tl);
  check(`${scenario}: the untouched beer escapes with the thief (outcome ${end.outcome})`,
    end.outcome === 'escaped' && end.bottle.present === false && end.birds === 0, { outcome: end.outcome, bottle: end.bottle });
  const nextSamples = await runSamples(page, Math.round(40 / DT));
  all.push(...nextSamples);
  const view = await page.evaluate('JSON.stringify({ done: window.__wde.date.getView().session.completedEventIds, actions: window.__wde.date.getView().actions })');
  const parsed = JSON.parse(view);
  check(`${scenario}: the heist happened exactly once per date (no new start 40 s later, completed ${JSON.stringify(parsed.done)})`,
    parsed.done.filter(id => id === 'bird_heist').length === 1 &&
      nextSamples.every(sample => sample.phase === 'done' && sample.birds === 0), parsed);
  check(`${scenario}: the director resolved bird_heist as 'escaped'`,
    parsed.actions.some(item => item.eventId === 'bird_heist' && item.choiceId === 'escaped'), parsed.actions);
  const c = clearance(all, vr.head, vr.layout);
  const cm = v => (v * 100).toFixed(0) + ' cm';
  check(`${scenario}: birds stay >= ${cm(MIN_DATE)} from the date's head and torso (min ${cm(c.date)} at t=${c.where.date}s)`, c.date >= MIN_DATE, c);
  check(`${scenario}: birds stay >= ${cm(MIN_PLAYER)} from the player's head (min ${cm(c.player)})`, c.player >= MIN_PLAYER, c);
  check(`${scenario}: no bird root sinks into the table or any furniture (max depth ${cm(Math.max(c.solid, 0))})`, c.solid <= 0, c);
  const forbiddenSeen = await titleCheck(page);
  check(`${scenario}: no event title, notice or countdown on screen (${forbiddenSeen.length} found)`, forbiddenSeen.length === 0, forbiddenSeen);
  return all;
}

async function titleCheck(page) {
  const visible = await page.evaluate(VISIBLE_TEXT);
  const seen = [];
  for (const text of visible.texts) if (FORBIDDEN.test(text) || FORBIDDEN_LOOSE.test(text)) seen.push(text);
  for (const name of visible.ui) seen.push('ui:' + name);
  return seen;
}

async function scenarioHit(page, server) {
  const scenario = 'hit';
  const vr = await openVrDate(page, server);
  const all = [];
  await ambientShots(page, scenario, vr);
  const started = await page.evaluate('window.__wde.date.active().birdHeistQA().start()');
  check(`${scenario}: the QA hook start() runs the heist from the ambient state immediately`, started === true, started);
  const now = await runSamples(page, 1);
  all.push(...now);
  check(`${scenario}: the heist is under way right away (phase ${now[0].phase})`, now[0].phase === 'arrive', now[0].phase);
  const toFlee = await runSamples(page, Math.round(20 / DT), `s => s.phase === 'flee'`);
  all.push(...toFlee);
  check(`${scenario}: the reaction window opens when the thief takes off`, toFlee.at(-1).phase === 'flee' && toFlee.at(-1).windowOpen, toFlee.at(-1).phase);
  all.push(...await runSamples(page, Math.round(2.5 / DT)));
  await shoot(page, scenario, 'hit-0-before', 'thief flying away with the beer (+2.5 s), about to be hit', aimAt(vr.head, thiefOf(all.at(-1))));
  const hit = await page.evaluate('window.__wde.date.active().birdHeistQA().hit("recover")');
  check(`${scenario}: hit('recover') is accepted inside the slow window`, hit !== false, hit);
  all.push(...await runSamples(page, 4));
  await shoot(page, scenario, 'hit-1-drop', 'the thief lets go of the bottle', aimAt(vr.head, thiefOf(all.at(-1))));
  const broken = await runSamples(page, Math.round(4 / DT), `s => s.bottle.broken`);
  all.push(...broken);
  check(`${scenario}: the bottle falls and shatters`, broken.at(-1).bottle.broken, broken.at(-1).bottle);
  all.push(...await runSamples(page, Math.round(1.5 / DT)));
  await shoot(page, scenario, 'hit-2-ragdoll', 'the stunned thief on the floor next to the shards', aimAt(vr.head, thiefOf(all.at(-1))));
  const recovered = await runSamples(page, Math.round(12 / DT), `s => s.phase === 'leave'`);
  all.push(...recovered);
  await shoot(page, scenario, 'hit-3-recovered', 'the thief gets up and flies off', aimAt(vr.head, thiefOf(all.at(-1))));
  const done = await runSamples(page, Math.round(20 / DT), `s => s.phase === 'done'`);
  all.push(...done);
  const end = done.at(-1);
  check(`${scenario}: all birds are gone at the end (${end.birds}), outcome ${end.outcome}`, end.phase === 'done' && end.birds === 0 && end.outcome === 'recover', end);
  await shoot(page, scenario, 'hit-4-after', 'after the hit', [30, 20]);
  const c = clearance(all, vr.head, vr.layout);
  const cm = v => (v * 100).toFixed(0) + ' cm';
  check(`${scenario}: birds stay >= ${cm(MIN_PLAYER)} from the player's head (min ${cm(c.player)})`, c.player >= MIN_PLAYER, c);
  check(`${scenario}: birds stay >= ${cm(MIN_DATE)} from the date's head and torso (min ${cm(c.date)})`, c.date >= MIN_DATE, c);
  check(`${scenario}: no bird root sinks into the table or any furniture (max depth ${cm(Math.max(c.solid, 0))})`, c.solid <= 0, c);
  return all;
}

// ---------------------------------------------------------------------------
// Contact sheet
// ---------------------------------------------------------------------------
async function composeSheet(scenario, items) {
  const tileW = 420, cols = 4, gap = 6, labelH = 24;
  const tiles = [];
  for (const item of items) tiles.push({ item, buffer: await sharp(item.data).resize(tileW).png().toBuffer() });
  const tileH = (await sharp(tiles[0].buffer).metadata()).height;
  const rows = Math.ceil(tiles.length / cols);
  const width = cols * tileW + (cols - 1) * gap;
  const height = rows * (tileH + labelH + gap);
  const composite = [];
  let svg = '';
  tiles.forEach((tile, index) => {
    const x = (index % cols) * (tileW + gap), y = Math.floor(index / cols) * (tileH + labelH + gap);
    composite.push({ input: tile.buffer, left: x, top: y + labelH });
    svg += `<rect x="${x}" y="${y}" width="${tileW}" height="${labelH}" fill="#241522"/>` +
      `<text x="${x + 6}" y="${y + 17}" font-family="sans-serif" font-size="14" font-weight="700" fill="#ffffff">${tile.item.name}: ${tile.item.label.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
  });
  composite.push({ input: Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`), left: 0, top: 0 });
  const file = join(out, `${scenario}-vr-sequence.png`);
  await sharp({ create: { width, height, channels: 3, background: '#141016' } }).composite(composite)
    .png({ compressionLevel: 9 }).toFile(file);
  return file;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
await mkdir(out, { recursive: true });
const server = await serveDist(dist, 0);
const written = [];
try {
  for (const scenario of ['natural', 'hit']) {
    if (!scenarioFilter.includes(scenario)) continue;
    const browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 1920, height: 1080 });
    let page;
    try {
      page = await openPage(browser.cdpPort, 'about:blank', { onLog: text => {
        if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log(`[${scenario}]`, text.slice(0, 500));
      } });
      if (scenario === 'natural') await scenarioNatural(page, server);
      else await scenarioHit(page, server);
      const exceptions = page.logs.filter(line => /^EXCEPTION/.test(line));
      check(`${scenario}: no uncaught page exceptions`, exceptions.length === 0, exceptions.slice(0, 5));
    } catch (error) {
      check(`${scenario}: scenario ran to completion`, false, String(error?.stack || error).slice(0, 1500));
    } finally {
      if (page) await Promise.race([page.close().catch(() => {}), sleep(3000)]);
      browser.close();
      await sleep(400);
    }
  }
} finally {
  server.close?.();
}

for (const frame of frames) {
  const file = join(out, `${frame.scenario}-${frame.name}.png`);
  await writeFile(file, frame.data);
  written.push(file);
}
if (!noSheet) {
  for (const scenario of new Set(frames.map(frame => frame.scenario)))
    written.push(await composeSheet(scenario, frames.filter(frame => frame.scenario === scenario)));
}
await writeFile(join(out, 'probe-results.json'), JSON.stringify({ generatedAt: new Date().toISOString(),
  heistAt: BIRD_HEIST_AT_SECONDS, timing: HEIST_TIMING, checks, files: written }, null, 2));
for (const entry of checks) process.stdout.write(`${entry.pass ? 'PASS' : 'FAIL'} ${entry.name}${entry.pass ? '' : ' ' + JSON.stringify(entry.detail)}\n`);
const failed = checks.filter(entry => !entry.pass);
process.stdout.write(JSON.stringify({ pass: failed.length === 0, checks: checks.length, failed: failed.length, out }, null, 2) + '\n');
process.exit(failed.length === 0 ? 0 : 1);
