#!/usr/bin/env node
// Measure the per-frame scene tick while holding a venue prop in the bar:
// tracked hand (IWER Quest 3, ?xremu=1&xrinput=hand) vs. controller.
//
//   npm run build
//   node tools/game-qa/fixes/hand-hold-lag.mjs [dist] [--json out.json]
//     [--shots docs/fixes/hand-hold-lag] [--label before]
//
// The renderer is stubbed while timing so the numbers are main-thread tick
// cost, not software-rasteriser paint time. With --shots the renderer is
// restored after measuring and a mid-hold player screenshot is written as
// `<label>-hold-hand.png` / `<label>-hold-controller.png`.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';

const args = process.argv.slice(2);
const option = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const dist = resolve(args.find(arg => !arg.startsWith('--') && !args[args.indexOf(arg) - 1]?.startsWith('--')) ?? 'dist');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`${dist}/index.html is missing. Run \`npm run build\` first.`);
  process.exit(1);
}
const jsonOut = option('--json');
const shotsDir = option('--shots');
const label = option('--label') ?? 'before';
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const HOLD_SECONDS = 3;
const server = await serveDist(dist, 0);
const browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 960, height: 600 });
const results = {};
let failed = false;

async function measure(mode) {
  const page = await openPage(browser.cdpPort, 'about:blank', {
    onLog: text => {
      if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log(`[${mode}]`, text.slice(0, 500));
    }
  });
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  try {
    const input = mode === 'hand' ? '&xrinput=hand' : '';
    await page.send('Page.navigate', { url: server.url + `?xremu=1${input}&opening=off&venue=bar` });
    await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
    // Boot quickly without the software rasteriser, stepping the venue start.
    await page.evaluate(`(() => {
      const renderer = __wde.scene.renderer;
      window.__render = renderer.render;
      renderer.render = () => {};
      const fastForward = () => {
        if (__wde.date.starting()) __wde.date.tick(.1);
        if (!__wde.date.active()) requestAnimationFrame(fastForward);
      };
      fastForward();
      return true;
    })()`);
    await page.waitFor('Boolean(__wde.date.active())', 300000, 'bar active');
    await page.evaluate(`(() => {
      const bedroom = __wde.scene.components['wde-bedroom'].bedroom;
      const tick = bedroom.tick.bind(bedroom);
      window.__frames = [];
      bedroom.tick = dt => {
        const start = performance.now();
        tick(dt);
        window.__frames.push(performance.now() - start);
      };
      return true;
    })()`);
    await page.evaluate('__wde.scene.renderer.render = window.__render; true');
    await gesture(`document.getElementById('enter-vr')?.click()`);
    await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
    await page.waitFor('window.__frames.length > 3', 240000, 'scene tick in VR');
    await page.evaluate('__wde.scene.renderer.render = () => {}; true');
    await sleep(1500);
    await page.evaluate('(() => { try { __wde.menu.close?.() ?? __wde.menu.hide?.(); } catch {} return __wde.menu.visible; })()');
    await sleep(2000);
    if (mode === 'hand') {
      try {
        await page.waitFor(`(() => { const h = __wde.handPose.getHand('right'); return h.active && h.jointCount === 25; })()`,
          30000, 'tracked right hand');
      } catch (error) {
        console.log('hand state', await page.evaluate(`JSON.stringify((() => {
          const h = __wde.handPose.getHand('right');
          const session = __wde.scene.xrSession;
          return { active: h.active, joints: h.jointCount, frames: window.__frames?.length,
            menu: __wde.menu?.visible, xr: Boolean(session), frame: Boolean(__wde.scene.frame),
            loading: document.getElementById('loading')?.hidden,
            sources: session ? [...session.inputSources].map(s => s.handedness + (s.hand ? 'H' : 'C')) : [],
            date: __wde.date.active()?.kind };
        })())`).catch(message => message.message));
        throw error;
      }
    }

    const target = mode === 'hand' ? 'right' : 'controller-right';
    let held = false;
    for (let pass = 0; pass < 8 && !held; pass++) {
      held = await page.evaluate(`(() => {
        const T = AFRAME.THREE, device = __xrDevice, wde = __wde, rig = wde.rig.object3D;
        const stage = wde.date.active();
        let prop = null;
        for (const body of stage.npcPhysics.world.bodies)
          if (body.userData?.interactionId === 'cup') prop = body.position;
        if (!prop) return false;
        const world = new T.Vector3(prop.x, prop.y, prop.z);
        rig.updateMatrixWorld(true);
        if (${JSON.stringify(mode)} === 'hand') {
          const hand = wde.handPose.getHand('right');
          const middleKnuckle = new T.Vector3().setFromMatrixPosition(hand.worldMatrices[11]);
          const palm = hand.wristPosition.clone().lerp(middleKnuckle, .66);
          const delta = rig.worldToLocal(world.clone()).sub(rig.worldToLocal(palm.clone()));
          const input = device.hands.right;
          input.position.set(input.position.x + delta.x, input.position.y + delta.y, input.position.z + delta.z);
          if (${pass} === 2) input.poseId = 'fist';
        } else {
          const input = device.controllers.right;
          const local = rig.worldToLocal(world.clone());
          // IWER Quest Touch Plus right grip offset in target-ray space.
          const offset = new T.Vector3(0.003979838453233242, -0.015857869759202003, 0.04964182525873184);
          input.position.set(local.x - offset.x, local.y - offset.y, local.z - offset.z);
          input.quaternion.set(0, 0, 0, 1);
          if (${pass} === 1) input.updateButtonValue('squeeze', 1);
        }
        return stage.holding(${JSON.stringify(target)});
      })()`);
      if (!held) await sleep(400);
    }
    if (!held) throw new Error(`${mode} did not grab the cup`);
    await sleep(500);
    const holdingBefore = await page.evaluate(`__wde.date.active().holding(${JSON.stringify(target)})`);
    if (!holdingBefore) throw new Error(`${mode} lost the hold before measuring`);

    await page.evaluate(`(() => {
      window.__frames.length = 0;
      const device = __xrDevice;
      const input = ${JSON.stringify(mode)} === 'hand' ? device.hands.right : device.controllers.right;
      const base = { x: input.position.x, y: input.position.y, z: input.position.z };
      const start = performance.now();
      window.__move = setInterval(() => {
        const t = (performance.now() - start) / 1000;
        input.position.set(base.x + Math.sin(t * 2.4) * .015, base.y + Math.cos(t * 1.9) * .010, base.z);
      }, 16);
      return true;
    })()`);
    const started = Date.now();
    await sleep(HOLD_SECONDS * 1000);
    const elapsed = Date.now() - started;
    const measured = JSON.parse(await page.evaluate(`(() => {
      clearInterval(window.__move);
      const raw = window.__frames.slice();
      const frames = raw.slice().sort((a, b) => a - b);
      const mean = frames.reduce((sum, value) => sum + value, 0) / Math.max(1, frames.length);
      return JSON.stringify({
        holding: __wde.date.active().holding(${JSON.stringify(target)}),
        frames: frames.length, meanMs: mean,
        medianMs: frames[Math.floor(frames.length * .5)],
        p95Ms: frames[Math.floor(frames.length * .95)],
        maxMs: frames.at(-1),
        samples: raw
      });
    })()`));
    if (!measured.holding) throw new Error(`${mode} dropped the hold during measurement`);
    const round = value => value == null ? null : +value.toFixed(3);
    const summary = {
      mode, prop: 'cup', durationMs: elapsed, frames: measured.frames,
      meanMs: round(measured.meanMs), medianMs: round(measured.medianMs),
      p95Ms: round(measured.p95Ms), maxMs: round(measured.maxMs),
      fps: round(measured.frames / (elapsed / 1000))
    };
    results[mode] = { ...summary, samples: measured.samples.map(round) };
    console.log(JSON.stringify(summary));

    if (shotsDir) {
      await page.evaluate('__wde.scene.renderer.render = window.__render; true');
      await sleep(1800);
      const shot = await page.screenshot();
      const file = resolve(shotsDir, `${label}-hold-${mode}.png`);
      writeFileSync(file, shot);
      console.log(`saved ${file}`);
    }
  } finally {
    await page.close().catch(() => {});
  }
}

try {
  await measure('hand');
  await measure('controller');
  if (results.hand && results.controller) {
    const ratio = +(results.hand.meanMs / Math.max(.001, results.controller.meanMs)).toFixed(2);
    console.log(JSON.stringify({ summary: 'hand vs controller hold tick cost',
      handMeanMs: results.hand.meanMs, controllerMeanMs: results.controller.meanMs,
      ratio }));
  }
  if (jsonOut) writeFileSync(resolve(jsonOut), JSON.stringify(results, null, 2));
} catch (error) {
  failed = true;
  console.error('FAILED:', error.message);
} finally {
  browser.close();
  server.close();
  await sleep(80);
}
if (failed) process.exitCode = 1;
