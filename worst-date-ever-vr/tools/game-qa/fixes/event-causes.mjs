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
import { EVENT_CAUSE_STAGES, EVENT_VIEW_CONE_DEG, SEAT_HEAD, viewAzimuthDeg } from '../../../src/date/event-causes.mjs';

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
const HEAD_PITCH_DEG = 34;
const SHEET_STEP = 0.75;   // seconds of probe time between contact-sheet frames
const FRAMES = 13;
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
        walking: a.walking, activity: a.activity })),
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

async function openVrDate(page, server, venue) {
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
  if (Math.hypot(seated[0] - seat[0], seated[2] - seat[1]) > .35)
    throw new Error(`VR head ${seated.map(v => v.toFixed(2))} is not at the seat ${seat}`);
  await page.evaluate(HIDE_HUD);
  const pitch = HEAD_PITCH_DEG * Math.PI / 180;
  await page.evaluate(`(() => { __xrDevice.quaternion.set(Math.sin(-${pitch / 2}), 0, 0, Math.cos(${pitch / 2})); return true; })()`);
  await sleep(400);
}

const settle = page => page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');

async function runEvent(page, venue, eventId) {
  const ok = await page.evaluate(`window.__wde.date.active().eventQA().start(${JSON.stringify(eventId)})`);
  if (!ok) throw new Error(`could not open ${eventId} in ${venue.key}`);
  const samples = [];
  const frames = [];
  const textHits = [];
  const perFrame = Math.round(SHEET_STEP / DT);
  const forbiddenSeen = new Set();
  for (let frame = 0; frame < FRAMES; frame++) {
    // Capture first (frame 0 is the instant the beat opens), then advance.
    await settle(page);
    const eye = await page.screenshot();
    frames.push({ at: +(frame * SHEET_STEP).toFixed(2), data: eye });
    const visible = await page.evaluate(VISIBLE_TEXT);
    for (const text of visible.texts) if (forbiddenText(text)) forbiddenSeen.add(text);
    for (const name of visible.ui) forbiddenSeen.add('ui:' + name);
    samples.push(...JSON.parse(await page.evaluate(TICK_AND_SAMPLE(perFrame))));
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
    const seenSeconds = visiblePre.filter(sample => Math.abs(azimuth(head, actorOf(sample, actorName).position)) <= cone).length * DT;
    check(`${label}: the ${actorName} is seen inside the cone for >= 1 s before/at contact`,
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
    decoded.push({ venue: row.venue.key, tiles });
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
      `${eventId} - ${row.venue} (VR, left eye, ${HEAD_PITCH_DEG}° down)</text>`;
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
          await openVrDate(page, server, venue);
          const run = await runEvent(page, venue, eventId);
          if (dump) await writeFile(join(out, `samples-${venue.key}-${eventId}.json`), JSON.stringify(run.samples));
          results.push(assertEvent(venue, eventId, run));
          if (!sheets.has(eventId)) sheets.set(eventId, []);
          sheets.get(eventId).push({ venue, run });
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
