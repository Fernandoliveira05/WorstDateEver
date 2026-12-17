#!/usr/bin/env node
// Event-cause probe (emulated Quest 3 via IWER, ?xremu=1&perf&venue=<id>).
//
// Date events are never announced: each one needs a visible, physical cause
// inside the seated player's forward view, followed in time by its
// consequence. For every event that can fire in a venue this probe
//   1. enters immersive VR, waits for seated dialogue, opens the beat through
//      the venue's eventQA hook and steps the simulation deterministically;
//   2. samples every tick: the cause actor (head), the affected prop (cannon
//      body position/velocity/tilt/liquid), the beat phase and the viewer;
//   3. captures the player's left-eye VR view (HUD hidden) on a fixed grid of
//      timestamps and composes docs/fixes/event-causes/<event>-vr-sequence.png
//      (one sheet per event; every venue that can fire it is one row);
//   4. asserts, per event and venue:
//        - the causing actor and the affected object are inside the forward
//          +-50 deg cone while the cause happens;
//        - the actor was visible BEFORE contact, entering from outside the
//          cone (no pop-in), and the consequence starts after contact;
//        - the affected body moved physically (cannon-es velocity/position
//          change, continuous: no single-step teleport), and did not move
//          before the contact;
//        - no event title / notice / countdown text is on screen.
//
//   npm run build && node tools/game-qa/fixes/event-causes.mjs --dist dist
//     [--out docs/fixes/event-causes] [--venues bar,sushi,bistro,picnic]
//     [--events water_spill,...] [--no-sheet] [--report-only]
//
// One headless Chromium at a time; it is always closed in `finally`.

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';
import { EVENT_CAUSE_STAGES, EVENT_CLEARANCE, EVENT_VIEW_CONE_DEG, SEAT_HEAD, viewAzimuthDeg } from '../../../src/date/event-causes.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const flag = name => args.includes('--' + name);
const root = resolve(new URL('../../../', import.meta.url).pathname);
const dist = resolve(root, option('dist', 'dist'));
const out = resolve(root, option('out', 'docs/fixes/event-causes'));
const reportOnly = flag('report-only');
const noSheet = flag('no-sheet');
const dump = flag('dump');
const venueFilter = (option('venues', '') || '').split(',').filter(Boolean);
const eventFilter = (option('events', '') || '').split(',').filter(Boolean);

const EVENT_IDS = ['water_spill', 'wrong_order', 'loud_guest', 'bathroom_mishap', 'dropped_menu', 'awkward_friend'];
const VENUES = [
  { key: 'bar', venueId: 'bar', matchId: 'luiza' },
  { key: 'sushi', venueId: 'sushi', matchId: 'rafa' },
  { key: 'bistro', venueId: 'bistro', matchId: 'bia' },
  { key: 'picnic', venueId: 'cafe', matchId: 'caio' }
];
const catalog = JSON.parse(await readFile(join(root, 'content/shared/events.json'), 'utf8')).events;
const applicable = (venue, id) => {
  const event = catalog.find(item => item.id === id);
  return Boolean(event) && event.venueIds.includes(venue.venueId) &&
    (!event.personaIds?.length || event.personaIds.includes(venue.matchId));
};

const DT = 1 / 60;
// The evidence head looks down at the table by PITCH_BY_EVENT and glances toward the
// action by up to MAX_GLANCE_DEG (a seated player turns to a person walking up);
// the +-50 deg cone assertions are always measured from the straight-ahead seat.
// NPC heads are at or below the seated eye line, so the evidence head can look
// well down at the table without cropping a standing actor.
const PITCH_BY_EVENT = { water_spill: 24, dropped_menu: 26, bathroom_mishap: 26, wrong_order: 24, loud_guest: 12, awkward_friend: 12 };
const MAX_GLANCE_DEG = 30;
// Contact-sheet timestamps (probe seconds): sparse in the approach, dense around
// the contact and the consequence.
const SHEET_TIMES = [0, 1, 2, 2.8, 3.3, 3.6, 3.9, 4.3, 4.8, 5.5, 6.5, 7.5, 9];
const FRAMES = SHEET_TIMES.length;
// Titles/announcements from the old event presentation: none may be visible.
const FORBIDDEN = /PÁSSARO\s+SAFADO|CACHORRO\s+FEZ|ÁGUA\s+DERRAMADA|PEDIDO\s+ERRADO|GARGALHADA\s+NA\s+MESA|PORTA\s+EMPERRADA|CARDÁPIO\s+CAIU|VISITA\s+INESPERADA|EVENTO\s*·|MOMENTO\s+CRÍTICO|ALGO\s+ACONTECEU/;
const FORBIDDEN_LOOSE = /Pássaro(?:s)?\s+Safado(?:s)?|escolha uma reação|\b\d+\s*s\s*para decidir/i;
const forbiddenText = text => FORBIDDEN.test(text) || FORBIDDEN_LOOSE.test(text);

const checks = [];
const results = [];
const check = (name, pass, detail) => {
  checks.push({ name, pass: Boolean(pass), detail });
  return Boolean(pass);
};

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

// Visible text on screen (the same rule hud-menu.mjs applies): any visible
// text mesh whose text reads like an event title/notice/countdown.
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

const TICK_AND_SAMPLE = steps => `(() => {
  const w = window.__wde, qa = w.date.active().eventQA();
  const out = [];
  for (let i = 0; i < ${steps}; i++) {
    w.date.tick(${DT});
    const s = qa.state();
    const prop = s.event?.propId ? s.props[s.event.propId] : null;
    out.push({
      time: s.time, beat: s.beat && { id: s.beat.id, phase: s.beat.phase, choiceId: s.beat.choiceId },
      event: s.event, player: s.player,
      actors: s.actors.filter(a => a.visible).map(a => ({ name: a.name, position: a.position, head: a.head,
        walking: a.walking, activity: a.activity,
        joints: ['date', 'waiter', 'visitor', 'diner'].includes(a.name) ? a.joints : undefined })),
      prop: prop && { id: prop.id, position: prop.position, speed: prop.speed, angularSpeed: prop.angularSpeed,
        tilt: prop.tilt, fillL: prop.fillL, visible: prop.visible, owner: prop.owner,
        mass: prop.mass, bodyType: prop.bodyType },
      dish: s.props.wrong_dish && { position: s.props.wrong_dish.position, speed: s.props.wrong_dish.speed,
        visible: s.props.wrong_dish.visible },
      puddle: s.puddle
    });
  }
  return JSON.stringify(out);
})()`;

async function openVrDate(page, server, venue, eventId) {
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + `?xremu=1&opening=off&perf&venue=${venue.key}` });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('Boolean(window.__wde.date.active())', 240000, 'date active');
  await gesture(`document.getElementById('enter-vr')?.click(); true`);
  await page.waitFor('!!window.__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(900);
  // Freeze the real-time main tick so every step below is deterministic.
  await page.evaluate(`(async () => {
    const { date } = window.__wde;
    window.__wde.menu?.close?.();
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component) component.tick = function () {};
    for (let i = 0; date.starting() && i < 600; i++) { date.tick(${DT * 2}); await new Promise(r => setTimeout(r, 30)); }
    for (let i = 0; i < 540; i++) date.tick(${DT * 2});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 3000; i++) date.tick(${DT * 2});
    if (date.getView().session.phase !== 'dialogue') throw new Error('never reached dialogue');
    for (let i = 0; i < 20; i++) date.tick(${DT});
    return true;
  })()`);
  // The real-time loop is frozen, so seat the rig the way the game does on
  // entering VR: calibrate the viewer onto the player's seat.
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.evaluate(`window.__wde.date.recenter()`);
    await settle(page);
    await sleep(250);
  }
  const seated = await page.evaluate(`(() => { const T = AFRAME.THREE;
    const head = __wde.camera.object3D.getWorldPosition(new T.Vector3()); return [head.x, head.y, head.z]; })()`);
  const seat = SEAT_HEAD[venue.key];
  venue.head = seated;
  if (Math.hypot(seated[0] - seat[0], seated[2] - seat[1]) > .35)
    throw new Error(`VR head ${seated.map(v => v.toFixed(2))} is not at the seat ${seat}`);
  await page.evaluate(HIDE_HUD);
  venue.layout = await page.evaluate(`(() => { const l = window.__wde.date.active().eventQA().layout();
    return { mainTable: l.mainTable, solids: l.solids, seats: l.seats }; })()`);
  // Glance toward the cause (clamped), look down at the table.
  const stage = EVENT_CAUSE_STAGES[venue.key]?.[eventId];
  const focus = stage?.route ? stage.route[stage.contactIndex] : stage?.actor === 'diner' ? venue.layout.seats.chat_near.position : null;
  const glance = focus ? Math.max(-MAX_GLANCE_DEG, Math.min(MAX_GLANCE_DEG, viewAzimuthDeg(venue.key, focus))) : 0;
  const pitchDeg = PITCH_BY_EVENT[eventId] ?? 15;
  venue.view = { pitch: pitchDeg, yaw: +glance.toFixed(1) };
  await page.evaluate(`(() => { const T = AFRAME.THREE;
    const q = new T.Quaternion().setFromEuler(new T.Euler(-${pitchDeg * Math.PI / 180}, ${-glance * Math.PI / 180}, 0, 'YXZ'));
    __xrDevice.quaternion.set(q.x, q.y, q.z, q.w); return true; })()`);
  await sleep(400);
  await settle(page);
  // The head is fixed from here on: the left-eye camera is captured once for
  // the framing assertions.
  venue.eye = await page.evaluate(`(() => { const c = __wde.scene.renderer.xr.getCamera().cameras?.[0];
    return c && { view: [...c.matrixWorldInverse.elements], projection: [...c.projectionMatrix.elements] }; })()`);
}

const settle = page => page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');

async function runEvent(page, venue, eventId) {
  const ok = await page.evaluate(`window.__wde.date.active().eventQA().start(${JSON.stringify(eventId)})`);
  if (!ok) throw new Error(`could not open ${eventId} in ${venue.key}`);
  const samples = [];
  const frames = [];
  const textHits = [];
  const forbiddenSeen = new Set();
  for (let frame = 0; frame < FRAMES; frame++) {
    // Capture first (frame 0 is the instant the beat opens), then advance.
    await settle(page);
    const eye = await page.screenshot();
    frames.push({ at: SHEET_TIMES[frame], data: eye });
    const visible = await page.evaluate(VISIBLE_TEXT);
    for (const text of visible.texts) if (forbiddenText(text)) forbiddenSeen.add(text);
    for (const name of visible.ui) forbiddenSeen.add('ui:' + name);
    const next = SHEET_TIMES[frame + 1] ?? SHEET_TIMES[frame] + 1;
    samples.push(...JSON.parse(await page.evaluate(TICK_AND_SAMPLE(Math.round((next - SHEET_TIMES[frame]) / DT)))));
  }
  return { samples, frames, forbiddenSeen: [...forbiddenSeen] };
}

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------
const azimuth = (head, point) => Math.atan2(point[0] - head[0], head[2] - point[2]) * 180 / Math.PI;
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const actorOf = (sample, name) => sample.actors.find(a => a.name === name);
const CAUSE_ACTOR = { waiter: 'waiter', visitor: 'visitor', diner: 'diner' };


// ---------------------------------------------------------------------------
// Clearance and framing (the cause actor must stay clear of the date, the
// table and the player's head, and be readable in the player's view)
// ---------------------------------------------------------------------------
const { dateBody: MIN_DATE_BODY, dateHand: MIN_DATE_HAND, playerBody: MIN_PLAYER_BODY, playerHand: MIN_PLAYER_HAND,
  tableEdge: TABLE_MARGIN } = EVENT_CLEARANCE; // body joints stay TABLE_MARGIN outside the tabletop footprint
const SOLID_MARGIN = .05;
const TABLE_CLEAR_ABOVE = .12;  // body joints higher than this above the tabletop bow over it
const BODY_JOINTS = ['Head', 'Neck', 'Chest', 'Torso', 'Abdomen', 'Hips', 'UpperArmL', 'UpperArmR',
  'UpperLegL', 'UpperLegR', 'LowerLegL', 'LowerLegR'];
const FEET = ['FootL', 'FootR'];
const HANDS = ['WristL', 'WristR'];
const ARM_JOINTS = ['LowerArmL', 'LowerArmR', ...HANDS];
const DATE_JOINTS = ['Head', 'Neck', 'Chest', 'Torso', 'Abdomen', 'Hips'];
const FRAME_JOINTS = ['Head', 'Chest', 'Hips', 'UpperArmL', 'UpperArmR'];
const FRAME_LIMIT = .97;        // NDC: the whole upper body stays inside the frame
const FRAME_MAX_HEIGHT = 1.7;   // ... and fills at most 85% of its height
const FRAME_MAX_WIDTH = 1.2;    // ... and 60% of its width
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const pick = (joints, names) => names.map(name => joints?.[name]).filter(Boolean);

function project(eye, [x, y, z]) {
  const v = eye.view, q = eye.projection;
  const vx = v[0] * x + v[4] * y + v[8] * z + v[12], vy = v[1] * x + v[5] * y + v[9] * z + v[13],
    vz = v[2] * x + v[6] * y + v[10] * z + v[14];
  const cx = q[0] * vx + q[4] * vy + q[8] * vz + q[12], cy = q[1] * vx + q[5] * vy + q[9] * vz + q[13],
    cw = q[3] * vx + q[7] * vy + q[11] * vz + q[15];
  return cw > 0 ? { x: cx / cw, y: cy / cw, depth: cw } : null;
}

function clearanceMetrics(venue, samples, actorName, window) {
  const m = { dateBody: Infinity, dateHand: Infinity, playerBody: Infinity, playerHand: Infinity,
    tableDepth: -Infinity, solidDepth: -Infinity, samples: 0, worst: {} };
  const head = venue.head, table = venue.layout?.mainTable, solids = venue.layout?.solids ?? [];
  const note = (key, value, sample, lower = true) => {
    if (lower ? value < m[key] : value > m[key]) { m[key] = value; m.worst[key] = +(sample.event?.clock ?? 0).toFixed(2); }
  };
  for (const sample of samples) {
    const actor = actorOf(sample, actorName);
    if (!actor?.joints) continue;
    m.samples++;
    const date = actorOf(sample, 'date')?.joints;
    const body = [...pick(actor.joints, BODY_JOINTS), ...pick(actor.joints, FEET)];
    const bodyNoFeet = pick(actor.joints, BODY_JOINTS);
    const hands = pick(actor.joints, ARM_JOINTS);
    for (const target of pick(date, DATE_JOINTS)) {
      for (const point of bodyNoFeet) note('dateBody', dist3(point, target), sample);
      for (const point of hands) note('dateHand', dist3(point, target), sample);
    }
    for (const point of bodyNoFeet) note('playerBody', dist3(point, head), sample);
    for (const point of pick(actor.joints, HANDS)) note('playerHand', dist3(point, head), sample);
    if (table && venue.key !== 'picnic') {
      // Penetration depth into the tabletop footprint grown by the margin
      // (body joints only: an arm or a hand may cross the edge).
      // The table volume is the footprint up to the clutter line: a torso
      // bowing over the tabletop (a joint above that line) is not inside it.
      for (const point of bodyNoFeet) {
        if (point[1] > table.y + TABLE_CLEAR_ABOVE) continue;
        const inside = Math.min(point[0] - (table.minX - TABLE_MARGIN), (table.maxX + TABLE_MARGIN) - point[0],
          point[2] - (table.minZ - TABLE_MARGIN), (table.maxZ + TABLE_MARGIN) - point[2]);
        note('tableDepth', inside, sample, false);
      }
    }
    for (const point of bodyNoFeet) {
      for (const solid of solids) {
        if (solid.size[1] > 3 || solid.size[0] > 4 || solid.size[2] > 4) continue; // room shell
        const inside = Math.min(
          solid.size[0] / 2 + SOLID_MARGIN - Math.abs(point[0] - solid.position[0]),
          solid.size[1] / 2 + SOLID_MARGIN - Math.abs(point[1] - solid.position[1]),
          solid.size[2] / 2 + SOLID_MARGIN - Math.abs(point[2] - solid.position[2]));
        note('solidDepth', inside, sample, false);
      }
    }
  }
  // Framing, while the cause is in progress.
  const f = { checked: 0, outside: 0, maxHeight: 0, maxWidth: 0, worstOutside: 0 };
  if (venue.eye) {
    for (const sample of samples) {
      const clock = sample.event?.clock;
      if (clock == null || clock < window[0] || clock > window[1]) continue;
      const actor = actorOf(sample, actorName);
      if (!actor?.joints) continue;
      const pts = pick(actor.joints, FRAME_JOINTS).map(point => project(venue.eye, point));
      f.checked++;
      if (pts.some(point => !point)) { f.outside++; f.worstOutside = Infinity; continue; }
      const xs = pts.map(point => point.x), ys = pts.map(point => point.y);
      const over = Math.max(...xs.map(Math.abs), ...ys.map(Math.abs));
      if (over > FRAME_LIMIT) f.outside++;
      f.worstOutside = Math.max(f.worstOutside, over);
      f.maxHeight = Math.max(f.maxHeight, Math.max(...ys) - Math.min(...ys));
      f.maxWidth = Math.max(f.maxWidth, Math.max(...xs) - Math.min(...xs));
    }
  }
  m.frame = f;
  return m;
}

function assertClearance(venue, eventId, label, samples, actorName, stage, contactClock) {
  const hold = stage.holdSeconds ?? stage.laughSeconds ?? 1;
  const metrics = clearanceMetrics(venue, samples, actorName, [contactClock - .4, contactClock + hold]);
  const f = metrics.frame, cm = v => (v * 100).toFixed(0) + ' cm';
  check(`${label}: clearance sampled through the whole sequence (${metrics.samples} ticks)`, metrics.samples >= 60, { samples: metrics.samples });
  check(`${label}: the ${actorName}'s body stays >= ${cm(MIN_DATE_BODY)} from the date's head and torso (min ${cm(metrics.dateBody)} at t=${metrics.worst.dateBody}s)`,
    metrics.dateBody >= MIN_DATE_BODY, { min: metrics.dateBody, at: metrics.worst.dateBody });
  check(`${label}: the ${actorName}'s arms/hands stay >= ${cm(MIN_DATE_HAND)} from the date's head and torso (min ${cm(metrics.dateHand)})`,
    metrics.dateHand >= MIN_DATE_HAND, { min: metrics.dateHand, at: metrics.worst.dateHand });
  check(`${label}: the ${actorName}'s body stays >= ${cm(MIN_PLAYER_BODY)} from the player's head (min ${cm(metrics.playerBody)} at t=${metrics.worst.playerBody}s)`,
    metrics.playerBody >= MIN_PLAYER_BODY, { min: metrics.playerBody, at: metrics.worst.playerBody });
  check(`${label}: the ${actorName}'s hands stay >= ${cm(MIN_PLAYER_HAND)} from the player's head (min ${cm(metrics.playerHand)})`,
    metrics.playerHand >= MIN_PLAYER_HAND, { min: metrics.playerHand, at: metrics.worst.playerHand });
  if (venue.key !== 'picnic') check(`${label}: no body joint below the clutter line enters the tabletop footprint + ${cm(TABLE_MARGIN)} (depth ${cm(metrics.tableDepth)}, only an arm may cross the edge)`,
    metrics.tableDepth <= 0, { depth: metrics.tableDepth, at: metrics.worst.tableDepth });
  check(`${label}: no body joint penetrates furniture (depth ${cm(metrics.solidDepth)})`, metrics.solidDepth <= 0,
    { depth: metrics.solidDepth, at: metrics.worst.solidDepth });
  check(`${label}: the whole upper body stays inside the player's frame during the cause (${f.checked} ticks, worst |ndc| ${f.worstOutside.toFixed(2)})`,
    f.checked > 0 && f.outside === 0, f);
  check(`${label}: ...and does not fill the view (${(f.maxHeight / 2 * 100).toFixed(0)}% of the height, ${(f.maxWidth / 2 * 100).toFixed(0)}% of the width)`,
    f.maxHeight <= FRAME_MAX_HEIGHT && f.maxWidth <= FRAME_MAX_WIDTH, f);
  return metrics;
}

function assertEvent(venue, eventId, run) {
  const label = `${venue.key}/${eventId}`;
  const stage = EVENT_CAUSE_STAGES[venue.key]?.[eventId];
  const { samples } = run;
  const info = { label, stage: Boolean(stage) };
  check(`${label}: a cause stage is defined for this venue`, Boolean(stage), null);
  if (!stage) return info;
  const actorName = CAUSE_ACTOR[stage.actor];
  const contactIndex = samples.findIndex(sample => sample.event?.contactClock != null);
  check(`${label}: the cause makes contact`, contactIndex >= 0, null);
  if (contactIndex < 0) return info;
  const contact = samples[contactIndex];
  const head = [contact.player[0], 0, contact.player[2]];
  const cone = EVENT_VIEW_CONE_DEG;

  // -- actor visible before contact, entering from outside the cone ----------
  const pre = samples.slice(0, contactIndex + 1);
  const visiblePre = pre.filter(sample => actorOf(sample, actorName));
  if (stage.route) {
    const first = visiblePre[0];
    const firstAz = first ? azimuth(head, actorOf(first, actorName).position) : null;
    check(`${label}: the ${actorName} walks in from outside the view cone (no pop-in)`,
      first && Math.abs(firstAz) >= cone - 1, { firstAz });
    const holdEnd = (contact.event.contactClock ?? 0) + (stage.holdSeconds ?? 1);
    const seenSeconds = samples.filter(sample => sample.event && sample.event.clock <= holdEnd && actorOf(sample, actorName) &&
      Math.abs(azimuth(head, actorOf(sample, actorName).position)) <= cone).length * DT;
    check(`${label}: the ${actorName} is seen inside the cone for >= 1 s while approaching and at the table`,
      seenSeconds >= 1, { seenSeconds: +seenSeconds.toFixed(2) });
    // continuous motion: no teleport of the walking actor
    let maxStep = 0;
    for (let i = 1; i < visiblePre.length; i++) {
      const a = actorOf(visiblePre[i - 1], actorName), b = actorOf(visiblePre[i], actorName);
      maxStep = Math.max(maxStep, dist2(a.position, b.position));
    }
    check(`${label}: the ${actorName} moves continuously (max step ${maxStep.toFixed(3)} m)`, maxStep < .12, { maxStep });
  }
  const actorAtContact = actorOf(contact, actorName);
  check(`${label}: the ${actorName} is visible at contact`, Boolean(actorAtContact), null);
  const actorHead = actorAtContact?.head ?? actorAtContact?.position;
  const actorAz = actorAtContact ? azimuth(head, actorHead) : null;
  check(`${label}: causing actor inside the forward +-${cone} deg cone at contact (az ${actorAz?.toFixed(1)})`,
    actorAtContact && Math.abs(actorAz) <= cone, { actorAz });

  if (stage.route && stage.reach) {
    const hand = contact.event.handDistance;
    check(`${label}: the ${actorName}'s hand is on the ${stage.reach.prop ?? 'table edge'} at contact (${hand == null ? 'n/a' : (hand * 100).toFixed(0) + ' cm'})`,
      hand != null && hand < .2, { hand });
  }

  // -- the affected object --------------------------------------------------
  const prop = contact.prop;
  const propAz = prop ? azimuth(head, prop.position) : null;
  if (['water_spill', 'dropped_menu', 'bathroom_mishap'].includes(eventId)) {
    check(`${label}: affected prop ${prop?.id} inside the cone at contact (az ${propAz?.toFixed(1)})`,
      prop && Math.abs(propAz) <= cone, { propAz });
    const before = samples.slice(0, contactIndex).map(sample => sample.prop).filter(Boolean);
    const start = before[0]?.position ?? prop.position;
    const preMove = Math.max(0, ...before.map(item => Math.hypot(item.position[0] - start[0],
      item.position[1] - start[1], item.position[2] - start[2])));
    check(`${label}: the prop does not move before the contact (${(preMove * 100).toFixed(1)} cm)`, preMove < .02, { preMove });
    const after = samples.slice(contactIndex).map(sample => sample.prop).filter(Boolean);
    const peakSpeed = Math.max(...after.map(item => item.speed));
    const end = after.at(-1);
    const displacement = Math.hypot(end.position[0] - start[0], end.position[1] - start[1], end.position[2] - start[2]);
    let maxJump = 0;
    for (let i = 1; i < after.length; i++) maxJump = Math.max(maxJump, Math.hypot(
      after[i].position[0] - after[i - 1].position[0], after[i].position[1] - after[i - 1].position[1],
      after[i].position[2] - after[i - 1].position[2]));
    check(`${label}: cannon-es body velocity rises after the knock (peak ${peakSpeed.toFixed(2)} m/s)`, peakSpeed >= .25, { peakSpeed });
    check(`${label}: the body moved ${(displacement * 100).toFixed(0)} cm, in continuous steps (max ${(maxJump * 100).toFixed(1)} cm/tick)`,
      displacement >= .04 && maxJump < .1, { displacement, maxJump });
    const impulseAt = contact.event.contactClock, impulseSample = samples.find(sample => sample.event?.impulseAtClock != null);
    check(`${label}: the impulse is applied at the contact`, impulseSample &&
      Math.abs(impulseSample.event.impulseAtClock - impulseAt) < .35, { impulseAt, applied: impulseSample?.event.impulseAtClock });
    if (eventId === 'water_spill') {
      const minTilt = Math.min(...after.map(item => item.tilt ?? 1));
      const fill0 = before[0]?.fillL ?? prop.fillL, fill1 = end.fillL;
      check(`${label}: the cup tips over (min up-axis ${minTilt.toFixed(2)})`, minTilt < .6, { minTilt });
      check(`${label}: its water spills (fill ${fill0?.toFixed?.(3)} -> ${fill1?.toFixed?.(3)} L)`,
        fill0 != null && fill1 != null && fill1 < fill0 * .85, { fill0, fill1 });
    }
    if (eventId === 'dropped_menu') {
      check(`${label}: the menu leaves the table (dropped ${((start[1] - end.position[1]) * 100).toFixed(0)} cm)`,
        venue.key === 'picnic' ? displacement >= .15 : start[1] - end.position[1] >= .3, { start, end: end.position });
    }
    info.prop = { id: prop.id, peakSpeed, displacement, maxJump, preMove, propAz };
  } else if (eventId === 'wrong_order') {
    const dishes = samples.map(sample => sample.dish).filter(item => item?.visible);
    check(`${label}: the waiter carries the dish in (visible before contact)`,
      samples.slice(0, contactIndex).some(sample => sample.dish?.visible), null);
    let maxJump = 0;
    for (let i = 1; i < dishes.length; i++) maxJump = Math.max(maxJump, Math.hypot(
      dishes[i].position[0] - dishes[i - 1].position[0], dishes[i].position[1] - dishes[i - 1].position[1],
      dishes[i].position[2] - dishes[i - 1].position[2]));
    const end = samples.at(-1).dish;
    const dishAz = end ? azimuth(head, end.position) : null;
    check(`${label}: the dish travels continuously (max ${(maxJump * 100).toFixed(1)} cm/tick), no teleport`, maxJump < .12, { maxJump });
    check(`${label}: the dish is set down and rests on the table in view (az ${dishAz?.toFixed(1)})`,
      end?.visible && end.position[1] > .6 && Math.abs(dishAz) <= cone && samples.at(-1).event?.setdown?.released,
      { end, dishAz });
    info.prop = { id: 'wrong_dish', maxJump, dishAz };
  } else if (eventId === 'loud_guest') {
    const sample = samples.find(item => item.event?.animated);
    check(`${label}: the guest is visibly animated (laughing)`, Boolean(sample), null);
    const heads = samples.map(item => actorOf(item, 'diner')?.head).filter(Boolean);
    const spread = Math.max(...heads.map(h => Math.hypot(h[0] - heads[0][0], h[1] - heads[0][1], h[2] - heads[0][2])));
    check(`${label}: the guest's head moves while laughing (${(spread * 100).toFixed(1)} cm)`, spread >= .04, { spread });
    info.prop = { spread };
  } else if (eventId === 'awkward_friend') {
    const walked = visiblePre.length ? dist2(actorOf(visiblePre[0], 'visitor').position, actorAtContact.position) : 0;
    const dateAt = actorOf(contact, 'date');
    check(`${label}: the friend walked ${walked.toFixed(1)} m to the date's side`, walked >= 1.5, { walked });
    check(`${label}: the friend ends near the date`, dateAt && dist2(actorAtContact.position, dateAt.position) < 2.2, null);
    info.prop = { walked };
  }
  check(`${label}: no event title, notice, countdown or flash on screen`, run.forbiddenSeen.length === 0, run.forbiddenSeen);
  info.clearance = assertClearance(venue, eventId, label, samples, actorName, stage, contact.event.contactClock);
  if (venue.eye) {
    const q = venue.eye.projection;
    info.view = { head: venue.head, halfFovDeg: { left: +(Math.atan((1 - q[8]) / q[0]) * 180 / Math.PI).toFixed(1),
      right: +(Math.atan((1 + q[8]) / q[0]) * 180 / Math.PI).toFixed(1),
      up: +(Math.atan((1 + q[9]) / q[5]) * 180 / Math.PI).toFixed(1),
      down: +(Math.atan((1 - q[9]) / q[5]) * 180 / Math.PI).toFixed(1) } };
  }
  info.contactClock = contact.event.contactClock;
  info.actorAz = actorAz;
  return info;
}

// ---------------------------------------------------------------------------
// Contact sheets
// ---------------------------------------------------------------------------
async function composeSheet(eventId, rows) {
  const tileW = 330, cols = 5, gap = 6, labelH = 26, titleH = 30;
  const decoded = [];
  for (const row of rows) {
    const tiles = [];
    for (const frame of row.run.frames) {
      const raw = Buffer.isBuffer(frame.data) ? frame.data : Buffer.from(frame.data, 'base64');
      const meta = await sharp(raw).metadata();
      const eye = await sharp(raw).extract({ left: 0, top: 0, width: Math.floor(meta.width / 2), height: meta.height })
        .resize(tileW).png().toBuffer();
      tiles.push({ at: frame.at, buffer: eye });
    }
    decoded.push({ venue: row.venue.key, view: row.view, tiles });
  }
  const tileH = (await sharp(decoded[0].tiles[0].buffer).metadata()).height;
  const per = Math.ceil(FRAMES / cols);
  const rowH = titleH + per * (tileH + labelH + gap);
  const width = cols * tileW + (cols - 1) * gap;
  const height = decoded.length * rowH;
  const composite = [];
  let svg = '';
  decoded.forEach((row, rowIndex) => {
    const top = rowIndex * rowH;
    svg += `<text x="6" y="${top + 21}" font-family="sans-serif" font-size="19" font-weight="700" fill="#ffd9ec">` +
      `${eventId} - ${row.venue} (VR, left eye, ${row.view.pitch}° down, glance ${row.view.yaw}°)</text>`;
    row.tiles.forEach((tile, index) => {
      const x = (index % cols) * (tileW + gap);
      const y = top + titleH + Math.floor(index / cols) * (tileH + labelH + gap);
      composite.push({ input: tile.buffer, left: x, top: y + labelH });
      svg += `<rect x="${x}" y="${y}" width="${tileW}" height="${labelH}" fill="#241522"/>` +
        `<text x="${x + 8}" y="${y + 19}" font-family="sans-serif" font-size="17" font-weight="700" fill="#ffffff">t = ${tile.at.toFixed(2)} s</text>`;
    });
  });
  composite.push({ input: Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`), left: 0, top: 0 });
  const file = join(out, `${eventId}-vr-sequence.png`);
  await sharp({ create: { width, height, channels: 3, background: '#141016' } }).composite(composite)
    .png({ compressionLevel: 9 }).toFile(file);
  return file;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
await mkdir(out, { recursive: true });
const server = await serveDist(dist, 0);
const sheets = new Map();
try {
  for (const venue of VENUES) {
    if (venueFilter.length && !venueFilter.includes(venue.key)) continue;
    const events = EVENT_IDS.filter(id => applicable(venue, id) && (!eventFilter.length || eventFilter.includes(id)));
    if (!events.length) continue;
    const browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
    try {
      for (const eventId of events) {
        let page;
        try {
          page = await openPage(browser.cdpPort, 'about:blank', { onLog: text => {
            if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log(`[${venue.key}/${eventId}]`, text.slice(0, 500));
          } });
          await openVrDate(page, server, venue, eventId);
          const run = await runEvent(page, venue, eventId);
          if (dump) await writeFile(join(out, `samples-${venue.key}-${eventId}.json`), JSON.stringify(run.samples));
          results.push(assertEvent(venue, eventId, run));
          if (!sheets.has(eventId)) sheets.set(eventId, []);
          sheets.get(eventId).push({ venue, run, view: { ...venue.view } });
          const exceptions = page.logs.filter(line => /^EXCEPTION/.test(line));
          check(`${venue.key}/${eventId}: no uncaught page exceptions`, exceptions.length === 0, exceptions.slice(0, 5));
        } catch (error) {
          check(`${venue.key}/${eventId}: scenario ran to completion`, false, String(error?.stack || error).slice(0, 1500));
        } finally {
          if (page) await Promise.race([page.close().catch(() => {}), sleep(3000)]);
        }
      }
    } finally {
      browser.close();
      await sleep(300);
    }
  }
} finally {
  server.close?.();
}

const files = [];
if (!noSheet) for (const [eventId, rows] of sheets) files.push(await composeSheet(eventId, rows));
await writeFile(join(out, 'probe-results.json'), JSON.stringify({ generatedAt: new Date().toISOString(),
  cone: EVENT_VIEW_CONE_DEG, seatHead: SEAT_HEAD, results, checks, sheets: files }, null, 2));
for (const entry of checks) process.stdout.write(`${entry.pass ? 'PASS' : 'FAIL'} ${entry.name}${entry.pass ? '' : ' ' + JSON.stringify(entry.detail)}\n`);
const failed = checks.filter(entry => !entry.pass);
process.stdout.write(JSON.stringify({ pass: failed.length === 0, checks: checks.length, failed: failed.length, sheets: files }, null, 2) + '\n');
process.exit(reportOnly || failed.length === 0 ? 0 : 1);
