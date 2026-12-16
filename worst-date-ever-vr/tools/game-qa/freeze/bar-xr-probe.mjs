#!/usr/bin/env node
// Diagnose the touch freeze in the bar with the real client loop: IWER
// (Quest 3) in headless Chromium, controllers or tracked hands swept through
// every chair, prop and door. Rendering is stubbed; every scene tick still
// runs. A watchdog pauses the debugger when a sweep stalls and prints the
// stuck JavaScript stack.
//
//   node tools/game-qa/freeze/bar-xr-probe.mjs <dist> [hand|controller]
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';

const dist = process.argv[2] ?? 'dist-qa';
const mode = process.argv[3] ?? 'hand';
const only = process.env.ONLY;
const server = await serveDist(dist, 0);
const browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 640, height: 480 });
let pageTypeErrors = 0;
const page = await openPage(browser.cdpPort, 'about:blank', {
  onLog: t => {
    if (/\[page\]\s+TypeError|TypeError:/.test(t)) pageTypeErrors++;
    if (!/pcfsoft|xremu|THREE.WebGLRenderer|\[perf\]/.test(t)) console.log('[page]', t.slice(0, 1500));
  }
});
const gesture = e => page.send('Runtime.evaluate', { expression: e, userGesture: true, awaitPromise: true, returnByValue: true });

async function guarded(expression, ms = 20000) {
  let timer;
  const stall = new Promise(resolve => { timer = setTimeout(() => resolve('__STALL__'), ms); });
  const result = await Promise.race([page.evaluate(expression), stall]);
  clearTimeout(timer);
  if (result !== '__STALL__') return result;
  await page.send('Debugger.enable');
  const paused = new Promise(resolve => page.on(m => m.method === 'Debugger.paused' && resolve(m.params)));
  await page.send('Debugger.pause');
  const params = await Promise.race([paused, sleep(10000).then(() => null)]);
  console.log('\n=== STALL: paused stack ===');
  for (const frame of params?.callFrames?.slice(0, 25) ?? [])
    console.log(`  ${frame.functionName || '(anon)'}  ${frame.url.split('/').pop()}:${frame.location.lineNumber + 1}:${frame.location.columnNumber + 1}`);
  throw new Error('stalled');
}

const report = { mode, sweeps: [] };
try {
  const input = mode === 'hand' ? '&xrinput=hand' : '';
  await page.send('Page.navigate', { url: server.url + `?xremu=1${input}&opening=off&venue=bar` });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.evaluate(`(() => { const r = __wde.scene.renderer; window.__render = r.render; r.render = () => {};
    const ff = () => { if (__wde.date.starting()) __wde.date.tick(.1); if (!__wde.date.active()) requestAnimationFrame(ff); }; ff(); return true; })()`);
  await page.waitFor('Boolean(__wde.date.active())', 300000, 'bar active');
  // Frame monitor (installed before VR entry) around the scene tick (the whole client update).
  await page.evaluate(`(() => {
    const b = __wde.scene.components['wde-bedroom'].bedroom, tick = b.tick.bind(b);
    window.__frames = [];
    b.tick = dt => { const a = performance.now(); tick(dt); window.__frames.push(performance.now() - a); };
    return true; })()`);
  await page.evaluate('__wde.scene.renderer.render = window.__render; true');
  await gesture(`document.getElementById('enter-vr')?.click()`);
  await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
  await page.waitFor('window.__frames.length > 3', 240000, 'game tick running in VR');
  await page.evaluate('__wde.scene.renderer.render = () => {}; true');
  await sleep(1500);
  await page.evaluate('(() => { try { __wde.menu.close?.() ?? __wde.menu.hide?.(); } catch {} return __wde.menu.visible; })()');
  await sleep(3000);
  console.log('after menu close', await page.evaluate(`JSON.stringify({ menu: __wde.menu.visible, t: __wde.date.getView()?.time,
    seat: __wde.date.active().chairRigs.get('player_seat')?.occupied, frames: window.__frames.length })`));
  await sleep(2000);
  const targets = JSON.parse(await page.evaluate(`(() => {
    const stage = __wde.date.active(), world = stage.npcPhysics.world, out = [];
    for (const [id, rig] of stage.chairRigs) out.push({ id: 'chair-' + id, occupied: rig.occupied, p: rig.body.position });
    for (const door of stage.mechanisms.doors.values()) out.push({ id: door.objectId, p: door.body.position });
    for (const b of world.bodies) { const id = b.userData?.interactionId;
      if (id && !out.some(t => t.id === id) && b.type !== 2) out.push({ id, p: b.position }); }
    return JSON.stringify(out.map(t => ({ ...t, p: [t.p.x, t.p.y, t.p.z] }))); })()`));
  console.log('targets', targets.length, targets.map(t => t.id).join(' '));
  for (const target of targets) {
    if (only && !target.id.includes(only)) continue;
    const before = JSON.parse(await page.evaluate(`JSON.stringify({ bodies: __wde.date.active().npcPhysics.world.bodies.length })`));
    await page.evaluate('window.__frames.length = 0; true');
    // Sweep the hand through the body at seat-pad and back heights over ~1.6 s.
    await guarded(`new Promise(done => {
      const T = AFRAME.THREE, d = __xrDevice, rig = __wde.rig.object3D;
      const input = ${mode === 'hand' ? 'd.hands.right' : 'd.controllers.right'};
      const base = new T.Vector3(${target.p.join(',')});
      const heights = ${target.id.startsWith('chair') ? '[.50, .80]' : target.id.includes('door') ? '[1.0]' : '[.05]'};
      const steps = [];
      for (const h of heights) for (let i = 0; i <= 20; i++) steps.push(base.clone().add(new T.Vector3((i - 10) * .03, h, (i % 2 ? .02 : -.02))));
      let i = 0;
      const id = setInterval(() => {
        const w = steps[i++];
        if (!w) { clearInterval(id); done(true); return; }
        rig.updateMatrixWorld(true);
        const local = rig.worldToLocal(w.clone());
        input.position.set(local.x, local.y, local.z);
        ${mode === 'hand' ? "if (i === 10) input.updatePinchValue?.(1); if (i === 20) input.updatePinchValue?.(0);" :
          "if (i === 10) input.updateButtonValue('squeeze', 1); if (i === 30) input.updateButtonValue('squeeze', 0);"}
      }, 40);
    })`, 30000);
    await sleep(500);
    const after = JSON.parse(await page.evaluate(`JSON.stringify((() => {
      const f = window.__frames.slice().sort((a, b) => b - a), world = __wde.date.active().npcPhysics.world;
      return { frames: window.__frames.length, worst: +(f[0] ?? 0).toFixed(1), p95: +(f[Math.floor(f.length * .05)] ?? 0).toFixed(1),
        over100: f.filter(x => x > 100).length, bodies: world.bodies.length,
        nan: world.bodies.filter(b => !Number.isFinite(b.position.x + b.position.y + b.position.z)).map(b => b.userData?.interactionId ?? b.id) };
    })())`));
    const row = { id: target.id, viewTime: await page.evaluate('__wde.date.getView()?.time'), occupied: target.occupied, ...after, bodiesBefore: before.bodies };
    report.sweeps.push(row);
    console.log(JSON.stringify(row));
  }
} catch (error) {
  console.log('ERROR', error.message);
  report.error = error.message;
} finally {
  console.log(JSON.stringify({ worst: report.sweeps.sort((a, b) => b.worst - a.worst).slice(0, 6) }, null, 1));
  const frozen = report.sweeps.filter(row => row.frames === 0);
  if (frozen.length || pageTypeErrors || report.error) {
    console.error(`FAIL: ${frozen.length} frozen target(s) (frames == 0), ${pageTypeErrors} page TypeError(s)${report.error ? ', error: ' + report.error : ''}`);
    process.exitCode = 1;
  }
  await page.close().catch(() => {});
  browser.close();
  server.close?.();
}
