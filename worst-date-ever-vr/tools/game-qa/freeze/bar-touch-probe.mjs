#!/usr/bin/env node
// Diagnose: sweep a hand through every bar prop and the seated chair,
// timing each venue call. Usage: node bar-touch-probe.mjs <dist>
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist } from '../../perf/cdp-session.mjs';

const dist = process.argv[2] ?? 'dist-qa';
const server = await serveDist(dist, 0);
let browser, page;
try {
  browser = await launchChromium(await freePort(), { gpu: 'swiftshader', width: 640, height: 480 });
  page = await openPage(browser.cdpPort, 'about:blank', { onLog: t => /EXCEPTION|warn|NaN/i.test(t) && console.log('[page]', t.slice(0, 300)) });
  await page.send('Page.navigate', { url: server.url + '?perf&venue=bar' });
  await page.waitFor('window.__wde?.scene?.renderer', 180000, 'scene');
  await page.evaluate(`(() => { __wde.scene.renderer.render = () => {};
    const ff = () => { if (__wde.date.starting()) __wde.date.tick(.1); if (!__wde.date.active()) requestAnimationFrame(ff); }; ff(); return true; })()`);
  for (let i = 0; i < 60; i++) {
    const s = await page.evaluate('JSON.stringify({starting: __wde.date.starting(), active: Boolean(__wde.date.active())})').catch(e => e.message);
    if (i % 6 === 0) console.log('state', s);
    if (s.includes('"active":true')) break;
    await new Promise(r => setTimeout(r, 5000));
  }
  // Let the seat get occupied.
  await page.evaluate(`(() => { for (let i = 0; i < 80; i++) __wde.date.tick(1/72); return true; })()`);
  const report = await page.evaluate(`(() => {
    const T = AFRAME.THREE, stage = __wde.date.active();
    const out = { rigs: [], props: [], worst: [] };
    for (const [id, rig] of stage.chairRigs) out.rigs.push({ id, occupied: rig.occupied, type: rig.body.type });
    const world = stage.npcPhysics?.world;
    out.bodies = world?.bodies.length;
    const time = (label, fn) => { const t = performance.now(); fn(); const ms = performance.now() - t; out.worst.push({ label, ms: +ms.toFixed(1) }); return ms; };
    const targets = [];
    for (const [id, rig] of stage.chairRigs) targets.push({ id: 'chair-' + id, body: rig.body });
    for (const door of stage.mechanisms.doors.values()) targets.push({ id: door.objectId, body: door.body });
    for (const b of world.bodies) if (b.userData?.interactionId && !targets.some(t => t.body === b)) targets.push({ id: b.userData.interactionId, body: b });
    for (const { id, body } of targets) {
      const c = new T.Vector3(body.position.x, body.position.y + .45, body.position.z);
      let total = 0;
      // Sweep through the body over 24 frames for each hand action.
      for (let f = 0; f < 24; f++) {
        const p = c.clone().add(new T.Vector3((f - 12) * .02, 0, 0));
        total += time(id + ' contact', () => stage.handContact('right', p));
        total += time(id + ' tick', () => __wde.date.tick(1/72));
      }
      stage.handContact('right', null);
      const grab = time(id + ' grabNear', () => stage.grabNear('right', c, new T.Quaternion(), c.clone().add(new T.Vector3(0,.1,0)), c));
      let held = 0;
      for (let f = 0; f < 24; f++) {
        held += time(id + ' heldTick', () => { stage.move('right', { ray: new T.Ray(c, new T.Vector3(0,0,-1)) }, new T.Quaternion(), c); __wde.date.tick(1/72); });
        if (stage.holding('right')) held += time(id + ' heldPose', () => stage.heldPose('right', { position: c, orientation: new T.Quaternion() }));
      }
      stage.release('right', false);
      const nan = world.bodies.some(b => !Number.isFinite(b.position.x + b.position.y + b.position.z));
      out.props.push({ id, contactMs: +total.toFixed(1), grabMs: +grab.toFixed(1), heldMs: +held.toFixed(1), nan, bodies: world.bodies.length });
    }
    out.worst = out.worst.sort((a, b) => b.ms - a.ms).slice(0, 15);
    return out;
  })()`, 600000);
  console.log(JSON.stringify(report, null, 1));
} finally {
  page?.close?.(); browser?.close(); server.close?.();
}
