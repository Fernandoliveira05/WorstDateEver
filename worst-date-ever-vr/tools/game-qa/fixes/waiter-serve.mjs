#!/usr/bin/env node
// Waiter serving probe (emulated Quest 3 via IWER).
//
//   npm run build
//   node tools/game-qa/fixes/waiter-serve.mjs --dist dist
//     [--out docs/fixes/waiter-serve] [--venues sushi,bar,bistro,picnic]
//
// For sushi / bar / bistro:
//   1. asserts the venue staff cast (slot 4 counter, slot 5 server) uses the
//      venue's own models and the right model is on screen;
//   2. starts a real table-service order through the venue QA hook, then ticks
//      the production simulation through approach, turn/place, release, rest
//      and leave;
//   3. asserts the served object is an existing registered interactable prop
//      (grip zones, real physics body), rests on the tabletop within 5 mm,
//      inside the table bounds, obeys prop-calm, the waiter faces the table
//      (dot > 0.7) at release, and the prop can be grabbed through the
//      existing controller `press` and tracked-hand `grabNear` paths;
//   4. captures 1280x720 player's-eye screenshots of approach, the place
//      moment, the resting object and the player grabbing it.
//
// For picnic:
//   asserts there is no table-server actor, no menu prop, no order flow and
//   no restaurant staff model; runs all four picnic world events plus 2+
//   minutes of date ticks without page errors, and saves one overview shot.
//
// One headless Chromium at a time; it is always closed in `finally`.

import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const root = resolve(new URL('../../../', import.meta.url).pathname);
const dist = resolve(root, option('dist', 'dist'));
const out = resolve(root, option('out', 'docs/fixes/waiter-serve'));
const venueFilter = (option('venues', 'sushi,bar,bistro,picnic') || '').split(',').filter(Boolean);
const DT = 1 / 30;

const VENUES = {
  sushi: { order: 'sushi-edamame', server: 'yuki', counter: 'kenji' },
  bistro: { order: 'bistro-massa', server: 'biawaitress', counter: 'tiago' },
  bar: { order: 'bar-mandioca', server: 'barblond', counter: 'barguest' }
};

if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`${dist}/index.html is missing. Run \`npm run build\` first.`);
  process.exit(1);
}
await mkdir(out, { recursive: true });

// Count root headless Chromium trees (ignore child renderer zygotes and shell
// processes whose command line happens to mention the pattern).
function headlessTrees() {
  let count = 0;
  try {
    for (const pid of readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue;
      try {
        const comm = readFileSync(`/proc/${pid}/comm`, 'utf8').trim();
        if (!comm.startsWith('chrom')) continue;
        const args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
        if (args.includes('--headless=new') && !args.includes('--type=')) count++;
      } catch { /* process vanished */ }
    }
  } catch { /* no procfs */ }
  return count;
}
if (headlessTrees() >= 1) {
  console.error('Another headless Chromium is already running.');
  process.exit(2);
}

const checks = [];
const results = {};
let failed = false;
function check(name, condition, detail = '') {
  checks.push({ name, pass: Boolean(condition), detail });
  if (!condition) failed = true;
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail !== '' && detail != null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
}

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
    const avatar = __wde.scene.object3D.getObjectByName('Avatar do jogador');
    if (avatar && !window.__showAvatar) hide(avatar);
    const xr = __wde.scene.object3D.getObjectByName('XR articulated hands');
    if (xr && !window.__showAvatar) hide(xr);
    try { return original(scene, camera); } finally { for (const node of hidden) node.visible = true; }
  };
  window.__hudWrap = true;
  return true;
})()`;

const settle = page => page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');

const aimAt = async (page, target) => {
  await page.evaluate(`(() => {
    const T = AFRAME.THREE, w = __wde;
    const cam = w.camera.object3D;
    const eye = cam.getWorldPosition(new T.Vector3());
    const m = new T.Matrix4().lookAt(eye, new T.Vector3(...${JSON.stringify(target)}), new T.Vector3(0, 1, 0));
    const worldQ = new T.Quaternion().setFromRotationMatrix(m);
    const rigQ = w.rig.object3D.getWorldQuaternion(new T.Quaternion());
    const q = rigQ.invert().multiply(worldQ);
    __xrDevice.quaternion.set(q.x, q.y, q.z, q.w);
    return true;
  })()`);
  await sleep(180);
  await settle(page);
};

async function saveShot(page, file) {
  const raw = await page.screenshot();
  let buffer = raw;
  const meta = await sharp(raw).metadata();
  if (meta.width !== 1280 || meta.height !== 720) {
    buffer = await sharp(raw).resize(1280, 720, { fit: 'fill' }).png().toBuffer();
  }
  await writeFile(file, buffer);
  console.log(`saved ${file}`);
}

async function openVrDate(page, server, venueKey) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + `?xremu=1&opening=off&perf&venue=${venueKey}&v=${Date.now()}` });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('Boolean(window.__wde.date.active())', 240000, 'date active');
  await gesture(`document.getElementById('enter-vr')?.click(); true`);
  await page.waitFor('!!window.__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(900);
  await page.evaluate(`(async () => {
    const { date } = window.__wde;
    window.__wde.menu?.close?.();
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component) component.tick = function () {};
    for (let i = 0; date.starting() && i < 600; i++) { date.tick(${DT * 2}); await new Promise(r => setTimeout(r, 30)); }
    for (let i = 0; i < 270; i++) date.tick(${DT * 2});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 2000; i++) date.tick(${DT * 2});
    if (date.getView().session.phase !== 'dialogue') throw new Error('never reached dialogue');
    for (let i = 0; i < 20; i++) date.tick(${DT});
    return true;
  })()`);
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.evaluate(`window.__wde.date.recenter()`);
    await settle(page);
    await sleep(220);
  }
  await page.evaluate(HIDE_HUD);
}

const stepUntil = async (page, condition, maxTicks = 2400) => {
  const raw = await page.evaluate(`(() => {
    const w = window.__wde, qa = w.date.active().serveQA();
    try {
      for (let i = 0; i < ${maxTicks}; i++) {
        const s = qa.state();
        if (${condition}) return JSON.stringify({ ok: true, ticks: i, state: s });
        w.date.tick(${DT});
      }
      return JSON.stringify({ ok: false, timeout: true, ticks: ${maxTicks}, state: qa.state() });
    } catch (error) {
      return JSON.stringify({ ok: false, error: String(error?.stack || error), state: qa.state() });
    }
  })()`);
  return JSON.parse(raw);
};

const tickFor = async (page, ticks) => {
  const raw = await page.evaluate(`(() => {
    const w = window.__wde;
    try { for (let i = 0; i < ${ticks}; i++) w.date.tick(${DT}); return JSON.stringify({ ok: true }); }
    catch (error) { return JSON.stringify({ ok: false, error: String(error?.stack || error) }); }
  })()`);
  return JSON.parse(raw);
};

async function runRestaurant(page, server, venueKey, spec) {
  const label = venueKey;
  await openVrDate(page, server, venueKey);
  const cast = JSON.parse(await page.evaluate(`JSON.stringify(__wde.date.active().serveQA().cast())`));
  check(`${label}: counter attendant is ${spec.counter}`, cast.counter === spec.counter, cast);
  check(`${label}: table server is ${spec.server}`, cast.server === spec.server, cast);
  check(`${label}: server model is on scene actor 5`,
    cast.actorKeys[5] === spec.server && cast.actorKeys[4] === spec.counter, cast.actorKeys);
  check(`${label}: restaurant has its menu prop`, JSON.parse(await page.evaluate(
    `JSON.stringify(__wde.date.active().serveQA().menu())`)).present === true);
  const started = await page.evaluate(`__wde.date.active().serveQA().start(${JSON.stringify(spec.order)})`);
  check(`${label}: full table-service cycle started (${spec.order})`, started === true, started);

  // 1. approach: waiter walking to the table with the real prop on the tray.
  const approach = await stepUntil(page,
    `s.phase === 'returning' && s.waiter && s.waiter.visible && s.waiter.walking && s.served && s.served.visible && Math.hypot(s.waiter.position[0] - s.surface.cx, s.waiter.position[2] - s.surface.cz) < ${venueKey === 'bistro' ? 1.35 : 1.0}`,
    2400);
  check(`${label}: waiter returns to the table carrying the served prop`, approach.ok, approach.state ?? approach.error);
  if (approach.ok) {
    const s = approach.state;
    const target = [s.waiter.position[0], 0.95, s.waiter.position[2]];
    await aimAt(page, target);
    await saveShot(page, join(out, `${label}-approach.png`));
  }

  // 2. place moment: mid-placement, arm reaching toward the drop point.
  const place = await stepUntil(page,
    `s.phase === 'presenting' && s.phaseAge != null && s.phaseAge >= 0.55 && s.served && !s.delivered`,
    480);
  check(`${label}: waiter performs the place animation on the table side`, place.ok, place.state ?? place.error);
  let handReach = null;
  if (place.ok) {
    const s = place.state;
    const p = s.served.position;
    handReach = JSON.parse(await page.evaluate(`(() => {
      const T = AFRAME.THREE, active = __wde.date.active();
      const s = active.serveQA().state();
      const rec = active.animationQA().actors[5];
      const wrist = rec?.bones?.WristR?.getWorldPosition(new T.Vector3());
      const prop = s.served ? new T.Vector3(...s.served.position) : null;
      return JSON.stringify({ wrist: wrist?.toArray() ?? null, prop: s.served?.position ?? null,
        distance: wrist && prop ? wrist.distanceTo(prop) : null });
    })()`));
    check(`${label}: waiter's right hand reaches the served prop (${handReach.distance == null ? 'n/a' : handReach.distance.toFixed(3) + ' m'})`,
      handReach.distance != null && handReach.distance < 0.24, handReach);
    await aimAt(page, [p[0], p[1] + 0.12, p[2]]);
    await saveShot(page, join(out, `${label}-place.png`));
  }

  // 3. release + resting object, then let the waiter turn and leave.
  const rest = await stepUntil(page, `s.delivered === true && s.phase === 'leaving'`, 480);
  check(`${label}: object released and waiter turns to leave`, rest.ok, rest.state ?? rest.error);
  if (rest.ok) {
    const moved = await tickFor(page, 12);
    check(`${label}: leaving tick ran without error`, moved.ok, moved.error ?? '');
  }
  const state = JSON.parse(await page.evaluate(`JSON.stringify(__wde.date.active().serveQA().state())`));
  const propDb = JSON.parse(await page.evaluate(`(() => {
    const active = __wde.date.active();
    const s = active.serveQA().state();
    const bodies = active.propQA().bodies();
    return JSON.stringify({ bodies: bodies.filter(b => b.id === s.servedPropId), present: active.serveQA().propsPresent() });
  })()`));
  if (state.served) {
    const served = state.served;
    const heightError = Math.abs(served.bottom - state.tableTop);
    check(`${label}: served object is a registered interactable prop (${served.id})`,
      served.registered && served.hasGripZones && served.hasBody && propDb.bodies.length === 1 &&
      propDb.present.includes(served.id), served);
    check(`${label}: rests on the tabletop within 5 mm (error ${(heightError * 1000).toFixed(2)} mm)`,
      heightError <= .005, { bottom: served.bottom, tableTop: state.tableTop, error: heightError });
    check(`${label}: object is inside the table bounds`, served.inside, served);
    check(`${label}: object obeys prop-calm at rest (speed ${served.speed.toFixed(4)}, sleep ${served.sleepState})`,
      served.speed < .02 && served.angularSpeed < .02 && served.bodyType === 1 && served.sleepState === 2, served);
    check(`${label}: waiter faces the table at release (dot ${Number(state.releaseFacingDot).toFixed(3)})`,
      Number.isFinite(state.releaseFacingDot) && state.releaseFacingDot > 0.7,
      { dot: state.releaseFacingDot, yaw: state.releaseYaw });
    await aimAt(page, [served.position[0], served.position[1] + 0.05, served.position[2]]);
    await saveShot(page, join(out, `${label}-resting.png`));

    // 4. grab through the existing controller press and tracked-hand grabNear paths.
    const grabbed = JSON.parse(await page.evaluate(`(() => {
      const T = AFRAME.THREE, w = __wde, active = w.date.active();
      const qa = active.serveQA();
      const read = () => qa.state();
      const grabPoint = () => {
        const s = read();
        const p = s.served.position;
        return new T.Vector3(p[0], p[1] + Math.max(.02, (s.served.size?.[1] ?? .05) * .4), p[2]);
      };
      const eye = w.camera.object3D.getWorldPosition(new T.Vector3());
      const rotation = new T.Quaternion();
      let top = grabPoint();
      const toProp = top.clone().sub(eye);
      const ray = new T.Raycaster(eye.clone(), toProp.clone().normalize());
      const horizontal = new T.Vector3(eye.x - top.x, 0, eye.z - top.z).normalize();
      const wrist = top.clone().addScaledVector(horizontal, .07);
      const pressGrabbed = active.press('right', ray, rotation, top.clone(), true, wrist);
      const pressHolding = active.holding('right');
      const pressOwner = read().served?.owner ?? null;
      if (pressHolding) active.release('right', false);
      w.date.tick(1 / 60);
      top = grabPoint();
      const wrist2 = top.clone().addScaledVector(horizontal, .07);
      const handGrabbed = active.grabNear('right', top.clone(), rotation,
        eye.clone().addScaledVector(horizontal, -.10), wrist2, .12);
      const handHolding = active.holding('right');
      const handOwner = read().served?.owner ?? null;
      // Lift the grabbed prop toward the player for the capture.
      if (handHolding) {
        const lift = new T.Vector3(top.x, top.y + .16, top.z + .10);
        active.move('right', ray, rotation, lift);
        for (let i = 0; i < 14; i++) w.date.tick(1 / 30);
      }
      const held = read().served?.position ?? null;
      const heldOwner = read().served?.owner ?? null;
      return JSON.stringify({ pressGrabbed, pressHolding, pressOwner, handGrabbed, handHolding, handOwner,
        held, heldOwner });
    })()`));
    check(`${label}: controller grab path takes the served prop`,
      grabbed.pressGrabbed && grabbed.pressHolding && grabbed.pressOwner === 'right', grabbed);
    check(`${label}: tracked-hand grab path takes the served prop`,
      grabbed.handGrabbed && grabbed.handHolding && grabbed.handOwner === 'right', grabbed);
    if (grabbed.held) await aimAt(page, [grabbed.held[0], grabbed.held[1] + .04, grabbed.held[2]]);
    // Draw the first-person right hand at the held object's grip for the capture.
    await page.evaluate(`(() => {
      const T = AFRAME.THREE, w = __wde, active = w.date.active();
      const s = active.serveQA().state();
      if (!s.served) return false;
      const p = s.served.position;
      const quat = new T.Quaternion();
      const pose = { position: new T.Vector3(p[0], p[1], p[2]), orientation: quat, squeeze: 1 };
      const drawn = active.heldPose('right', pose);
      window.__showAvatar = true;
      w.avatar?.poseHands?.({ right: drawn }, true);
      return true;
    })()`);
    await settle(page);
    await sleep(120);
    await saveShot(page, join(out, `${label}-grab.png`));
    await page.evaluate(`window.__showAvatar = false; true`);
    await page.evaluate(`__wde.date.active().release('right', false); true`);
    results[label] = { cast, started, approach: approach.state, place: place.state, resting: state, grabbed };
  } else {
    check(`${label}: served prop state is available`, false, state);
  }
  const exceptions = page.logs.filter(line => /^EXCEPTION/.test(line));
  check(`${label}: no uncaught page exceptions`, exceptions.length === 0, exceptions.slice(0, 5));
}

async function runPicnic(page, server) {
  await openVrDate(page, server, 'picnic');
  const base = JSON.parse(await page.evaluate(`(() => {
    const w = __wde, active = w.date.active(), qa = active.serveQA(), eq = active.eventQA();
    const layout = eq.layout();
    const state = eq.state();
    return JSON.stringify({
      cast: qa.cast(), menu: qa.menu(), layoutMenu: layout.menu,
      actor5InScene: Boolean(active.group.getObjectByName('Venue actor 5')),
      waiterActorVisible: state.actors.some(a => a.name === 'waiter' && a.visible),
      waiterActorPresent: state.actors.some(a => a.name === 'waiter'),
      orderStart: qa.start('cafe-pao-queijo')
    });
  })()`));
  const restaurantStaff = ['biawaitress', 'yuki', 'tiago', 'kenji', 'barguest', 'barblond'];
  check('picnic: no table-server actor exists', base.cast.server === null && base.cast.hasServer === false &&
    !base.actor5InScene && !base.waiterActorPresent, base.cast);
  check('picnic: no waiter actor is visible', base.waiterActorVisible === false);
  check('picnic: no restaurant staff model in the cast',
    base.cast.actorKeys.every(key => !restaurantStaff.includes(key)), base.cast.actorKeys);
  check('picnic: no menu prop', base.menu.present === false && base.layoutMenu === false, base.menu);
  check('picnic: table-service/order hook refuses to start', base.orderStart === false, base.orderStart);

  await aimAt(page, [0, 0.12, -0.35]);
  await saveShot(page, join(out, 'picnic-overview.png'));

  // Exercise every picnic world event (all caused by a visitor/diner/foot,
  // never a waiter) and then run 2+ minutes of date ticks.
  const run = JSON.parse(await page.evaluate(`(() => {
    const w = __wde, active = w.date.active(), eq = active.eventQA();
    const errors = [], events = [];
    const DT = ${DT};
    try {
      for (const id of ['water_spill', 'dropped_menu', 'bathroom_mishap', 'awkward_friend']) {
        const view = w.date.getView();
        if (view.session.completedEventIds.includes(id)) { events.push({ id, skipped: true }); continue; }
        const started = eq.start(id);
        let cause = null, chosen = false, contact = false, ticks = 0;
        for (; ticks < 480; ticks++) {
          w.date.tick(DT);
          const s = eq.state();
          if (s.event) {
            cause = s.event.causeActor;
            if (s.event.contactClock != null) contact = true;
          }
          const beat = w.date.getView().beat;
          if (!chosen && beat && beat.phase === 'choice_window' && w.date.getView().choices.length) {
            eq.choose(w.date.getView().choices.find(c => c.id === 'ignore')?.id ?? w.date.getView().choices[0].id);
            chosen = true;
          }
          if (chosen && (!beat || beat.phase === 'cooldown' || !w.date.getView().beat)) break;
        }
        events.push({ id, started, cause, contact, chosen, ticks });
        // Wait for the beat cooldown to clear before opening the next one.
        for (let i = 0; i < 180; i++) {
          const beat = w.date.getView().beat;
          if (!beat || beat.phase === 'cooldown') break;
          w.date.tick(DT);
        }
      }
      const before = w.date.getView().time;
      let idleEventIds = new Set(), causeActors = new Set(), ticks = 0;
      for (; ticks < 2000; ticks++) {
        w.date.tick(1 / 15);
        const s = eq.state();
        if (s.event) { idleEventIds.add(s.event.id); causeActors.add(s.event.causeActor); }
      }
      const view = w.date.getView();
      return JSON.stringify({ errors, events, idleTicks: ticks, idleSeconds: +(view.time - before).toFixed(1),
        idleEvents: [...idleEventIds], idleCauses: [...causeActors], completed: view.session.completedEventIds,
        phase: view.session.phase });
    } catch (error) { return JSON.stringify({ errors: [...errors, String(error?.stack || error)], events }); }
  })()`));
  check('picnic: all four picnic events run with a non-waiter cause', run.errors.length === 0 &&
    run.events.length === 4 && run.events.every(event => event.skipped || (event.started && event.cause &&
      event.cause !== 'waiter')), run.events);
  check('picnic: 2+ minutes of date ticks ran without errors', run.errors.length === 0 && run.idleSeconds >= 120,
    { seconds: run.idleSeconds, errors: run.errors.slice(0, 2) });
  check('picnic: no event is caused by a waiter', !run.idleCauses?.includes('waiter') &&
    run.events.every(event => event.cause !== 'waiter'), run.idleCauses);
  const exceptions = page.logs.filter(line => /^EXCEPTION/.test(line));
  check('picnic: no uncaught page exceptions', exceptions.length === 0, exceptions.slice(0, 5));
  results.picnic = { base, run };
}

const server = await serveDist(dist, 0);
let browser;
try {
  browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
  for (const venueKey of venueFilter) {
    const page = await openPage(browser.cdpPort, 'about:blank', {
      onLog: text => { if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log(`[${venueKey}]`, text.slice(0, 600)); }
    });
    try {
      if (venueKey === 'picnic') await runPicnic(page, server);
      else if (VENUES[venueKey]) await runRestaurant(page, server, venueKey, VENUES[venueKey]);
      else check(`${venueKey}: known venue`, false, venueKey);
    } catch (error) {
      check(`${venueKey}: scenario ran to completion`, false, String(error?.stack || error).slice(0, 1500));
    } finally {
      await Promise.race([page.close().catch(() => {}), sleep(3000)]);
    }
  }
} finally {
  browser?.close?.();
  server.close?.();
  await sleep(200);
}

await writeFile(join(out, 'probe-results.json'), JSON.stringify({
  generatedAt: new Date().toISOString(), checks, results
}, null, 2));
const failures = checks.filter(entry => !entry.pass);
console.log(JSON.stringify({ pass: failures.length === 0, checks: checks.length, failed: failures.length }, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
