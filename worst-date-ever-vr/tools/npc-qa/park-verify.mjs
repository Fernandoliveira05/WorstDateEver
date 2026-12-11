#!/usr/bin/env node
// Visual + quantitative verification for the T3/T4 park-picnic ragdoll slice.
//
// Renders the production build in headless Chromium and, alongside the PNG
// frames, records the numeric rig state: joint angles (hinge/swing/twist),
// per-body speeds and the lowest body AABB (clipping) so each check in the
// verification list has a measured value, not a force argument.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { serveDist, launchChromium, openPage } from '../perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = resolve(root, 'dist');
const scenario = process.argv[2] ?? 'fall-front';
const outDir = resolve(root, 'docs/evidence/park-slice/ragdoll/' + scenario);
mkdirSync(outDir, { recursive: true });

const server = await serveDist(dist, 0);
const browser = await launchChromium(9800 + Math.floor(Math.random() * 100), { gpu: 'swiftshader' });
const page = await openPage(browser.cdpPort, server.url + '?venue=picnic&perf', { onLog() {} });
const evalIn = expr => page.evaluate(expr);

const shot = async name => {
  await evalIn(`(() => { const s = window.__wde.scene; s.renderer.render(s.object3D, s.__qaCamera); return true; })()`);
  const png = await page.screenshot();
  writeFileSync(outDir + '/' + name + '.png', png);
};

// One expression that snapshots the live rig: joint angles, speeds and clipping.
const SNAP = `(() => {
  const rig = [...window.__wde.date.active().npcPhysics.rigs.values()][0];
  if (!rig) return null;
  const s = rig.snapshot();
  const hinges = rig.jointLimits().filter(l => l.kind === 'hinge').map(l => ({
    name: l.name, value: +l.value.toFixed(3), lower: +l.lower.toFixed(3), upper: +l.upper.toFixed(3)
  }));
  let fastest = 0, lowestY = Infinity, pops = 0;
  for (const e of rig.entries) {
    fastest = Math.max(fastest, e.body.velocity.length(), e.body.angularVelocity.length());
    e.body.updateAABB();
    lowestY = Math.min(lowestY, e.body.aabb.lowerBound.y);
    for (const v of [e.body.position.x, e.body.position.y, e.body.position.z]) if (!Number.isFinite(v)) pops++;
  }
  return { state: s.state, downed: s.downed, release: s.releaseRequested,
    knockdown: s.knockdown ? { deadline: s.knockdown.deadline, hits: s.knockdown.hits } : null,
    pelvis: s.pelvis.position.map(v => +v.toFixed(2)), head: s.head.position.map(v => +v.toFixed(2)),
    fastest: +fastest.toFixed(3), lowestY: +lowestY.toFixed(3), pops,
    hinges, impacts: window.__wde.date.active().npcPhysics.impacts.length
  };
})()`;

try {
  await page.waitFor(`!!window.__wde`, 240000, 'wde boot');
  await evalIn(`(() => { window.__wde.menu?.close?.(); const g = window.__wde.scene.object3D.getObjectByName('Menu 3D'); if (g) g.visible = false; return true; })()`);
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 420, button: 'left', clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 420, button: 'left', clickCount: 1 });
  await page.waitFor(`!!window.__wde.date.active()`, 120000, 'date active');
  await evalIn(`(async () => {
    const { date, scene } = window.__wde;
    for (let i = 0; date.starting() && i < 240; i++) { date.tick(1/30); await new Promise(r => setTimeout(r, 20)); }
    if (!date.active() || date.starting()) throw new Error('date did not exit warm-up');
    scene.pause(); scene.renderer.setAnimationLoop(null);
    for (let i = 0; i < 540; i++) date.tick(1/30);
    return true;
  })()`);

  await evalIn(`(() => {
    const s = window.__wde.scene; const a = window.__wde.date.active(); const g = a.group;
    for (let i = 1; i < 6; i++) { const o = g.getObjectByName('Venue actor ' + i); if (o) o.visible = false; }
    for (const n of ['Conversation and feedback', 'Table props']) { const o = g.getObjectByName(n); if (o) o.visible = false; }
    s.camera.children.forEach(c => { if (c.type !== 'PerspectiveCamera') c.visible = false; });
    window.__wde.camera?.object3D?.children.forEach(c => { if (c.type !== 'PerspectiveCamera') c.visible = false; });
    const head = g.getObjectByName('Venue actor 0')?.getObjectByName('Head');
    const p = head ? head.getWorldPosition(new AFRAME.THREE.Vector3()) : new AFRAME.THREE.Vector3(0, .55, -.66);
    const c = new AFRAME.THREE.PerspectiveCamera(52, 1280/720, .05, 60);
    c.position.set(p.x + 2.4, p.y + 1.1, p.z + 1.4);
    c.lookAt(p.x, p.y + .05, p.z); c.updateMatrixWorld(true);
    s.__qaCamera = c; s.renderer.render(s.object3D, c); return true;
  })()`);

  const tick = async n => evalIn(`(() => { const d = window.__wde.date; for (let i = 0; i < ${n}; i++) d.tick(1/30); return true; })()`);
  const snap = async () => evalIn(SNAP);
  const impulse = (key, x, y, z) => evalIn(`(() => {
    const np = window.__wde.date.active().npcPhysics;
    const r = [...np.rigs.values()][0] ?? np.diagnosticRig(0);
    const b = r.byKey.get('${key}').body;
    r.applyImpulse('${key}', { x: ${x}, y: ${y}, z: ${z} }, { x: b.position.x, y: b.position.y, z: b.position.z });
    return true;
  })()`);
  const rows = [];

  const fall = async dir => {
    await shot('000-idle'); rows.push({ f: 0, s: await snap() });
    await impulse('chest', ...dir);
    for (const [name, frames] of [['020', 6], ['050', 9], ['090', 12], ['150', 18]]) {
      await tick(frames); await shot(name); rows.push({ f: name, s: await snap() });
    }
  };

  if (scenario === 'fall-front') await fall([0, 3, -22]);
  else if (scenario === 'fall-back') await fall([0, 3, 22]);
  else if (scenario === 'fall-side') await fall([22, 3, 0]);
  else if (scenario === 'light-prop') {
    await shot('000-idle'); rows.push({ f: 0, s: await snap() });
    await evalIn(`(() => {
      const np = window.__wde.date.active().npcPhysics;
      const r = np.diagnosticRig(0);
      const h = r.byKey.get('head').body.position;
      const b = np.world.bodies.find(b => (b.userData?.prop?.id ?? '').startsWith('park-strawberry'));
      if (!b) return false;
      b.userData.prop.owner = null; b.userData.prop.releasedAt = 0; b.userData.prop.npcImpactUntil = np.world.time + 2;
      b.position.set(h.x + .5, h.y, h.z); b.velocity.set(-6, 0, 0); b.angularVelocity.set(0, 0, 0); b.wakeUp();
      return true;
    })()`);
    await shot('010-contact'); rows.push({ f: '010-contact', s: await snap() });
    await tick(6); await shot('020'); rows.push({ f: '020', s: await snap() });
    await tick(18); await shot('080'); rows.push({ f: '080', s: await snap() });
    await tick(12); await shot('120'); rows.push({ f: '120', s: await snap() });
  } else if (scenario === 'downed') {
    await shot('000-idle'); rows.push({ f: 0, s: await snap() });
    // Launch the pelvis directly so the body is displaced well past the 0.55 m
    // recovery radius and must settle into the downed state instead of getting up.
    // Clear the QA diagnostic flag so the downed release genuinely hands the
    // pose back to animation (a diagnostic rig is held open for inspection).
    await evalIn(`(() => {
      const np = window.__wde.date.active().npcPhysics;
      const r = np.diagnosticRig(0);
      r.diagnostic = false;
      const b = r.byKey.get('pelvis').body;
      r.applyImpulse('pelvis', { x: 50, y: 4, z: 0 }, { x: b.position.x, y: b.position.y, z: b.position.z });
      return true;
    })()`);
    await tick(10); await shot('030-fall'); rows.push({ f: '030-fall', s: await snap() });
    await tick(50); await shot('200-slide'); rows.push({ f: '200-slide', s: await snap() });
    // Poll past the knockdown deadline (3 s) for downed, then past the downed
    // hold (4 s) for the release that triggers the blend-out.
    let released = false;
    for (let i = 0; i < 20 && !released; i++) {
      await tick(15);
      const s = await snap();
      if (s?.release) {
        await shot('blend-000');
        rows.push({ f: 'blend-000', s });
        // The blend-out hands the pose back to animation over ~0.4 s.
        for (const [name, n] of [['blend-003', 3], ['blend-006', 3], ['blend-012', 6]]) {
          await tick(n); await shot(name); rows.push({ f: name, s: await snap() });
        }
        released = true;
      } else if (s?.downed) {
        await shot('downed'); rows.push({ f: 'downed', s });
      } else if (s && i % 3 === 0) {
        await shot('t' + ((i + 1) * 15 + 60)); rows.push({ f: 't' + ((i + 1) * 15 + 60), s });
      }
    }
  }

  writeFileSync(outDir + '/frames.json', JSON.stringify(rows, null, 2));
  console.log('DONE', scenario, 'rows', rows.length);
} catch (error) {
  console.error('park-verify error:', error.message);
  console.error('logs', page.logs.slice(-5));
  process.exitCode = 1;
} finally {
  await page.close().catch(() => {});
  browser.close();
  server.close();
}
